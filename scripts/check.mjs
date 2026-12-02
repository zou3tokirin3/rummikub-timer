import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const html = readFileSync('index.html', 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
if (scripts.length !== 1) throw new Error('Expected one inline script');
mkdirSync('.checks', { recursive: true });
for (const [i, match] of scripts.entries()) {
  new Function(match[1]);
  writeFileSync(`.checks/inline-${i}.js`, match[1]);
}
execFileSync('pnpm', ['exec', 'biome', 'check', '.checks', 'scripts', 'tests'], { stdio: 'inherit' });
console.log('Inline JavaScript syntax: OK');
