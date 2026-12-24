export type EntryType = 'login' | 'alias' | 'credit_card' | 'secure_note';

export interface LoginUrl {
  url: string;
  label?: string;
}

export interface VaultEntryBase {
  id: string;
  type: EntryType;
  title: string;
  folderId: string | null;
  favourite: boolean;
  trashed?: boolean;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface LoginEntry extends VaultEntryBase {
  type: 'login';
  username: string;
  password: string;
  urls: LoginUrl[];
}

export interface AliasEntry extends VaultEntryBase {
  type: 'alias';
  aliasEmail: string;
  forwardTo: string;
  website: string;
  enabled: boolean;
}

export interface CreditCardEntry extends VaultEntryBase {
  type: 'credit_card';
  cardholderName: string;
  cardNumber: string;
  expiry: string;
  cvv: string;
}

export interface SecureNoteEntry extends VaultEntryBase {
  type: 'secure_note';
}

export type VaultEntry = LoginEntry | AliasEntry | CreditCardEntry | SecureNoteEntry;

export interface VaultFolder {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface VaultData {
  schemaVersion: 1;
  vaultId: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  folders: VaultFolder[];
  entries: VaultEntry[];
}

export type KdfAlgorithm = 'PBKDF2-SHA256';

export interface KdfParams {
  algorithm: KdfAlgorithm;
  iterations: number;
  salt: string; // base64url
}

export interface EncryptedBlob {
  algorithm: 'AES-256-GCM';
  nonce: string; // base64url, 12 bytes
  ciphertext: string; // base64url (includes GCM auth tag)
}

export interface VaultEnvelope {
  format: 'passkit-vault-envelope';
  version: 1;
  vaultId: string;
  kdf: KdfParams;
  wrappedDek: EncryptedBlob;
  payload: EncryptedBlob;
  createdAt: string;
  updatedAt: string;
}

export type PasswordStrengthLevel = 'weak' | 'fair' | 'strong' | 'very_strong';

export interface PasswordStrengthResult {
  score: number; // 0..4
  entropyBits: number;
  level: PasswordStrengthLevel;
  warnings: string[];
}

export type OriginMatchKind = 'exact' | 'none';

export interface OriginMatchResult {
  matched: boolean;
  kind: OriginMatchKind;
  matchedUrl: string | null;
  warnings: string[];
  reason: string;
}

export interface HealthIssue {
  entryId: string;
  title: string;
  username: string;
  kind: 'weak' | 'reused' | 'duplicate';
  detail: string;
}

export interface VaultHealthReport {
  totalLogins: number;
  weakCount: number;
  reusedCount: number;
  duplicateCount: number;
  issues: HealthIssue[];
}
