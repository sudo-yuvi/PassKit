const LEGACY_STORAGE_KEY = 'passkit_logins_v1';
const PENDING_KEY = 'passkit_pending_capture';
const QUEUED_SAVES_KEY = 'passkit_queued_saves_v1';
const AUTOFILL_CACHE_KEY = 'passkit_autofill_cache_v1';

async function syncAutofillCache() {
  await chrome.storage.local.set({ [AUTOFILL_CACHE_KEY]: logins });
}

let logins = [];
let activeTab = null;
let hasExistingVault = false;
let pendingInfo = null;
let toastTimer = null;

const $ = (id) => document.getElementById(id);

function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2400);
}

function getHostname(rawUrl) {
  try {
    return new URL(rawUrl.trim()).hostname.toLowerCase();
  } catch {
    return rawUrl;
  }
}

function generatePassword(length = 18) {
  const chars = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%^&*()-_=+';
  const buf = new Uint32Array(length);
  crypto.getRandomValues(buf);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += chars[buf[i] % chars.length];
  }
  return out;
}

async function getActiveTab() {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    return tabs[0] ?? null;
  } catch {
    return null;
  }
}

function showView(name) {
  $('view-auth').hidden = name !== 'auth';
  $('view-reset').hidden = name !== 'reset';
  $('view-list').hidden = name !== 'list';
  $('view-form').hidden = name !== 'form';
  $('view-delete-all').hidden = name !== 'delete-all';
  $('view-help').hidden = name !== 'help';
  $('head-actions').hidden = name === 'auth' || name === 'reset' || name === 'delete-all' || name === 'help';
  $('sub-status').textContent = (name === 'auth' || name === 'reset') ? 'Locked Vault' : 'Encrypted · Unlocked';
}

function renderAuthScreen(envelope) {
  hasExistingVault = Boolean(envelope);
  showView('auth');
  if (hasExistingVault) {
    $('auth-title').textContent = 'Sign In to PassKit';
    $('auth-desc').textContent = 'Enter your Master User ID and Password to unlock your saved logins.';
    $('auth-confirm-wrap').hidden = true;
    $('recovery-setup').hidden = true;
    $('btn-forgot').hidden = !(envelope.recovery && envelope.recovery.questions?.length === 2);
    $('btn-auth-submit').textContent = 'Sign In & Unlock';
    $('auth-user').value = envelope.masterUserId || '';
    $('auth-pass').value = '';
    $('auth-pass').focus();
  } else {
    $('auth-title').textContent = 'Create Master Login';
    $('auth-desc').textContent = 'Set a Master User ID, Password, and 2 recovery questions.';
    $('auth-confirm-wrap').hidden = false;
    $('recovery-setup').hidden = false;
    $('btn-forgot').hidden = true;
    $('btn-auth-submit').textContent = 'Create & Unlock';
    $('auth-user').value = '';
    $('auth-pass').value = '';
    $('auth-confirm').value = '';
    $('rec-a1').value = '';
    $('rec-a2').value = '';
    $('auth-user').focus();
  }
}

function openForm(entry = null) {
  showView('form');
  $('form-title').textContent = entry ? 'Edit Login' : 'Add Login';
  $('entry-id').value = entry?.id ?? '';
  $('field-name').value = entry?.name ?? '';
  $('field-user').value = entry?.userId ?? '';
  $('field-pass').value = entry?.password ?? '';
  $('field-pass').type = 'password';
  $('btn-toggle-pass').textContent = 'Show';

  if (entry) {
    $('field-link').value = entry.link;
  } else {
    const tabUrl = activeTab?.url ?? '';
    $('field-link').value = normalizeOrigin(tabUrl) ? tabUrl : 'https://';
    if (normalizeOrigin(tabUrl)) {
      $('field-name').value = getHostname(tabUrl).replace(/^www\./, '');
    }
  }
  $('field-name').focus();
}

async function checkPendingCapture() {
  const res = await chrome.storage.session.get(PENDING_KEY);
  const pending = res[PENDING_KEY];
  if (!pending || !pending.password || !pending.origin) {
    pendingInfo = null;
    $('pending-banner').hidden = true;
    return;
  }

  const sameOrigin = logins.filter((item) => normalizeOrigin(item.link) === pending.origin);
  const exactUser = sameOrigin.find(
    (item) => pending.userId && item.userId.trim().toLowerCase() === pending.userId.trim().toLowerCase(),
  );

  if (exactUser && exactUser.password === pending.password) {
    await chrome.storage.session.remove(PENDING_KEY);
    pendingInfo = null;
    $('pending-banner').hidden = true;
    return;
  }

  pendingInfo = { ...pending, existingId: exactUser?.id || null };
  $('pending-banner').hidden = false;
  if (exactUser) {
    $('pending-title').textContent = 'Password changed — update it?';
    $('btn-pending-save').textContent = 'Update';
    $('btn-pending-new').hidden = false;
  } else {
    $('pending-title').textContent = 'New login detected — save it?';
    $('btn-pending-save').textContent = 'Save';
    $('btn-pending-new').hidden = true;
  }
  $('pending-meta').textContent = `${pending.userId || '(no user id)'} · ${getHostname(pending.link)}`;
}

async function autofillEntry(entry) {
  if (!activeTab?.id || !activeTab.url) {
    showToast('No active webpage found');
    return;
  }
  const tabOrigin = normalizeOrigin(activeTab.url);
  const entryOrigin = normalizeOrigin(entry.link);
  if (!tabOrigin || !entryOrigin || tabOrigin !== entryOrigin) {
    showToast('Open the matching website to autofill');
    return;
  }

  try {
    const res = await chrome.tabs.sendMessage(activeTab.id, {
      type: 'PASSKIT_AUTOFILL',
      expectedOrigin: entryOrigin,
      userId: entry.userId,
      password: entry.password,
    });
    if (res?.ok) {
      showToast(`Filled ${res.filled} field(s)`);
    } else {
      showToast(res?.error ?? 'No login form found on page');
    }
  } catch {
    showToast('Refresh the webpage and try again');
  }
}

function createCard(entry, isMatch) {
  const card = document.createElement('div');
  card.className = 'card' + (isMatch ? ' match' : '');

  const meta = document.createElement('div');
  meta.className = 'meta';

  const user = document.createElement('div');
  user.className = 'user';
  user.textContent = entry.name || getHostname(entry.link);

  const link = document.createElement('div');
  link.className = 'link';
  link.textContent = `${entry.userId} · ${getHostname(entry.link)}`;
  link.title = entry.link;

  meta.append(user, link);

  const actions = document.createElement('div');
  actions.className = 'actions';

  if (isMatch) {
    const bFill = document.createElement('button');
    bFill.type = 'button';
    bFill.className = 'mini-btn accent';
    bFill.textContent = 'Fill';
    bFill.addEventListener('click', () => autofillEntry(entry));
    actions.appendChild(bFill);
  }

  const bCopy = document.createElement('button');
  bCopy.type = 'button';
  bCopy.className = 'mini-btn';
  bCopy.textContent = 'Copy';
  bCopy.title = 'Copy password';
  bCopy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(entry.password);
      showToast('Password copied');
    } catch {
      showToast('Clipboard denied');
    }
  });

  const bEdit = document.createElement('button');
  bEdit.type = 'button';
  bEdit.className = 'mini-btn';
  bEdit.textContent = 'Edit';
  bEdit.addEventListener('click', () => openForm(entry));

  const bDel = document.createElement('button');
  bDel.type = 'button';
  bDel.className = 'mini-btn danger';
  bDel.textContent = 'Del';
  bDel.addEventListener('click', async () => {
    logins = logins.filter((x) => x.id !== entry.id);
    await saveUnlockedLogins(logins);
    await syncAutofillCache();
    render();
    showToast('Deleted');
  });

  actions.append(bCopy, bEdit, bDel);
  card.append(meta, actions);
  return card;
}

function render() {
  const q = $('search-input').value.trim().toLowerCase();
  const tabOrigin = activeTab?.url ? normalizeOrigin(activeTab.url) : null;

  const filtered = logins.filter((item) => {
    if (!q) return true;
    return (
      String(item.name || '').toLowerCase().includes(q) ||
      item.userId.toLowerCase().includes(q) ||
      item.link.toLowerCase().includes(q)
    );
  });

  const allList = $('all-list');
  allList.replaceChildren();
  $('total-count').textContent = String(logins.length);
  $('btn-delete-all').hidden = logins.length === 0;
  $('empty-msg').hidden = filtered.length > 0;
  for (const item of filtered) {
    const isMatch = Boolean(tabOrigin && normalizeOrigin(item.link) === tabOrigin);
    allList.appendChild(createCard(item, isMatch));
  }
}

function csvEscape(value) {
  const s = String(value ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

function exportCsv() {
  const lines = ['name,url,username,password'];
  for (const item of logins) {
    lines.push([
      csvEscape(item.name || getHostname(item.link)),
      csvEscape(item.link),
      csvEscape(item.userId),
      csvEscape(item.password),
    ].join(','));
  }
  const blob = new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `passkit-logins-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  showToast(`Exported ${logins.length} login(s) to CSV`);
}

async function importCsv(file) {
  try {
    const rawText = (await file.text()).replace(/^\uFEFF/, '');
    const rows = parseCsvRows(rawText);
    if (rows.length < 2) {
      showToast('CSV file is empty or missing rows');
      return;
    }

    const header = rows[0].map((h) => h.trim().toLowerCase());
    const findCol = (names) => header.findIndex((h) => names.includes(h));

    const nameIdx = findCol(['name', 'title', 'site', 'label']);
    const userIdx = findCol(['username', 'userid', 'user_id', 'user', 'email', 'login_username']);
    const passIdx = findCol(['password', 'pass', 'login_password']);
    const linkIdx = findCol(['url', 'link', 'website', 'origin', 'login_uri']);

    if (userIdx === -1 || passIdx === -1 || linkIdx === -1) {
      showToast('CSV needs name, url, username, password');
      return;
    }

    const existingKeys = new Set(
      logins.map((x) => `${x.userId}||${x.password}||${normalizeOrigin(x.link) ?? x.link}`),
    );
    let added = 0;

    for (let i = 1; i < rows.length; i += 1) {
      const r = rows[i];
      const userId = String(r[userIdx] ?? '').trim();
      const password = String(r[passIdx] ?? '');
      const link = String(r[linkIdx] ?? '').trim();
      if (!userId || !password || !normalizeOrigin(link)) continue;
      const name = (nameIdx !== -1 ? String(r[nameIdx] ?? '').trim() : '') || getHostname(link);

      const key = `${userId}||${password}||${normalizeOrigin(link) ?? link}`;
      if (existingKeys.has(key)) continue;

      existingKeys.add(key);
      logins.push({
        id: crypto.randomUUID(),
        name,
        userId,
        password,
        link,
        updatedAt: new Date().toISOString(),
      });
      added += 1;
    }

    await saveUnlockedLogins(logins);
    await syncAutofillCache();
    render();
    showToast(`Imported ${added} new login(s)`);
  } catch {
    showToast('Could not read CSV file');
  }
}

async function mergeQueuedSaves() {
  const qRes = await chrome.storage.local.get(QUEUED_SAVES_KEY);
  const queue = Array.isArray(qRes[QUEUED_SAVES_KEY]) ? qRes[QUEUED_SAVES_KEY] : [];
  if (queue.length === 0) return 0;

  let merged = 0;
  for (const item of queue) {
    const origin = normalizeOrigin(item.link || item.origin || '');
    const userId = String(item.userId || origin || '').trim();
    const password = String(item.password || '');
    if (!origin || !password) continue;

    const idx = logins.findIndex(
      (x) => normalizeOrigin(x.link) === origin &&
        x.userId.trim().toLowerCase() === userId.toLowerCase(),
    );
    const now = item.updatedAt || new Date().toISOString();
    if (idx !== -1) {
      if (logins[idx].password !== password) {
        logins[idx] = { ...logins[idx], password, link: item.link || logins[idx].link, updatedAt: now };
        merged += 1;
      }
    } else {
      logins.unshift({
        id: crypto.randomUUID(),
        name: String(item.name || '').trim() || getHostname(item.link || origin).replace(/^www\./, ''),
        userId,
        password,
        link: item.link || origin,
        updatedAt: now,
      });
      merged += 1;
    }
  }

  await saveUnlockedLogins(logins);
  await chrome.storage.local.remove(QUEUED_SAVES_KEY);
  return merged;
}

async function enterUnlocked(payload) {
  logins = Array.isArray(payload.logins) ? payload.logins : [];
  const mergedCount = await mergeQueuedSaves();
  await syncAutofillCache();
  showView('list');
  await checkPendingCapture();
  render();
  if (mergedCount > 0) {
    showToast(`Encrypted ${mergedCount} saved login(s)`);
  }
}

// ---------- Wire Events ----------
$('btn-auth-toggle').addEventListener('click', () => {
  const input = $('auth-pass');
  const next = input.type === 'password' ? 'text' : 'password';
  input.type = next;
  $('btn-auth-toggle').textContent = next === 'password' ? 'Show' : 'Hide';
});

$('auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const userId = $('auth-user').value.trim();
  const pass = $('auth-pass').value;
  if (!userId || !pass) {
    showToast('Enter Master User ID and Password');
    return;
  }

  $('btn-auth-submit').disabled = true;
  try {
    if (hasExistingVault) {
      const payload = await unlockMasterVault(userId, pass);
      await enterUnlocked(payload);
    } else {
      if (pass !== $('auth-confirm').value) {
        showToast('Passwords do not match');
        return;
      }
      const q1 = $('rec-q1').value;
      const q2 = $('rec-q2').value;
      const a1 = $('rec-a1').value.trim();
      const a2 = $('rec-a2').value.trim();
      if (!a1 || !a2) {
        showToast('Please answer both security questions');
        return;
      }
      // Migrate any legacy unencrypted v1 logins into the newly encrypted vault
      const legacyRes = await chrome.storage.local.get(LEGACY_STORAGE_KEY);
      const legacyLogins = Array.isArray(legacyRes[LEGACY_STORAGE_KEY]) ? legacyRes[LEGACY_STORAGE_KEY] : [];
      const payload = await createMasterVault(userId, pass, legacyLogins, { q1, q2, a1, a2 });
      if (legacyLogins.length > 0) {
        await chrome.storage.local.remove(LEGACY_STORAGE_KEY);
      }
      await enterUnlocked(payload);
      showToast('Master login & recovery questions saved');
    }
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Unable to unlock');
  } finally {
    $('btn-auth-submit').disabled = false;
  }
});

$('btn-forgot').addEventListener('click', async () => {
  const env = await getVaultEnvelope();
  if (!env?.recovery?.questions) {
    showToast('No recovery questions set');
    return;
  }
  $('reset-q1-label').textContent = env.recovery.questions[0];
  $('reset-q2-label').textContent = env.recovery.questions[1];
  $('reset-a1').value = '';
  $('reset-a2').value = '';
  $('reset-new-pass').value = '';
  $('reset-confirm-pass').value = '';
  showView('reset');
  $('reset-a1').focus();
});

$('btn-reset-back').addEventListener('click', async () => {
  renderAuthScreen(await getVaultEnvelope());
});

$('reset-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const a1 = $('reset-a1').value.trim();
  const a2 = $('reset-a2').value.trim();
  const newPass = $('reset-new-pass').value;
  const confirmPass = $('reset-confirm-pass').value;

  if (newPass !== confirmPass) {
    showToast('New passwords do not match');
    return;
  }

  $('btn-reset-submit').disabled = true;
  try {
    const payload = await resetMasterPasswordWithQuestions(a1, a2, newPass);
    await enterUnlocked(payload);
    showToast('Password reset! Vault unlocked');
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Recovery failed');
  } finally {
    $('btn-reset-submit').disabled = false;
  }
});

$('btn-lock').addEventListener('click', async () => {
  await lockMasterVault();
  logins = [];
  pendingInfo = null;
  renderAuthScreen(await getVaultEnvelope());
});

$('btn-pending-save').addEventListener('click', async () => {
  if (!pendingInfo) return;
  const now = new Date().toISOString();
  if (pendingInfo.existingId) {
    const idx = logins.findIndex((x) => x.id === pendingInfo.existingId);
    if (idx !== -1) {
      logins[idx] = { ...logins[idx], password: pendingInfo.password, link: pendingInfo.link, updatedAt: now };
    }
    showToast('Password updated');
  } else {
    logins.unshift({
      id: crypto.randomUUID(),
      name: getHostname(pendingInfo.link).replace(/^www\./, ''),
      userId: pendingInfo.userId || pendingInfo.origin,
      password: pendingInfo.password,
      link: pendingInfo.link,
      updatedAt: now,
    });
    showToast('Login saved');
  }
  await saveUnlockedLogins(logins);
  await chrome.storage.session.remove(PENDING_KEY);
  pendingInfo = null;
  $('pending-banner').hidden = true;
  render();
});

$('btn-pending-new').addEventListener('click', async () => {
  if (!pendingInfo) return;
  logins.unshift({
    id: crypto.randomUUID(),
    userId: pendingInfo.userId || pendingInfo.origin,
    password: pendingInfo.password,
    link: pendingInfo.link,
    updatedAt: new Date().toISOString(),
  });
  await saveUnlockedLogins(logins);
  await chrome.storage.session.remove(PENDING_KEY);
  pendingInfo = null;
  $('pending-banner').hidden = true;
  render();
  showToast('Added as new login');
});

$('btn-pending-dismiss').addEventListener('click', async () => {
  await chrome.storage.session.remove(PENDING_KEY);
  pendingInfo = null;
  $('pending-banner').hidden = true;
});

let helpReturnView = 'list';

$('btn-add').addEventListener('click', () => openForm(null));
$('btn-cancel').addEventListener('click', () => showView('list'));
$('btn-help').addEventListener('click', () => {
  helpReturnView = 'list';
  showView('help');
});
$('btn-auth-help').addEventListener('click', () => {
  helpReturnView = 'auth';
  showView('help');
});
$('btn-help-back').addEventListener('click', async () => {
  if (helpReturnView === 'auth') {
    renderAuthScreen(await getVaultEnvelope());
  } else {
    showView('list');
  }
});
$('search-input').addEventListener('input', render);

$('btn-toggle-pass').addEventListener('click', () => {
  const input = $('field-pass');
  const next = input.type === 'password' ? 'text' : 'password';
  input.type = next;
  $('btn-toggle-pass').textContent = next === 'password' ? 'Show' : 'Hide';
});

$('btn-gen-pass').addEventListener('click', () => {
  $('field-pass').value = generatePassword(18);
  $('field-pass').type = 'text';
  $('btn-toggle-pass').textContent = 'Hide';
});

$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = $('entry-id').value;
  const userId = $('field-user').value.trim();
  const password = $('field-pass').value;
  const link = $('field-link').value.trim();
  const name = $('field-name').value.trim() || getHostname(link);

  if (!normalizeOrigin(link)) {
    showToast('Enter a valid http:// or https:// link');
    return;
  }

  const now = new Date().toISOString();
  if (id) {
    const idx = logins.findIndex((x) => x.id === id);
    if (idx !== -1) {
      logins[idx] = { ...logins[idx], name, userId, password, link, updatedAt: now };
    }
    showToast('Login updated');
  } else {
    logins.unshift({ id: crypto.randomUUID(), name, userId, password, link, updatedAt: now });
    showToast('Login saved encrypted');
  }

  await saveUnlockedLogins(logins);
  await syncAutofillCache();
  showView('list');
  render();
});

let isPickingFile = false;

function autoLockPopup() {
  if (isPickingFile) return;
  try {
    chrome.storage.session.remove([PASSKIT_SESSION_KEY, PENDING_KEY]);
  } catch {
    // Ignore on popup teardown.
  }
}

window.addEventListener('pagehide', autoLockPopup);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    autoLockPopup();
  }
});

$('btn-export').addEventListener('click', exportCsv);
$('btn-delete-all').addEventListener('click', () => {
  if (logins.length === 0) return;
  $('del-all-desc').textContent = `Enter your Master Password to permanently delete all ${logins.length} saved login(s). This cannot be undone.`;
  $('del-all-pass').value = '';
  $('del-all-pass').type = 'password';
  $('btn-del-toggle').textContent = 'Show';
  showView('delete-all');
  $('del-all-pass').focus();
});

$('btn-del-cancel').addEventListener('click', () => showView('list'));
$('btn-del-toggle').addEventListener('click', () => {
  const input = $('del-all-pass');
  const next = input.type === 'password' ? 'text' : 'password';
  input.type = next;
  $('btn-del-toggle').textContent = next === 'password' ? 'Show' : 'Hide';
});

$('delete-all-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pw = $('del-all-pass').value;
  $('btn-del-confirm').disabled = true;
  try {
    await verifyMasterPassword(pw);
    logins = [];
    await saveUnlockedLogins(logins);
    await syncAutofillCache();
    await chrome.storage.local.remove(QUEUED_SAVES_KEY);
    await chrome.storage.session.remove(PENDING_KEY);
    showView('list');
    render();
    showToast('All logins deleted');
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Incorrect Master Password');
    $('del-all-pass').value = '';
    $('del-all-pass').focus();
  } finally {
    $('btn-del-confirm').disabled = false;
  }
});
$('btn-import').addEventListener('click', () => {
  isPickingFile = true;
  $('file-import').click();
});
$('file-import').addEventListener('change', async (e) => {
  isPickingFile = false;
  const file = e.target.files?.[0];
  if (file) await importCsv(file);
  e.target.value = '';
});
$('file-import').addEventListener('cancel', () => {
  isPickingFile = false;
});

(async () => {
  activeTab = await getActiveTab();
  // Always lock on popup open so leaving the extension auto-locks it every time.
  await lockMasterVault();
  renderAuthScreen(await getVaultEnvelope());
})();
