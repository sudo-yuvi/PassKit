// Shared Web Crypto helper for PassKit MV3 extension (works in popup & service worker).
// Uses a random DEK wrapped twice:
//   1. By a KEK derived from the Master Password (PBKDF2-SHA256)
//   2. By a KEK derived from the 2 Security Question answers (PBKDF2-SHA256)
// Neither the Master Password nor the answers are ever stored in plaintext.

const PASSKIT_VAULT_KEY = 'passkit_encrypted_vault_v1';
const PASSKIT_SESSION_KEY = 'passkit_session_v1';
const PBKDF2_ITERATIONS = 210000;

function bytesToB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function normalizeAnswer(text) {
  return String(text || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function combineAnswers(a1, a2) {
  return `${normalizeAnswer(a1)}::${normalizeAnswer(a2)}`;
}

async function deriveAesKey(secret, saltBytes, iterations = PBKDF2_ITERATIONS) {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
}

async function generateDek() {
  return crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
}

async function exportKeyB64(cryptoKey) {
  const raw = await crypto.subtle.exportKey('raw', cryptoKey);
  return bytesToB64(new Uint8Array(raw));
}

async function importKeyB64(keyB64) {
  return crypto.subtle.importKey(
    'raw',
    b64ToBytes(keyB64),
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
}

async function encryptBytes(cryptoKey, plainBytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, plainBytes);
  return {
    iv: bytesToB64(iv),
    ciphertext: bytesToB64(new Uint8Array(cipher)),
  };
}

async function decryptBytes(cryptoKey, ivB64, ciphertextB64) {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64ToBytes(ivB64) },
    cryptoKey,
    b64ToBytes(ciphertextB64),
  );
  return new Uint8Array(plain);
}

async function encryptPayload(cryptoKey, dataObj) {
  return encryptBytes(cryptoKey, new TextEncoder().encode(JSON.stringify(dataObj)));
}

async function decryptPayload(cryptoKey, ivB64, ciphertextB64) {
  const plain = await decryptBytes(cryptoKey, ivB64, ciphertextB64);
  return JSON.parse(new TextDecoder().decode(plain));
}

async function wrapDek(dek, kek) {
  const rawDek = new Uint8Array(await crypto.subtle.exportKey('raw', dek));
  return encryptBytes(kek, rawDek);
}

async function unwrapDek(wrapped, kek) {
  const rawDek = await decryptBytes(kek, wrapped.iv, wrapped.ciphertext);
  return crypto.subtle.importKey(
    'raw',
    rawDek,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
}

function normalizeOrigin(rawUrl) {
  try {
    const u = new URL(String(rawUrl || '').trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.origin.toLowerCase();
  } catch {
    return null;
  }
}

async function getVaultEnvelope() {
  const res = await chrome.storage.local.get(PASSKIT_VAULT_KEY);
  return res[PASSKIT_VAULT_KEY] || null;
}

async function createMasterVault(masterUserId, masterPassword, initialLogins = [], recovery = null) {
  const dek = await generateDek();
  const pwSalt = crypto.getRandomValues(new Uint8Array(16));
  const pwKek = await deriveAesKey(masterPassword, pwSalt, PBKDF2_ITERATIONS);
  const dekByPassword = await wrapDek(dek, pwKek);

  let recoveryBlock = null;
  if (recovery && recovery.q1 && recovery.q2 && recovery.a1 && recovery.a2) {
    const recSalt = crypto.getRandomValues(new Uint8Array(16));
    const recKek = await deriveAesKey(combineAnswers(recovery.a1, recovery.a2), recSalt, PBKDF2_ITERATIONS);
    const dekByRecovery = await wrapDek(dek, recKek);
    recoveryBlock = {
      questions: [recovery.q1, recovery.q2],
      salt: bytesToB64(recSalt),
      wrappedDek: dekByRecovery,
    };
  }

  const payload = {
    masterUserId: masterUserId.trim().toLowerCase(),
    logins: initialLogins,
    updatedAt: new Date().toISOString(),
  };
  const encrypted = await encryptPayload(dek, payload);
  const envelope = {
    version: 2,
    masterUserId: masterUserId.trim().toLowerCase(),
    iterations: PBKDF2_ITERATIONS,
    salt: bytesToB64(pwSalt),
    dekByPassword,
    recovery: recoveryBlock,
    iv: encrypted.iv,
    ciphertext: encrypted.ciphertext,
  };
  await chrome.storage.local.set({ [PASSKIT_VAULT_KEY]: envelope });
  await chrome.storage.session.set({
    [PASSKIT_SESSION_KEY]: {
      keyB64: await exportKeyB64(dek),
      masterUserId: envelope.masterUserId,
    },
  });
  return payload;
}

async function unlockMasterVault(masterUserId, masterPassword) {
  const env = await getVaultEnvelope();
  if (!env) throw new Error('No PassKit account exists yet.');

  const normalizedId = masterUserId.trim().toLowerCase();
  if (normalizedId !== env.masterUserId) {
    throw new Error('Incorrect Master User ID.');
  }

  const kek = await deriveAesKey(masterPassword, b64ToBytes(env.salt), env.iterations || PBKDF2_ITERATIONS);
  let dek = kek;
  let payload;
  try {
    if (env.version === 2 && env.dekByPassword) {
      dek = await unwrapDek(env.dekByPassword, kek);
    }
    payload = await decryptPayload(dek, env.iv, env.ciphertext);
  } catch {
    throw new Error('Incorrect Master Password.');
  }

  await chrome.storage.session.set({
    [PASSKIT_SESSION_KEY]: {
      keyB64: await exportKeyB64(dek),
      masterUserId: env.masterUserId,
    },
  });
  return payload;
}

async function resetMasterPasswordWithQuestions(answer1, answer2, newMasterPassword) {
  const env = await getVaultEnvelope();
  if (!env || !env.recovery || !env.recovery.wrappedDek) {
    throw new Error('No recovery questions configured for this vault.');
  }
  if (!answer1.trim() || !answer2.trim()) {
    throw new Error('Please answer both security questions.');
  }
  if (!newMasterPassword) {
    throw new Error('Enter a new master password.');
  }

  const iterations = env.iterations || PBKDF2_ITERATIONS;
  const recKek = await deriveAesKey(combineAnswers(answer1, answer2), b64ToBytes(env.recovery.salt), iterations);

  let dek;
  try {
    dek = await unwrapDek(env.recovery.wrappedDek, recKek);
  } catch {
    throw new Error('Security answers do not match.');
  }

  const payload = await decryptPayload(dek, env.iv, env.ciphertext);

  // Re-wrap the exact same DEK with the new Master Password (all saved logins stay intact!)
  const newPwSalt = crypto.getRandomValues(new Uint8Array(16));
  const newPwKek = await deriveAesKey(newMasterPassword, newPwSalt, iterations);
  const newDekByPassword = await wrapDek(dek, newPwKek);

  const updatedEnv = {
    ...env,
    salt: bytesToB64(newPwSalt),
    dekByPassword: newDekByPassword,
  };
  await chrome.storage.local.set({ [PASSKIT_VAULT_KEY]: updatedEnv });
  await chrome.storage.session.set({
    [PASSKIT_SESSION_KEY]: {
      keyB64: await exportKeyB64(dek),
      masterUserId: updatedEnv.masterUserId,
    },
  });
  return payload;
}

async function verifyMasterPassword(masterPassword) {
  const env = await getVaultEnvelope();
  if (!env) throw new Error('No PassKit account exists yet.');
  if (!masterPassword) throw new Error('Enter your Master Password.');

  const kek = await deriveAesKey(masterPassword, b64ToBytes(env.salt), env.iterations || PBKDF2_ITERATIONS);
  try {
    if (env.version === 2 && env.dekByPassword) {
      await unwrapDek(env.dekByPassword, kek);
    } else {
      await decryptPayload(kek, env.iv, env.ciphertext);
    }
    return true;
  } catch {
    throw new Error('Incorrect Master Password.');
  }
}

async function lockMasterVault() {
  await chrome.storage.session.remove([PASSKIT_SESSION_KEY, 'passkit_pending_capture']);
}

async function getUnlockedState() {
  const [sessRes, env] = await Promise.all([
    chrome.storage.session.get(PASSKIT_SESSION_KEY),
    getVaultEnvelope(),
  ]);
  const sess = sessRes[PASSKIT_SESSION_KEY];
  if (!sess || !sess.keyB64 || !env) return null;
  try {
    const key = await importKeyB64(sess.keyB64);
    const payload = await decryptPayload(key, env.iv, env.ciphertext);
    return { key, env, payload };
  } catch {
    return null;
  }
}

async function saveUnlockedLogins(logins) {
  const state = await getUnlockedState();
  if (!state) throw new Error('Vault is locked.');
  const nextPayload = {
    masterUserId: state.env.masterUserId,
    logins,
    updatedAt: new Date().toISOString(),
  };
  const encrypted = await encryptPayload(state.key, nextPayload);
  const nextEnv = {
    ...state.env,
    iv: encrypted.iv,
    ciphertext: encrypted.ciphertext,
  };
  await chrome.storage.local.set({ [PASSKIT_VAULT_KEY]: nextEnv });
  return nextPayload;
}
