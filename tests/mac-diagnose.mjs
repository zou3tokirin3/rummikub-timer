import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { chromium, webkit } from 'playwright';

// Optional Mac-only diagnosis: headed browsers, real audio/speech, cached profiles.
const dir = '/tmp/rummikub-mac';
await mkdir(dir, { recursive: true });
const results = [];
for (const [name, engine, channel] of [['Chrome', chromium, 'chrome'], ['WebKit', webkit]]) {
  const context = await engine.launchPersistentContext(`${dir}/${name}-profile`, {
    channel, headless: false, viewport: { width: 1280, height: 900 }, serviceWorkers: 'block',
  });
  try {
    await context.addInitScript(() => {
      window.diagnosticTones = []; window.diagnosticClicks = []; window.diagnosticErrors = [];
      window.addEventListener('error', (event) => window.diagnosticErrors.push(event.message));
      window.addEventListener('unhandledrejection', (event) => window.diagnosticErrors.push(String(event.reason)));
      document.addEventListener('click', (event) => window.diagnosticClicks.push({ target: event.target.id || event.target.tagName, trusted: event.isTrusted }), true);
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (Audio) {
        const create = Audio.prototype.createOscillator;
        Audio.prototype.createOscillator = function (...args) {
          const oscillator = create.apply(this, args), start = oscillator.start;
          oscillator.start = function (...times) { window.diagnosticTones.push(oscillator.frequency.value); return start.apply(this, times); };
          return oscillator;
        };
      }
    });
    const page = await context.newPage();
    for (const url of [
      'https://rummikub-timer.zou3tokirin3.workers.dev',
      pathToFileURL('/Users/tkc/orca/workspaces/rummikub-timer/seafan/index.html').href,
      pathToFileURL(`${process.cwd()}/index.html`).href,
    ]) {
      await page.goto(url);
      await page.evaluate(() => {
        try { localStorage.setItem('rkTimer', JSON.stringify({ limit: 60, players: 4, tick: true, voice: true, penalty: true })); }
        catch (error) { window.diagnosticErrors.push(String(error)); }
      });
      await page.reload(); // Warm cache; no service worker is registered.
      const points = await page.evaluate(() => {
        const tile = document.getElementById('tile').getBoundingClientRect();
        const center = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
        return [
          ['tile face', tile.left + 30, tile.top + 53, 1], ['digits', ...center('digits'), 1],
          ['engraving', tile.left + 42, tile.top + 26, 1], ['guide', tile.right - 70, tile.bottom - 25, 1],
          ['background top', 120, 180, 1], ['background bottom', 120, innerHeight - 120, 1],
          ['near pause', 70, 35, 1], ['near settings', innerWidth - 70, 35, 1], ['near reset', innerWidth - 70, innerHeight - 35, 1],
          ['status', ...center('status'), 1], ['pause button', 39, 39, 0],
          ['settings button', ...center('settings-open'), 0], ['reset button', ...center('reset'), 0],
        ];
      });
      for (const [label, x, y, expected] of points) {
        const before = await page.evaluate(([px, py]) => {
          const element = document.elementFromPoint(px, py), style = getComputedStyle(element);
          return { top: `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''}${element.className ? `.${String(element.className).replaceAll(' ', '.')}` : ''}`, pointerEvents: style.pointerEvents, zIndex: style.zIndex,
            sounds: window.diagnosticTones.filter((hz) => hz === 523).length, state: document.getElementById('tile').dataset.state };
        }, [x, y]);
        await page.mouse.click(x, y);
        const after = await page.evaluate(() => ({ status: document.getElementById('status').textContent, state: document.getElementById('tile').dataset.state, sounds: window.diagnosticTones.filter((hz) => hz === 523).length, event: window.diagnosticClicks.at(-1), errors: window.diagnosticErrors }));
        results.push({ browser: name, url, label, x, y, top: before.top, pointerEvents: before.pointerEvents, zIndex: before.zIndex, expected, passSounds: after.sounds - before.sounds, ...after });
        if (label === 'settings button') await page.locator('#settings-close').click();
      }
      await page.screenshot({ path: `${dir}/${name}-${url.startsWith('https') ? 'production' : url.includes('seafan') ? 'old-file' : 'fixed-file'}.png` });
      console.log(`${name}: ${url}; errors: ${JSON.stringify(await page.evaluate(() => window.diagnosticErrors))}`);
    }
  } finally { await context.close(); }
}
await writeFile(`${dir}/hit-map.json`, JSON.stringify(results, null, 2));
const table = ['| Browser | URL | Place | Top element | Expected / pass sounds | Status |', '|---|---|---|---|---|---|', ...results.map((r) => `| ${r.browser} | ${r.url.startsWith('https') ? 'public' : r.url.includes('seafan') ? 'old file' : 'fixed file'} | ${r.label} | ${r.top} | ${r.expected} / ${r.passSounds} | ${r.status} |`)];
await writeFile(`${dir}/hit-map.md`, table.join('\n'));
console.log(`Hit map: ${dir}/hit-map.md`);
