import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { cacheExternalResponses, stopExternalCache } from './network-cache.mjs';
const browser = await chromium.launch();
const shots = '/tmp/rummikub-shots';
await mkdir(shots, { recursive: true });
const widgetUrl = 'https://kininaru.zou3tokirin3.workers.dev/widget/v1.js';
async function setup(saved, widgetSource) {
  const page = await browser.newPage({ viewport: { width: 375, height: 900 } });
  await cacheExternalResponses(page);
  await page.route(widgetUrl, (route) => widgetSource ? route.fulfill({ contentType: 'application/javascript', body: widgetSource }) : route.abort());
  await page.route('**/v1/items', (route) => { throw new Error(`Unexpected report submission: ${route.request().url()}`); });
  await page.addInitScript((value) => {
    const attachShadow = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (options) {
      const root = attachShadow.call(this, options);
      if (this.localName === 'kininaru-box') window.feedbackShadow = root;
      return root;
    };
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
async function setting(page, selector) {
  await page.locator('#settings-open').click();
  await page.locator(selector).click();
  await page.locator('#settings-close').click();
}
const page = await setup();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
await page.screenshot({ path: `${shots}/375-idle.png` });
await setting(page, '[data-setting="players"] [data-value="3"]');
await page.locator('#tile').click();
assert.match(await page.locator('#status').textContent(), /プレイヤー1/);
assert.equal(await page.evaluate(() => window.events.filter((e) => e.speech === 'プレイヤー1、どうぞ').length), 1);
await page.screenshot({ path: `${shots}/375-running.png` });
await advance(page, 10.2);
assert.equal(await page.locator('#digits').textContent(), '50');
await page.screenshot({ path: `${shots}/375-running.png` });
const savedSettings = await page.evaluate(() => localStorage.getItem('rkTimer'));
const storageWrites = await page.evaluate(() => window.storageWrites);
for (const selector of ['[data-setting="limit"] [data-value="60"]', '[data-setting="players"] [data-value="3"]']) {
  await setting(page, selector);
  assert.equal(await page.locator('#tile').getAttribute('data-state'), 'running');
  assert.equal(await page.locator('#digits').textContent(), '50');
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
assert.equal(await page.locator('#digits').textContent(), '20');
await advance(page, 21);
await page.screenshot({ path: `${shots}/375-expired.png` });
assert.equal(await page.locator('#digits').textContent(), '0');
assert.match(await page.locator('#status').textContent(), /山から3枚/);
for (const player of [2, 3, 1, 2]) { await page.locator('#tile').click(); assert.match(await page.locator('#status').textContent(), new RegExp(`プレイヤー${player}`)); }
assert.equal(await page.evaluate(() => window.events.filter((e) => e.hz === 523).length), 5);
await page.locator('#reset').click(); await page.locator('#tile').click(); assert.match(await page.locator('#status').textContent(), /プレイヤー1/);
await setting(page, '[data-setting="limit"] [data-value="90"]'); await page.locator('#tile').click();
await page.evaluate(() => { window.events = []; }); await advance(page, 60);
assert.equal(await page.evaluate(() => window.events.some((e) => e.speech === 'のこり30秒')), false);
await setting(page, '[data-setting="limit"] [data-value="60"]'); await page.locator('#tile').click();
await page.evaluate(() => { window.events = []; });
for (const step of [29, 1, 20, 5]) await advance(page, step);
for (const hz of [640, 820, 1000, 1250]) assert.equal(await page.evaluate((f) => window.events.some((e) => e.hz === f), hz), true);
await setting(page, '[data-toggle="voice"]'); await setting(page, '[data-toggle="tick"]'); await page.locator('#tile').click();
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
for (const [width, height] of [[375, 900], [812, 375], [1280, 900]]) {
  await page.setViewportSize({ width, height });
  await setting(page, '[data-setting="limit"] [data-value="120"]');
  await page.locator('#tile').click();
  let baseline;
  for (let sec = 120; sec >= 0; sec--) {
    if (sec < 120) await advance(page, 1);
    const metrics = await page.evaluate(() => {
      for (const animation of document.getAnimations()) {
        if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish();
      }
      const d = document.getElementById('digits');
      const a = d.getBoundingClientRect(), b = document.getElementById('tile').getBoundingClientRect();
      const range = document.createRange(); range.selectNodeContents(d);
      const text = range.getBoundingClientRect();
      return { text: d.textContent, fits: text.left >= b.left + 8 && text.right <= b.right - 8 && text.top >= b.top && text.bottom <= b.bottom,
        box: [a.width, a.height, a.left + a.width / 2 - b.left, a.top + a.height / 2 - b.top].map((n) => Math.round(n * 10) / 10), font: getComputedStyle(d).fontSize };
    });
    assert.equal(metrics.text, sec < 60 ? String(sec) : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`);
    assert.equal(metrics.fits, true, `${width}px ${sec} fits`);
    baseline ??= metrics;
    assert.deepEqual(metrics.box, baseline.box, `${width}px ${sec} stable box`);
    assert.equal(metrics.font, baseline.font, `${width}px ${sec} stable font`);
    if (sec === 5 && width === 375) await page.screenshot({ path: `${shots}/375-five-seconds.png` });
  }
  await page.locator('#reset').click();
  await page.locator('#tile').click();
  await advance(page, 75);
  if (width === 1280) await page.screenshot({ path: `${shots}/desktop.png` });
  if (height === 375) await page.screenshot({ path: `${shots}/landscape.png` });
  await page.locator('#tile').click();
  assert.equal(await page.evaluate(() => {
    const rects = [...document.querySelectorAll('.corner')].filter((b) => !b.hidden).map((b) => b.getBoundingClientRect());
    return rects.every((a, i) => a.width >= 44 && a.height >= 44 && a.left >= 0 && a.right <= innerWidth && a.top >= 0 && a.bottom <= innerHeight && rects.every((b, j) => i === j || a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top));
  }), true, `corner buttons fit at ${width}x${height}`);
}
await page.setViewportSize({ width: 375, height: 900 });
await page.locator('#settings-open').click();
await page.screenshot({ path: `${shots}/375-settings.png` });
await page.keyboard.press('Escape');
assert.equal(await page.locator('#settings-dialog').evaluate((d) => d.open), false);
const surface = await setup({ limit: 60, players: 3, tick: true, penalty: true, voice: true });
for (const [index, point] of [[0, { x: 20, y: 200 }], [1, { x: 350, y: 700 }], [2, { x: 180, y: 800 }]]) {
  await surface.mouse.click(point.x, point.y);
  assert.match(await surface.locator('#status').textContent(), new RegExp(`プレイヤー${index + 1}`));
}
await surface.locator('#settings-open').click();
await surface.locator('#sheet-title').click();
await surface.locator('dialog footer').click();
await surface.mouse.click(5, 200); // Modal backdrop must not pass a turn.
assert.match(await surface.locator('#status').textContent(), /プレイヤー3/);
await surface.keyboard.press('Escape');
await surface.locator('#pause').click();
assert.equal(await surface.locator('#tile').getAttribute('data-state'), 'paused');
await surface.mouse.click(30, 600);
assert.match(await surface.locator('#status').textContent(), /プレイヤー1/);
await surface.close();
const invalid = await setup({ limit: -1, players: '4', tick: 'false', penalty: null, voice: 0 });
assert.equal(await invalid.locator('#digits').textContent(), '1:00');
assert.equal(await invalid.locator('[data-toggle="voice"]').getAttribute('aria-checked'), 'true');
assert.equal(await invalid.locator('[data-setting="players"] [data-value="0"]').getAttribute('aria-pressed'), 'true');
const restored = await setup({ limit: 120, players: 4, tick: false, penalty: false, voice: true });
assert.equal(await restored.locator('#digits').textContent(), '2:00');
await restored.locator('#tile').click(); await advance(restored, 90);
assert.equal(await restored.evaluate(() => window.events.some((e) => e.speech === 'のこり30秒')), false);
await stopExternalCache(restored);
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
// Use the deployed widget unchanged; never submit a report from this test.
const widgetRequest = await browser.newContext();
const response = await widgetRequest.request.get(widgetUrl);
assert.equal(response.ok(), true);
const feedback = await setup({ limit: 60, players: 3, tick: true, penalty: true, voice: true }, await response.text());
await widgetRequest.close();
await feedback.locator('#tile').click();
await feedback.locator('#settings-open').click();
await feedback.waitForFunction(() => window.Kininaru && document.querySelector('#feedback-slot kininaru-box'));
assert.equal(await feedback.evaluate(() => window.feedbackShadow.querySelector('.fab') === null), true);
await feedback.screenshot({ path: `${shots}/375-settings.png` });
await feedback.locator('#feedback-slot kininaru-box').click();
assert.equal(await feedback.evaluate(() => window.feedbackShadow.querySelector('dialog').open), true);
await feedback.evaluate(() => window.feedbackShadow.querySelector('textarea').focus());
await feedback.keyboard.type('表示について気になったところ');
await feedback.evaluate(() => window.feedbackShadow.querySelector('[data-kind="trouble"]').click());
assert.match(await feedback.locator('#status').textContent(), /プレイヤー1/);
await feedback.screenshot({ path: `${shots}/375-kininaru.png` });
await feedback.keyboard.press('Escape');
assert.equal(await feedback.evaluate(() => window.feedbackShadow.querySelector('dialog').open), false);
assert.equal(await feedback.locator('#settings-dialog').evaluate((d) => d.open), true);
assert.match(await feedback.locator('#status').textContent(), /プレイヤー1/);
await feedback.locator('#settings-close').click();
assert.match(await feedback.locator('#status').textContent(), /プレイヤー1/);
await feedback.mouse.click(20, 200);
assert.match(await feedback.locator('#status').textContent(), /プレイヤー2/);
await feedback.close();
await browser.close();
console.log(`Acceptance checks passed: broad surface, modal isolation, corner bounds, turns, pause, absolute time, sounds, speech, storage, 363 digit bounds; screenshots: ${shots}`);
