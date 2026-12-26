import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const jobs = [
  { name: 'acceptance', file: 'tests/acceptance.mjs' },
  { name: 'interaction (Chromium)', file: 'tests/interaction.mjs', env: { TIMER_BROWSER: 'Chromium' } },
  { name: 'interaction (Mac WebKit)', file: 'tests/interaction.mjs', env: { TIMER_BROWSER: 'Mac' } },
  { name: 'interaction (iPhone WebKit)', file: 'tests/interaction.mjs', env: { TIMER_BROWSER: 'iPhone' } },
  { name: 'visual-preview', file: 'tests/visual-preview.mjs' },
  { name: 'responsive-layout', file: 'tests/responsive-layout.mjs' },
];

const createdCache = !process.env.RUM_NET_CACHE_DIR;
const cacheDirectory = process.env.RUM_NET_CACHE_DIR || await mkdtemp(join(tmpdir(), 'rummikub-net-'));
const children = new Set();
let interrupted = false;

function labelLines(name, text) {
  return text.split('\n').filter(Boolean).map((line) => `[${name}] ${line}\n`).join('');
}

function run(job) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [job.file], {
      env: { ...process.env, RUM_NET_CACHE_DIR: cacheDirectory, ...job.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    children.add(child);
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => { stderr += `${error.message}\n`; });
    child.on('close', (code, signal) => {
      children.delete(child);
      if (stdout) process.stdout.write(labelLines(job.name, stdout));
      if (stderr) process.stderr.write(labelLines(job.name, stderr));
      resolve({ name: job.name, code, signal });
    });
  });
}

function stopChildren() {
  if (interrupted) return;
  interrupted = true;
  process.exitCode = 130;
  for (const child of children) child.kill('SIGTERM');
  setTimeout(() => {
    for (const child of children) child.kill('SIGKILL');
  }, 3000).unref();
}

process.on('SIGINT', stopChildren);
process.on('SIGTERM', stopChildren);

try {
  const results = await Promise.all(jobs.map(run));
  const failed = results.filter((result) => result.code !== 0 || result.signal);
  if (failed.length) {
    console.error(`Failed test jobs: ${failed.map((result) => `${result.name} (${result.signal || `exit ${result.code}`})`).join(', ')}`);
    process.exitCode = interrupted ? 130 : 1;
  } else if (!interrupted) {
    console.log(`All ${results.length} test jobs passed.`);
  }
} finally {
  if (createdCache) await rm(cacheDirectory, { recursive: true, force: true });
}
