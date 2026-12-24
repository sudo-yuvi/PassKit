# PassKit Architecture

## 1. Design Principles

1. **Zero-knowledge by default:** Plaintext vault data and master-password material never leave the device.
2. **Key separation:** A Key-Encryption Key (KEK) derived from the master password wraps a randomly generated Data-Encryption Key (DEK). Changing the master password only re-wraps the DEK without re-encrypting every record.
3. **Versioned envelopes:** Every encrypted artifact carries explicit algorithm, KDF parameter, nonce, and version metadata so algorithms can be upgraded safely (e.g. PBKDF2-SHA256 -> Argon2id).
4. **Shared pure core:** Domain logic lives in runtime-agnostic TypeScript packages using standard Web APIs (`crypto.subtle`, `crypto.getRandomValues`, `URL`).

## 2. Repository Layout

```text
PassKit/
├── apps/
│   └── web-vault/          # Local-only web vault MVP (Phase 1)
├── packages/
│   ├── shared-types/       # Canonical data models & DTOs
│   ├── crypto/             # Envelope encryption, KDF, key wrap/unwrap
│   ├── password-generator/ # CSPRNG passwords, passphrases, strength
│   ├── domain-matching/    # Strict exact-origin matching & IDN checks
│   └── vault-core/         # In-memory vault session, CRUD, health reports
├── docs/
│   ├── architecture.md
│   ├── threat-model.md
│   ├── privacy.md
│   └── api.md
└── tests/
    ├── unit/
    └── security/
```

Planned for later phases: `apps/desktop`, `apps/android`, `apps/ios`, `extensions/chromium`, `extensions/firefox`, `extensions/safari`, `services/api`, `services/sync`, `packages/sync-client`.

## 3. Cryptographic Envelope & Key Hierarchy

```text
Master Password + Random 128-bit Salt
        │
        ▼  KDF (v1 Web Crypto: PBKDF2-SHA256 600k iters; target: Argon2id)
   KEK (256-bit AES-GCM Key, non-extractable where possible)
        │
        ▼  AES-256-GCM Key Wrap (unique 96-bit nonce, AAD = envelope header)
   Wrapped DEK
        │
        ▼  Unwrap on unlock
   DEK (256-bit AES-GCM Key)
        │
        ▼  AES-256-GCM Encrypt/Decrypt (unique 96-bit nonce, AAD = version+vaultId)
   Encrypted Vault Payload (JSON UTF-8 bytes)
```

- **Associated Data (AAD):** Both the wrapped DEK and encrypted vault payload bind `version`, `vaultId`, and `kdf` metadata as AAD so tampering or downgrade attacks fail authentication.
- **Memory hygiene:** Decrypted vault state is held in memory only while unlocked. Calling `lock()` drops references and clears cached key bytes where JavaScript allows.

## 4. Autofill Matching Policy

Browser extensions and mobile autofill providers MUST delegate URL decisions to `packages/domain-matching`:

- Exact scheme + host + effective port equality (`origin` match).
- Reject `http://` autofill for entries saved on `https://`.
- Reject URLs containing embedded credentials (`user:pass@host`).
- Flag punycode (`xn--`) and mixed-script IDN domains for explicit user review before filling.
- Require explicit user confirmation by default.
