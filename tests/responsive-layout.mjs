import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { chromium, webkit } from 'playwright';
import { cacheExternalResponses } from './network-cache.mjs';
import { installSilentDevices } from './silent-devices.mjs';

const variant = 'responsive';
const dir = `/tmp/rummikub-size/${variant}`;
await mkdir(dir, { recursive: true });
const server = createServer(async (_, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(await readFile('index.html'));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = process.env.TIMER_URL || `http://127.0.0.1:${server.address().port}`;
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      for (const [width, height] of [[375, 667], [320, 568], [1546, 868], [812, 375]]) {
        const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
        if (!process.env.TIMER_URL) await cacheExternalResponses(page);
        await page.addInitScript(installSilentDevices);
        await page.addInitScript(() => {
          localStorage.setItem('rkTimer', JSON.stringify({ limit: 120, players: 4, tick: false, voice: false }));
          window.fakeNow = 100000;
          Date.now = () => window.fakeNow;
          window.setInterval = fn => { window.timerTick = fn; return 1; };
        });
        await page.goto(url);
        await page.evaluate(() => document.fonts.ready);
        await page.locator('#tile').click();
        await page.waitForFunction(() => document.getElementById('tile').dataset.state === 'running');
        await page.emulateMedia({ reducedMotion: 'reduce' });
        for (let sec = 120; sec >= 0; sec--) {
          if (sec < 120) await page.evaluate(() => { window.fakeNow += 1000; window.timerTick(); });
          await page.evaluate(() => {
            const tile = document.querySelector('#tile').getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(document.querySelector('#digit-face'));
            const d = range.getBoundingClientRect();
            const overlap = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
            if (!(d.left >= tile.left + 8 && d.right <= tile.right - 8 && d.top >= tile.top && d.bottom <= tile.bottom)) throw Error('Digits overflow');
            const targets = [...document.querySelectorAll('.corner:not([hidden]),#feedback-hint,#player-marker')];
            if (targets.some(el => overlap(d, el.getBoundingClientRect()))) throw Error('Digits overlap controls or player');
            const hint = document.querySelector('#feedback-hint').getBoundingClientRect();
            if (overlap(hint, tile) || document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight) throw Error('Page overflow or hint overlap');
          }).catch(e => { throw Error(`${variant} ${engine.name()} ${width}x${height} ${sec}s: ${e.message}`); });
          if ([120, 60, 45, 30, 10, 5, 0].includes(sec)) {
            await page.screenshot({ path: `${dir}/${engine.name()}-${width}x${height}-${sec}s.png` });
          }
        }
        assert.equal(await page.locator('body').getAttribute('data-phase'), 'expired');
        console.log(`${variant} ${engine.name()} ${width}x${height}: 121 states fit`);
        await page.close();
      }
    } finally { await browser.close(); }
  }
} finally { server.close(); }
console.log(`Screenshots: ${dir}`);
