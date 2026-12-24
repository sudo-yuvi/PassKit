import type {
  EncryptedBlob,
  KdfParams,
  VaultData,
  VaultEnvelope,
} from '../../shared-types/src/index.ts';

export const DEFAULT_PBKDF2_ITERATIONS = 600_000;
export const MIN_PBKDF2_ITERATIONS = 100_000;
export const SALT_BYTES = 16;
export const NONCE_BYTES = 12;
export const DEK_BYTES = 32;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function getSubtle(): SubtleCrypto {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.subtle) {
    throw new Error('Web Crypto API (crypto.subtle) is not available in this runtime.');
  }
  return cryptoApi.subtle;
}

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const buf = new Uint8Array(new ArrayBuffer(length));
  globalThis.crypto.getRandomValues(buf);
  return buf;
}

export function zeroBytes(bytes: Uint8Array): void {
  bytes.fill(0);
}

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(new ArrayBuffer(bytes.byteLength));
  copy.set(bytes);
  return copy.buffer;
}

export async function deriveKek(
  masterPassword: string,
  kdf: KdfParams,
): Promise<CryptoKey> {
  if (!masterPassword || masterPassword.length === 0) {
    throw new Error('Master password must not be empty.');
  }
  if (kdf.algorithm !== 'PBKDF2-SHA256') {
    throw new Error(`Unsupported KDF algorithm: ${String(kdf.algorithm)}`);
  }
  if (!Number.isInteger(kdf.iterations) || kdf.iterations < MIN_PBKDF2_ITERATIONS) {
    throw new Error(`KDF iteration count too low: ${kdf.iterations}`);
  }

  const subtle = getSubtle();
  const passwordBytes = encoder.encode(masterPassword);
  const saltBytes = fromBase64Url(kdf.salt);

  try {
    const baseKey = await subtle.importKey(
      'raw',
      toArrayBuffer(passwordBytes),
      'PBKDF2',
      false,
      ['deriveKey'],
    );
    return await subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: saltBytes,
        iterations: kdf.iterations,
        hash: 'SHA-256',
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  } finally {
    zeroBytes(passwordBytes);
  }
}

function wrapAad(vaultId: string, version: number, kdf: KdfParams): Uint8Array<ArrayBuffer> {
  const raw = encoder.encode(
    JSON.stringify({
      scope: 'dek-wrap',
      version,
      vaultId,
      algorithm: kdf.algorithm,
      iterations: kdf.iterations,
      salt: kdf.salt,
    }),
  );
  const buf = new Uint8Array(new ArrayBuffer(raw.byteLength));
  buf.set(raw);
  return buf;
}

function payloadAad(vaultId: string, version: number): Uint8Array<ArrayBuffer> {
  const raw = encoder.encode(
    JSON.stringify({
      scope: 'vault-payload',
      version,
      vaultId,
    }),
  );
  const buf = new Uint8Array(new ArrayBuffer(raw.byteLength));
  buf.set(raw);
  return buf;
}

async function importDek(rawDek: Uint8Array): Promise<CryptoKey> {
  return getSubtle().importKey(
    'raw',
    toArrayBuffer(rawDek),
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function aesGcmEncrypt(
  key: CryptoKey,
  plaintext: Uint8Array,
  aad: Uint8Array<ArrayBuffer>,
): Promise<EncryptedBlob> {
  const nonce = randomBytes(NONCE_BYTES);
  const ciphertext = await getSubtle().encrypt(
    {
      name: 'AES-GCM',
      iv: nonce,
      additionalData: aad,
    },
    key,
    toArrayBuffer(plaintext),
  );
  return {
    algorithm: 'AES-256-GCM',
    nonce: toBase64Url(nonce),
    ciphertext: toBase64Url(new Uint8Array(ciphertext)),
  };
}

async function aesGcmDecrypt(
  key: CryptoKey,
  blob: EncryptedBlob,
  aad: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  if (blob.algorithm !== 'AES-256-GCM') {
    throw new Error(`Unsupported cipher algorithm: ${String(blob.algorithm)}`);
  }
  const nonce = fromBase64Url(blob.nonce);
  if (nonce.byteLength !== NONCE_BYTES) {
    throw new Error(`Invalid nonce length: ${nonce.byteLength}`);
  }
  const ciphertext = fromBase64Url(blob.ciphertext);
  const plaintext = await getSubtle().decrypt(
    {
      name: 'AES-GCM',
      iv: nonce,
      additionalData: aad,
    },
    key,
    ciphertext,
  );
  return new Uint8Array(plaintext);
}

export interface CreateEnvelopeOptions {
  iterations?: number;
}

export async function encryptVault(
  vault: VaultData,
  masterPassword: string,
  options: CreateEnvelopeOptions = {},
): Promise<VaultEnvelope> {
  const now = new Date().toISOString();
  const kdf: KdfParams = {
    algorithm: 'PBKDF2-SHA256',
    iterations: options.iterations ?? DEFAULT_PBKDF2_ITERATIONS,
    salt: toBase64Url(randomBytes(SALT_BYTES)),
  };

  const kek = await deriveKek(masterPassword, kdf);
  const rawDek = randomBytes(DEK_BYTES);
  const payloadBytes = encoder.encode(JSON.stringify(vault));

  try {
    const dek = await importDek(rawDek);
    const wrappedDek = await aesGcmEncrypt(
      kek,
      rawDek,
      wrapAad(vault.vaultId, 1, kdf),
    );
    const payload = await aesGcmEncrypt(
      dek,
      payloadBytes,
      payloadAad(vault.vaultId, 1),
    );

    return {
      format: 'passkit-vault-envelope',
      version: 1,
      vaultId: vault.vaultId,
      kdf,
      wrappedDek,
      payload,
      createdAt: vault.createdAt || now,
      updatedAt: now,
    };
  } finally {
    zeroBytes(rawDek);
    zeroBytes(payloadBytes);
  }
}

export async function decryptVault(
  envelope: VaultEnvelope,
  masterPassword: string,
): Promise<VaultData> {
  validateEnvelopeStructure(envelope);

  const kek = await deriveKek(masterPassword, envelope.kdf);
  let rawDek: Uint8Array<ArrayBuffer> | null = null;
  let payloadBytes: Uint8Array<ArrayBuffer> | null = null;

  try {
    try {
      rawDek = await aesGcmDecrypt(
        kek,
        envelope.wrappedDek,
        wrapAad(envelope.vaultId, envelope.version, envelope.kdf),
      );
    } catch {
      throw new Error('Unable to unlock vault: incorrect master password or corrupted envelope.');
    }

    const dek = await importDek(rawDek);
    try {
      payloadBytes = await aesGcmDecrypt(
        dek,
        envelope.payload,
        payloadAad(envelope.vaultId, envelope.version),
      );
    } catch {
      throw new Error('Vault payload integrity check failed.');
    }

    const parsed = JSON.parse(decoder.decode(payloadBytes)) as VaultData;
    if (parsed.vaultId !== envelope.vaultId) {
      throw new Error('Vault ID mismatch between envelope and decrypted payload.');
    }
    return parsed;
  } finally {
    if (rawDek) zeroBytes(rawDek);
    if (payloadBytes) zeroBytes(payloadBytes);
  }
}

export async function rewrapEnvelopePassword(
  envelope: VaultEnvelope,
  currentPassword: string,
  newPassword: string,
  options: CreateEnvelopeOptions = {},
): Promise<VaultEnvelope> {
  validateEnvelopeStructure(envelope);
  if (!newPassword || newPassword.length === 0) {
    throw new Error('New master password must not be empty.');
  }

  const currentKek = await deriveKek(currentPassword, envelope.kdf);
  let rawDek: Uint8Array<ArrayBuffer> | null = null;

  try {
    try {
      rawDek = await aesGcmDecrypt(
        currentKek,
        envelope.wrappedDek,
        wrapAad(envelope.vaultId, envelope.version, envelope.kdf),
      );
    } catch {
      throw new Error('Unable to verify current master password.');
    }

    const nextKdf: KdfParams = {
      algorithm: 'PBKDF2-SHA256',
      iterations: options.iterations ?? DEFAULT_PBKDF2_ITERATIONS,
      salt: toBase64Url(randomBytes(SALT_BYTES)),
    };
    const nextKek = await deriveKek(newPassword, nextKdf);
    const wrappedDek = await aesGcmEncrypt(
      nextKek,
      rawDek,
      wrapAad(envelope.vaultId, envelope.version, nextKdf),
    );

    return {
      ...envelope,
      kdf: nextKdf,
      wrappedDek,
      updatedAt: new Date().toISOString(),
    };
  } finally {
    if (rawDek) zeroBytes(rawDek);
  }
}

export function validateEnvelopeStructure(envelope: unknown): asserts envelope is VaultEnvelope {
  if (!envelope || typeof envelope !== 'object') {
    throw new Error('Invalid vault envelope: expected an object.');
  }
  const e = envelope as Record<string, unknown>;
  if (e.format !== 'passkit-vault-envelope') {
    throw new Error('Invalid vault envelope: unrecognized format.');
  }
  if (e.version !== 1) {
    throw new Error(`Unsupported vault envelope version: ${String(e.version)}`);
  }
  if (typeof e.vaultId !== 'string' || e.vaultId.length === 0) {
    throw new Error('Invalid vault envelope: missing vaultId.');
  }
  if (!e.kdf || typeof e.kdf !== 'object') {
    throw new Error('Invalid vault envelope: missing kdf metadata.');
  }
  if (!e.wrappedDek || typeof e.wrappedDek !== 'object') {
    throw new Error('Invalid vault envelope: missing wrappedDek.');
  }
  if (!e.payload || typeof e.payload !== 'object') {
    throw new Error('Invalid vault envelope: missing payload.');
  }
}
