# PassKit Privacy Policy (Draft)

## Core Commitments

- **Local-first & zero-knowledge:** PassKit encrypts vault data on your device before it is stored or (in future releases) synced.
- **No plaintext passwords on servers:** Future PassKit servers will receive only authenticated ciphertext and minimal account/device metadata.
- **No credential telemetry:** PassKit does not log, sell, or share passwords, master passwords, notes, or browsing history.
- **Minimal extension permissions:** Browser extensions request only the access needed for user-initiated autofill and save/update prompts.

## Phase 1 Data Storage

In Phase 1, PassKit runs strictly locally:

- Encrypted vault envelopes are stored in your browser's local storage or exported as JSON backup files under your control.
- No network requests are made to external servers.
