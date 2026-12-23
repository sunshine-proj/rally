#!/usr/bin/env node
// Post-build: inject the list of built files + a content hash into dist/sw.js
// so the service worker precaches the entire app for offline play.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const dist = new URL('../dist/', import.meta.url).pathname;
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(p);
  }
};
walk(dist);

const hash = createHash('sha256');
const list = [];
for (const f of files.sort()) {
  const rel = relative(dist, f).split(sep).join('/');
  if (rel === 'sw.js') continue;
  hash.update(rel).update(readFileSync(f));
  list.push('./' + rel);
}
const version = hash.digest('hex').slice(0, 12);
const swPath = join(dist, 'sw.js');
const sw = readFileSync(swPath, 'utf8')
  .replace('__SW_VERSION__', version)
  .replace('/*__PRECACHE__*/ []', JSON.stringify(list));
writeFileSync(swPath, sw);
console.log(`sw.js: precaching ${list.length} files, version ${version}`);
