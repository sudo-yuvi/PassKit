# PassKit --- Product & Development Plan

> **Product:** PassKit\
> **Tagline:** Your keys. Every browser. Every device.\
> **Goal:** Build a secure password and passkey manager that works
> across phones, desktop computers, and major web browsers, with
> reliable password and passkey autofill.

------------------------------------------------------------------------

## 1. Product Vision

PassKit is a cross-platform password manager inspired by the convenience
of modern password managers. Users can securely store logins, generate
strong passwords, save passkeys, and autofill credentials on supported
websites and apps.

### Core promise

-   One encrypted vault for a user's credentials.
-   Autofill on supported browsers on desktop and mobile.
-   Password generation and secure password saving.
-   Passkey creation, storage, and use where platform and browser APIs
    permit.
-   Secure sync between a user's authorized devices.

**Important:** A website cannot simply be installed into every browser
and gain autofill access. PassKit needs browser extensions on desktop
browsers and the operating system's autofill integration on mobile.
Support and capabilities vary by browser, operating system, and passkey
implementation.

------------------------------------------------------------------------

## 2. Target Platforms

### Desktop

-   Windows
-   macOS
-   Linux

### Mobile

-   Android
-   iOS

### Browser support

Build and test browser extensions for:

-   Google Chrome
-   Microsoft Edge
-   Mozilla Firefox
-   Safari (using a Safari Web Extension and Apple's packaging
    requirements)
-   Other Chromium-based browsers where extension compatibility permits

The extension should use the WebExtensions standard where possible, with
browser-specific adapters for differences.

------------------------------------------------------------------------

## 3. Main Features

### A. Password Vault

-   Save website name, URL, username, password, and notes.
-   Organize entries into folders or collections.
-   Search, edit, duplicate, and delete entries.
-   Mark important entries as favourites.
-   Support multiple website URLs for one login.
-   Store secure notes and, in a later release, payment-card and
    identity records.
-   Show password strength and warn about weak or reused passwords.

### B. Browser Autofill

-   Detect login forms on supported websites.
-   Match saved logins against the current website origin.
-   Offer an autofill suggestion when the user focuses a username or
    password field.
-   Fill credentials only after a clear user action, unless the user
    explicitly enables a carefully designed trusted-site option.
-   Save newly entered credentials after user confirmation.
-   Offer to update an existing login when a password changes.
-   Provide a keyboard shortcut and extension popup for manual search
    and fill.
-   Never send passwords to a website that does not match the saved
    entry's approved origin.

### C. Password Generator

-   Generate random passwords using a cryptographically secure random
    number generator.
-   Let users choose length and character groups.
-   Generate passphrases.
-   Copy generated passwords with a configurable clipboard-clear timer
    where supported.
-   Check for accidental weak settings and provide a strength estimate.

### D. Passkey Support

-   Support passkey creation and sign-in through the browser's WebAuthn
    APIs.
-   Use the platform's supported passkey provider and credential flows.
-   Explain clearly where a passkey is stored and how it is synced.
-   Where supported, allow PassKit to act as a passkey provider or
    credential manager through the relevant OS/browser integration.
-   Do not claim that PassKit can import, export, or sync every passkey:
    platform restrictions and relying-party policies may prevent this.
-   Provide recovery and device-loss guidance before users rely on
    passkeys.

### E. Cross-Device Sync

-   Encrypted vault sync between authorized devices.
-   Device list with last-used time and the ability to revoke a device.
-   Conflict handling for edits made on multiple devices.
-   Offline access to the locally encrypted vault.
-   Sync status and clear error messages.

### F. Security Dashboard

-   Weak-password report.
-   Reused-password report.
-   Duplicate-login detection.
-   Security events and recent device activity.
-   Optional breach monitoring in a later phase, using a
    privacy-preserving service.

------------------------------------------------------------------------

## 4. Autofill Experience by Platform

### Desktop browsers

Install the PassKit extension in each supported browser. The extension
communicates with the PassKit desktop application or a secure local
vault service when needed.

Recommended experience: 1. User installs the extension. 2. User unlocks
PassKit. 3. User visits a login page. 4. PassKit matches the page's
exact origin against saved entries. 5. A small, accessible suggestion
appears near the relevant field. 6. User selects an entry and confirms
filling. 7. PassKit fills only the matching form fields.

A browser extension is required for reliable browser-level autofill. A
normal website alone cannot autofill credentials across unrelated
websites.

### Android

-   Build an Android app.
-   Implement Android Autofill Framework integration using an Autofill
    Service.
-   Let the user explicitly select PassKit as their preferred autofill
    service in Android Settings.
-   Support compatible browsers and apps that request credentials
    through Android's autofill APIs.
-   Test on multiple Android versions and browser vendors; behaviour can
    differ.

### iPhone and iPad

-   Build an iOS app with the required AutoFill Credential Provider
    extension.
-   Let the user enable PassKit under iOS Password AutoFill settings.
-   Implement Apple's supported credential-provider APIs.
-   Test password and passkey flows on supported iOS versions.
-   Respect Apple's entitlements, extension limitations, and
    distribution requirements.

### Desktop applications

-   The desktop app provides vault management, unlock, settings, and
    sync.
-   Browser extensions handle web-page detection and autofill.
-   For native desktop apps, investigate supported OS
    credential/autofill APIs separately; do not assume browser autofill
    automatically works in every desktop app.

------------------------------------------------------------------------

## 5. Security Architecture

Security is a core product requirement, not a feature to add later.

### Encryption principles

-   Encrypt vault data on the user's device before it leaves the device
    (end-to-end / zero-knowledge design).
-   The server must not receive the user's plaintext master password or
    plaintext vault contents.
-   Use established, reviewed cryptographic libraries and standard
    algorithms; do not invent cryptography.
-   Use a memory-hard password-based key derivation function such as
    Argon2id, with parameters selected through security review and
    device performance testing.
-   Use authenticated encryption such as AES-256-GCM or
    XChaCha20-Poly1305 through a reputable library.
-   Use unique, securely generated nonces as required by the selected
    algorithm.
-   Separate key-encryption keys from vault data-encryption keys.
-   Protect local keys with platform secure storage where available
    (Windows DPAPI, macOS Keychain, Android Keystore, iOS
    Keychain/Secure Enclave as appropriate).
-   Minimize plaintext lifetime in memory and clear sensitive buffers
    where the platform and language permit.
-   Never log passwords, master-password material, recovery secrets, or
    decrypted vault contents.

### Account and recovery

-   Support a strong master password and optional biometric unlock on
    trusted devices.
-   Provide a recovery design before launch. Explain what happens if the
    master password and recovery material are lost.
-   Offer optional emergency access only after a careful threat-model
    review.
-   Rate-limit authentication attempts and protect account endpoints
    against abuse.
-   Support multi-factor authentication for the PassKit account.
-   Allow users to revoke lost or stolen devices.

### Autofill safety

-   Match credentials using exact origin rules, not just a page title or
    a loose domain substring.
-   Treat frames, redirects, lookalike domains, and internationalized
    domain names carefully.
-   Never autofill into an untrusted or mismatched origin.
-   Require user confirmation by default.
-   Protect extension-to-desktop communication with authenticated,
    narrowly scoped messages.
-   Use a strict Content Security Policy and minimize extension
    permissions.
-   Do not collect browsing history or page contents beyond what is
    necessary for the requested autofill operation.

### Security review

Before public release: - Threat-model the client, server, browser
extension, sync protocol, and recovery process. - Conduct independent
security testing and penetration testing. - Review dependencies and
generate a software bill of materials (SBOM). - Establish a
vulnerability disclosure and security-update process. - Publish a clear
privacy policy and security documentation.

------------------------------------------------------------------------

## 6. Suggested Technical Stack

Choose technologies that can share code without forcing every platform
into one runtime.

  -----------------------------------------------------------------------
  Component                           Suggested technology
  ----------------------------------- -----------------------------------
  Web vault / account portal          React + TypeScript

  Desktop application                 Tauri + Rust, or Electron if
                                      ecosystem needs justify it

  Browser extensions                  TypeScript + WebExtensions APIs

  Android app                         Kotlin

  iOS app                             Swift

  Backend API                         Rust, Go, or TypeScript

  Database                            PostgreSQL

  Sync transport                      HTTPS API; WebSocket only if needed

  Cryptography                        Audited libraries with
                                      platform-specific secure storage

  Testing                             Unit, integration, browser
                                      automation, and device testing
  -----------------------------------------------------------------------

The final stack should be selected after a small technical proof of
concept for browser extension messaging, Android Autofill, iOS
Credential Provider, and passkey support.

------------------------------------------------------------------------

## 7. High-Level Architecture

``` text
                 PASSKIT CLOUD
        ┌─────────────────────────────┐
        │ Account & Device Management │
        │ Encrypted Vault Sync API    │
        │ PostgreSQL (ciphertext)     │
        └──────────────┬──────────────┘
                       │ HTTPS
             Encrypted data only
                       │
        ┌──────────────┴──────────────┐
        │       PASSKIT CLIENTS       │
        ├──────────────┬──────────────┤
        │ Desktop App  │ Mobile Apps  │
        │ Local Vault  │ Secure Store │
        └──────┬───────┴───────┬──────┘
               │               │
       ┌───────┴──────┐   ┌────┴──────────┐
       │ Browser      │   │ OS Autofill   │
       │ Extensions   │   │ Integrations  │
       ├──────────────┤   ├───────────────┤
       │ Chrome       │   │ Android       │
       │ Edge         │   │ iOS           │
       │ Firefox      │   └───────────────┘
       │ Safari       │
       └──────────────┘
```

**Data rule:** The cloud stores encrypted vault data and the minimum
account/device metadata needed to operate the service. Decryption
happens on authorized user devices.

------------------------------------------------------------------------

## 8. Suggested Project Structure

``` text
PassKit/
├── apps/
│   ├── desktop/
│   ├── android/
│   ├── ios/
│   └── web-vault/
├── extensions/
│   ├── chromium/
│   ├── firefox/
│   └── safari/
├── packages/
│   ├── shared-types/
│   ├── vault-core/
│   ├── crypto/
│   ├── password-generator/
│   ├── domain-matching/
│   └── sync-client/
├── services/
│   ├── api/
│   └── sync/
├── docs/
│   ├── architecture.md
│   ├── threat-model.md
│   ├── privacy.md
│   └── api.md
├── tests/
│   ├── unit/
│   ├── integration/
│   ├── browser/
│   └── security/
└── README.md
```

------------------------------------------------------------------------

## 9. Development Roadmap

### Phase 1 --- Product foundation

-   Finalize user flows and UI design.
-   Create the shared data model.
-   Define the encryption and key-management design.
-   Build local vault storage and unlock flow.
-   Add password generator and basic entry management.

**Milestone:** A usable local-only password manager.

### Phase 2 --- Desktop and first browser

-   Build desktop shell.
-   Build Chromium extension for Chrome and Edge.
-   Implement safe origin matching and user-confirmed autofill.
-   Add save-login and update-login prompts.
-   Test extension-to-vault communication.

**Milestone:** Password autofill works in Chrome and Edge on desktop.

### Phase 3 --- Firefox and Safari

-   Port and test the extension for Firefox.
-   Package and test Safari Web Extension support.
-   Add browser-specific handling where APIs differ.
-   Publish clear installation instructions.

**Milestone:** Desktop browser coverage across the supported browsers.

### Phase 4 --- Mobile autofill

-   Build Android app and Autofill Service.
-   Build iOS app and Credential Provider extension.
-   Add device unlock and secure local storage.
-   Test supported browser and app combinations.

**Milestone:** Password autofill works on supported Android and iOS
configurations.

### Phase 5 --- Encrypted sync and accounts

-   Build account and device management.
-   Implement end-to-end encrypted sync.
-   Add device revocation and conflict resolution.
-   Test offline use, restore, and recovery.

**Milestone:** Users can securely sync their vault across authorized
devices.

### Phase 6 --- Passkeys

-   Implement WebAuthn flows in supported browsers.
-   Integrate with platform passkey APIs and credential-provider
    capabilities.
-   Test create, sign-in, device migration, and recovery scenarios.
-   Document platform limitations clearly.

**Milestone:** Passkey support on verified platform/browser
combinations.

### Phase 7 --- Release readiness

-   Complete independent security review.
-   Fix accessibility and usability issues.
-   Add crash reporting that excludes sensitive data.
-   Prepare privacy policy, terms, support pages, and release
    documentation.
-   Roll out gradually and monitor reliability.

------------------------------------------------------------------------

## 10. MVP --- First Release Scope

Do not attempt every advanced feature in the first release.

### Must have

-   Create and unlock a local encrypted vault.
-   Add, edit, search, and delete logins.
-   Strong password generator.
-   Chrome and Edge desktop extension.
-   User-confirmed website autofill.
-   Android Autofill Service.
-   iOS AutoFill Credential Provider.
-   Basic encrypted sync, only after the encryption design is reviewed.
-   Clear export, backup, and recovery guidance.

### Later releases

-   Firefox and Safari polish.
-   Passkey provider features.
-   Secure notes, identities, and payment cards.
-   Password health dashboard.
-   Emergency access and family sharing.
-   Organization/team vaults.

------------------------------------------------------------------------

## 11. Testing Checklist

-   [ ] Wrong-site credentials are never suggested or filled.
-   [ ] Lookalike and internationalized domains are handled safely.
-   [ ] Login forms with unusual layouts work or fail safely.
-   [ ] Password changes can be saved with user confirmation.
-   [ ] Locked vaults do not autofill secrets.
-   [ ] Device revocation blocks future sync access.
-   [ ] Offline vault access works as documented.
-   [ ] Sync conflicts do not silently overwrite newer data.
-   [ ] Android Autofill works on tested OS/browser combinations.
-   [ ] iOS AutoFill works on tested OS/browser combinations.
-   [ ] Passkey flows work on each explicitly supported configuration.
-   [ ] Logs, analytics, and crash reports contain no secrets.
-   [ ] Backup and recovery have been tested end to end.

------------------------------------------------------------------------

## 12. Definition of Done

PassKit is ready for a public first release when:

1.  A user can create and unlock an encrypted vault.
2.  A user can save and generate passwords.
3.  Autofill works in the documented desktop browsers through installed
    extensions.
4.  Autofill works on tested Android and iOS configurations through OS
    integrations.
5.  Sync is end-to-end encrypted and has passed security review.
6.  Users can revoke devices and understand account recovery.
7.  The privacy policy, support documentation, and security contact are
    published.
8.  No unresolved critical or high-severity security issue remains.

------------------------------------------------------------------------

## 13. Product Principles

-   Privacy by design.
-   Security over convenience when they conflict.
-   Clear user consent for autofill and data sharing.
-   No sale of personal credential data.
-   No plaintext passwords on PassKit servers.
-   Honest platform compatibility claims.
-   Accessible, fast, and consistent experience across devices.

**PassKit's core differentiator:** one simple, privacy-first credential
experience across browsers, phones, and desktop --- built on the proper
browser and operating-system integrations rather than relying on a
website alone.
