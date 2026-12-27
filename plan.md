# PassKit — Current Working Plan & Documentation

> **Product:** PassKit (`v1.1.0`)\
> **Type:** Local-Only Browser Extension (Manifest V3 — Chrome, Edge, Brave)\
> **Tagline:** Simple, local password storage & exact-origin autofill.

------------------------------------------------------------------------

## 1. Current Overview

PassKit is a lightweight, **100% local Manifest V3 browser extension** with no backend server, no cloud account, no external dependencies, and zero build step. It can be loaded directly via `chrome://extensions` → **Load unpacked**.

### Design & Visual Identity

-   **Logo:** Geometric **Shield + Keyhole** emblem (no letters) in `icons/icon16.png`, `icon48.png`, `icon128.png` and inline SVG.
-   **Palette:** Classic non-neon **Oxford Navy** (`#1e3a5f`), **Satin Brass** (`#c5a059`), and **Warm Parchment** (`#f8f6f1`).
-   **In-Page UI:** Closed Shadow DOM so host website styles never break PassKit popups or dropdowns.

------------------------------------------------------------------------

## 2. Project Structure

```text
PassKit/
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
├── manifest.json      # MV3 manifest (storage, activeTab, strict CSP)
├── vault-crypto.js    # PBKDF2-SHA256 + AES-256-GCM DEK & recovery wrapping
├── background.js      # Service worker: origin matching, capture, save/update
├── content.js         # In-field Shield badge, minimal dropdown, save banner
├── popup.html         # Extension popup markup (Auth, Reset, List, Form)
├── popup.css          # Oxford Navy + Satin Brass popup theme
├── popup.js           # Vault UI, CRUD, generator, CSV import/export
├── README.md          # Quick install & usage guide
└── plan.md            # This document
```

------------------------------------------------------------------------

## 3. Working Features

### A. Master Login & Forgot-Password Recovery

-   First-time setup asks for **Master User ID / Email**, **Master Password**, **Confirm Password**, and **2 Security Questions + Answers**.
-   Opening the extension popup to view, add, edit, delete, copy, import, or export logins **always requires signing in**.
-   **Lock** button immediately clears the unlocked session key (`chrome.storage.session`), which also clears automatically when the browser closes.
-   **Forgot password?** lets the user answer their 2 security questions to unwrap the existing **DEK** and set a **new Master Password** without losing any saved logins.

### B. Vault Management (Popup)

-   Strictly focused on **3 fields per login:**
    -   **User ID / Email**
    -   **Password** (`Show/Hide` toggle + CSPRNG **`Gen`** 18-character generator)
    -   **Link** (auto-fills current active tab URL when adding a new login)
-   **All Saved Logins** list with live search (filters by User ID or link).
-   Matching logins for the current tab are highlighted directly inside the list with a one-click **`Fill`** button (no duplicate "Matches This Site" section).
-   Quick actions on every entry: **`Copy`** (password), **`Edit`**, **`Del`**.

### C. In-Page Autofill (No Popup Unlock Required)

-   When focusing a login field (`username`, `email`, or `password`) on a saved website:
    -   A compact **Shield + Keyhole badge** appears inside the right edge of the input field.
    -   A **minimal white floating row** opens directly underneath the field: `[Shield] UserID •••••• →` (zero header, zero footer, zero scrollbars).
-   Keyboard navigation: **`↑` / `↓`** to pick, **`Enter`** to fill, **`Esc`** to dismiss.
-   Uses the native `HTMLInputElement` value setter + dispatches `input`/`change` events so React, Vue, Next.js, Angular, and standard HTML forms accept filled values.
-   Enforces **exact-origin matching** (`protocol + hostname + port`) — never fills credentials into a different website.
-   On password fields, also offers **`Generate strong password`** (18 chars, fills & copies).

### D. Automatic Save / Update Banner (Redirect-Proof)

-   Captures typed `User ID` + `Password` on `input`, `submit`, button/`[role="button"]` click, `Enter` in a password field, and `pagehide`.
-   Persists the capture temporarily in `chrome.storage.session` (2-minute TTL) so the prompt **survives page redirects and reloads**.
-   On the next page after login:
    -   **New login:** Shows top-right banner **`Save login to PassKit?`** (`Save` / `Dismiss`).
    -   **Password changed (same origin + User ID):** Shows **`Update password in PassKit?`** (`Update Password` / `Add as New` / `Dismiss`).
    -   **Same User ID + same Password:** No popup.
-   Works **even when the extension popup is locked** — queued saves are stored locally and automatically encrypted into the vault the next time you unlock PassKit.

### E. CSV Import & Export

-   **Export (`.csv`):** Downloads `passkit-logins-YYYY-MM-DD.csv` with standard **`url,username,password`** columns (RFC 4180 escaped — compatible with Chrome, Edge, Brave, Bitwarden, Excel, and Google Sheets).
-   **Import (`.csv`):**
    -   Supports quoted CSV fields (commas, quotes, newlines inside passwords).
    -   Auto-detects flexible header names (`url`/`link`/`website`, `username`/`userId`/`email`, `password`/`pass`).
    -   Skips exact duplicate `(userId, password, origin)` rows automatically.
    -   Immediately syncs imported logins to both the encrypted vault and the autofill cache.

------------------------------------------------------------------------

## 4. Security Model & Honest Tradeoffs

-   **Encryption at rest (main vault):** Random 256-bit **DEK** encrypts `passkit_encrypted_vault_v1` with **AES-256-GCM**. The DEK is wrapped twice using **PBKDF2-SHA256 (210,000 iterations)**: once with the Master Password, once with the normalized answers to the 2 security questions.
-   **No plaintext master password or recovery answers stored.**
-   **Exact-origin guard:** `background.js` and `content.js` both validate `protocol + hostname + port` before returning or filling credentials.
-   **Safe messaging:** `safeSendMessage()` guards against `Extension context invalidated` and `chrome.runtime.lastError` on already-open tabs after extension reload.
-   **Important tradeoff (convenience):** Because the user requested **autofill and Save/Update without unlocking the popup first**, `passkit_autofill_cache_v1` and `passkit_queued_saves_v1` are kept locally in `chrome.storage.local` so the background service worker can serve exact-origin matches while the popup is locked. Anyone with full local access to Chrome's extension storage directory could inspect those keys.
-   **Exported `.csv` files** contain plaintext passwords — store them safely and never commit them to Git.

------------------------------------------------------------------------

## 5. How to Install & Test

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn **Developer mode** **ON**.
3. Click **Load unpacked** and select `d:\My Pro\PassKit`.
4. Click the PassKit toolbar icon → create your **Master Login** + **2 Security Questions**.
5. Add or import (`.csv`) logins, then visit a saved website to test the in-field Shield badge, minimal dropdown, and Save/Update banner.

------------------------------------------------------------------------

## 6. Possible Future Improvements

-   [ ] Optional **strict lock mode** toggle (disables `passkit_autofill_cache_v1` so autofill only works while unlocked).
-   [ ] Auto-lock timer (e.g., lock popup after 5 / 15 / 30 minutes idle).
-   [ ] Edit/update security questions from inside the unlocked popup.
-   [ ] Firefox / Safari Web Extension packaging.
-   [ ] Password strength / reuse warning badge inside the popup.
-   [ ] Optional encrypted backup format (alongside `.csv`).
