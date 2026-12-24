import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generatePassword,
  generatePassphrase,
  estimatePasswordStrength,
  secureRandomInt,
} from '../../packages/password-generator/src/index.ts';

test('secureRandomInt stays within bounds', () => {
  for (let i = 0; i < 200; i += 1) {
    const val = secureRandomInt(17);
    assert.ok(val >= 0 && val < 17);
  }
  assert.throws(() => secureRandomInt(0));
  assert.throws(() => secureRandomInt(-5));
});

test('generatePassword includes all enabled character groups and respects length', () => {
  const pw = generatePassword({
    length: 24,
    lowercase: true,
    uppercase: true,
    digits: true,
    symbols: true,
  });
  assert.equal(pw.length, 24);
  assert.match(pw, /[a-z]/);
  assert.match(pw, /[A-Z]/);
  assert.match(pw, /[0-9]/);
  assert.match(pw, /[^a-zA-Z0-9]/);
});

test('generatePassword rejects invalid length or empty groups', () => {
  assert.throws(() => generatePassword({ length: 4 }));
  assert.throws(() =>
    generatePassword({
      lowercase: false,
      uppercase: false,
      digits: false,
      symbols: false,
    }),
  );
});

test('generatePassphrase returns requested word count and optional number', () => {
  const phrase = generatePassphrase({ words: 5, separator: '-', capitalize: true, includeNumber: true });
  const parts = phrase.split('-');
  assert.equal(parts.length, 5);
  assert.match(phrase, /\d{2}/);
  assert.match(parts[0]!, /^[A-Z]/);
});

test('estimatePasswordStrength grades weak vs strong passwords accurately', () => {
  const weak = estimatePasswordStrength('password123');
  assert.equal(weak.level, 'weak');
  assert.ok(weak.warnings.length > 0);

  const strong = estimatePasswordStrength(generatePassword({ length: 24 }));
  assert.equal(strong.level, 'very_strong');
  assert.equal(strong.score, 4);
});
