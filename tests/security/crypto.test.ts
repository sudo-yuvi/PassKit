import test from 'node:test';
import assert from 'node:assert/strict';
import {
  encryptVault,
  decryptVault,
  rewrapEnvelopePassword,
  toBase64Url,
  fromBase64Url,
} from '../../packages/crypto/src/index.ts';
import type { VaultData } from '../../packages/shared-types/src/index.ts';

function sampleVault(): VaultData {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    vaultId: 'vault-test-001',
    revision: 1,
    createdAt: now,
    updatedAt: now,
    folders: [],
    entries: [
      {
        id: 'entry-1',
        type: 'login',
        title: 'Example',
        username: 'alice',
        password: 'SuperSecret!Value42',
        urls: [{ url: 'https://example.com' }],
        folderId: null,
        favourite: false,
        notes: 'top secret note',
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
}

test('encryptVault hides plaintext and decrypts cleanly with correct password', async () => {
  const vault = sampleVault();
  const env = await encryptVault(vault, 'Master!Pass2026', { iterations: 100_000 });
  const serialized = JSON.stringify(env);

  assert.ok(!serialized.includes('SuperSecret!Value42'));
  assert.ok(!serialized.includes('top secret note'));
  assert.ok(!serialized.includes('Master!Pass2026'));

  const decrypted = await decryptVault(env, 'Master!Pass2026');
  assert.deepEqual(decrypted, vault);
});

test('decryptVault rejects wrong master password', async () => {
  const env = await encryptVault(sampleVault(), 'Right!Password99', { iterations: 100_000 });
  await assert.rejects(() => decryptVault(env, 'Wrong!Password99'), /incorrect master password/i);
});

test('decryptVault rejects tampered ciphertext and tampered KDF metadata (AAD)', async () => {
  const env = await encryptVault(sampleVault(), 'Right!Password99', { iterations: 100_000 });

  const tamperedPayload = structuredClone(env);
  const bytes = fromBase64Url(tamperedPayload.payload.ciphertext);
  bytes[0] = bytes[0]! ^ 0xff;
  tamperedPayload.payload.ciphertext = toBase64Url(bytes);
  await assert.rejects(() => decryptVault(tamperedPayload, 'Right!Password99'), /integrity/i);

  const tamperedKdf = structuredClone(env);
  tamperedKdf.kdf.iterations = 100_001;
  await assert.rejects(() => decryptVault(tamperedKdf, 'Right!Password99'));
});

test('rewrapEnvelopePassword rotates master password without changing payload ciphertext', async () => {
  const vault = sampleVault();
  const env = await encryptVault(vault, 'Old!Password2026', { iterations: 100_000 });
  const rewrapped = await rewrapEnvelopePassword(
    env,
    'Old!Password2026',
    'New!Password2027',
    { iterations: 100_000 },
  );

  assert.equal(rewrapped.payload.ciphertext, env.payload.ciphertext);
  await assert.rejects(() => decryptVault(rewrapped, 'Old!Password2026'));
  const decrypted = await decryptVault(rewrapped, 'New!Password2027');
  assert.deepEqual(decrypted, vault);
});
