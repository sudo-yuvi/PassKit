# PassKit — Local Password Autofill Extension

Simple, **100% local** Chrome / Edge / Brave browser extension (Manifest V3). No server, no external tracking, no internet calls.

---

## How to Install

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn **Developer mode** **ON** (top-right toggle).
3. Click **Load unpacked**.
4. Select this folder: `d:\My Pro\PassKit`.
5. Pin **PassKit** from the extensions toolbar icon for quick access.

*(For public install without Developer Mode, upload `passkit-extension.zip` to Microsoft Edge Add-ons or Chrome Web Store.)*

---

## How to Use

### 1. Create Your Master Login (First Time Only)
- Click the **PassKit Shield icon** in your browser toolbar.
- Enter a **Master User ID / Email** and a **Master Password** (and confirm it).
- Pick **2 Security Questions** and enter your answers (used to reset your password if you ever forget it).
- Click **Create & Unlock**.

### 2. Add a Login Manually
- Click **`+ Add`** in the popup.
- Fill in **Name**, **Username / User ID**, **Password** (click **`Show`** to view or **`Gen`** to generate a strong 18-character password), and **Link** (auto-fills your current tab's URL).
- Click **Save Encrypted**.

### 3. Autofill on Any Website
- Open a saved website and click the **Username** or **Password** field (no need to unlock the popup first!).
- A crisp **Shield icon** appears inside the right edge of the field, and a minimal row opens below it: `[Shield] username •••••• →`.
- Click the row (or use **`↑` / `↓`** and press **`Enter`**) to autofill both fields.
- Start typing manually to close the dropdown automatically; click the **Shield icon** anytime to reopen it.
- On password fields, you can also click **`Generate strong password`** right inside the dropdown.
- Press **`Esc`** to dismiss.

### 4. Auto Save & Update Pop-up Banner
- When you log in or change a password on a website, a top-right banner appears even after the page redirects:
  - **New login:** Click **`Save`** (or **`Dismiss`**).
  - **Changed password:** Click **`Update Password`**, **`Add as New`**, or **`Dismiss`**.
- Works even while the PassKit popup is locked — saved items are encrypted into your vault the next time you unlock PassKit.

### 5. Search, Copy, Edit & Delete
- Use the **Search** box to filter by **Name**, **Username**, or **URL**.
- Matching logins for your active tab are highlighted inside **`ALL SAVED LOGINS`** with a **`Fill`** button.
- Use **`Copy`** (password), **`Edit`**, or **`Del`** on any entry.

### 6. Import & Export (`.csv`)
- Uses standard **`name,url,username,password`** columns (compatible with Chrome, Edge, Brave, Bitwarden, Excel, and Google Sheets).
- **Export:** Click **`Export`** to download `passkit-logins-YYYY-MM-DD.csv`.
- **Import:** Click **`Import`** and select any `.csv` file (skips exact duplicates automatically).

### 7. Forgot Master Password?
- On the **Sign In** screen, click **`Forgot password?`**.
- Answer your 2 security questions and set a **New Master Password**.
- All saved logins stay intact.

### 8. Delete All Logins
- Click **`Delete All`** next to **`ALL SAVED LOGINS`**.
- Enter your **Master Password** to confirm permanent deletion.

### 9. Auto-Lock & Lock Vault
- Leaving or closing the popup **auto-locks** the vault immediately (you'll be asked for your Master Password next time you open the popup).
- You can also click **`Lock`** in the top bar anytime.
- Website autofill and Save/Update continue working normally without needing to keep the popup unlocked.

---

## Important Note (Local-Only Storage)

Because PassKit stores everything locally on your device, **uninstalling the extension deletes your stored data**. Always click **`Export`** to back up your `.csv` file before uninstalling or switching computers — keep exported `.csv` files in a safe place and never commit them to Git.

## Files

- `manifest.json` — Extension manifest (Manifest V3)
- `vault-crypto.js` — PBKDF2-SHA256 + AES-256-GCM DEK & recovery wrapping
- `background.js` — Service worker (exact-origin matching & save/update capture)
- `content.js` — In-field Shield badge, minimal dropdown & save/update banner
- `popup.html`, `popup.css`, `popup.js` — Extension popup UI
- `icons/` — Shield + Keyhole icons (`16x16`, `48x48`, `128x128`)
- `PRIVACY.md` — Store privacy policy
- `plan.md` — Full documentation
