const BANNER_HOST_ID = 'passkit-inpage-host';
const DROPDOWN_HOST_ID = 'passkit-inline-dropdown-host';
const FIELD_BADGE_ID = 'passkit-field-badge-host';

let lastCapturedKey = '';
let lastCapturedAt = 0;
let activeInput = null;
let dropdownMatches = [];
let selectedIndex = 0;
let dropdownCleanup = null;
let badgeCleanup = null;
let badgeTarget = null;

function isVisible(el) {
  if (!el || el.disabled || el.readOnly) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function setNativeValue(input, value) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  if (setter) {
    setter.call(input, value);
  } else {
    input.value = value;
  }
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function pulseInput(input) {
  if (!input || !input.style) return;
  const prevTransition = input.style.transition;
  const prevShadow = input.style.boxShadow;
  input.style.transition = 'box-shadow 0.25s ease';
  input.style.boxShadow = '0 0 0 3px rgba(16, 185, 129, 0.55), 0 0 18px rgba(16, 185, 129, 0.32)';
  setTimeout(() => {
    input.style.boxShadow = prevShadow;
    setTimeout(() => {
      input.style.transition = prevTransition;
    }, 260);
  }, 650);
}

function findUserInput(passwordInput) {
  const scope = passwordInput.form || document;
  const candidates = Array.from(
    scope.querySelectorAll(
      'input[type="email"], input[type="text"], input[type="tel"], input:not([type])',
    ),
  ).filter(isVisible);

  const before = candidates.filter(
    (el) => Boolean(el.compareDocumentPosition(passwordInput) & Node.DOCUMENT_POSITION_FOLLOWING),
  );

  const hintRegex = /(user|email|mail|login|phone|mobile|id|account)/i;
  const matchBefore = [...before].reverse().find((el) =>
    hintRegex.test(`${el.name} ${el.id} ${el.placeholder} ${el.autocomplete}`),
  );
  if (matchBefore) return matchBefore;
  if (before.length > 0) return before[before.length - 1];
  return candidates[0] ?? null;
}

function generateStrongPassword(length = 18) {
  const chars = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%^&*()-_=+';
  const buf = new Uint32Array(length);
  crypto.getRandomValues(buf);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += chars[buf[i] % chars.length];
  }
  return out;
}

function fillCredentials(userId, password) {
  const passwordInputs = Array.from(document.querySelectorAll('input[type="password"]')).filter(isVisible);
  let filled = 0;

  if (passwordInputs.length > 0) {
    const pwField = passwordInputs[0];
    const userField = findUserInput(pwField);
    if (userField && userId) {
      setNativeValue(userField, userId);
      pulseInput(userField);
      filled += 1;
    }
    if (password) {
      setNativeValue(pwField, password);
      pulseInput(pwField);
      filled += 1;
    }
    return filled;
  }

  const userOnly = Array.from(
    document.querySelectorAll('input[type="email"], input[type="text"], input[autocomplete="username"]'),
  ).filter(isVisible);

  if (userOnly.length > 0 && userId) {
    setNativeValue(userOnly[0], userId);
    pulseInput(userOnly[0]);
    return 1;
  }
  return 0;
}

function initialsOf(text) {
  const clean = String(text || 'P').trim();
  const parts = clean.split(/[\s._@-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

function avatarGradient(text) {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) % 360;
  }
  return `linear-gradient(135deg, hsl(${hash}, 62%, 44%), hsl(${(hash + 42) % 360}, 65%, 30%))`;
}

function removeBanner() {
  document.getElementById(BANNER_HOST_ID)?.remove();
}

function removeDropdown() {
  document.getElementById(DROPDOWN_HOST_ID)?.remove();
  if (dropdownCleanup) {
    dropdownCleanup();
    dropdownCleanup = null;
  }
  activeInput = null;
  dropdownMatches = [];
  selectedIndex = 0;
}

function positionDropdown(host, targetInput) {
  const rect = targetInput.getBoundingClientRect();
  const width = Math.min(Math.max(rect.width, 280), 360);
  let left = rect.left;
  if (left + width > window.innerWidth - 12) {
    left = Math.max(12, window.innerWidth - width - 12);
  }
  const spaceBelow = window.innerHeight - rect.bottom;
  const openAbove = spaceBelow < 180 && rect.top > 200;

  host.style.position = 'fixed';
  host.style.left = `${Math.round(left)}px`;
  host.style.width = `${Math.round(width)}px`;
  host.style.zIndex = '2147483647';
  if (openAbove) {
    host.style.top = 'auto';
    host.style.bottom = `${Math.round(window.innerHeight - rect.top + 8)}px`;
  } else {
    host.style.bottom = 'auto';
    host.style.top = `${Math.round(rect.bottom + 9)}px`;
  }
  return openAbove;
}

function removeFieldBadge() {
  document.getElementById(FIELD_BADGE_ID)?.remove();
  if (badgeCleanup) {
    badgeCleanup();
    badgeCleanup = null;
  }
  badgeTarget = null;
}

function positionFieldBadge(host, input) {
  const rect = input.getBoundingClientRect();
  const size = Math.min(Math.max(Math.round(rect.height - 14), 22), 28);
  host.style.position = 'fixed';
  host.style.top = `${Math.round(rect.top + (rect.height - size) / 2)}px`;
  host.style.left = `${Math.round(rect.right - size - 10)}px`;
  host.style.width = `${size}px`;
  host.style.height = `${size}px`;
  host.style.zIndex = '2147483646';
}

function showFieldBadge(input, matches, unlocked) {
  if (badgeTarget === input && document.getElementById(FIELD_BADGE_ID)) return;
  removeFieldBadge();
  badgeTarget = input;

  const host = document.createElement('div');
  host.id = FIELD_BADGE_ID;
  positionFieldBadge(host, input);
  const shadow = host.attachShadow({ mode: 'closed' });

  const style = document.createElement('style');
  style.textContent = `
    @keyframes pkBadgeIn {
      from { opacity: 0; transform: scale(0.7); }
      to { opacity: 1; transform: scale(1); }
    }
    @keyframes pkBreath {
      0%, 100% { box-shadow: 0 2px 8px rgba(16, 185, 129, 0.35); }
      50% { box-shadow: 0 2px 14px rgba(16, 185, 129, 0.65); }
    }
    .pk-pill {
      all: unset;
      box-sizing: border-box;
      width: 100%;
      height: 100%;
      border-radius: 7px;
      background: ${unlocked ? 'linear-gradient(135deg, #10b981, #0d7a5f)' : '#3f4448'};
      color: #fff;
      font-family: ui-monospace, Consolas, monospace;
      font-weight: 800;
      font-size: 10px;
      letter-spacing: 0.02em;
      display: grid;
      place-items: center;
      cursor: pointer;
      animation: pkBadgeIn 0.2s cubic-bezier(0.16, 1, 0.3, 1), ${unlocked ? 'pkBreath 2.6s ease-in-out infinite' : 'none'};
      transition: transform 0.14s ease;
    }
    .pk-pill:hover { transform: scale(1.1); }
  `;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'pk-pill';
  btn.title = unlocked ? 'PassKit Autofill' : 'PassKit is locked';
  btn.textContent = 'PK';
  btn.addEventListener('mousedown', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (document.getElementById(DROPDOWN_HOST_ID)) {
      removeDropdown();
    } else {
      showInlineDropdown(input, matches, unlocked);
    }
  });

  shadow.append(style, btn);
  document.documentElement.appendChild(host);

  const onMove = () => {
    if (!badgeTarget || !document.body.contains(badgeTarget)) {
      removeFieldBadge();
      return;
    }
    positionFieldBadge(host, badgeTarget);
  };
  window.addEventListener('scroll', onMove, true);
  window.addEventListener('resize', onMove);
  badgeCleanup = () => {
    window.removeEventListener('scroll', onMove, true);
    window.removeEventListener('resize', onMove);
  };
}

function showInlineDropdown(input, matches, unlocked) {
  removeDropdown();
  activeInput = input;
  dropdownMatches = matches;
  selectedIndex = 0;

  const host = document.createElement('div');
  host.id = DROPDOWN_HOST_ID;
  const openAbove = positionDropdown(host, input);
  const shadow = host.attachShadow({ mode: 'closed' });

  const style = document.createElement('style');
  style.textContent = `
    *, *::before, *::after { box-sizing: border-box; }
    @keyframes pkDropIn {
      from { opacity: 0; transform: translateY(${openAbove ? '8px' : '-8px'}) scale(0.97); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    @keyframes pkRowIn {
      from { opacity: 0; transform: translateX(-6px); }
      to { opacity: 1; transform: translateX(0); }
    }
    @keyframes pkShimmer {
      0% { background-position: 0% 50%; }
      50% { background-position: 100% 50%; }
      100% { background-position: 0% 50%; }
    }
    @keyframes pkPulseDot {
      0%, 100% { transform: scale(1); opacity: 0.9; }
      50% { transform: scale(1.25); opacity: 0.55; }
    }

    .pk-card {
      position: relative;
      width: 100%;
      font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      background: rgba(20, 22, 26, 0.96);
      backdrop-filter: blur(18px);
      -webkit-backdrop-filter: blur(18px);
      color: #f3f6f4;
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 14px;
      box-shadow: 0 22px 54px rgba(0, 0, 0, 0.48), 0 0 0 1px rgba(16, 185, 129, 0.14);
      overflow: hidden;
      animation: pkDropIn 0.2s cubic-bezier(0.16, 1, 0.3, 1) forwards;
    }

    .pk-shimmer {
      height: 2px;
      width: 100%;
      background: linear-gradient(90deg, #0d7a5f, #34d399, #38bdf8, #0d7a5f);
      background-size: 260% 100%;
      animation: pkShimmer 3.8s linear infinite;
    }

    .pk-list {
      padding: 6px;
      display: flex;
      flex-direction: column;
      gap: 3px;
      max-height: 220px;
      overflow-y: auto;
      overflow-x: hidden;
    }

    .pk-row {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      min-width: 0;
      background: transparent;
      border: 1px solid transparent;
      border-radius: 10px;
      padding: 9px 10px;
      color: inherit;
      text-align: left;
      cursor: pointer;
      opacity: 0;
      animation: pkRowIn 0.2s cubic-bezier(0.16, 1, 0.3, 1) forwards;
      transition: background 0.14s ease, border-color 0.14s ease;
    }
    .pk-row:hover, .pk-row.active {
      background: rgba(16, 185, 129, 0.16);
      border-color: rgba(52, 211, 153, 0.38);
    }

    .pk-avatar {
      width: 32px;
      height: 32px;
      border-radius: 9px;
      display: grid;
      place-items: center;
      font-family: ui-monospace, Consolas, monospace;
      font-weight: 800;
      font-size: 11px;
      color: #fff;
      flex-shrink: 0;
      box-shadow: 0 3px 10px rgba(0, 0, 0, 0.3);
    }

    .pk-meta { min-width: 0; flex: 1; overflow: hidden; }
    .pk-user {
      font-size: 13px;
      font-weight: 650;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      line-height: 1.25;
    }
    .pk-dots {
      font-size: 11px;
      color: rgba(243, 246, 244, 0.56);
      letter-spacing: 0.16em;
      font-family: ui-monospace, Consolas, monospace;
    }

    .pk-fill-tag {
      font-size: 11px;
      font-weight: 700;
      color: #34d399;
      background: rgba(16, 185, 129, 0.14);
      border: 1px solid rgba(52, 211, 153, 0.3);
      padding: 3px 8px;
      border-radius: 999px;
      flex-shrink: 0;
      opacity: 0.75;
      transition: opacity 0.14s ease, transform 0.14s ease;
    }
    .pk-row:hover .pk-fill-tag, .pk-row.active .pk-fill-tag {
      opacity: 1;
      transform: translateX(1px);
    }

    .pk-divider {
      height: 1px;
      background: rgba(255, 255, 255, 0.08);
      margin: 2px 6px;
    }

    .pk-action {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      background: transparent;
      border: none;
      border-radius: 9px;
      padding: 8px 10px;
      font-size: 12px;
      color: rgba(243, 246, 244, 0.84);
      cursor: pointer;
      text-align: left;
      transition: background 0.14s ease, color 0.14s ease;
    }
    .pk-action:hover { background: rgba(255, 255, 255, 0.08); color: #fff; }

    .pk-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 6px 12px 7px;
      border-top: 1px solid rgba(255, 255, 255, 0.07);
      font-size: 10.5px;
      color: rgba(243, 246, 244, 0.56);
    }
    .pk-brand { display: flex; align-items: center; gap: 6px; font-weight: 650; color: rgba(243, 246, 244, 0.86); }
    .pk-dot {
      width: 7px; height: 7px; border-radius: 50%;
      background: ${unlocked ? '#34d399' : '#f59e0b'};
      animation: pkPulseDot 2.2s ease-in-out infinite;
    }
    .pk-kbd {
      font-family: ui-monospace, Consolas, monospace;
      font-size: 9.5px;
      opacity: 0.72;
    }
    .pk-locked {
      padding: 12px;
      font-size: 12px;
      color: rgba(243, 246, 244, 0.82);
      display: flex;
      align-items: center;
      gap: 8px;
    }
  `;

  const card = document.createElement('div');
  card.className = 'pk-card';

  const shimmer = document.createElement('div');
  shimmer.className = 'pk-shimmer';
  card.appendChild(shimmer);

  const list = document.createElement('div');
  list.className = 'pk-list';

  const rowEls = [];
  function updateActiveRow() {
    rowEls.forEach((el, idx) => el.classList.toggle('active', idx === selectedIndex));
  }

  if (!unlocked) {
    const lockedMsg = document.createElement('div');
    lockedMsg.className = 'pk-locked';
    lockedMsg.textContent = '🔒 PassKit is locked — click the PassKit icon to unlock.';
    list.appendChild(lockedMsg);
  } else {
    matches.forEach((m, idx) => {
      const row = document.createElement('div');
      row.className = 'pk-row' + (idx === 0 ? ' active' : '');
      row.style.animationDelay = `${idx * 45}ms`;
      row.setAttribute('role', 'option');

      const av = document.createElement('div');
      av.className = 'pk-avatar';
      av.style.background = avatarGradient(m.userId);
      av.textContent = initialsOf(m.userId);

      const meta = document.createElement('div');
      meta.className = 'pk-meta';
      const u = document.createElement('div');
      u.className = 'pk-user';
      u.textContent = m.userId;
      const d = document.createElement('div');
      d.className = 'pk-dots';
      d.textContent = '••••••••••';
      meta.append(u, d);

      const fillTag = document.createElement('span');
      fillTag.className = 'pk-fill-tag';
      fillTag.textContent = 'Fill ↵';

      row.addEventListener('mouseenter', () => {
        selectedIndex = idx;
        updateActiveRow();
      });
      row.addEventListener('mousedown', (ev) => {
        ev.preventDefault();
        fillCredentials(m.userId, m.password);
        removeDropdown();
      });

      row.append(av, meta, fillTag);
      rowEls.push(row);
      list.appendChild(row);
    });

    if (input.type === 'password') {
      const div = document.createElement('div');
      div.className = 'pk-divider';
      list.appendChild(div);

      const genBtn = document.createElement('button');
      genBtn.type = 'button';
      genBtn.className = 'pk-action';
      const gl = document.createElement('span');
      gl.textContent = '⚡ Generate strong password';
      const gr = document.createElement('span');
      gr.className = 'pk-kbd';
      gr.textContent = '18 chars';
      genBtn.append(gl, gr);
      genBtn.addEventListener('mousedown', (ev) => {
        ev.preventDefault();
        const pw = generateStrongPassword(18);
        setNativeValue(input, pw);
        pulseInput(input);
        navigator.clipboard?.writeText(pw).catch(() => {});
        removeDropdown();
      });
      list.appendChild(genBtn);
    }
  }

  card.appendChild(list);

  const foot = document.createElement('div');
  foot.className = 'pk-foot';
  const brand = document.createElement('div');
  brand.className = 'pk-brand';
  const dot = document.createElement('span');
  dot.className = 'pk-dot';
  const btext = document.createElement('span');
  btext.textContent = 'PassKit';
  brand.append(dot, btext);

  const hint = document.createElement('span');
  hint.className = 'pk-kbd';
  hint.textContent = unlocked ? '↑↓  Enter  Esc' : 'Encrypted';
  foot.append(brand, hint);
  card.appendChild(foot);

  shadow.append(style, card);
  document.documentElement.appendChild(host);

  const onReposition = () => {
    if (!activeInput || !document.body.contains(activeInput)) {
      removeDropdown();
      return;
    }
    positionDropdown(host, activeInput);
  };
  const onDocDown = (ev) => {
    if (ev.target === input || ev.target === host) return;
    removeDropdown();
  };
  const onKeyDown = (ev) => {
    if (!dropdownMatches.length && ev.key !== 'Escape') return;
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      selectedIndex = (selectedIndex + 1) % dropdownMatches.length;
      updateActiveRow();
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      selectedIndex = (selectedIndex - 1 + dropdownMatches.length) % dropdownMatches.length;
      updateActiveRow();
    } else if (ev.key === 'Enter' && dropdownMatches[selectedIndex]) {
      ev.preventDefault();
      const chosen = dropdownMatches[selectedIndex];
      fillCredentials(chosen.userId, chosen.password);
      removeDropdown();
    } else if (ev.key === 'Escape') {
      removeDropdown();
    }
  };

  window.addEventListener('scroll', onReposition, true);
  window.addEventListener('resize', onReposition);
  document.addEventListener('mousedown', onDocDown, true);
  document.addEventListener('keydown', onKeyDown, true);

  dropdownCleanup = () => {
    window.removeEventListener('scroll', onReposition, true);
    window.removeEventListener('resize', onReposition);
    document.removeEventListener('mousedown', onDocDown, true);
    document.removeEventListener('keydown', onKeyDown, true);
  };
}

function createShadowBanner() {
  removeBanner();
  const host = document.createElement('div');
  host.id = BANNER_HOST_ID;
  host.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483647;';
  const shadow = host.attachShadow({ mode: 'closed' });

  const style = document.createElement('style');
  style.textContent = `
    @keyframes pkSlide {
      from { opacity: 0; transform: translateX(22px) scale(0.96); }
      to { opacity: 1; transform: translateX(0) scale(1); }
    }
    .pk-box {
      font-family: system-ui, -apple-system, Segoe UI, sans-serif;
      width: 315px;
      background: rgba(24, 26, 30, 0.96);
      backdrop-filter: blur(14px);
      color: #f3f6f4;
      border: 1px solid rgba(52, 211, 153, 0.4);
      border-radius: 14px;
      box-shadow: 0 18px 46px rgba(0, 0, 0, 0.42);
      padding: 13px 14px;
      display: flex;
      flex-direction: column;
      gap: 9px;
      animation: pkSlide 0.25s cubic-bezier(0.16, 1, 0.3, 1) forwards;
    }
    .pk-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .pk-brand { display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 13px; }
    .pk-logo {
      width: 24px; height: 24px; border-radius: 7px;
      background: #0d7a5f; color: #fff;
      display: grid; place-items: center;
      font-family: ui-monospace, Consolas, monospace; font-size: 11px; font-weight: 800;
    }
    .pk-close {
      background: transparent; border: none; color: rgba(243, 246, 244, 0.6);
      font-size: 17px; cursor: pointer; padding: 0 4px; line-height: 1;
    }
    .pk-close:hover { color: #fff; }
    .pk-meta { font-size: 12px; color: rgba(243, 246, 244, 0.72); word-break: break-all; }
    .pk-actions { display: flex; gap: 6px; flex-wrap: wrap; }
    .pk-btn {
      border: 1px solid rgba(255, 255, 255, 0.16);
      background: rgba(255, 255, 255, 0.08); color: #f3f6f4;
      border-radius: 8px; padding: 6px 12px;
      font-size: 12px; font-weight: 600; cursor: pointer;
    }
    .pk-btn.primary { background: #10b981; border-color: #10b981; color: #052017; font-weight: 700; }
    .pk-btn:hover { filter: brightness(1.06); }
  `;
  shadow.appendChild(style);
  document.documentElement.appendChild(host);
  return shadow;
}

function showSavePrompt(info) {
  removeDropdown();
  const shadow = createShadowBanner();
  const box = document.createElement('div');
  box.className = 'pk-box';

  const head = document.createElement('div');
  head.className = 'pk-head';
  const brand = document.createElement('div');
  brand.className = 'pk-brand';
  const logo = document.createElement('span');
  logo.className = 'pk-logo';
  logo.textContent = 'PK';
  const title = document.createElement('span');
  title.textContent =
    info.action === 'prompt_update'
      ? 'Update password in PassKit?'
      : info.action === 'prompt_unlock'
        ? 'Unlock PassKit to save login'
        : 'Save login to PassKit?';
  brand.append(logo, title);

  const close = document.createElement('button');
  close.className = 'pk-close';
  close.textContent = '×';
  close.addEventListener('click', removeBanner);
  head.append(brand, close);

  const meta = document.createElement('div');
  meta.className = 'pk-meta';
  meta.textContent = `${info.userId || '(no user id)'} · ${window.location.hostname}`;

  const actions = document.createElement('div');
  actions.className = 'pk-actions';

  if (info.action === 'prompt_save' || info.action === 'prompt_update') {
    const primary = document.createElement('button');
    primary.className = 'pk-btn primary';
    primary.textContent = info.action === 'prompt_update' ? 'Update Password' : 'Save';
    primary.addEventListener('click', () => {
      chrome.runtime.sendMessage(
        {
          type: 'PASSKIT_SAVE_CAPTURED',
          mode: info.action === 'prompt_update' ? 'update' : 'new',
          existingId: info.existingId || null,
          userId: info.userId,
          password: info.password,
          link: info.link,
        },
        (res) => {
          meta.textContent = res?.ok ? res.message : (res?.error || 'Could not save.');
          actions.replaceChildren();
          setTimeout(removeBanner, 1800);
        },
      );
    });
    actions.appendChild(primary);

    if (info.action === 'prompt_update') {
      const addNew = document.createElement('button');
      addNew.className = 'pk-btn';
      addNew.textContent = 'Add as New';
      addNew.addEventListener('click', () => {
        chrome.runtime.sendMessage(
          {
            type: 'PASSKIT_SAVE_CAPTURED',
            mode: 'new',
            userId: info.userId,
            password: info.password,
            link: info.link,
          },
          (res) => {
            meta.textContent = res?.ok ? res.message : (res?.error || 'Could not save.');
            actions.replaceChildren();
            setTimeout(removeBanner, 1800);
          },
        );
      });
      actions.appendChild(addNew);
    }
  }

  const dismiss = document.createElement('button');
  dismiss.className = 'pk-btn';
  dismiss.textContent = 'Dismiss';
  dismiss.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'PASSKIT_DISMISS_PENDING' }, () => {});
    removeBanner();
  });
  actions.appendChild(dismiss);

  box.append(head, meta, actions);
  shadow.appendChild(box);
}

let typedCredential = { userId: '', password: '', link: '' };

function rememberTyped(scope) {
  const pwInputs = Array.from(scope.querySelectorAll('input[type="password"]')).filter(isVisible);
  if (pwInputs.length === 0) return;
  const pwField = pwInputs[0];
  if (!pwField.value) return;
  const userField = findUserInput(pwField);
  typedCredential = {
    userId: userField ? userField.value.trim() : typedCredential.userId,
    password: pwField.value,
    link: window.location.href,
  };
}

function sendCapture(userId, password, link) {
  if (!password) return;
  const key = `${window.location.origin}||${userId}||${password}`;
  const now = Date.now();
  if (key === lastCapturedKey && now - lastCapturedAt < 3000) return;
  lastCapturedKey = key;
  lastCapturedAt = now;

  chrome.runtime.sendMessage(
    {
      type: 'PASSKIT_CAPTURED_LOGIN',
      userId,
      password,
      link: link || window.location.href,
    },
    (res) => {
      if (!res || res.action === 'none') return;
      showSavePrompt({
        ...res,
        userId: res.userId ?? userId,
        password: res.password ?? password,
        link: res.link ?? link ?? window.location.href,
      });
    },
  );
}

function captureFromScope(scope) {
  rememberTyped(scope);
  if (!typedCredential.password) return;
  sendCapture(typedCredential.userId, typedCredential.password, typedCredential.link);
}

// Track credentials live as the user types (for sites that redirect instantly or clear fields).
document.addEventListener('input', (e) => {
  const el = e.target;
  if (!(el instanceof HTMLInputElement)) return;
  if (el.type === 'password' || el.type === 'email' || el.type === 'text') {
    rememberTyped(el.form || document);
  }
}, true);

document.addEventListener('submit', (e) => {
  const form = e.target;
  if (form && form.querySelectorAll) {
    captureFromScope(form);
  }
}, true);

document.addEventListener('click', (e) => {
  const btn = e.target?.closest?.('button[type="submit"], input[type="submit"], button, [role="button"]');
  if (!btn) return;
  captureFromScope(btn.form || document);
}, true);

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target instanceof HTMLInputElement && e.target.type === 'password') {
    captureFromScope(e.target.form || document);
  }
}, true);

function safeSendMessage(msg, callback) {
  try {
    if (!chrome?.runtime?.id) return;
    chrome.runtime.sendMessage(msg, (res) => {
      if (chrome.runtime.lastError) return;
      if (typeof callback === 'function') callback(res);
    });
  } catch {
    // Ignore when extension was just reloaded on an already-open tab.
  }
}

window.addEventListener('pagehide', () => {
  if (typedCredential.password) {
    safeSendMessage({
      type: 'PASSKIT_CAPTURED_LOGIN',
      userId: typedCredential.userId,
      password: typedCredential.password,
      link: typedCredential.link || window.location.href,
    });
  }
});

// Check if a login was just submitted before a page redirect/reload!
safeSendMessage({ type: 'PASSKIT_CHECK_PENDING' }, (res) => {
  if (res && res.action && res.action !== 'none') {
    showSavePrompt(res);
  }
});

document.addEventListener('focusin', (e) => {
  const el = e.target;
  if (!(el instanceof HTMLInputElement)) return;
  if (el.type !== 'password' && el.type !== 'email' && el.type !== 'text') return;
  if (!isVisible(el)) return;

  const hasPasswordOnPage = document.querySelectorAll('input[type="password"]').length > 0;
  const looksLikeLogin = /(user|email|mail|login|phone|customer|id|account)/i.test(
    `${el.name} ${el.id} ${el.placeholder} ${el.autocomplete}`,
  );
  if (el.type !== 'password' && !hasPasswordOnPage && el.type !== 'email' && !looksLikeLogin) return;

  safeSendMessage({ type: 'PASSKIT_GET_MATCHES' }, (res) => {
    if (!res) return;
    if (res.unlocked && Array.isArray(res.matches) && (res.matches.length > 0 || el.type === 'password')) {
      showFieldBadge(el, res.matches, true);
      showInlineDropdown(el, res.matches, true);
    }
  });
}, true);

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== 'PASSKIT_AUTOFILL') return;

  if (window.location.origin.toLowerCase() !== String(msg.expectedOrigin || '').toLowerCase()) {
    sendResponse({ ok: false, error: 'Origin mismatch — autofill blocked.' });
    return;
  }

  const filled = fillCredentials(msg.userId, msg.password);
  sendResponse({ ok: filled > 0, filled, error: filled === 0 ? 'No visible login fields found.' : undefined });
});
