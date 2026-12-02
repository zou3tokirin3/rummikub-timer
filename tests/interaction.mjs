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
      const installDeviceStubs = () => {
        const fault = new URL(location.href).searchParams.get('test-effect-failure');
        localStorage.setItem('rkTimer', JSON.stringify({ limit: 60, players: fault === 'players-off' ? 0 : 4, tick: true, voice: true, penalty: true }));
        const attachShadow = Element.prototype.attachShadow;
        Element.prototype.attachShadow = function (options) {
          const root = attachShadow.call(this, options);
          if (this.localName === 'kininaru-box') window.feedbackShadow = root;
          return root;
        };
        window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
        const speechFailure = () => { if (fault === 'speech' || window.runtimeSpeechFailure) throw new Error('Speech device unavailable'); };
        Object.defineProperty(window, 'speechSynthesis', { value: { cancel: speechFailure, addEventListener: speechFailure, getVoices() { speechFailure(); return []; }, speak: speechFailure } });
        window.tones = [];
        window.inputLog = [];
        for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click']) {
          document.addEventListener(type, (event) => {
            window.inputLog.push({ type, target: event.target.id || event.target.tagName, x: event.clientX, y: event.clientY, trusted: event.isTrusted });
            if (window.inputLog.length > 100) window.inputLog.shift();
          }, true);
        }
        window.fakeNow = 100000;
        Date.now = () => window.fakeNow;
        const interval = window.setInterval;
        window.setInterval = (fn, ms, ...args) => {
          if (ms === 100) window.timerTick = fn;
          return interval(fn, ms, ...args);
        };
        window.AudioContext = class {
          constructor() { if (fault === 'audio') throw new Error('Audio device unavailable'); }
          currentTime = 0; destination = {};
          resume() { return fault === 'audio-resume' ? Promise.reject(new Error('Audio resume denied')) : Promise.resolve(); }
          createGain() { return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} }; }
          createOscillator() {
            const oscillator = { frequency: {}, connect() {}, stop() {}, start() { window.tones.push(oscillator.frequency.value); } };
            return oscillator;
          }
        };
        if (fault === 'wake') Object.defineProperty(navigator, 'wakeLock', { get() { throw new Error('Wake Lock unavailable'); } });
      };
      await page.addInitScript(installDeviceStubs);
      const widget = page.waitForResponse((response) => response.url().includes('/widget/v1.js') && response.ok());
      await page.goto(url);
      await widget;
      await page.waitForFunction(() => window.Kininaru && document.querySelector('kininaru-box'));
      const activate = async (locator) => options.hasTouch ? locator.tap() : locator.click();
      const at = async (x, y) => options.hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
      let turns = 0;
      const expectTurn = async () => {
        turns++;
        // Assert the visible outcome after browser input has been dispatched.
        try {
          await page.waitForFunction((player) => document.getElementById('status').textContent.includes(`プレイヤー${player}`), (turns - 1) % 4 + 1, { timeout: 3000 });
        } catch (error) {
          console.error(name, url, errors, await page.evaluate(() => ({ input: window.inputLog, focus: document.hasFocus(), dialog: document.getElementById('settings-dialog').open, status: document.getElementById('status').textContent })));
          throw error;
        }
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
      for (const fault of ['speech', 'speech-runtime', 'audio', 'audio-resume', 'wake', 'players-off']) {
        const failurePage = await browser.newPage(options);
        const failureErrors = [];
        failurePage.on('pageerror', (error) => failureErrors.push(error.message));
        await failurePage.addInitScript(installDeviceStubs);
        const failureUrl = new URL(url); failureUrl.searchParams.set('test-effect-failure', fault);
        await failurePage.goto(failureUrl.href);
        if (fault === 'speech-runtime') await failurePage.evaluate(() => { window.runtimeSpeechFailure = true; });
        for (const player of [1, 2]) {
          if (options.hasTouch) await failurePage.locator('#tile').tap();
          else await failurePage.locator('#tile').click();
          await failurePage.waitForFunction((text) => document.getElementById('status').textContent.includes(text), fault === 'players-off' ? `${player}ターン目` : `プレイヤー${player}`, { timeout: 3000 });
          assert.match(await failurePage.locator('#status').textContent(), new RegExp(fault === 'players-off' ? `${player}ターン目` : `プレイヤー${player}`), `${name}: ${fault} must not block turn ${player}`);
        }
        assert.equal(await failurePage.locator('#tile').getAttribute('data-state'), 'running');
        assert.deepEqual(failureErrors, [], `${name}: handled ${fault} failure`);
        await failurePage.close();
      }
      console.log(`${name}: speech, AudioContext, resume rejection and Wake Lock failures cannot block turns`);
    } finally { await browser.close(); }
  }
} finally { server?.close(); }
