// Shared E2E kit (DESIGN_SYSTEM.md §10, R6): real browsers, no dependencies.
//   Chromium / Chrome via the Chrome DevTools Protocol
//   Firefox via WebDriver BiDi
// A browser that is not installed is skipped. Override paths with CHROME_BIN / FIREFOX_BIN.
// Each tool's tests/e2e.test.mjs calls runE2e() with its own scenario.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));

/** file:// URL of a built app: apps/<name>.html */
export const appUrl = (name) => pathToFileURL(join(root, 'apps', name + '.html')).href;

function findBinary(envName, names) {
  if (process.env[envName] && existsSync(process.env[envName])) {
    return process.env[envName];
  }
  for (const directory of (process.env.PATH ?? '').split(delimiter)) {
    for (const name of names) {
      const candidate = join(directory, name);
      if (existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

export const CHROME = findBinary('CHROME_BIN', ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable', 'chrome']);
export const FIREFOX = findBinary('FIREFOX_BIN', ['firefox', 'firefox-esr']);

export function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

async function connect(url) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const socket = new WebSocket(url);
      await new Promise((resolve, reject) => {
        socket.onopen = resolve;
        socket.onerror = reject;
      });
      return socket;
    } catch {
      await sleep(150);
    }
  }
  throw new Error('Could not connect to ' + url);
}

function rpc(socket, onEvent = () => {}) {
  let id = 0;
  const pending = new Map();
  socket.onmessage = (message) => {
    const data = JSON.parse(message.data);
    if (data.id && pending.has(data.id)) {
      const { resolve, reject } = pending.get(data.id);
      pending.delete(data.id);
      if (data.error) {
        reject(new Error(typeof data.error === 'string' ? data.error + ': ' + data.message : JSON.stringify(data.error)));
      } else {
        resolve(data.result);
      }
    } else if (data.method) {
      onEvent(data);
    }
  };
  return (method, params = {}, extra = {}) => new Promise((resolve, reject) => {
    const messageId = ++id;
    pending.set(messageId, { resolve, reject });
    socket.send(JSON.stringify({ id: messageId, method, params, ...extra }));
  });
}

/* ---------- Chromium driver (CDP) ---------- */

export async function launchChromium(profile, downloads) {
  const port = await freePort();
  const proc = spawn(CHROME, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--window-size=1280,1000', 'about:blank'
  ], { stdio: 'ignore' });

  let targets = [];
  for (let attempt = 0; attempt < 100 && !targets.some((t) => t.type === 'page'); attempt += 1) {
    try {
      targets = await (await fetch('http://127.0.0.1:' + port + '/json')).json();
    } catch {
      await sleep(150);
    }
  }
  const page = targets.find((target) => target.type === 'page');
  const socket = await connect(page.webSocketDebuggerUrl);
  const errors = [];
  const send = rpc(socket, (event) => {
    if (event.method === 'Runtime.exceptionThrown') errors.push(event.params.exceptionDetails.exception?.description ?? event.params.exceptionDetails.text);
    if (event.method === 'Log.entryAdded' && event.params.entry.level === 'error') errors.push(event.params.entry.text);
  });
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  await send('DOM.enable');
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads, eventsEnabled: true }).catch(() =>
    send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads }));

  return {
    name: 'chromium',
    errors,
    supportsDownloads: true,
    async open(url) {
      await send('Page.navigate', { url });
      await sleep(500);
    },
    async eval(expression) {
      const result = await send('Runtime.evaluate', { expression: 'JSON.stringify((() => ' + expression + ')())', returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value === undefined ? undefined : JSON.parse(result.result.value);
    },
    async setFiles(selector, files) {
      const { root: documentNode } = await send('DOM.getDocument');
      const { nodeId } = await send('DOM.querySelector', { nodeId: documentNode.nodeId, selector });
      await send('DOM.setFileInputFiles', { nodeId, files });
    },
    async dropFiles(selector, files) {
      const box = await this.eval('(() => { const target = document.querySelector(' + JSON.stringify(selector) + '); target.scrollIntoView({ block: "center" }); const r = target.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()');
      const data = { items: [], files, dragOperationsMask: 1 };
      for (const type of ['dragEnter', 'dragOver', 'drop']) {
        await send('Input.dispatchDragEvent', { type, x: box.x, y: box.y, data });
      }
    },
    async setViewport(width, height, scale = 2) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: width < 600 });
      await sleep(200);
    },
    async setColorScheme(value) {
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
    },
    /** PNG of the top `height` CSS pixels of the page (used by scripts/screenshots.mjs). */
    async screenshot(width, height) {
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
      return Buffer.from(shot.data, 'base64');
    },
    async close() {
      socket.close();
      proc.kill('SIGKILL');
    }
  };
}

/* ---------- Firefox driver (WebDriver BiDi) ---------- */

export async function launchFirefox(profile) {
  const port = await freePort();
  await writeFile(join(profile, 'user.js'), [
    'user_pref("browser.shell.checkDefaultBrowser", false);',
    'user_pref("datareporting.policy.dataSubmissionEnabled", false);',
    'user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);'
  ].join('\n'));
  const proc = spawn(FIREFOX, ['--headless', '--no-remote', '--profile', profile, '--remote-debugging-port=' + port, 'about:blank'], { stdio: 'ignore' });
  const socket = await connect('ws://127.0.0.1:' + port + '/session');
  const errors = [];
  const send = rpc(socket, (event) => {
    if (event.method === 'log.entryAdded' && event.params.level === 'error') errors.push(event.params.text);
  });
  await send('session.new', { capabilities: { alwaysMatch: { acceptInsecureCerts: true } } });
  await send('session.subscribe', { events: ['log.entryAdded'] });
  const { contexts } = await send('browsingContext.getTree', {});
  const context = contexts[0].context;

  const evaluate = async (expression) => {
    const result = await send('script.evaluate', {
      expression: 'JSON.stringify((() => ' + expression + ')())',
      target: { context },
      awaitPromise: true,
      resultOwnership: 'none'
    });
    if (result.type === 'exception') throw new Error(result.exceptionDetails.text);
    return result.result.type === 'string' ? JSON.parse(result.result.value) : undefined;
  };

  return {
    name: 'firefox',
    errors,
    supportsDownloads: false,
    async open(url) {
      await send('browsingContext.navigate', { context, url, wait: 'complete' });
      await sleep(300);
    },
    eval: evaluate,
    async setFiles(selector, files) {
      const { nodes } = await send('browsingContext.locateNodes', { context, locator: { type: 'css', value: selector } });
      await send('input.setFiles', { context, element: { sharedId: nodes[0].sharedId }, files });
    },
    dropFiles: null,
    async setViewport(width, height) {
      await send('browsingContext.setViewport', { context, viewport: { width, height }, devicePixelRatio: 2 });
      await sleep(200);
    },
    async close() {
      await send('browser.close', {}).catch(() => {});
      socket.close();
      proc.kill('SIGKILL');
    }
  };
}

/* ---------- waiting ---------- */

export async function waitFor(browser, expression, label, timeout = 8000) {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeout) {
    last = await browser.eval(expression).catch((error) => String(error));
    if (last === true) return;
    await sleep(100);
  }
  assert.fail('Timed out waiting for: ' + label + ' (last value: ' + JSON.stringify(last) + ')');
}

export async function waitForFile(directory, name, timeout = 8000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if ((await readdir(directory)).includes(name)) return;
    await sleep(100);
  }
  assert.fail('Download did not appear: ' + name + ' (found: ' + (await readdir(directory)).join(', ') + ')');
}

/* ---------- expression helpers (evaluated in the page) ---------- */

export const text = (id) => 'document.getElementById(' + JSON.stringify(id) + ').textContent.trim()';
export const setValue = (id, value, eventName = 'change') =>
  '(() => { const e = document.getElementById(' + JSON.stringify(id) + '); e.value = ' + JSON.stringify(value) +
  '; e.dispatchEvent(new Event(' + JSON.stringify(eventName) + ', { bubbles: true })); return true; })()';
export const click = (selector) =>
  '(() => { document.querySelector(' + JSON.stringify(selector) + ').click(); return true; })()';
export const statusType = 'document.getElementById("status").dataset.status';

/* ---------- standard checks every tool runs ---------- */

/** CSS and JS run only if their CSP hashes match: the status line then has a 3px left border. */
export async function assertStylesApplied(browser) {
  assert.equal(await browser.eval('getComputedStyle(document.getElementById("status")).borderLeftWidth'), '3px');
}

export async function assertNoHorizontalScroll(browser, width = 375) {
  await browser.setViewport(width, 812);
  await waitFor(browser, 'document.documentElement.scrollWidth <= ' + width, 'no horizontal overflow at ' + width + ' px');
}

export async function assertThemeToggles(browser) {
  const before = await browser.eval('document.documentElement.dataset.theme');
  await browser.eval(click('#themeToggle'));
  assert.notEqual(await browser.eval('document.documentElement.dataset.theme'), before);
  await browser.eval(click('#themeToggle'));
}

/**
 * Runs `scenario(t, browser, work)` in every installed browser.
 * work = { dir, downloads }: a fresh temporary folder per browser.
 */
export function runE2e(label, scenario) {
  for (const [name, binary, launch] of [['chromium', CHROME, launchChromium], ['firefox', FIREFOX, launchFirefox]]) {
    test(label + ' · ' + name, { skip: binary ? false : name + ' not installed', timeout: 180000 }, async (t) => {
      const dir = await mkdtemp(join(tmpdir(), 'survey-tools-e2e-'));
      const profile = join(dir, 'profile');
      const downloads = join(dir, 'downloads');
      await Promise.all([mkdir(profile), mkdir(downloads)]);
      const browser = await launch(profile, downloads);
      try {
        await scenario(t, browser, { dir, downloads });
        await t.test('no script errors or CSP violations', () => {
          assert.deepEqual(browser.errors, []);
        });
      } finally {
        await browser.close();
        await rm(dir, { recursive: true, force: true }).catch(() => {});
      }
    });
  }
}
