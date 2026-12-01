const { execFileSync } = require('node:child_process');

function sameHostPath(value, domain) {
  if (typeof value !== 'string' || !value || /[\\\s]/.test(value)) throw Error('invalid_service_library_path');
  const origin = 'https://' + domain;
  const url = new URL(value, origin);
  if (url.origin !== origin || url.username || url.password || url.search || url.hash) throw Error('invalid_service_library_path');
  return url.pathname;
}

// An operator supplies the exact commit and public URLs checked after release.
// Read the immutable Git blob so drafts or unrelated working-copy edits cannot enter the owner catalog.
function verifiedServiceLibrary(root, domain, proof) {
  if (!proof || !/^[a-f0-9]{40}$/.test(proof.commit) || !Array.isArray(proof.urls) || !proof.urls.length) {
    throw Error('invalid_service_library_proof');
  }
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  const prefix = git('rev-parse', '--show-prefix').trim();
  const library = JSON.parse(git('show', proof.commit + ':' + prefix + 'lib/service-articles.json'));
  if (typeof library.brand !== 'string' || !library.brand.trim() || !Array.isArray(library.articles)) throw Error('invalid_service_library');
  const archivePath = sameHostPath(library.archivePath || '/newsletter', domain).replace(/\/$/, '');
  const checked = new Set(proof.urls.map(url => sameHostPath(url, domain)));
  const articles = [];
  for (const item of library.articles) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.slug)) throw Error('invalid_service_library_slug');
    const path = sameHostPath(item.url || archivePath + '/' + item.slug, domain);
    if (!checked.has(path)) continue;
    if ((item.status && item.status !== 'published') || typeof item.title !== 'string' || !item.title.trim() ||
        typeof item.description !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(item.date) ||
        !Number.isFinite(Date.parse(item.date)) || !Array.isArray(item.tags)) throw Error('invalid_verified_service_article');
    articles.push({ slug: item.slug, title: item.title, description: item.description, date: item.date, tags: item.tags, path });
    checked.delete(path);
  }
  if (checked.size) throw Error('verified_service_urls_missing_from_release');
  return { brand: library.brand, archivePath, articles };
}

module.exports = { verifiedServiceLibrary };
