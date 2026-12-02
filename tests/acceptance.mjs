import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
const browser = await chromium.launch();
const shots = '/tmp/rummikub-shots';
await mkdir(shots, { recursive: true });
async function setup(saved) {
  const page = await browser.newPage({ viewport: { width: 375, height: 900 } });
  await page.addInitScript((value) => {
    if (value) localStorage.setItem('rkTimer', JSON.stringify(value));
    window.events = []; window.fakeNow = 100000; window.resumeCount = 0; window.storageWrites = 0;
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (...args) { window.storageWrites++; return setItem.apply(this, args); };
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    Date.now = () => window.fakeNow;
    window.setInterval = (fn) => { window.timerTick = fn; return 1; };
    Object.defineProperty(window, 'speechSynthesis', { value: { cancel() {}, addEventListener() {}, getVoices: () => [{ lang: 'ja-JP', name: 'Japanese' }], speak: (u) => window.events.push({ speech: u.text, volume: u.volume, lang: u.lang }) } });
    window.AudioContext = class {
      currentTime = 0; destination = {};
      resume() { window.resumeCount++; return Promise.resolve(); }
      createGain() { return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} }; }
      createOscillator() { const o = { frequency: {}, connect() {}, start(t) { window.events.push({ hz: o.frequency.value, type: o.type, start: t }); }, stop() {} }; return o; }
    };
    Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => { window.events.push({ wake: 'request' }); return { release: async () => window.events.push({ wake: 'release' }) }; } } });
  }, saved);
  await page.goto(pathToFileURL(`${process.cwd()}/index.html`).href);
  return page;
}
async function advance(page, seconds) { await page.evaluate((s) => { window.fakeNow += s * 1000; window.timerTick(); }, seconds); }
const page = await setup();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
await page.screenshot({ path: `${shots}/375-idle.png` });
await page.locator('[data-setting="players"] [data-value="3"]').click();
await page.locator('#tile').click();
assert.match(await page.locator('#status').textContent(), /プレイヤー1/);
assert.equal(await page.evaluate(() => window.events.filter((e) => e.speech === 'プレイヤー1、どうぞ').length), 1);
await page.screenshot({ path: `${shots}/375-running.png` });
await advance(page, 10.2);
assert.equal(await page.locator('#digits').textContent(), '0:50');
const savedSettings = await page.evaluate(() => localStorage.getItem('rkTimer'));
const storageWrites = await page.evaluate(() => window.storageWrites);
for (const selector of ['[data-setting="limit"] [data-value="60"]', '[data-setting="players"] [data-value="3"]']) {
  await page.locator(selector).click();
  assert.equal(await page.locator('#tile').getAttribute('data-state'), 'running');
  assert.equal(await page.locator('#digits').textContent(), '0:50');
  assert.match(await page.locator('#status').textContent(), /プレイヤー1/);
  assert.equal(await page.evaluate(() => localStorage.getItem('rkTimer')), savedSettings);
  assert.equal(await page.evaluate(() => window.storageWrites), storageWrites);
}
await page.locator('#pause').click();
await page.screenshot({ path: `${shots}/375-paused.png` });
const utterances = await page.evaluate(() => window.events.filter((e) => e.speech).length);
await page.locator('#pause').focus(); await page.keyboard.press('Enter');
assert.match(await page.locator('#status').textContent(), /プレイヤー1/);
assert.equal(await page.evaluate(() => window.events.filter((e) => e.speech).length), utterances);
await page.keyboard.press('Space');
assert.equal(await page.locator('#tile').getAttribute('data-state'), 'paused');
await page.keyboard.press('Space');
assert.equal(await page.locator('#tile').getAttribute('data-state'), 'running');
await advance(page, 30);
assert.equal(await page.locator('#digits').textContent(), '0:20');
await advance(page, 21);
await page.screenshot({ path: `${shots}/375-expired.png` });
assert.equal(await page.locator('#digits').textContent(), '0:00');
assert.match(await page.locator('#status').textContent(), /山から3枚/);
for (const player of [2, 3, 1, 2]) { await page.locator('#tile').click(); assert.match(await page.locator('#status').textContent(), new RegExp(`プレイヤー${player}`)); }
assert.equal(await page.evaluate(() => window.events.filter((e) => e.hz === 523).length), 5);
await page.locator('#reset').click(); await page.locator('#next').click(); assert.match(await page.locator('#status').textContent(), /プレイヤー1/);
await page.locator('[data-setting="limit"] [data-value="90"]').click(); await page.locator('#tile').click();
await page.evaluate(() => { window.events = []; }); await advance(page, 60);
assert.equal(await page.evaluate(() => window.events.some((e) => e.speech === 'のこり30秒')), false);
await page.locator('[data-setting="limit"] [data-value="60"]').click(); await page.locator('#tile').click();
await page.evaluate(() => { window.events = []; });
for (const step of [29, 1, 20, 5]) await advance(page, step);
for (const hz of [640, 820, 1000, 1250]) assert.equal(await page.evaluate((f) => window.events.some((e) => e.hz === f), hz), true);
await page.locator('[data-toggle="voice"]').click(); await page.locator('[data-toggle="tick"]').click(); await page.locator('#tile').click();
await page.evaluate(() => { window.events = []; }); await advance(page, 50);
assert.equal(await page.evaluate(() => window.events.length), 0);
await advance(page, 5); for (let i = 0; i < 5; i++) await advance(page, 1);
assert.equal(await page.evaluate(() => window.events.filter((e) => e.hz === 1250).length), 5);
assert.equal(await page.evaluate(() => window.events.filter((e) => e.hz === 660).length), 2);
assert.equal(await page.evaluate(() => window.events.some((e) => e.speech)), false);
const sounds = await page.evaluate(() => window.events.filter((e) => e.hz).length);
await advance(page, 0);
assert.equal(await page.evaluate(() => window.events.filter((e) => e.hz).length), sounds);
assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('rkTimer')).voice), false);
for (const width of [375, 1280]) {
  await page.setViewportSize({ width, height: 900 });
  await page.locator('[data-setting="limit"] [data-value="120"]').click();
  for (let sec = 0; sec <= 120; sec++) {
    const fits = await page.evaluate((s) => {
      const d = document.getElementById('digits'); d.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      const a = d.getBoundingClientRect(), b = document.getElementById('tile').getBoundingClientRect();
      return a.left >= b.left + 8 && a.right <= b.right - 8 && a.top >= b.top && a.bottom <= b.bottom;
    }, sec); assert.equal(fits, true, `${width}px ${sec} fits`);
  }
  if (width === 1280) await page.screenshot({ path: `${shots}/desktop.png` });
}
const invalid = await setup({ limit: -1, players: '4', tick: 'false', penalty: null, voice: 0 });
assert.equal(await invalid.locator('#digits').textContent(), '1:00');
assert.equal(await invalid.locator('[data-toggle="voice"]').getAttribute('aria-checked'), 'true');
assert.equal(await invalid.locator('[data-setting="players"] [data-value="0"]').getAttribute('aria-pressed'), 'true');
const restored = await setup({ limit: 120, players: 4, tick: false, penalty: false, voice: true });
assert.equal(await restored.locator('#digits').textContent(), '2:00');
await restored.locator('#tile').click(); await advance(restored, 90);
assert.equal(await restored.evaluate(() => window.events.some((e) => e.speech === 'のこり30秒')), false);
await restored.context().setOffline(true);
await restored.reload();
assert.equal(await restored.locator('#digits').textContent(), '2:00');
await restored.setViewportSize({ width: 812, height: 375 });
assert.equal(await restored.evaluate(() => {
  const a = document.getElementById('digits').getBoundingClientRect(), b = document.getElementById('tile').getBoundingClientRect();
  return a.left >= b.left && a.right <= b.right;
}), true);
assert.deepEqual(errors, []);
for (const activation of ['touchend', 'click']) {
  const activationPage = await setup();
  await activationPage.evaluate((type) => {
    document.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch' }));
    document.dispatchEvent(new Event(type));
    document.dispatchEvent(new Event('touchend'));
    document.dispatchEvent(new Event('click'));
  }, activation);
  assert.equal(await activationPage.evaluate(() => window.resumeCount), 1);
  assert.equal(await activationPage.evaluate(() => window.events.filter((e) => e.volume === 0).length), 1);
  await activationPage.close();
}
await browser.close();
console.log(`Acceptance checks passed: turns, pause, absolute time, sounds, speech, storage, 242 digit bounds; screenshots: ${shots}`);
