import type { VaultEnvelope } from '../../shared-types/src/index.ts';

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  userId: string;
  email: string;
}

export interface RemoteVaultRecord {
  user_id: string;
  vault_id: string;
  envelope: VaultEnvelope;
  revision: number;
  updated_at: string;
}

export type PushResult =
  | { ok: true; revision: number }
  | { ok: false; reason: 'conflict'; remote: RemoteVaultRecord | null };

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export class SupabaseSyncClient {
  #baseUrl: string;
  #anonKey: string;
  #session: AuthSession | null = null;

  constructor(config: SupabaseConfig) {
    this.#baseUrl = normalizeBaseUrl(config.url);
    this.#anonKey = config.anonKey.trim();
  }

  get isConfigured(): boolean {
    return this.#baseUrl.startsWith('https://') && this.#anonKey.length > 0;
  }

  get session(): AuthSession | null {
    return this.#session;
  }

  setSession(session: AuthSession | null): void {
    this.#session = session;
  }

  async signUp(email: string, password: string): Promise<AuthSession | null> {
    this.#assertConfigured();
    const res = await fetch(`${this.#baseUrl}/auth/v1/signup`, {
      method: 'POST',
      headers: this.#headers(false),
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json().catch(() => ({})) as Record<string, unknown>;
    if (!res.ok) {
      throw new Error(String(data.msg ?? data.error_description ?? data.error ?? 'Sign up failed.'));
    }
    if (typeof data.access_token === 'string' && data.user && typeof data.user === 'object') {
      const user = data.user as Record<string, unknown>;
      const session: AuthSession = {
        accessToken: data.access_token,
        refreshToken: String(data.refresh_token ?? ''),
        userId: String(user.id ?? ''),
        email: String(user.email ?? email),
      };
      this.#session = session;
      return session;
    }
    // Email confirmation may be enabled in Supabase Auth settings.
    return null;
  }

  async signIn(email: string, password: string): Promise<AuthSession> {
    this.#assertConfigured();
    const res = await fetch(`${this.#baseUrl}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: this.#headers(false),
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json().catch(() => ({})) as Record<string, unknown>;
    if (!res.ok) {
      throw new Error(String(data.error_description ?? data.msg ?? data.error ?? 'Invalid email or password.'));
    }
    const user = (data.user ?? {}) as Record<string, unknown>;
    const session: AuthSession = {
      accessToken: String(data.access_token ?? ''),
      refreshToken: String(data.refresh_token ?? ''),
      userId: String(user.id ?? ''),
      email: String(user.email ?? email),
    };
    this.#session = session;
    return session;
  }

  async signOut(): Promise<void> {
    if (!this.#session || !this.isConfigured) {
      this.#session = null;
      return;
    }
    try {
      await fetch(`${this.#baseUrl}/auth/v1/logout`, {
        method: 'POST',
        headers: this.#headers(true),
      });
    } finally {
      this.#session = null;
    }
  }

  async pullVault(): Promise<RemoteVaultRecord | null> {
    const s = this.#requireSession();
    const url = `${this.#baseUrl}/rest/v1/vaults?user_id=eq.${encodeURIComponent(s.userId)}&select=*`;
    const res = await fetch(url, {
      method: 'GET',
      headers: this.#headers(true),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Failed to fetch remote vault (${res.status}): ${text}`);
    }
    const rows = (await res.json()) as RemoteVaultRecord[];
    return rows[0] ?? null;
  }

  async pushVault(envelope: VaultEnvelope, expectedRevision: number | null): Promise<PushResult> {
    const s = this.#requireSession();
    const now = new Date().toISOString();

    if (expectedRevision === null) {
      const res = await fetch(`${this.#baseUrl}/rest/v1/vaults`, {
        method: 'POST',
        headers: {
          ...this.#headers(true),
          Prefer: 'return=representation',
        },
        body: JSON.stringify({
          user_id: s.userId,
          vault_id: envelope.vaultId,
          envelope,
          revision: 1,
          updated_at: now,
        }),
      });
      if (res.status === 409) {
        return { ok: false, reason: 'conflict', remote: await this.pullVault() };
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`Failed to create remote vault (${res.status}): ${text}`);
      }
      return { ok: true, revision: 1 };
    }

    const nextRevision = expectedRevision + 1;
    const url =
      `${this.#baseUrl}/rest/v1/vaults?user_id=eq.${encodeURIComponent(s.userId)}` +
      `&revision=eq.${expectedRevision}`;
    const res = await fetch(url, {
      method: 'PATCH',
      headers: {
        ...this.#headers(true),
        Prefer: 'return=representation',
      },
      body: JSON.stringify({
        vault_id: envelope.vaultId,
        envelope,
        revision: nextRevision,
        updated_at: now,
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Failed to sync remote vault (${res.status}): ${text}`);
    }
    const rows = (await res.json()) as RemoteVaultRecord[];
    if (rows.length === 0) {
      return { ok: false, reason: 'conflict', remote: await this.pullVault() };
    }
    return { ok: true, revision: nextRevision };
  }

  #headers(withAuth: boolean): Record<string, string> {
    const h: Record<string, string> = {
      apikey: this.#anonKey,
      'Content-Type': 'application/json',
    };
    if (withAuth && this.#session) {
      h.Authorization = `Bearer ${this.#session.accessToken}`;
    } else if (this.#anonKey.startsWith('eyJ')) {
      // Legacy JWT anon keys may be passed as Bearer; new sb_publishable_ keys use apikey header only.
      h.Authorization = `Bearer ${this.#anonKey}`;
    }
    return h;
  }

  #assertConfigured(): void {
    if (!this.isConfigured) {
      throw new Error('Supabase URL and anon key are not configured.');
    }
  }

  #requireSession(): AuthSession {
    this.#assertConfigured();
    if (!this.#session) {
      throw new Error('Not signed in to Supabase.');
    }
    return this.#session;
  }
}
