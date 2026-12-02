import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { chromium, webkit, devices } from 'playwright';

// Real deployed kininaru script, real browser input; only device APIs are stubbed.
const remote = process.env.TIMER_URL || (process.argv.includes('--prod') ? 'https://rummikub-timer.zou3tokirin3.workers.dev' : null);
const server = remote ? null : createServer(async (_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(await readFile(process.env.TIMER_HTML || new URL('../index.html', import.meta.url)));
});
if (server) await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = remote || `http://127.0.0.1:${server.address().port}`;
try {
  for (const [name, engine, options] of [
    ['Chromium', chromium, devices['Desktop Chrome']],
    ['Mac WebKit', webkit, devices['Desktop Safari']],
    ['iPhone WebKit', webkit, devices['iPhone SE']],
  ]) {
    if (process.env.TIMER_BROWSER && !name.toLowerCase().includes(process.env.TIMER_BROWSER.toLowerCase())) continue;
    const browser = await engine.launch();
    try {
      const page = await browser.newPage(options);
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.addInitScript(() => {
        localStorage.setItem('rkTimer', JSON.stringify({ limit: 60, players: 4, tick: true, voice: true, penalty: true }));
        const attachShadow = Element.prototype.attachShadow;
        Element.prototype.attachShadow = function (options) {
          const root = attachShadow.call(this, options);
          if (this.localName === 'kininaru-box') window.feedbackShadow = root;
          return root;
        };
        window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
        Object.defineProperty(window, 'speechSynthesis', { value: { cancel() {}, addEventListener() {}, getVoices: () => [], speak() {} } });
        window.tones = [];
        window.fakeNow = 100000;
        Date.now = () => window.fakeNow;
        const interval = window.setInterval;
        window.setInterval = (fn, ms, ...args) => {
          if (ms === 100) window.timerTick = fn;
          return interval(fn, ms, ...args);
        };
        window.AudioContext = class {
          currentTime = 0; destination = {};
          resume() { return Promise.resolve(); }
          createGain() { return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} }; }
          createOscillator() {
            const oscillator = { frequency: {}, connect() {}, stop() {}, start() { window.tones.push(oscillator.frequency.value); } };
            return oscillator;
          }
        };
      });
      const widget = page.waitForResponse((response) => response.url().includes('/widget/v1.js') && response.ok());
      await page.goto(url);
      await widget;
      await page.waitForFunction(() => window.Kininaru && document.querySelector('kininaru-box'));
      const activate = async (locator) => options.hasTouch ? locator.tap() : locator.click();
      const at = async (x, y) => options.hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
      let turns = 0;
      const expectTurn = async () => {
        turns++;
        assert.match(await page.locator('#status').textContent(), new RegExp(`プレイヤー${(turns - 1) % 4 + 1}`), `${name}: turn ${turns}`);
        const tones = await page.evaluate(() => window.tones.filter((hz) => hz === 523 || hz === 784));
        assert.deepEqual(tones, Array.from({ length: turns }, () => [523, 784]).flat(), `${name}: one pass sound per gesture`);
      };
      await activate(page.locator('#tile'));
      await expectTurn();
      await activate(page.locator('#digits'));
      await expectTurn();
      await at(20, 180);
      await expectTurn();
      await activate(page.locator('#pause'));
      assert.equal(await page.locator('#tile').getAttribute('data-state'), 'paused');
      await activate(page.locator('#tile'));
      await expectTurn();
      await activate(page.locator('#settings-open'));
      await activate(page.locator('#sheet-title'));
      await at(4, 180);
      await activate(page.locator('#feedback-slot kininaru-box'));
      assert.equal(await page.evaluate(() => window.feedbackShadow.querySelector('dialog').open), true);
      await page.keyboard.press('Escape');
      assert.equal(await page.evaluate(() => window.feedbackShadow.querySelector('dialog').open), false);
      assert.equal(await page.locator('#settings-dialog').evaluate((d) => d.open), true);
      await activate(page.locator('#settings-close'));
      assert.equal(await page.locator('#settings-dialog').evaluate((d) => d.open), false);
      await at(20, 180);
      await expectTurn();
      await page.evaluate(() => { window.fakeNow += 61000; window.timerTick(); });
      assert.equal(await page.locator('#tile').getAttribute('data-state'), 'expired');
      await activate(page.locator('#tile'));
      await expectTurn();
      await page.setViewportSize({ width: 812, height: 375 });
      await activate(page.locator('#digits'));
      await expectTurn();
      await at(90, 300);
      await expectTurn();
      console.log(`${name}: normal clicks/taps, modal close, pause, expiry and landscape passed at ${url}`);
      // A page/widget listener must not swallow the table click on its bubble path.
      await page.evaluate(() => {
        document.querySelector('main').addEventListener('click', (event) => event.stopPropagation(), { once: true });
      });
      await activate(page.locator('#tile'));
      await expectTurn();
      // Reproduce the missing compatibility click path without mocking touch.
      // A capturing listener drops only the click; native touchend must still pass.
      if (options.hasTouch) {
        await page.evaluate(() => {
          document.addEventListener('click', (event) => event.stopImmediatePropagation(), { capture: true, once: true });
        });
        await activate(page.locator('#tile'));
        await expectTurn();
      }
      assert.deepEqual(errors, [], `${name}: script errors`);
      console.log(`${name}: ${turns} turns and pass sounds passed with real kininaru at ${url}`);
    } finally { await browser.close(); }
  }
} finally { server?.close(); }
