const STORAGE_KEY = 'passkit_logins_v1';

let logins = [];
let activeTab = null;
let toastTimer = null;

const $ = (id) => document.getElementById(id);

function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
}

function getOrigin(rawUrl) {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.origin.toLowerCase();
  } catch {
    return null;
  }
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

async function loadLogins() {
  const data = await chrome.storage.local.get(STORAGE_KEY);
  logins = Array.isArray(data[STORAGE_KEY]) ? data[STORAGE_KEY] : [];
}

async function saveLogins() {
  await chrome.storage.local.set({ [STORAGE_KEY]: logins });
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
  $('view-list').hidden = name !== 'list';
  $('view-form').hidden = name !== 'form';
}

function openForm(entry = null) {
  showView('form');
  $('form-title').textContent = entry ? 'Edit Login' : 'Add Login';
  $('entry-id').value = entry?.id ?? '';
  $('field-user').value = entry?.userId ?? '';
  $('field-pass').value = entry?.password ?? '';
  $('field-pass').type = 'password';
  $('btn-toggle-pass').textContent = 'Show';

  if (entry) {
    $('field-link').value = entry.link;
  } else {
    const tabUrl = activeTab?.url ?? '';
    $('field-link').value = getOrigin(tabUrl) ? tabUrl : 'https://';
  }
  $('field-user').focus();
}

async function autofillEntry(entry) {
  if (!activeTab?.id || !activeTab.url) {
    showToast('No active webpage found');
    return;
  }
  const tabOrigin = getOrigin(activeTab.url);
  const entryOrigin = getOrigin(entry.link);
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
  user.textContent = entry.userId;

  const link = document.createElement('div');
  link.className = 'link';
  link.textContent = getHostname(entry.link);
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
    await saveLogins();
    render();
    showToast('Deleted');
  });

  actions.append(bCopy, bEdit, bDel);
  card.append(meta, actions);
  return card;
}

function render() {
  const q = $('search-input').value.trim().toLowerCase();
  const tabOrigin = activeTab?.url ? getOrigin(activeTab.url) : null;

  const filtered = logins.filter((item) => {
    if (!q) return true;
    return (
      item.userId.toLowerCase().includes(q) ||
      item.link.toLowerCase().includes(q)
    );
  });

  const matches = tabOrigin
    ? filtered.filter((item) => getOrigin(item.link) === tabOrigin)
    : [];

  const siteList = $('site-list');
  siteList.replaceChildren();
  $('site-section').hidden = matches.length === 0;
  for (const item of matches) {
    siteList.appendChild(createCard(item, true));
  }

  const allList = $('all-list');
  allList.replaceChildren();
  $('total-count').textContent = String(logins.length);
  $('empty-msg').hidden = filtered.length > 0;
  for (const item of filtered) {
    const isMatch = Boolean(tabOrigin && getOrigin(item.link) === tabOrigin);
    allList.appendChild(createCard(item, isMatch));
  }
}

function exportJson() {
  const payload = {
    app: 'PassKit',
    version: 1,
    exportedAt: new Date().toISOString(),
    logins: logins.map(({ userId, password, link }) => ({ userId, password, link })),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `passkit-logins-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast(`Exported ${logins.length} login(s)`);
}

async function importJson(file) {
  try {
    const parsed = JSON.parse(await file.text());
    const rawItems = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.logins) ? parsed.logins : null);
    if (!rawItems) {
      showToast('Invalid JSON format');
      return;
    }

    const existingKeys = new Set(logins.map((x) => `${x.userId}||${x.password}||${getOrigin(x.link) ?? x.link}`));
    let added = 0;

    for (const item of rawItems) {
      if (!item || typeof item !== 'object') continue;
      const userId = String(item.userId ?? item.username ?? item.email ?? '').trim();
      const password = String(item.password ?? '');
      const link = String(item.link ?? item.url ?? '').trim();
      if (!userId || !password || !getOrigin(link)) continue;

      const key = `${userId}||${password}||${getOrigin(link) ?? link}`;
      if (existingKeys.has(key)) continue;

      existingKeys.add(key);
      logins.push({
        id: crypto.randomUUID(),
        userId,
        password,
        link,
        updatedAt: new Date().toISOString(),
      });
      added += 1;
    }

    await saveLogins();
    render();
    showToast(`Imported ${added} new login(s)`);
  } catch {
    showToast('Could not read JSON file');
  }
}

// Wire events
$('btn-add').addEventListener('click', () => openForm(null));
$('btn-cancel').addEventListener('click', () => showView('list'));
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

  if (!getOrigin(link)) {
    showToast('Enter a valid http:// or https:// link');
    return;
  }

  const now = new Date().toISOString();
  if (id) {
    const idx = logins.findIndex((x) => x.id === id);
    if (idx !== -1) {
      logins[idx] = { ...logins[idx], userId, password, link, updatedAt: now };
    }
    showToast('Login updated');
  } else {
    logins.unshift({ id: crypto.randomUUID(), userId, password, link, updatedAt: now });
    showToast('Login saved locally');
  }

  await saveLogins();
  showView('list');
  render();
});

$('btn-export').addEventListener('click', exportJson);
$('btn-import').addEventListener('click', () => $('file-import').click());
$('file-import').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (file) await importJson(file);
  e.target.value = '';
});

(async () => {
  activeTab = await getActiveTab();
  await loadLogins();
  render();
})();
