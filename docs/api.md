# PassKit Sync & Account API (Draft Specification)

> Planned for **Phase 5 — Encrypted sync and accounts**. Not implemented in Phase 1.

All endpoints require HTTPS, rate limiting, and authenticated device tokens (except registration/login). The server never receives plaintext master passwords or decrypted vault contents.

## Planned Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/v1/accounts/register` | Create account with email + auth verifier (never raw master password). |
| `POST` | `/v1/auth/login` | Authenticate device and issue short-lived session token + refresh token. |
| `POST` | `/v1/auth/mfa/verify` | Verify TOTP / WebAuthn second factor. |
| `GET` | `/v1/devices` | List authorized devices with `lastSeenAt`. |
| `DELETE` | `/v1/devices/:deviceId` | Revoke a device and invalidate its tokens immediately. |
| `GET` | `/v1/vault` | Fetch latest encrypted `VaultEnvelope` and `revision`. |
| `PUT` | `/v1/vault` | Upload encrypted `VaultEnvelope` using optimistic concurrency (`If-Match: revision`). |
| `GET` | `/v1/vault/conflicts` | Retrieve conflicting ciphertext revisions when `409 Conflict` occurs. |

## Conflict Handling

- Clients MUST send the last-known `revision` on `PUT /v1/vault`.
- On `409 Conflict`, the server preserves both ciphertext revisions so the client can decrypt locally and let the user merge without silent data loss.
