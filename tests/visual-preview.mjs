import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { webkit, devices } from 'playwright';
import { cacheExternalResponses } from './network-cache.mjs';

const variant = process.env.VARIANT || 'final';
const dir = `/tmp/rummikub-fun/${variant}`;
await mkdir(dir, { recursive: true });
const remote = process.env.TIMER_URL;
const server = remote ? null : createServer(async (_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(await readFile(`${process.cwd()}/index.html`));
});
if (server) await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = remote || `http://127.0.0.1:${server.address().port}`;
const browser = await webkit.launch();
try {
  const page = await browser.newPage({ ...devices['iPhone SE'], viewport: { width: 375, height: 812 }, deviceScaleFactor: 1 });
  if (!remote) await cacheExternalResponses(page);
  await page.addInitScript(() => {
    localStorage.setItem('rkTimer', JSON.stringify({ limit: 60, players: 4, tick: true, voice: false, penalty: true }));
    window.fakeNow = 100000; Date.now = () => window.fakeNow;
    window.setInterval = (fn, ms) => { if (ms === 100) window.timerTick = fn; return 1; };
    window.AudioContext = class {
      currentTime = 0; destination = {};
      resume() { return Promise.resolve(); }
      createGain() { return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} }; }
      createOscillator() { return { frequency: {}, connect() {}, start() {}, stop() {} }; }
    };
    Object.defineProperty(window, 'speechSynthesis', { value: { cancel() {}, addEventListener() {}, getVoices: () => [], speak() {} } });
  });
  await page.goto(url);
  await page.waitForFunction(() => window.Kininaru);
  await page.evaluate(() => document.fonts.ready);
  await page.locator('#tile').tap();
  await page.waitForFunction(() => document.getElementById('tile').dataset.state === 'running');
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime))
    .map((animation) => animation.finished.catch(() => {}))));
  await page.screenshot({ path: `${dir}/375-running.png` });
  for (const [seconds, phase, scale] of [[30, 'warning', '1.14'], [20, 'urgent', '1.28'], [5, 'final', '1.42']]) {
    await page.evaluate((step) => { window.fakeNow += step * 1000; window.timerTick(); }, seconds);
    assert.equal(await page.locator('body').getAttribute('data-phase'), phase);
    assert.equal(await page.locator('body').evaluate((body) => getComputedStyle(body).getPropertyValue('--digit-scale')), scale);
  }
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime))
    .map((animation) => animation.finished.catch(() => {}))));
  await page.screenshot({ path: `${dir}/375-five-seconds.png` });
  await page.evaluate(() => { window.fakeNow += 5000; window.timerTick(); });
  assert.equal(await page.locator('#tile').evaluate((tile) => tile.classList.contains('shake')), true);
  await page.waitForTimeout(160);
  await page.screenshot({ path: `${dir}/375-expired.png` });
  await page.locator('#tile').tap();
  await page.waitForTimeout(100);
  await page.screenshot({ path: `${dir}/375-handoff.png` });
  assert.match(await page.locator('#status').textContent(), /プレイヤー2/);
  assert.equal(await page.locator('#player-marker').textContent(), 'P2');
  // Check every second at narrow phone, phone, landscape and desktop widths.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const [width, height] of [[320, 568], [375, 812], [812, 375], [1280, 900]]) {
    await page.setViewportSize({ width, height });
    await page.locator('#tile').tap();
    assert.equal(await page.evaluate(() => {
      const hint = document.getElementById('feedback-hint').getBoundingClientRect();
      const targets = [document.getElementById('tile'), ...document.querySelectorAll('.corner:not([hidden])')];
      return hint.left >= 0 && hint.right <= innerWidth && hint.top >= 0 && hint.bottom <= innerHeight
        && targets.every((element) => {
          const rect = element.getBoundingClientRect();
          return hint.right <= rect.left || hint.left >= rect.right || hint.bottom <= rect.top || hint.top >= rect.bottom;
        });
    }), true, `${width}x${height}: feedback hint stays clear of tile and controls`);
    for (let sec = 60; sec >= 0; sec--) {
      if (sec < 60) await page.evaluate(() => { window.fakeNow += 1000; window.timerTick(); });
      const fits = await page.evaluate(() => {
        const d = document.getElementById('digits'), tile = document.getElementById('tile').getBoundingClientRect();
        const range = document.createRange(); range.selectNodeContents(d);
        const text = range.getBoundingClientRect();
        return text.left >= tile.left + 8 && text.right <= tile.right - 8 && text.top >= tile.top && text.bottom <= tile.bottom
          && document.documentElement.scrollWidth <= innerWidth;
      });
      assert.equal(fits, true, `${variant}: ${width}px, ${sec}s digits fit`);
    }
    assert.equal(await page.evaluate(() => document.getAnimations().filter((animation) => animation.playState === 'running').length), 0, 'reduced motion stops animation');
  }
  console.log(`${variant}: screenshots at ${dir}; 244 digit bounds and reduced-motion passed at ${url}`);
} finally { await browser.close(); server?.close(); }
