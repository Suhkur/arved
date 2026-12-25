const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

test('no data-i18n attribute leaks as visible text', () => {
  // Attribute must always be inside a tag: preceded on its line by '<' with no '>' after it
  for (const line of html.split('\n')) {
    const idx = line.indexOf('data-i18n=');
    if (idx === -1) continue;
    const before = line.slice(0, idx);
    assert.ok(before.lastIndexOf('<') > before.lastIndexOf('>'),
      `stray data-i18n outside a tag: ${line.trim()}`);
  }
});

test('i18n keys identical across RU/ET/EN and all data-i18n keys exist', () => {
  const blocks = {};
  for (const lang of ['ru', 'et', 'en']) {
    const m = html.match(new RegExp(`\\b${lang}:\\s*\\{([\\s\\S]*?)\\n            \\}`));
    assert.ok(m, `missing ${lang} block`);
    blocks[lang] = new Set([...m[1].matchAll(/^\s*(\w+):/gm)].map(x => x[1]));
    // inline keys on shared lines
    for (const x of m[1].matchAll(/[,{]\s*(\w+):/g)) blocks[lang].add(x[1]);
  }
  assert.deepStrictEqual([...blocks.et].sort(), [...blocks.ru].sort());
  assert.deepStrictEqual([...blocks.en].sort(), [...blocks.ru].sort());
  for (const [, key] of html.matchAll(/data-i18n="(\w+)"/g)) {
    assert.ok(blocks.ru.has(key), `data-i18n key missing from dictionaries: ${key}`);
  }
});
