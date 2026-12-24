import { VaultSession } from '/packages/vault-core/src/index.ts';
import {
  generatePassword,
  generatePassphrase,
  estimatePasswordStrength,
} from '/packages/password-generator/src/index.ts';
import { inspectOriginSafety, parseOriginUrl } from '/packages/domain-matching/src/index.ts';
import { SupabaseSyncClient } from '/packages/sync-client/src/index.ts';
import { PASSKIT_CONFIG } from './config.js';

const ACCOUNTS_KEY = 'passkit.accounts.v1';
const ACTIVE_EMAIL_KEY = 'passkit.active.email.v1';
const LEGACY_STORAGE_KEY = 'passkit.vault.envelope.v1';
const THEME_KEY = 'passkit.bento.theme';
const CLIP_SECONDS = 30;

const syncClient = new SupabaseSyncClient({
  url: PASSKIT_CONFIG.SUPABASE_URL || '',
  anonKey: PASSKIT_CONFIG.SUPABASE_ANON_KEY || '',
});

const session = new VaultSession();
let authMode = 'signin';
let activeEmail = null;
let remoteRevision = null;
let activeNav = 'all';
let activeFolderId = undefined;
let selectedId = null;
let passwordRevealed = false;
let genMode = 'password';
let toastTimer = null;
let clipLeft = 0;

const $ = (id) => document.getElementById(id);

function normalizeEmail(email) {
  return email.trim().toLowerCase();
}

function loadAccounts() {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveAccounts(map) {
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(map));
}

function loadEnvelopeFor(email) {
  const accounts = loadAccounts();
  const key = normalizeEmail(email || '');
  if (key && accounts[key]) return accounts[key];
  return null;
}

async function saveEnvelope(env) {
  if (!activeEmail) return;
  const accounts = loadAccounts();
  accounts[activeEmail] = env;
  saveAccounts(accounts);
  localStorage.setItem(ACTIVE_EMAIL_KEY, activeEmail);

  if (syncClient.isConfigured && syncClient.session) {
    try {
      const res = await syncClient.pushVault(env, remoteRevision);
      if (res.ok) {
        remoteRevision = res.revision;
        $('account-pill').textContent = `${activeEmail} · synced`;
      } else {
        showToast('Sync conflict — kept local copy', false);
        $('account-pill').textContent = `${activeEmail} · conflict`;
      }
    } catch {
      $('account-pill').textContent = `${activeEmail} · offline`;
    }
  }
}

function setAuthMode(mode) {
  authMode = mode;
  $('tab-signin').classList.toggle('active', mode === 'signin');
  $('tab-signup').classList.toggle('active', mode === 'signup');

  if (mode === 'signup') {
    $('auth-title').textContent = 'Create your account';
    $('auth-subtitle').textContent = 'Register your email and choose a strong master password to encrypt your vault locally.';
    $('auth-confirm-wrap').hidden = false;
    $('auth-strength').hidden = false;
    $('auth-submit').textContent = 'Create Account';
    $('auth-password').setAttribute('autocomplete', 'new-password');
    $('btn-reset-vault').hidden = true;
  } else {
    const accounts = loadAccounts();
    const hasCurrent = Boolean(accounts[normalizeEmail($('auth-email').value || '')]);
    $('auth-title').textContent = 'Sign in with your email';
    $('auth-subtitle').textContent = 'Enter your account email and master password to unlock your local encrypted vault.';
    $('auth-confirm-wrap').hidden = true;
    $('auth-strength').hidden = true;
    $('auth-submit').textContent = 'Sign In';
    $('auth-password').setAttribute('autocomplete', 'current-password');
    $('btn-reset-vault').hidden = !hasCurrent;
  }
  updateAuthStrength();
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem(THEME_KEY, theme);
}

function showToast(msg, countdown = false) {
  clearInterval(toastTimer);
  $('toast').hidden = false;
  $('toast-msg').textContent = msg;
  $('toast-track').hidden = !countdown;

  if (!countdown) {
    $('toast-timer').textContent = '';
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2200);
    return;
  }

  clipLeft = CLIP_SECONDS;
  $('toast-timer').textContent = `${clipLeft}s`;
  $('toast-fill').style.width = '100%';
  toastTimer = setInterval(async () => {
    clipLeft -= 1;
    $('toast-timer').textContent = `${Math.max(clipLeft, 0)}s`;
    $('toast-fill').style.width = `${(Math.max(clipLeft, 0) / CLIP_SECONDS) * 100}%`;
    if (clipLeft <= 0) {
      clearInterval(toastTimer);
      $('toast').hidden = true;
      try { await navigator.clipboard.writeText(''); } catch { /* ignore */ }
    }
  }, 1000);
}

async function copyVal(val, label, sensitive = false) {
  if (!val) return;
  try {
    await navigator.clipboard.writeText(val);
    showToast(`${label} copied`, sensitive);
  } catch {
    showToast('Clipboard denied');
  }
}

function updateAuthStrength() {
  const pw = $('auth-password').value;
  const est = estimatePasswordStrength(pw);
  const pct = [0, 25, 50, 75, 100][est.score] ?? 0;
  const colors = ['#c9403e', '#c9403e', '#b76e14', '#0d7a5f', '#0d7a5f'];
  $('auth-strength-fill').style.width = `${pw ? pct : 0}%`;
  $('auth-strength-fill').style.background = colors[est.score] ?? '#c9403e';
  $('auth-entropy').textContent = `${est.entropyBits} bits`;
  $('auth-strength-label').textContent = pw ? (est.warnings[0] ?? est.level.replace('_', ' ')) : 'Enter 12+ characters';
}

function renderAuth() {
  const accounts = loadAccounts();
  const emails = Object.keys(accounts);
  const remembered = localStorage.getItem(ACTIVE_EMAIL_KEY) || emails[0] || '';
  $('auth-view').hidden = false;
  $('vault-view').hidden = true;
  closeDrawer();
  $('auth-email').value = remembered;
  $('auth-password').value = '';
  $('auth-password-confirm').value = '';
  setAuthMode(emails.length > 0 ? 'signin' : 'signup');
}

function enterVault(email, synced = false) {
  activeEmail = normalizeEmail(email);
  localStorage.setItem(ACTIVE_EMAIL_KEY, activeEmail);
  $('account-pill').textContent = synced ? `${activeEmail} · synced` : activeEmail;
  $('auth-view').hidden = true;
  $('vault-view').hidden = false;
  renderAll();
}

function openDrawer() {
  $('drawer-backdrop').hidden = false;
  $('drawer').hidden = false;
}

function closeDrawer() {
  $('drawer-backdrop').hidden = true;
  $('drawer').hidden = true;
  $('drawer-read').hidden = true;
  $('drawer-form').hidden = true;
}

function allLogins() {
  return session.listEntries().filter((e) => e.type === 'login');
}

function renderAll() {
  updateCounts();
  renderFolders();
  switchNav(activeNav);
  renderMonitor();
}

function updateCounts() {
  const logins = allLogins();
  const live = logins.filter((e) => !e.trashed);
  $('cnt-all').textContent = String(live.length);
  $('cnt-pinned').textContent = String(live.filter((e) => e.favourite).length);
  $('cnt-trash').textContent = String(logins.filter((e) => e.trashed).length);
  $('cnt-monitor').hidden = session.getHealthReport().issues.length === 0;
}

function switchNav(nav) {
  activeNav = nav;
  document.querySelectorAll('[data-nav]').forEach((b) => b.classList.toggle('active', b.dataset.nav === nav));
  const isTool = nav === 'generator' || nav === 'monitor';
  $('view-items').hidden = isTool;
  $('view-generator').hidden = nav !== 'generator';
  $('view-monitor').hidden = nav !== 'monitor';
  if (nav === 'generator' && !$('gen-output').dataset.raw) regenerate();
  if (nav === 'monitor') renderMonitor();
  if (!isTool) renderGrid();
}

function renderFolders() {
  const strip = $('folder-chips');
  strip.replaceChildren();
  const folders = session.listFolders();

  const allChip = document.createElement('button');
  allChip.type = 'button';
  allChip.className = 'f-chip' + (activeFolderId === undefined ? ' active' : '');
  allChip.textContent = 'All folders';
  allChip.addEventListener('click', () => { activeFolderId = undefined; renderFolders(); renderGrid(); });
  strip.appendChild(allChip);

  for (const f of folders) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'f-chip' + (activeFolderId === f.id ? ' active' : '');
    chip.textContent = f.name;
    chip.addEventListener('click', () => {
      activeFolderId = activeFolderId === f.id ? undefined : f.id;
      renderFolders();
      renderGrid();
    });
    strip.appendChild(chip);
  }

  const sel = $('f-folder');
  sel.replaceChildren();
  const base = document.createElement('option');
  base.value = '';
  base.textContent = 'Personal';
  sel.appendChild(base);
  for (const f of folders) {
    const opt = document.createElement('option');
    opt.value = f.id;
    opt.textContent = f.name;
    sel.appendChild(opt);
  }
}

function filteredLogins() {
  let items = session.searchEntries($('search-input').value, activeFolderId)
    .filter((e) => e.type === 'login');

  if (activeNav === 'trash') {
    items = items.filter((e) => e.trashed);
  } else {
    items = items.filter((e) => !e.trashed);
    if (activeNav === 'pinned') items = items.filter((e) => e.favourite);
  }

  if ($('sort-select').value === 'alpha') items.sort((a, b) => a.title.localeCompare(b.title));
  else items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return items;
}

function renderGrid() {
  const grid = $('bento-grid');
  grid.replaceChildren();
  const items = filteredLogins();
  $('items-empty').hidden = items.length > 0;

  for (const entry of items) {
    const card = document.createElement('article');
    card.className = 'b-card' + (entry.trashed ? ' trashed' : '');
    card.addEventListener('click', () => {
      selectedId = entry.id;
      passwordRevealed = false;
      showReadDrawer(entry);
    });

    const top = document.createElement('div');
    top.className = 'b-top';
    const ic = document.createElement('div');
    ic.className = 'b-icon';
    ic.textContent = (entry.title || 'L').trim().slice(0, 2).toUpperCase();

    const est = estimatePasswordStrength(entry.password);
    const tag = document.createElement('span');
    tag.className = entry.trashed
      ? 'b-tag bad'
      : `b-tag ${est.score >= 3 ? 'ok' : est.score <= 1 ? 'bad' : ''}`;
    tag.textContent = entry.trashed ? 'Trash' : entry.password ? est.level.replace('_', ' ') : 'No password';
    top.append(ic, tag);

    const mid = document.createElement('div');
    const title = document.createElement('h3');
    title.className = 'b-title';
    title.textContent = `${entry.title}${entry.favourite ? ' ★' : ''}`;
    const sub = document.createElement('div');
    sub.className = 'b-sub mono';
    sub.textContent = entry.username || entry.urls[0]?.url || 'Login';
    mid.append(title, sub);

    const foot = document.createElement('div');
    foot.className = 'b-foot';
    const rawUrl = entry.urls[0]?.url ?? '';
    const parsed = rawUrl ? parseOriginUrl(rawUrl) : null;
    const host = document.createElement('span');
    host.className = 'tiny muted mono';
    host.textContent = parsed ? parsed.hostname : 'No website';
    foot.appendChild(host);

    if (entry.password && !entry.trashed) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'b-copy';
      b.textContent = 'Copy pass';
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        copyVal(entry.password, `${entry.title} password`, true);
      });
      foot.appendChild(b);
    }

    card.append(top, mid, foot);
    grid.appendChild(card);
  }
}

function makeDetailRow(label, value, opts = {}) {
  const row = document.createElement('div');
  row.className = 'detail-row' + (opts.copy ? ' clickable' : '');
  const left = document.createElement('div');
  const lbl = document.createElement('span');
  lbl.className = 'detail-lbl';
  lbl.textContent = label;
  const val = document.createElement(opts.multiline ? 'p' : 'div');
  val.className = (opts.multiline ? 'detail-note' : 'detail-val') + (opts.mono ? ' mono' : '');
  val.textContent = !value ? '—' : opts.masked ? '•'.repeat(Math.min(Math.max(value.length, 8), 18)) : value;
  left.append(lbl, val);
  row.appendChild(left);

  if (opts.onToggle && value) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'b-copy';
    btn.textContent = opts.masked ? 'Show' : 'Hide';
    btn.addEventListener('click', (e) => { e.stopPropagation(); opts.onToggle(); });
    row.appendChild(btn);
  }
  if (opts.copy && value) {
    row.title = 'Click to copy';
    row.addEventListener('click', () => copyVal(value, label, Boolean(opts.sensitive)));
  }
  return row;
}

function showReadDrawer(entry) {
  openDrawer();
  $('drawer-form').hidden = true;
  $('drawer-read').hidden = false;

  $('det-badge').textContent = '🔑 Login';
  $('det-title').textContent = entry.title;
  const folder = session.listFolders().find((f) => f.id === entry.folderId);
  $('det-folder').textContent = folder ? folder.name : 'Personal';

  const pin = $('det-pin');
  pin.textContent = entry.favourite ? '★' : '☆';
  pin.classList.toggle('pinned', entry.favourite);

  $('det-edit').hidden = Boolean(entry.trashed);
  $('det-restore').hidden = !entry.trashed;
  $('det-trash').textContent = entry.trashed ? 'Delete Permanently' : 'Move to Trash';

  const fields = $('det-fields');
  fields.replaceChildren();
  fields.appendChild(makeDetailRow('Username / Email', entry.username, { copy: true, mono: true }));
  fields.appendChild(makeDetailRow('Password', entry.password, {
    copy: true,
    mono: true,
    sensitive: true,
    masked: !passwordRevealed,
    onToggle: () => {
      passwordRevealed = !passwordRevealed;
      const fresh = session.getEntry(selectedId);
      if (fresh && fresh.type === 'login') showReadDrawer(fresh);
    },
  }));

  const rawUrl = entry.urls[0]?.url ?? '';
  if (rawUrl) {
    const parsed = parseOriginUrl(rawUrl);
    const warnings = inspectOriginSafety(rawUrl);
    fields.appendChild(makeDetailRow(
      warnings.length ? 'Website (Warning)' : 'Website',
      parsed ? `${parsed.protocol}//${parsed.hostname}` : rawUrl,
      { copy: true, mono: true },
    ));
  }
  if (entry.notes) fields.appendChild(makeDetailRow('Notes', entry.notes, { multiline: true }));
  $('det-updated').textContent = `Updated ${new Date(entry.updatedAt).toLocaleDateString()}`;
}

function openFormDrawer(entry = null, prefillPassword = '') {
  openDrawer();
  $('drawer-read').hidden = true;
  $('drawer-form').hidden = false;

  $('f-id').value = entry?.id ?? '';
  $('form-title').textContent = entry ? 'Edit Login' : 'New Login';
  $('f-title').value = entry?.title ?? '';
  $('f-username').value = entry?.username ?? '';
  $('f-password').value = entry?.password ?? prefillPassword;
  $('f-url').value = entry?.urls[0]?.url ?? '';
  $('f-folder').value = entry?.folderId ?? activeFolderId ?? '';
  $('f-notes').value = entry?.notes ?? '';
  $('f-fav').checked = Boolean(entry?.favourite);
  $('f-title').focus();
}

function regenerate() {
  $('g-pass-opts').hidden = genMode !== 'password';
  $('g-phrase-opts').hidden = genMode !== 'passphrase';
  document.querySelectorAll('.seg-opt[data-gmode]').forEach((b) => b.classList.toggle('active', b.dataset.gmode === genMode));

  let value = '';
  if (genMode === 'password') {
    const length = Number($('g-len').value);
    $('g-len-val').textContent = String(length);
    if (!$('g-lower').checked && !$('g-upper').checked && !$('g-digits').checked && !$('g-symbols').checked) $('g-lower').checked = true;
    value = generatePassword({ length, lowercase: $('g-lower').checked, uppercase: $('g-upper').checked, digits: $('g-digits').checked, symbols: $('g-symbols').checked });
  } else {
    const words = Number($('g-words').value);
    $('g-words-val').textContent = String(words);
    value = generatePassphrase({ words, capitalize: $('g-cap').checked, includeNumber: $('g-num').checked });
  }
  $('gen-output').dataset.raw = value;
  $('gen-output').textContent = value;
  const est = estimatePasswordStrength(value);
  const pct = [0, 25, 50, 75, 100][est.score] ?? 0;
  const colors = ['#c9403e', '#c9403e', '#b76e14', '#0d7a5f', '#0d7a5f'];
  $('gen-bar').style.width = `${pct}%`;
  $('gen-bar').style.background = colors[est.score] ?? '#c9403e';
  $('gen-strength').textContent = `${est.level.replace('_', ' ')} · ~${est.entropyBits} bits`;
}

function renderMonitor() {
  const r = session.getHealthReport();
  const score = r.totalLogins === 0 ? 100 : Math.max(0, 100 - (r.weakCount * 15 + r.reusedCount * 10 + r.duplicateCount * 8));
  $('m-score').textContent = String(score);
  $('m-weak').textContent = String(r.weakCount);
  $('m-reused').textContent = String(r.reusedCount);
  $('m-dups').textContent = String(r.duplicateCount);

  const list = $('m-issues');
  list.replaceChildren();
  $('m-clean').hidden = r.issues.length > 0;
  for (const issue of r.issues) {
    const row = document.createElement('div');
    row.className = 'detail-row clickable';
    row.addEventListener('click', () => {
      const target = session.getEntry(issue.entryId);
      if (target && target.type === 'login') { selectedId = target.id; showReadDrawer(target); }
    });
    const left = document.createElement('div');
    const t = document.createElement('strong');
    t.textContent = `${issue.title} (${issue.kind})`;
    const d = document.createElement('div');
    d.className = 'tiny muted';
    d.textContent = issue.detail;
    left.append(t, d);
    row.appendChild(left);
    list.appendChild(row);
  }
}

function renderCmd() {
  const q = $('cmd-input').value.trim().toLowerCase();
  const list = $('cmd-list');
  list.replaceChildren();
  const matches = session.searchEntries(q).filter((e) => e.type === 'login' && !e.trashed).slice(0, 6);
  for (const entry of matches) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cmd-item';
    b.textContent = `🔑  ${entry.title}`;
    b.addEventListener('click', () => { $('cmd-dialog').close(); selectedId = entry.id; showReadDrawer(entry); });
    list.appendChild(b);
  }
  const acts = [
    { label: 'New Login', run: () => openFormDrawer() },
    { label: 'Password Generator', run: () => switchNav('generator') },
    { label: 'Security Health', run: () => switchNav('monitor') },
    { label: 'Toggle Light / Dark', run: () => applyTheme(document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light') },
    { label: 'Lock Vault', run: lockVault },
  ];
  for (const a of acts) {
    if (q && !a.label.toLowerCase().includes(q)) continue;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cmd-item';
    b.textContent = a.label;
    b.addEventListener('click', () => { $('cmd-dialog').close(); a.run(); });
    list.appendChild(b);
  }
}

function lockVault() {
  void syncClient.signOut();
  session.lock();
  remoteRevision = null;
  selectedId = null;
  activeFolderId = undefined;
  passwordRevealed = false;
  renderAuth();
}

// ---------- Wire Events ----------
applyTheme(localStorage.getItem(THEME_KEY) || 'light');
$('btn-theme').addEventListener('click', () => {
  applyTheme(document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light');
});

$('btn-auth-reveal').addEventListener('click', () => {
  const input = $('auth-password');
  input.type = input.type === 'password' ? 'text' : 'password';
  $('btn-auth-reveal').textContent = input.type === 'password' ? 'Show' : 'Hide';
});
$('auth-password').addEventListener('input', updateAuthStrength);

document.querySelectorAll('[data-auth-mode]').forEach((b) => {
  b.addEventListener('click', () => setAuthMode(b.dataset.authMode));
});

$('auth-email').addEventListener('input', () => {
  if (authMode === 'signin') {
    const exists = Boolean(loadEnvelopeFor($('auth-email').value));
    $('btn-reset-vault').hidden = !exists;
  }
});

$('auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = normalizeEmail($('auth-email').value);
  const pw = $('auth-password').value;
  if (!email || !email.includes('@')) {
    showToast('Enter a valid email address');
    return;
  }

  $('auth-submit').disabled = true;
  try {
    if (syncClient.isConfigured) {
      if (authMode === 'signup') {
        const authSession = await syncClient.signUp(email, pw);
        if (!authSession) {
          showToast('Check your email to confirm your account, then sign in.');
          setAuthMode('signin');
          return;
        }
        activeEmail = email;
        remoteRevision = null;
        const env = await session.create(pw);
        await saveEnvelope(env);
        enterVault(email, true);
        showToast(`Cloud vault created for ${email}`);
      } else {
        await syncClient.signIn(email, pw);
        const remote = await syncClient.pullVault();
        if (remote) {
          await session.unlock(remote.envelope, pw);
          remoteRevision = remote.revision;
          const accounts = loadAccounts();
          accounts[email] = remote.envelope;
          saveAccounts(accounts);
          enterVault(email, true);
          showToast(`Synced & signed in as ${email}`);
        } else {
          // Existing auth user with no remote vault yet — create or migrate local copy
          const localEnv = loadEnvelopeFor(email);
          activeEmail = email;
          remoteRevision = null;
          if (localEnv) {
            await session.unlock(localEnv, pw);
            await saveEnvelope(localEnv);
          } else {
            const env = await session.create(pw);
            await saveEnvelope(env);
          }
          enterVault(email, true);
          showToast(`Cloud vault initialized for ${email}`);
        }
      }
      return;
    }

    // Local-only fallback when Supabase env vars are not set
    if (authMode === 'signup') {
      if (loadEnvelopeFor(email)) {
        showToast('Account already exists — switch to Sign in');
        setAuthMode('signin');
        return;
      }
      if (pw !== $('auth-password-confirm').value) {
        showToast('Passwords do not match');
        return;
      }
      activeEmail = email;
      const env = await session.create(pw);
      await saveEnvelope(env);
      enterVault(email, false);
      showToast(`Signed up as ${email}`);
    } else {
      const existing = loadEnvelopeFor(email);
      if (!existing) {
        showToast('No local account for this email — create one first');
        return;
      }
      await session.unlock(existing, pw);
      enterVault(email, false);
      showToast(`Signed in as ${email}`);
    }
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Unable to sign in');
  } finally {
    $('auth-submit').disabled = false;
  }
});

$('input-import-auth').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const email = normalizeEmail($('auth-email').value || prompt('Email to attach this backup to:') || '');
  if (!email || !email.includes('@')) {
    showToast('Valid email required to import');
    e.target.value = '';
    return;
  }
  try {
    const env = JSON.parse(await file.text());
    const accounts = loadAccounts();
    accounts[email] = env;
    saveAccounts(accounts);
    localStorage.setItem(ACTIVE_EMAIL_KEY, email);
    $('auth-email').value = email;
    setAuthMode('signin');
    showToast(`Backup imported for ${email}`);
  } catch {
    showToast('Invalid JSON file');
  }
  e.target.value = '';
});

$('btn-reset-vault').addEventListener('click', () => {
  const email = normalizeEmail($('auth-email').value);
  if (!email || !loadEnvelopeFor(email)) return;
  if (!confirm(`Delete the local encrypted account for ${email}?`)) return;
  const accounts = loadAccounts();
  delete accounts[email];
  saveAccounts(accounts);
  if (localStorage.getItem(ACTIVE_EMAIL_KEY) === email) {
    localStorage.removeItem(ACTIVE_EMAIL_KEY);
  }
  localStorage.removeItem(LEGACY_STORAGE_KEY);
  lockVault();
  showToast('Local account removed');
});

document.querySelectorAll('[data-nav]').forEach((b) => b.addEventListener('click', () => switchNav(b.dataset.nav)));
$('btn-new-login').addEventListener('click', () => openFormDrawer());
$('btn-empty-create').addEventListener('click', () => openFormDrawer());

$('btn-add-folder').addEventListener('click', async () => {
  const name = prompt('Folder name:');
  if (!name?.trim()) return;
  session.addFolder(name);
  saveEnvelope(await session.save());
  renderFolders();
});

$('btn-export').addEventListener('click', () => {
  const env = session.envelope ?? (activeEmail ? loadEnvelopeFor(activeEmail) : null);
  if (!env) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(env, null, 2)], { type: 'application/json' }));
  a.download = `passkit-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast('Backup exported');
});

$('btn-lock').addEventListener('click', lockVault);
$('search-input').addEventListener('input', renderGrid);
$('sort-select').addEventListener('change', renderGrid);

$('drawer-backdrop').addEventListener('click', closeDrawer);
$('drawer-close').addEventListener('click', closeDrawer);
$('form-close').addEventListener('click', closeDrawer);
$('form-cancel').addEventListener('click', closeDrawer);

$('det-pin').addEventListener('click', async () => {
  const entry = selectedId ? session.getEntry(selectedId) : null;
  if (!entry || entry.type !== 'login') return;
  const updated = session.updateEntry(entry.id, { favourite: !entry.favourite });
  saveEnvelope(await session.save());
  renderAll();
  showReadDrawer(updated);
});

$('det-edit').addEventListener('click', () => {
  const entry = selectedId ? session.getEntry(selectedId) : null;
  if (entry && entry.type === 'login') openFormDrawer(entry);
});

$('det-restore').addEventListener('click', async () => {
  if (!selectedId) return;
  session.updateEntry(selectedId, { trashed: false });
  saveEnvelope(await session.save());
  closeDrawer();
  renderAll();
  showToast('Restored from Trash');
});

$('det-trash').addEventListener('click', async () => {
  const entry = selectedId ? session.getEntry(selectedId) : null;
  if (!entry) return;
  if (entry.trashed) {
    if (!confirm('Delete permanently?')) return;
    session.deleteEntry(entry.id);
    showToast('Deleted permanently');
  } else {
    session.updateEntry(entry.id, { trashed: true });
    showToast('Moved to Trash');
  }
  selectedId = null;
  saveEnvelope(await session.save());
  closeDrawer();
  renderAll();
});

$('f-gen-pass').addEventListener('click', () => { $('f-password').value = generatePassword({ length: 20 }); });

$('drawer-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = $('f-id').value;
  const urlVal = $('f-url').value.trim();
  const payload = {
    title: $('f-title').value,
    username: $('f-username').value,
    password: $('f-password').value,
    urls: urlVal ? [{ url: urlVal }] : [],
    folderId: $('f-folder').value || null,
    notes: $('f-notes').value,
    favourite: $('f-fav').checked,
  };
  const saved = id ? session.updateEntry(id, payload) : session.addLogin(payload);
  selectedId = saved.id;
  saveEnvelope(await session.save());
  renderAll();
  showReadDrawer(saved);
  showToast(id ? 'Login updated' : 'Login saved');
});

document.querySelectorAll('.seg-opt[data-gmode]').forEach((b) => b.addEventListener('click', () => { genMode = b.dataset.gmode; regenerate(); }));
['g-len', 'g-upper', 'g-lower', 'g-digits', 'g-symbols', 'g-words', 'g-cap', 'g-num'].forEach((id) => $(id).addEventListener('input', regenerate));
$('btn-gen-roll').addEventListener('click', regenerate);
$('btn-gen-copy').addEventListener('click', () => copyVal($('gen-output').dataset.raw || '', 'Password', true));
$('btn-gen-save').addEventListener('click', () => {
  const raw = $('gen-output').dataset.raw || generatePassword({ length: 20 });
  switchNav('all');
  openFormDrawer(null, raw);
});

$('btn-origin-check').addEventListener('click', () => {
  const url = $('origin-input').value.trim();
  const warnings = inspectOriginSafety(url);
  const matches = session.findMatchingLogins(url);
  const msg = matches.length ? `Matches (${matches.length}): ${matches.map((m) => m.title).join(', ')}` : 'No exact-origin matches.';
  $('origin-result').textContent = warnings.length ? `${msg} — Warnings: ${warnings.join(' ')}` : msg;
});

$('cmd-input').addEventListener('input', renderCmd);
document.addEventListener('keydown', (e) => {
  if (!session.isUnlocked) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    $('cmd-input').value = '';
    renderCmd();
    $('cmd-dialog').showModal();
    $('cmd-input').focus();
  } else if (e.key === 'Escape') {
    closeDrawer();
  }
});

renderAuth();
