# PassKit — Privacy Policy

**Last updated:** 2026-12-26

PassKit is a **100% local-only** browser extension.

## Data Collection

- PassKit **does not collect, transmit, sell, or share** any personal data, passwords, usernames, browsing history, or analytics.
- PassKit makes **zero network requests** to any external server.

## Data Storage

- All saved credentials (`name`, `url`, `username`, `password`) are stored **strictly locally** on your device inside Chrome's `chrome.storage.local` (and temporary unlocked session state inside `chrome.storage.session`).
- Your main vault is encrypted using **PBKDF2-SHA256 + AES-256-GCM** with your Master Password and recovery key.
- CSV export downloads a local `.csv` file directly to your computer under your control.

## Permissions Used

- **`storage`:** To save your vault and login entries locally inside your browser.
- **`activeTab`:** To detect the current website's URL when you open the PassKit popup so matching logins can be filled.
- **Content script (`http://*/*`, `https://*/*`):** Strictly to detect login forms, show the inline Shield autofill badge/dropdown on matching origins, and display the Save/Update banner when you submit a login.

## Contact

For questions or privacy requests, open an issue at https://github.com/sudo-yuvi/PassKit/issues.
