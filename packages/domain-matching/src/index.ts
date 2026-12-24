import type { OriginMatchResult } from '../../shared-types/src/index.ts';

const ALLOWED_PROTOCOLS = new Set(['https:', 'http:']);

export interface ParsedOriginInfo {
  origin: string;
  protocol: string;
  hostname: string;
  port: string;
  hasUserinfo: boolean;
  isPunycode: boolean;
  hasNonAscii: boolean;
}

export function parseOriginUrl(rawUrl: string): ParsedOriginInfo | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  if (!ALLOWED_PROTOCOLS.has(url.protocol)) {
    return null;
  }
  if (!url.hostname) {
    return null;
  }

  const hostname = url.hostname.toLowerCase();
  const isPunycode = hostname.split('.').some((label) => label.startsWith('xn--'));
  const hasNonAscii = /[^\x00-\x7F]/.test(trimmed);

  return {
    origin: url.origin.toLowerCase(),
    protocol: url.protocol,
    hostname,
    port: url.port,
    hasUserinfo: url.username.length > 0 || url.password.length > 0,
    isPunycode,
    hasNonAscii,
  };
}

/**
 * Inspects a candidate page URL and returns safety warnings for autofill UIs.
 */
export function inspectOriginSafety(pageUrl: string): string[] {
  const warnings: string[] = [];
  const parsed = parseOriginUrl(pageUrl);
  if (!parsed) {
    warnings.push('Invalid or unsupported URL scheme.');
    return warnings;
  }
  if (parsed.hasUserinfo) {
    warnings.push('URL contains embedded credentials (@), which can disguise the real host.');
  }
  if (parsed.isPunycode) {
    warnings.push('Domain uses punycode (IDN) encoding — verify it is not a lookalike site.');
  }
  if (parsed.protocol === 'http:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
    warnings.push('Connection is unencrypted HTTP.');
  }
  return warnings;
}

/**
 * Strict exact-origin matcher used by autofill extensions and mobile providers.
 * - Matches only exact protocol + hostname + effective port.
 * - Rejects userinfo URLs (`https://user@host`).
 * - Blocks HTTPS -> HTTP protocol downgrades.
 * - Flags punycode / IDN domains with warnings so the UI requires extra scrutiny.
 */
export function matchOrigin(
  pageUrl: string,
  savedUrls: ReadonlyArray<{ url: string }>,
): OriginMatchResult {
  const page = parseOriginUrl(pageUrl);
  if (!page) {
    return {
      matched: false,
      kind: 'none',
      matchedUrl: null,
      warnings: ['Invalid or unsupported page URL.'],
      reason: 'unsupported_page_url',
    };
  }

  if (page.hasUserinfo) {
    return {
      matched: false,
      kind: 'none',
      matchedUrl: null,
      warnings: ['Page URL contains embedded userinfo (@) and is blocked for autofill.'],
      reason: 'userinfo_blocked',
    };
  }

  const warnings: string[] = [];
  if (page.isPunycode) {
    warnings.push('Domain uses punycode (IDN) encoding — double-check the address bar before filling.');
  }

  for (const saved of savedUrls) {
    const candidate = parseOriginUrl(saved.url);
    if (!candidate || candidate.hasUserinfo) continue;

    // Explicit downgrade guard
    if (candidate.protocol === 'https:' && page.protocol === 'http:') {
      continue;
    }

    if (candidate.origin === page.origin) {
      return {
        matched: true,
        kind: 'exact',
        matchedUrl: saved.url,
        warnings,
        reason: 'exact_origin_match',
      };
    }
  }

  return {
    matched: false,
    kind: 'none',
    matchedUrl: null,
    warnings,
    reason: 'origin_mismatch',
  };
}
