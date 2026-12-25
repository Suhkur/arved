/* Guards the service worker cache version: VERSION in sw.js must be
   the content hash scripts/bump-sw.js derives from the precached
   files. If this fails, a shipped file changed without a version
   bump — run `npm run build` (or `npm run bump-sw`) and commit sw.js. */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { computeVersion, currentVersion } = require('../scripts/bump-sw.js');

const rootDir = path.join(__dirname, '..');

test('sw.js VERSION matches the precache content hash', () => {
    const swSource = fs.readFileSync(path.join(rootDir, 'sw.js'), 'utf8');
    assert.equal(currentVersion(swSource), computeVersion(rootDir),
        'stale VERSION — run `npm run build` to bump it');
});
