import {
  decryptVault,
  encryptVault,
  rewrapEnvelopePassword,
  type CreateEnvelopeOptions,
} from '../../crypto/src/index.ts';
import { matchOrigin } from '../../domain-matching/src/index.ts';
import { estimatePasswordStrength } from '../../password-generator/src/index.ts';
import type {
  AliasEntry,
  CreditCardEntry,
  HealthIssue,
  LoginEntry,
  LoginUrl,
  SecureNoteEntry,
  VaultData,
  VaultEntry,
  VaultEnvelope,
  VaultFolder,
  VaultHealthReport,
} from '../../shared-types/src/index.ts';

function generateId(): string {
  return globalThis.crypto.randomUUID();
}

export interface NewLoginInput {
  title: string;
  username: string;
  password: string;
  urls: LoginUrl[];
  folderId?: string | null;
  favourite?: boolean;
  notes?: string;
}

export interface NewAliasInput {
  title: string;
  aliasEmail: string;
  forwardTo?: string;
  website?: string;
  enabled?: boolean;
  folderId?: string | null;
  favourite?: boolean;
  notes?: string;
}

export interface NewCreditCardInput {
  title: string;
  cardholderName: string;
  cardNumber: string;
  expiry: string;
  cvv: string;
  folderId?: string | null;
  favourite?: boolean;
  notes?: string;
}

export interface NewSecureNoteInput {
  title: string;
  notes: string;
  folderId?: string | null;
  favourite?: boolean;
}

export class VaultSession {
  #vault: VaultData | null = null;
  #masterPassword: string | null = null;
  #envelope: VaultEnvelope | null = null;
  #cryptoOptions: CreateEnvelopeOptions;

  constructor(cryptoOptions: CreateEnvelopeOptions = {}) {
    this.#cryptoOptions = cryptoOptions;
  }

  get isUnlocked(): boolean {
    return this.#vault !== null;
  }

  get envelope(): VaultEnvelope | null {
    return this.#envelope;
  }

  get vaultId(): string | null {
    return this.#vault?.vaultId ?? this.#envelope?.vaultId ?? null;
  }

  async create(masterPassword: string): Promise<VaultEnvelope> {
    if (!masterPassword || masterPassword.length === 0) {
      throw new Error('Master password must not be empty.');
    }
    const now = new Date().toISOString();
    const vault: VaultData = {
      schemaVersion: 1,
      vaultId: generateId(),
      revision: 1,
      createdAt: now,
      updatedAt: now,
      folders: [],
      entries: [],
    };
    const envelope = await encryptVault(vault, masterPassword, this.#cryptoOptions);
    this.#vault = vault;
    this.#masterPassword = masterPassword;
    this.#envelope = envelope;
    return envelope;
  }

  async unlock(envelope: VaultEnvelope, masterPassword: string): Promise<VaultData> {
    const vault = await decryptVault(envelope, masterPassword);
    this.#vault = vault;
    this.#masterPassword = masterPassword;
    this.#envelope = envelope;
    return this.getSnapshot();
  }

  lock(): void {
    this.#vault = null;
    this.#masterPassword = null;
  }

  async save(): Promise<VaultEnvelope> {
    const vault = this.#requireUnlocked();
    if (!this.#masterPassword) {
      throw new Error('Vault session is missing unlock credentials.');
    }
    vault.revision += 1;
    vault.updatedAt = new Date().toISOString();
    const envelope = await encryptVault(vault, this.#masterPassword, this.#cryptoOptions);
    this.#envelope = envelope;
    return envelope;
  }

  async changeMasterPassword(currentPassword: string, newPassword: string): Promise<VaultEnvelope> {
    this.#requireUnlocked();
    if (!this.#envelope) {
      throw new Error('No envelope is loaded.');
    }
    const updated = await rewrapEnvelopePassword(
      this.#envelope,
      currentPassword,
      newPassword,
      this.#cryptoOptions,
    );
    this.#envelope = updated;
    this.#masterPassword = newPassword;
    return updated;
  }

  getSnapshot(): VaultData {
    return structuredClone(this.#requireUnlocked());
  }

  listFolders(): VaultFolder[] {
    return structuredClone(this.#requireUnlocked().folders);
  }

  addFolder(name: string): VaultFolder {
    const vault = this.#requireUnlocked();
    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error('Folder name must not be empty.');
    }
    const now = new Date().toISOString();
    const folder: VaultFolder = {
      id: generateId(),
      name: trimmed,
      createdAt: now,
      updatedAt: now,
    };
    vault.folders.push(folder);
    vault.updatedAt = now;
    return structuredClone(folder);
  }

  deleteFolder(folderId: string): boolean {
    const vault = this.#requireUnlocked();
    const idx = vault.folders.findIndex((f) => f.id === folderId);
    if (idx === -1) return false;
    vault.folders.splice(idx, 1);
    for (const entry of vault.entries) {
      if (entry.folderId === folderId) {
        entry.folderId = null;
      }
    }
    vault.updatedAt = new Date().toISOString();
    return true;
  }

  listEntries(): VaultEntry[] {
    return structuredClone(this.#requireUnlocked().entries);
  }

  getEntry(id: string): VaultEntry | null {
    const found = this.#requireUnlocked().entries.find((e) => e.id === id);
    return found ? structuredClone(found) : null;
  }

  addLogin(input: NewLoginInput): LoginEntry {
    const vault = this.#requireUnlocked();
    const now = new Date().toISOString();
    const entry: LoginEntry = {
      id: generateId(),
      type: 'login',
      title: input.title.trim() || 'Untitled login',
      username: input.username,
      password: input.password,
      urls: input.urls.filter((u) => u.url.trim().length > 0),
      folderId: input.folderId ?? null,
      favourite: input.favourite ?? false,
      notes: input.notes ?? '',
      createdAt: now,
      updatedAt: now,
    };
    vault.entries.push(entry);
    vault.updatedAt = now;
    return structuredClone(entry);
  }

  addAlias(input: NewAliasInput): AliasEntry {
    const vault = this.#requireUnlocked();
    const now = new Date().toISOString();
    const entry: AliasEntry = {
      id: generateId(),
      type: 'alias',
      title: input.title.trim() || 'Untitled alias',
      aliasEmail: input.aliasEmail.trim(),
      forwardTo: input.forwardTo ?? '',
      website: input.website ?? '',
      enabled: input.enabled ?? true,
      folderId: input.folderId ?? null,
      favourite: input.favourite ?? false,
      notes: input.notes ?? '',
      createdAt: now,
      updatedAt: now,
    };
    vault.entries.push(entry);
    vault.updatedAt = now;
    return structuredClone(entry);
  }

  addCreditCard(input: NewCreditCardInput): CreditCardEntry {
    const vault = this.#requireUnlocked();
    const now = new Date().toISOString();
    const entry: CreditCardEntry = {
      id: generateId(),
      type: 'credit_card',
      title: input.title.trim() || 'Untitled card',
      cardholderName: input.cardholderName,
      cardNumber: input.cardNumber,
      expiry: input.expiry,
      cvv: input.cvv,
      folderId: input.folderId ?? null,
      favourite: input.favourite ?? false,
      notes: input.notes ?? '',
      createdAt: now,
      updatedAt: now,
    };
    vault.entries.push(entry);
    vault.updatedAt = now;
    return structuredClone(entry);
  }

  addSecureNote(input: NewSecureNoteInput): SecureNoteEntry {
    const vault = this.#requireUnlocked();
    const now = new Date().toISOString();
    const entry: SecureNoteEntry = {
      id: generateId(),
      type: 'secure_note',
      title: input.title.trim() || 'Untitled note',
      notes: input.notes,
      folderId: input.folderId ?? null,
      favourite: input.favourite ?? false,
      createdAt: now,
      updatedAt: now,
    };
    vault.entries.push(entry);
    vault.updatedAt = now;
    return structuredClone(entry);
  }

  updateEntry(id: string, patch: Record<string, unknown>): VaultEntry {
    const vault = this.#requireUnlocked();
    const existing = vault.entries.find((e) => e.id === id);
    if (!existing) {
      throw new Error(`Entry not found: ${id}`);
    }
    const now = new Date().toISOString();
    if (typeof patch.title === 'string') existing.title = patch.title.trim() || existing.title;
    if (patch.folderId !== undefined) existing.folderId = (patch.folderId as string | null) ?? null;
    if (typeof patch.favourite === 'boolean') existing.favourite = patch.favourite;
    if (typeof patch.trashed === 'boolean') existing.trashed = patch.trashed;
    if (typeof patch.notes === 'string') existing.notes = patch.notes;
    if (existing.type === 'login') {
      if (typeof patch.username === 'string') existing.username = patch.username;
      if (typeof patch.password === 'string') existing.password = patch.password;
      if (Array.isArray(patch.urls)) {
        existing.urls = (patch.urls as LoginUrl[]).filter((u) => u.url.trim().length > 0);
      }
    } else if (existing.type === 'alias') {
      if (typeof patch.aliasEmail === 'string') existing.aliasEmail = patch.aliasEmail.trim();
      if (typeof patch.forwardTo === 'string') existing.forwardTo = patch.forwardTo;
      if (typeof patch.website === 'string') existing.website = patch.website;
      if (typeof patch.enabled === 'boolean') existing.enabled = patch.enabled;
    } else if (existing.type === 'credit_card') {
      if (typeof patch.cardholderName === 'string') existing.cardholderName = patch.cardholderName;
      if (typeof patch.cardNumber === 'string') existing.cardNumber = patch.cardNumber;
      if (typeof patch.expiry === 'string') existing.expiry = patch.expiry;
      if (typeof patch.cvv === 'string') existing.cvv = patch.cvv;
    }
    existing.updatedAt = now;
    vault.updatedAt = now;
    return structuredClone(existing);
  }

  deleteEntry(id: string): boolean {
    const vault = this.#requireUnlocked();
    const idx = vault.entries.findIndex((e) => e.id === id);
    if (idx === -1) return false;
    vault.entries.splice(idx, 1);
    vault.updatedAt = new Date().toISOString();
    return true;
  }

  duplicateEntry(id: string): VaultEntry {
    const vault = this.#requireUnlocked();
    const existing = vault.entries.find((e) => e.id === id);
    if (!existing) {
      throw new Error(`Entry not found: ${id}`);
    }
    const now = new Date().toISOString();
    const copy: VaultEntry = {
      ...structuredClone(existing),
      id: generateId(),
      title: `${existing.title} (Copy)`,
      createdAt: now,
      updatedAt: now,
    };
    vault.entries.push(copy);
    vault.updatedAt = now;
    return structuredClone(copy);
  }

  searchEntries(query: string, folderId?: string | null): VaultEntry[] {
    const q = query.trim().toLowerCase();
    return this.#requireUnlocked()
      .entries.filter((entry) => {
        if (folderId !== undefined && entry.folderId !== folderId) {
          return false;
        }
        if (!q) return true;
        if (entry.title.toLowerCase().includes(q)) return true;
        if (entry.notes.toLowerCase().includes(q)) return true;
        if (entry.type === 'login') {
          if (entry.username.toLowerCase().includes(q)) return true;
          if (entry.urls.some((u) => u.url.toLowerCase().includes(q))) return true;
        } else if (entry.type === 'alias') {
          if (entry.aliasEmail.toLowerCase().includes(q)) return true;
          if (entry.website.toLowerCase().includes(q)) return true;
        } else if (entry.type === 'credit_card') {
          if (entry.cardholderName.toLowerCase().includes(q)) return true;
          if (entry.cardNumber.slice(-4).includes(q)) return true;
        }
        return false;
      })
      .map((e) => structuredClone(e));
  }

  findMatchingLogins(pageUrl: string): LoginEntry[] {
    const vault = this.#requireUnlocked();
    return vault.entries
      .filter((entry): entry is LoginEntry => {
        if (entry.type !== 'login' || entry.trashed) return false;
        return matchOrigin(pageUrl, entry.urls).matched;
      })
      .map((e) => structuredClone(e));
  }

  getHealthReport(): VaultHealthReport {
    const logins = this.#requireUnlocked().entries.filter(
      (e): e is LoginEntry => e.type === 'login' && !e.trashed,
    );
    const issues: HealthIssue[] = [];
    const passwordCounts = new Map<string, LoginEntry[]>();
    const dupKeys = new Map<string, LoginEntry[]>();

    let weakCount = 0;

    for (const entry of logins) {
      const strength = estimatePasswordStrength(entry.password);
      if (strength.level === 'weak') {
        weakCount += 1;
        issues.push({
          entryId: entry.id,
          title: entry.title,
          username: entry.username,
          kind: 'weak',
          detail: strength.warnings[0] ?? 'Weak password detected.',
        });
      }

      if (entry.password.length > 0) {
        const list = passwordCounts.get(entry.password) ?? [];
        list.push(entry);
        passwordCounts.set(entry.password, list);
      }

      const primaryUrl = entry.urls[0]?.url.trim().toLowerCase() ?? '';
      const dupKey = `${primaryUrl}::${entry.username.trim().toLowerCase()}`;
      const dupList = dupKeys.get(dupKey) ?? [];
      dupList.push(entry);
      dupKeys.set(dupKey, dupList);
    }

    let reusedCount = 0;
    for (const group of passwordCounts.values()) {
      if (group.length > 1) {
        reusedCount += group.length;
        for (const entry of group) {
          issues.push({
            entryId: entry.id,
            title: entry.title,
            username: entry.username,
            kind: 'reused',
            detail: `Password is reused across ${group.length} logins.`,
          });
        }
      }
    }

    let duplicateCount = 0;
    for (const group of dupKeys.values()) {
      if (group.length > 1) {
        duplicateCount += group.length;
        for (const entry of group) {
          issues.push({
            entryId: entry.id,
            title: entry.title,
            username: entry.username,
            kind: 'duplicate',
            detail: `Appears to duplicate ${group.length - 1} other login(s).`,
          });
        }
      }
    }

    return {
      totalLogins: logins.length,
      weakCount,
      reusedCount,
      duplicateCount,
      issues,
    };
  }

  #requireUnlocked(): VaultData {
    if (!this.#vault) {
      throw new Error('Vault is locked.');
    }
    return this.#vault;
  }
}
