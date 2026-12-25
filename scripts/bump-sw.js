/* ------------------------------------------------------------------
   Arved — derive the service worker cache VERSION from file contents.

   VERSION in sw.js is `arved-<hash>`, where the hash covers every
   precached file plus sw.js itself (with the VERSION value blanked,
   so rewriting it does not change the hash). Same content -> same
   version, any shipped change -> new version, so a release can no
   longer forget the bump: `npm run build` runs this, and
   test/sw-version.test.js fails if VERSION is stale.

   Usage: node scripts/bump-sw.js   (or `npm run bump-sw`)
   ------------------------------------------------------------------ */
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const VERSION_RE = /(const VERSION = ')[^']*(')/;

function parsePrecacheUrls(swSource) {
    const block = swSource.match(/const PRECACHE_URLS = \[([\s\S]*?)\];/);
    if (!block) throw new Error('PRECACHE_URLS not found in sw.js');
    return [...block[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
}

/* './' is the app root document, i.e. index.html; hash each file once. */
function precacheFiles(swSource) {
    const files = parsePrecacheUrls(swSource).map(url => {
        const rel = url.replace(/^\.\//, '');
        return rel === '' ? 'index.html' : rel;
    });
    return [...new Set(files)].sort();
}

function computeVersion(rootDir) {
    const swSource = fs.readFileSync(path.join(rootDir, 'sw.js'), 'utf8');
    const hash = crypto.createHash('sha256');

    for (const rel of precacheFiles(swSource)) {
        hash.update(rel);
        hash.update('\0');
        hash.update(fs.readFileSync(path.join(rootDir, rel)));
        hash.update('\0');
    }
    // sw.js logic changes must also bust the cache; blank VERSION so
    // the hash is stable across the rewrite it produces.
    hash.update('sw.js\0');
    hash.update(swSource.replace(VERSION_RE, '$1$2'));

    return `arved-${hash.digest('hex').slice(0, 12)}`;
}

function currentVersion(swSource) {
    const m = swSource.match(/const VERSION = '([^']*)'/);
    return m ? m[1] : null;
}

/* Returns { changed, from, to }; writes sw.js only when stale. */
function bumpSwVersion(rootDir) {
    const swPath = path.join(rootDir, 'sw.js');
    const swSource = fs.readFileSync(swPath, 'utf8');
    const from = currentVersion(swSource);
    const to = computeVersion(rootDir);
    if (from === to) return { changed: false, from, to };
    if (!VERSION_RE.test(swSource)) throw new Error('VERSION line not found in sw.js');
    fs.writeFileSync(swPath, swSource.replace(VERSION_RE, `$1${to}$2`));
    return { changed: true, from, to };
}

if (require.main === module) {
    const rootDir = path.join(__dirname, '..');
    const { changed, from, to } = bumpSwVersion(rootDir);
    console.log(changed
        ? `sw.js VERSION: ${from} -> ${to}`
        : `sw.js VERSION already up to date (${to})`);
}

module.exports = { computeVersion, currentVersion, bumpSwVersion, precacheFiles };
