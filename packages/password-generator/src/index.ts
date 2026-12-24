import type {
  PasswordStrengthLevel,
  PasswordStrengthResult,
} from '../../shared-types/src/index.ts';

const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const LOWER_ALL = 'abcdefghijklmnopqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const UPPER_ALL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const DIGITS = '23456789';
const DIGITS_ALL = '0123456789';
const SYMBOLS = '!@#$%^&*()-_=+[]{}.,?';

const WORDLIST = [
  'anchor', 'autumn', 'beacon', 'breeze', 'bridge', 'cactus', 'canvas', 'castle',
  'cedar', 'cinder', 'cipher', 'clover', 'comet', 'copper', 'coral', 'crater',
  'dawn', 'delta', 'drift', 'ember', 'falcon', 'fern', 'fjord', 'flint',
  'forest', 'frost', 'garden', 'geyser', 'glacier', 'granite', 'harbor', 'hazel',
  'hollow', 'horizon', 'indigo', 'island', 'ivory', 'jasper', 'juniper', 'kettle',
  'lantern', 'larch', 'laurel', 'linen', 'lotus', 'magnet', 'maple', 'marble',
  'meadow', 'meteor', 'mosaic', 'nebula', 'nectar', 'nickel', 'nimbus', 'north',
  'oasis', 'obsidian', 'ocean', 'olive', 'onyx', 'orchid', 'osprey', 'oxygen',
  'pebble', 'pepper', 'petal', 'phoenix', 'pine', 'planet', 'plaza', 'pocket',
  'prism', 'quartz', 'quiver', 'raven', 'redwood', 'reef', 'ridge', 'ripple',
  'river', 'saffron', 'sierra', 'silver', 'slate', 'solstice', 'spark', 'spruce',
  'summit', 'sunset', 'sylvan', 'tempo', 'thistle', 'timber', 'topaz', 'torrent',
  'trail', 'tundra', 'umber', 'valley', 'velvet', 'verge', 'violet', 'voyage',
  'walnut', 'willow', 'winter', 'wren', 'zenith', 'zephyr',
] as const;

export interface PasswordOptions {
  length?: number;
  lowercase?: boolean;
  uppercase?: boolean;
  digits?: boolean;
  symbols?: boolean;
  excludeAmbiguous?: boolean;
}

export interface PassphraseOptions {
  words?: number;
  separator?: string;
  capitalize?: boolean;
  includeNumber?: boolean;
}

/**
 * Rejection-sampled CSPRNG integer in [0, max) with zero modulo bias.
 */
export function secureRandomInt(max: number): number {
  if (!Number.isInteger(max) || max <= 0) {
    throw new Error(`max must be a positive integer, received ${max}`);
  }
  const range = 0x1_0000_0000;
  const limit = range - (range % max);
  const buf = new Uint32Array(1);
  while (true) {
    globalThis.crypto.getRandomValues(buf);
    const value = buf[0]!;
    if (value < limit) {
      return value % max;
    }
  }
}

function shuffleInPlace<T>(items: T[]): void {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = secureRandomInt(i + 1);
    const tmp = items[i]!;
    items[i] = items[j]!;
    items[j] = tmp;
  }
}

export function generatePassword(options: PasswordOptions = {}): string {
  const length = options.length ?? 20;
  const useLower = options.lowercase ?? true;
  const useUpper = options.uppercase ?? true;
  const useDigits = options.digits ?? true;
  const useSymbols = options.symbols ?? true;
  const excludeAmbiguous = options.excludeAmbiguous ?? true;

  if (!Number.isInteger(length) || length < 8 || length > 128) {
    throw new Error('Password length must be an integer between 8 and 128.');
  }

  const groups: string[] = [];
  if (useLower) groups.push(excludeAmbiguous ? LOWER : LOWER_ALL);
  if (useUpper) groups.push(excludeAmbiguous ? UPPER : UPPER_ALL);
  if (useDigits) groups.push(excludeAmbiguous ? DIGITS : DIGITS_ALL);
  if (useSymbols) groups.push(SYMBOLS);

  if (groups.length === 0) {
    throw new Error('At least one character group must be enabled.');
  }

  const alphabet = groups.join('');
  const chars: string[] = [];

  // Ensure every enabled group appears at least once.
  for (const group of groups) {
    chars.push(group[secureRandomInt(group.length)]!);
  }

  while (chars.length < length) {
    chars.push(alphabet[secureRandomInt(alphabet.length)]!);
  }

  shuffleInPlace(chars);
  return chars.join('');
}

export function generatePassphrase(options: PassphraseOptions = {}): string {
  const wordCount = options.words ?? 5;
  const separator = options.separator ?? '-';
  const capitalize = options.capitalize ?? true;
  const includeNumber = options.includeNumber ?? true;

  if (!Number.isInteger(wordCount) || wordCount < 3 || wordCount > 12) {
    throw new Error('Passphrase word count must be an integer between 3 and 12.');
  }

  const chosen: string[] = [];
  for (let i = 0; i < wordCount; i += 1) {
    const raw = WORDLIST[secureRandomInt(WORDLIST.length)]!;
    chosen.push(capitalize ? raw[0]!.toUpperCase() + raw.slice(1) : raw);
  }

  if (includeNumber) {
    const digitIndex = secureRandomInt(chosen.length);
    chosen[digitIndex] = `${chosen[digitIndex]!}${secureRandomInt(90) + 10}`;
  }

  return chosen.join(separator);
}

const COMMON_WEAK_PATTERNS = [
  'password',
  '123456',
  'qwerty',
  'admin',
  'letmein',
  'welcome',
  'passkit',
];

export function estimatePasswordStrength(password: string): PasswordStrengthResult {
  const warnings: string[] = [];

  if (password.length === 0) {
    return {
      score: 0,
      entropyBits: 0,
      level: 'weak',
      warnings: ['Password is empty.'],
    };
  }

  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigits = /[0-9]/.test(password);
  const hasSymbols = /[^a-zA-Z0-9]/.test(password);

  let pool = 0;
  if (hasLower) pool += 26;
  if (hasUpper) pool += 26;
  if (hasDigits) pool += 10;
  if (hasSymbols) pool += 32;

  let entropyBits = password.length * Math.log2(Math.max(pool, 1));
  const lower = password.toLowerCase();

  if (password.length < 12) {
    warnings.push('Use at least 12 characters for stronger protection.');
  }
  if ((hasLower ? 1 : 0) + (hasUpper ? 1 : 0) + (hasDigits ? 1 : 0) + (hasSymbols ? 1 : 0) < 2) {
    warnings.push('Mix character types (letters, digits, symbols) or use a longer passphrase.');
  }
  if (COMMON_WEAK_PATTERNS.some((p) => lower.includes(p))) {
    warnings.push('Contains a commonly guessed word or pattern.');
    entropyBits = Math.min(entropyBits, 35);
  }
  if (/(.)\1{2,}/.test(password)) {
    warnings.push('Contains repeated characters.');
    entropyBits *= 0.85;
  }

  const rounded = Math.round(entropyBits);
  let score = 0;
  let level: PasswordStrengthLevel = 'weak';
  if (rounded >= 80) {
    score = 4;
    level = 'very_strong';
  } else if (rounded >= 60) {
    score = 3;
    level = 'strong';
  } else if (rounded >= 40) {
    score = 2;
    level = 'fair';
  } else if (rounded >= 24) {
    score = 1;
    level = 'weak';
  }

  return {
    score,
    entropyBits: rounded,
    level,
    warnings,
  };
}
