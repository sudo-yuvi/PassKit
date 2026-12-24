# PassKit

> **Your keys. Every browser. Every device.**

PassKit is a cross-platform, zero-knowledge password and passkey manager. See [plan.md](./plan.md) for the full product vision and roadmap.

## Current Status — Phase 1 (Product Foundation)

This repository implements the Phase 1 local-only foundation using standard Web Crypto APIs and TypeScript (erasable syntax, runnable directly on Node 22+ and modern browsers):

- `packages/shared-types` — Canonical vault, entry, folder, envelope, and security-report data types.
- `packages/crypto` — Versioned envelope encryption with separate KEK (key-encryption key) and DEK (data-encryption key), PBKDF2-SHA256 fallback (with documented Argon2id migration path for native/WASM builds), AES-256-GCM authenticated encryption, unique 96-bit nonces, and explicit buffer zeroing helpers.
- `packages/password-generator` — CSPRNG password & passphrase generator, entropy estimation, strength grading, and weak-setting checks.
- `packages/domain-matching` — Strict exact-origin matcher with HTTPS/scheme enforcement, lookalike/IDN punycode inspection, userinfo (`@`) rejection, and safe frame checks.
- `packages/vault-core` — Local encrypted vault lifecycle (create, unlock, lock, CRUD entries & folders, favourites, search, password health reports, encrypted JSON backup/restore).
- `apps/web-vault` — Local-only web vault MVP UI backed by encrypted `localStorage` storage and JSON backup/export.
- `docs/` — Architecture, threat model, privacy, and future sync API contracts.
- `tests/` — Unit and security test suites using `node --test`.

## Quick Start

Requires Node.js >= 22.0.0 (tested on Node 24.18.0).

```powershell
# Run all unit and security tests
npm test

# Start the local web vault server (serves apps/web-vault on localhost)
npm run dev:web
```

## Security Notice

- The Phase 1 pure-Web-Crypto KDF uses **PBKDF2-SHA256 (600,000 iterations)** because `crypto.subtle` does not natively expose Argon2id yet.
- Before Phase 5 (cloud sync / public release), swap the KDF provider to an audited **Argon2id** implementation (e.g., Rust `argon2` crate in Tauri/API or audited WASM build) and bump the envelope `kdf.algorithm` field — the versioned envelope format is already designed for seamless migration.
- Never commit real credentials or vault exports to source control.
