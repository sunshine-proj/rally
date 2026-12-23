#!/usr/bin/env node
/**
 * Headless smoke test: serves dist/, loads every map, starts a race, drives
 * for a few seconds and saves screenshots + a console-error report.
 *
 *   npm run build && npm run smoke            # all maps
 *   npm run smoke -- alpine nordic            # selected maps
 *
 * Screenshots go to $SMOKE_OUT (default: ./smoke-out, git-ignored).
 * Browser: $CHROME_PATH, else Playwright's cached Chromium, else system chrome.
 * Exit code 1 if any page error / console error occurred.
 */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { extname, join } from 'node:path';
import { chromium } from 'playwright-core';

const root = new URL('../dist/', import.meta.url).pathname;
const out = process.env.SMOKE_OUT ?? new URL('../smoke-out/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
if (!existsSync(join(root, 'index.html'))) {
  console.error('dist/ missing — run `npm run build` first');
  process.exit(2);
}

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const pw = join(homedir(), '.cache/ms-playwright');
  if (existsSync(pw)) {
    for (const d of readdirSync(pw).filter((n) => n.startsWith('chromium-')).sort().reverse()) {
      for (const sub of ['chrome-linux64/chrome', 'chrome-linux/chrome', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium']) {
        const p = join(pw, d, sub);
        if (existsSync(p)) return p;
      }
    }
  }
  for (const p of ['/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']) if (existsSync(p)) return p;
  return undefined;
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = createServer((req, res) => {
  let p = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'index.html');
  if (!existsSync(p)) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'content-type': MIME[extname(p)] ?? 'application/octet-stream' }).end(readFileSync(p));
});
await new Promise((r) => server.listen(0, r));
const port = server.address().port;

const wanted = process.argv.slice(2);
const browser = await chromium.launch({
  executablePath: findChrome(),
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`);
});

await page.goto(`http://localhost:${port}/`);
await page.waitForFunction(() => window.__driftline?.game?.currentState === 'menu', null, { timeout: 120000 });
const maps = await page.evaluate(() => window.__driftline.game.constructor && Array.from(document.querySelectorAll('.card .cn b')).map((b) => b.textContent));
console.log('maps in menu:', maps.join(', '));

const ids = ['alpine', 'nordic', 'africa', 'losangeles', 'latvia'].filter((id) => wanted.length === 0 || wanted.includes(id));
for (const id of ids) {
  const t0 = Date.now();
  await page.evaluate((id) => window.__driftline.game.loadMap(id), id);
  await page.waitForFunction(() => window.__driftline.game.currentState === 'menu', null, { timeout: 120000 });
  const loadMs = Date.now() - t0;
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(out, `${id}-menu.png`) });
  await page.evaluate(() => window.__driftline.game.startRace());
  await page.waitForFunction(() => window.__driftline.game.currentState === 'racing', null, { timeout: 20000 });
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(3500);
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(400);
  await page.keyboard.up('KeyD');
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(out, `${id}-race.png`) });
  await page.keyboard.up('KeyW');
  const speed = await page.evaluate(() => Number(document.getElementById('h-speed')?.textContent ?? 0));
  console.log(`${id}: generated in ${loadMs} ms, speed after 4.5 s = ${speed} km/h`);
  await page.evaluate(() => window.__driftline.game.toMenu());
}

await browser.close();
server.close();
if (errors.length) {
  console.error(`\n${errors.length} error(s):\n` + [...new Set(errors)].join('\n'));
  process.exit(1);
}
console.log(`\nOK — screenshots in ${out}`);
