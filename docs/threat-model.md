# PassKit Threat Model (Phase 1 Draft)

## 1. Protected Assets

1. Master password and derived KEK.
2. Vault DEK (Data-Encryption Key).
3. Decrypted login credentials, notes, and future passkey material.
4. Recovery secrets and backup exports.
5. Origin-matching integrity (ensuring credentials go only to the intended site).

## 2. Trust Boundaries

- **User device (trusted while unlocked, untrusted if compromised/locked):** OS keychain/DPAPI protects future local keys; Phase 1 web vault keeps only ciphertext in `localStorage`.
- **Browser content script / web page (untrusted):** Hostile sites may spoof forms, use lookalike domains, nest hidden iframes, or inspect injected DOM nodes.
- **Sync server / cloud storage (untrusted for confidentiality):** Stores ciphertext and minimal account/device metadata only.

## 3. Threats & Mitigations

| Threat | Impact | Mitigation |
| --- | --- | --- |
| Weak master password / offline brute force | Vault compromise | Enforce minimum strength guidance; use PBKDF2-SHA256 600k iterations in v1 and migrate to Argon2id before cloud sync. |
| Ciphertext tampering / downgrade | Silent corruption or weak-algo downgrade | AES-256-GCM authentication with envelope header metadata bound as AAD; strict version validation on load. |
| Nonce reuse under AES-GCM | Catastrophic key/plaintext leak | Always generate a fresh 96-bit nonce via `crypto.getRandomValues` for every wrap and encrypt operation. |
| Wrong-origin autofill / phishing | Credential theft | Exact `origin` matching (`scheme + hostname + port`); block `https -> http` downgrades; reject userinfo URLs (`@`). |
| Lookalike / IDN homograph domains | Credential theft | Detect punycode (`xn--`) and mixed-script Unicode hostnames and surface warnings requiring explicit user confirmation. |
| Reused / weak passwords | Lateral account takeover | Built-in CSPRNG generator and security health report flagging weak, reused, and duplicate entries. |
| Sensitive data in logs / crash reports | Credential exposure | Never log passwords, derived keys, or decrypted entries; serialize only encrypted envelopes. |
| Locked-vault access | Unauthorized autofill | `VaultSession` throws when accessed while locked and clears in-memory vault state on `lock()`. |

## 4. Known Phase 1 Limitations

- JavaScript cannot guarantee deterministic zeroing of immutable strings (`masterPassword`, JSON strings) from the GC heap.
- Browser `localStorage` is accessible to any same-origin script; a strict Content Security Policy (CSP) is required on `apps/web-vault`.
- PBKDF2-SHA256 is CPU-hard rather than memory-hard; Argon2id is required before Phase 5 (cloud sync / public launch).
