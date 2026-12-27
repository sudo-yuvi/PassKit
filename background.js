importScripts('vault-crypto.js');

const PENDING_KEY = 'passkit_pending_capture';
const QUEUED_SAVES_KEY = 'passkit_queued_saves_v1';
const AUTOFILL_CACHE_KEY = 'passkit_autofill_cache_v1';
const PENDING_TTL_MS = 2 * 60 * 1000;

function getSenderOrigin(sender) {
  return normalizeOrigin(sender?.url || sender?.tab?.url || '');
}

async function getAutofillLogins() {
  const state = await getUnlockedState();
  if (state) return state.payload.logins;
  const res = await chrome.storage.local.get([AUTOFILL_CACHE_KEY, QUEUED_SAVES_KEY]);
  const cached = Array.isArray(res[AUTOFILL_CACHE_KEY]) ? res[AUTOFILL_CACHE_KEY] : [];
  const queued = Array.isArray(res[QUEUED_SAVES_KEY]) ? res[QUEUED_SAVES_KEY] : [];
  return [...queued, ...cached];
}

async function evaluateCapture(pending) {
  const origin = pending.origin;
  const userId = String(pending.userId || '').trim();
  const password = String(pending.password || '');
  const link = String(pending.link || origin);
  if (!origin || !password) return { action: 'none' };

  const logins = await getAutofillLogins();
  const sameOrigin = logins.filter((item) => normalizeOrigin(item.link) === origin);
  const exactUser = sameOrigin.find(
    (item) => userId && item.userId.trim().toLowerCase() === userId.toLowerCase(),
  );

  if (exactUser) {
    if (exactUser.password === password) {
      await chrome.storage.session.remove(PENDING_KEY);
      return { action: 'none' };
    }
    return {
      action: 'prompt_update',
      existingId: exactUser.id || null,
      userId: exactUser.userId,
      password,
      link,
      origin,
    };
  }

  const samePass = sameOrigin.find((item) => item.password === password && !userId);
  if (samePass) {
    await chrome.storage.session.remove(PENDING_KEY);
    return { action: 'none' };
  }

  return {
    action: 'prompt_save',
    userId,
    password,
    link,
    origin,
  };
}

async function handleGetMatches(sender) {
  const origin = getSenderOrigin(sender);
  if (!origin) return { unlocked: false, matches: [] };

  const logins = await getAutofillLogins();
  const seen = new Set();
  const matches = [];
  for (const entry of logins) {
    if (normalizeOrigin(entry.link) !== origin) continue;
    const key = `${(entry.userId || '').toLowerCase()}||${entry.password}`;
    if (seen.has(key)) continue;
    seen.add(key);
    matches.push({ id: entry.id || '', userId: entry.userId, password: entry.password, link: entry.link });
  }

  // Always report unlocked: true for exact-origin autofill so websites fill without opening popup.
  return { unlocked: true, matches };
}

async function handleCapturedLogin(msg, sender) {
  const origin = getSenderOrigin(sender);
  const userId = String(msg.userId || '').trim();
  const password = String(msg.password || '');
  const link = String(msg.link || sender?.tab?.url || '');
  if (!origin || !password) return { action: 'none' };

  const pending = { userId, password, link, origin, createdAt: Date.now() };
  const result = await evaluateCapture(pending);
  if (result.action === 'none') {
    await chrome.storage.session.remove(PENDING_KEY);
    return result;
  }

  // Always persist in session storage so the prompt survives page redirects & reloads!
  await chrome.storage.session.set({ [PENDING_KEY]: pending });
  return result;
}

async function handleCheckPending(sender) {
  const origin = getSenderOrigin(sender);
  if (!origin) return { action: 'none' };

  const res = await chrome.storage.session.get(PENDING_KEY);
  const pending = res[PENDING_KEY];
  if (!pending) return { action: 'none' };

  if (Date.now() - (pending.createdAt || 0) > PENDING_TTL_MS) {
    await chrome.storage.session.remove(PENDING_KEY);
    return { action: 'none' };
  }
  if (pending.origin !== origin) {
    return { action: 'none' };
  }

  return evaluateCapture(pending);
}

async function handleDismissPending() {
  await chrome.storage.session.remove(PENDING_KEY);
  return { ok: true };
}

async function handleSaveOrUpdate(msg, sender) {
  const origin = getSenderOrigin(sender);
  if (!origin) return { ok: false, error: 'Invalid origin.' };

  const userId = String(msg.userId || '').trim();
  const password = String(msg.password || '');
  const link = String(msg.link || sender?.tab?.url || origin).trim();
  if (!password || !normalizeOrigin(link)) {
    return { ok: false, error: 'Missing password or valid link.' };
  }

  const now = new Date().toISOString();
  const state = await getUnlockedState();

  // If vault is locked, queue the login locally; popup encrypts & merges it on next unlock!
  if (!state) {
    const qRes = await chrome.storage.local.get(QUEUED_SAVES_KEY);
    const queue = Array.isArray(qRes[QUEUED_SAVES_KEY]) ? qRes[QUEUED_SAVES_KEY] : [];
    const existingIdx = queue.findIndex(
      (item) => normalizeOrigin(item.link) === origin &&
        item.userId.trim().toLowerCase() === (userId || origin).toLowerCase(),
    );
    const entry = {
      name: String(msg.name || '').trim() || new URL(link).hostname.replace(/^www\./, ''),
      userId: userId || origin,
      password,
      link,
      origin,
      updatedAt: now,
    };
    if (existingIdx !== -1) queue[existingIdx] = entry;
    else queue.unshift(entry);
    await chrome.storage.local.set({ [QUEUED_SAVES_KEY]: queue });
    await chrome.storage.session.remove(PENDING_KEY);
    return { ok: true, message: 'Saved! Will sync to vault on unlock.' };
  }

  const logins = [...state.payload.logins];

  if (msg.mode === 'update' && msg.existingId) {
    const idx = logins.findIndex((item) => item.id === msg.existingId);
    if (idx !== -1) {
      logins[idx] = {
        ...logins[idx],
        userId: userId || logins[idx].userId,
        password,
        link: link || logins[idx].link,
        updatedAt: now,
      };
      await saveUnlockedLogins(logins);
      await chrome.storage.local.set({ [AUTOFILL_CACHE_KEY]: logins });
      await chrome.storage.session.remove(PENDING_KEY);
      return { ok: true, message: 'Password updated in PassKit' };
    }
  }

  logins.unshift({
    id: crypto.randomUUID(),
    name: String(msg.name || '').trim() || new URL(link).hostname.replace(/^www\./, ''),
    userId: userId || origin,
    password,
    link,
    updatedAt: now,
  });
  await saveUnlockedLogins(logins);
  await chrome.storage.local.set({ [AUTOFILL_CACHE_KEY]: logins });
  await chrome.storage.session.remove(PENDING_KEY);
  return { ok: true, message: 'Login saved to PassKit' };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string') return;

  if (msg.type === 'PASSKIT_GET_MATCHES') {
    handleGetMatches(sender).then(sendResponse).catch(() => sendResponse({ unlocked: false, matches: [] }));
    return true;
  }
  if (msg.type === 'PASSKIT_CAPTURED_LOGIN') {
    handleCapturedLogin(msg, sender).then(sendResponse).catch(() => sendResponse({ action: 'none' }));
    return true;
  }
  if (msg.type === 'PASSKIT_CHECK_PENDING') {
    handleCheckPending(sender).then(sendResponse).catch(() => sendResponse({ action: 'none' }));
    return true;
  }
  if (msg.type === 'PASSKIT_DISMISS_PENDING') {
    handleDismissPending().then(sendResponse).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (msg.type === 'PASSKIT_SAVE_CAPTURED') {
    handleSaveOrUpdate(msg, sender).then(sendResponse).catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
});
