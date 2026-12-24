import test from 'node:test';
import assert from 'node:assert/strict';
import { matchOrigin, inspectOriginSafety } from '../../packages/domain-matching/src/index.ts';

test('matchOrigin matches exact scheme, host, and port', () => {
  const saved = [{ url: 'https://github.com/login' }];
  const ok = matchOrigin('https://github.com/settings/profile', saved);
  assert.equal(ok.matched, true);
  assert.equal(ok.kind, 'exact');

  const diffPort = matchOrigin('https://github.com:8443/login', saved);
  assert.equal(diffPort.matched, false);
});

test('matchOrigin blocks wrong domains, subdomains, and lookalikes', () => {
  const saved = [{ url: 'https://example.com' }];
  assert.equal(matchOrigin('https://evil-example.com', saved).matched, false);
  assert.equal(matchOrigin('https://example.com.evil.org', saved).matched, false);
  assert.equal(matchOrigin('https://sub.example.com', saved).matched, false);
});

test('matchOrigin blocks HTTPS to HTTP downgrade and userinfo URLs', () => {
  const saved = [{ url: 'https://bank.example.com' }];
  assert.equal(matchOrigin('http://bank.example.com', saved).matched, false);
  assert.equal(matchOrigin('https://bank.example.com@evil.org', saved).matched, false);
});

test('matchOrigin and inspectOriginSafety warn on punycode/IDN domains', () => {
  const saved = [{ url: 'https://xn--e1afmkfd.xn--p1ai' }];
  const res = matchOrigin('https://xn--e1afmkfd.xn--p1ai/login', saved);
  assert.equal(res.matched, true);
  assert.ok(res.warnings.some((w) => /punycode/i.test(w)));

  const warnings = inspectOriginSafety('http://insecure.example.com');
  assert.ok(warnings.some((w) => /HTTP/i.test(w)));
});
