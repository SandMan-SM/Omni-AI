const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { verifiedServiceLibrary } = require('../scripts/verified-service-library.cjs');

test('the catalog adds only verified public URLs from the deployed Git blob', t => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'service-library-test-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
  git('init', '--quiet');
  const root = path.join(repo, 'site');
  fs.mkdirSync(path.join(root, 'lib'), { recursive: true });
  const file = path.join(root, 'lib/service-articles.json');
  const row = { slug: 'first', title: 'First story', description: 'A published article.', date: '2026-12-01', tags: ['Guide'] };
  fs.writeFileSync(file, JSON.stringify({ brand: 'Paper', archivePath: '/newsletter', articles: [
    row, { ...row, slug: 'draft', status: 'draft' }, { ...row, slug: 'special', url: '/posts/special' },
  ] }));
  git('add', 'site');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'Fixture');
  const commit = git('rev-parse', 'HEAD');
  fs.writeFileSync(file, 'working-copy draft');
  const proof = { commit, urls: ['https://example.org/posts/special'] };
  const result = verifiedServiceLibrary(root, 'example.org', proof);
  assert.deepEqual(result.articles.map(p => p.path), ['/posts/special']);
  for (const url of ['/posts/missing', '/newsletter/draft', 'https://other.org/posts/special']) {
    assert.throws(() => verifiedServiceLibrary(root, 'example.org', { commit, urls: [url] }));
  }
});
