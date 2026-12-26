import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Real fetched responses only: fonts and the deployed feedback widget. Nothing is fabricated.
const external = /^https:\/\/(?:fonts\.googleapis\.com|fonts\.gstatic\.com|kininaru\.zou3tokirin3\.workers\.dev)\//;
const diskDirectory = process.env.RUM_NET_CACHE_DIR;
const memory = new Map();
const stops = new WeakMap();

function key(url) {
  return createHash('sha256').update(url).digest('hex');
}

async function fromDisk(url) {
  if (!diskDirectory) return undefined;
  try {
    const saved = JSON.parse(await readFile(join(diskDirectory, `${key(url)}.json`), 'utf8'));
    return { status: saved.status, headers: saved.headers, body: Buffer.from(saved.body, 'base64') };
  } catch {
    return undefined;
  }
}

async function save(url, entry) {
  memory.set(url, entry);
  if (!diskDirectory) return;
  try {
    await mkdir(diskDirectory, { recursive: true });
    const file = join(diskDirectory, `${key(url)}.json`);
    const temporary = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    await writeFile(temporary, JSON.stringify({ status: entry.status, headers: entry.headers, body: entry.body.toString('base64') }));
    await rename(temporary, file);
  } catch { /* The cache is only an optimization. */ }
}

export async function cacheExternalResponses(page) {
  const handler = async (route) => {
    const request = route.request();
    const url = request.url();
    if (request.method() !== 'GET') {
      await route.continue();
      return;
    }
    let entry = memory.get(url) || await fromDisk(url);
    if (entry) {
      await route.fulfill(entry);
      return;
    }
    let response;
    try {
      response = await route.fetch();
    } catch {
      await route.continue();
      return;
    }
    if (!response.ok()) {
      await route.fulfill({ response });
      return;
    }
    const headers = { ...response.headers() };
    delete headers['content-encoding'];
    delete headers['content-length'];
    entry = { status: response.status(), headers, body: await response.body() };
    await save(url, entry);
    await route.fulfill(entry);
  };
  await page.route(external, handler);
  stops.set(page, () => page.unroute(external, handler));
}

export async function stopExternalCache(page) {
  const stop = stops.get(page);
  if (!stop) return;
  stops.delete(page);
  await stop();
}
