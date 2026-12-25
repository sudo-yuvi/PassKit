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

function findUserInput(passwordInput) {
  const scope = passwordInput.form || document;
  const candidates = Array.from(
    scope.querySelectorAll(
      'input[type="email"], input[type="text"], input[type="tel"], input:not([type])',
    ),
  ).filter(isVisible);

  // Prefer inputs that appear before the password field.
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

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== 'PASSKIT_AUTOFILL') return;

  // Strict exact-origin guard: never fill credentials into another origin.
  if (window.location.origin.toLowerCase() !== String(msg.expectedOrigin || '').toLowerCase()) {
    sendResponse({ ok: false, error: 'Origin mismatch — autofill blocked.' });
    return;
  }

  const passwordInputs = Array.from(document.querySelectorAll('input[type="password"]')).filter(isVisible);
  let filled = 0;

  if (passwordInputs.length > 0) {
    const pwField = passwordInputs[0];
    const userField = findUserInput(pwField);
    if (userField && msg.userId) {
      setNativeValue(userField, msg.userId);
      filled += 1;
    }
    if (msg.password) {
      setNativeValue(pwField, msg.password);
      filled += 1;
    }
    sendResponse({ ok: filled > 0, filled });
    return;
  }

  // Fallback for two-step login pages where only the username/email input is visible first.
  const userOnly = Array.from(
    document.querySelectorAll('input[type="email"], input[type="text"], input[autocomplete="username"]'),
  ).filter(isVisible);

  if (userOnly.length > 0 && msg.userId) {
    setNativeValue(userOnly[0], msg.userId);
    sendResponse({ ok: true, filled: 1 });
    return;
  }

  sendResponse({ ok: false, error: 'No visible login fields found.' });
});
