# PassKit — Local Password Autofill Extension

Simple, 100% local Chrome / Edge / Brave browser extension (Manifest V3). No server, no login required, no internet calls.

## Features

- **Local Storage Only:** Saves all credentials directly inside `chrome.storage.local`.
- **3 Simple Fields:** `User ID`, `Password` (with Show/Hide + CSPRNG Generate), and `Link` (auto-fills current tab URL).
- **Safe Autofill:** Matches the current tab's **exact origin** (`protocol + domain + port`) and fills login forms only when you click **Fill** (works with React, Vue, Next.js, Angular, and standard HTML forms).
- **Import & Export:** Export your saved logins to a `.csv` file (`url,username,password` — compatible with Chrome/Edge/Brave/Excel) and import `.csv` anytime (skips exact duplicates).
- **Search, Edit, Copy & Delete:** Quick search bar and one-click actions on every entry.

## How to Install in Chrome / Edge / Brave

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn **Developer mode** **ON** (top-right toggle).
3. Click **Load unpacked**.
4. Select this folder: `d:\My Pro\PassKit`.
5. Pin **PassKit** from the puzzle-piece extensions menu for quick access.

## Files

- `manifest.json` — Extension manifest (Manifest V3)
- `popup.html`, `popup.css`, `popup.js` — Extension popup UI & local storage logic
- `content.js` — Safe exact-origin autofill script
- `icons/` — Extension icons (`16x16`, `48x48`, `128x128`)

## Security Note

Data is stored locally in `chrome.storage.local` and exported `.json` files contain plaintext passwords so they are easy to back up and inspect. Keep exported `.json` files in a safe place and never commit them to Git.
