import test from 'node:test';
import assert from 'node:assert/strict';
import { VaultSession } from '../../packages/vault-core/src/index.ts';

const TEST_CRYPTO = { iterations: 100_000 };

test('VaultSession supports create, CRUD, search, lock, and unlock round-trip', async () => {
  const session = new VaultSession(TEST_CRYPTO);
  const env = await session.create('CorrectHorse!BatteryStaple99');
  assert.equal(session.isUnlocked, true);
  assert.equal(env.format, 'passkit-vault-envelope');

  const work = session.addFolder('Work');
  const gh = session.addLogin({
    title: 'GitHub',
    username: 'alice@example.com',
    password: 'StrongPassword!98765',
    urls: [{ url: 'https://github.com/login' }],
    folderId: work.id,
    favourite: true,
    notes: '2FA enabled',
  });
  session.addSecureNote({
    title: 'Recovery info',
    notes: 'Stored offline',
    folderId: work.id,
  });

  assert.equal(session.searchEntries('github').length, 1);
  assert.equal(session.searchEntries('', work.id).length, 2);
  assert.equal(session.findMatchingLogins('https://github.com/settings').length, 1);
  assert.equal(session.findMatchingLogins('https://evil-github.com/login').length, 0);

  const dup = session.duplicateEntry(gh.id);
  assert.notEqual(dup.id, gh.id);
  assert.match(dup.title, /Copy/);

  const savedEnvelope = await session.save();
  session.lock();
  assert.equal(session.isUnlocked, false);
  assert.throws(() => session.listEntries(), /locked/i);

  const reloaded = new VaultSession(TEST_CRYPTO);
  await reloaded.unlock(savedEnvelope, 'CorrectHorse!BatteryStaple99');
  assert.equal(reloaded.listEntries().length, 3);
  assert.equal(reloaded.listFolders().length, 1);
});

test('VaultSession health report detects weak, reused, and duplicate logins', async () => {
  const session = new VaultSession(TEST_CRYPTO);
  await session.create('MasterPass!Strong2026');

  session.addLogin({
    title: 'Site A',
    username: 'user@example.com',
    password: 'password123',
    urls: [{ url: 'https://a.example.com' }],
  });
  session.addLogin({
    title: 'Site A Dup',
    username: 'user@example.com',
    password: 'password123',
    urls: [{ url: 'https://a.example.com' }],
  });

  const report = session.getHealthReport();
  assert.equal(report.totalLogins, 2);
  assert.equal(report.weakCount, 2);
  assert.equal(report.reusedCount, 2);
  assert.equal(report.duplicateCount, 2);
});
