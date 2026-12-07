// Real-webview check: Mermaid must render inside an actual VS Code webview.
//
// The Playwright specs serve the webview from `/`, so they cannot see failures that only exist
// under the `vscode-webview` / `vscode-resource` scheme (root-absolute asset URLs, CSP, resource
// roots). This launches VS Code with the extension, opens a preview, and reads its DOM over CDP.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { downloadAndUnzipVSCode } from '@vscode/test-electron';

const cachePath =
  process.env.VSCODE_TEST_CACHE ?? path.join(os.homedir(), '.cache', 'doclume', 'vscode-test');
const TIMEOUT_MS = 60_000;

// One diagram per lazy chunk family: flowchart and gantt pull in shared CSS and layout chunks.
const markdown = [
  '# Mermaid in a webview',
  '```mermaid\nflowchart TD\n  A[Start] --> B{Visible?}\n  B -->|Yes| C[Render]\n```',
  '```mermaid\nsequenceDiagram\n  Alice->>Bob: Hi\n  Bob-->>Alice: Hello\n```',
  '```mermaid\ngantt\n  title T\n  dateFormat YYYY-MM-DD\n  section S\n  Task :a1, 2026-01-01, 3d\n```',
  '',
].join('\n\n');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function until(label, fn) {
  const deadline = Date.now() + TIMEOUT_MS;
  let last;
  while (Date.now() < deadline) {
    if (exitedEarly) throw new Error(exitedEarly);
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${label}${last ? `: ${last.message}` : ''}`);
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'doclume-webview-'));
const file = path.join(work, 'mermaid.md');
fs.writeFileSync(file, markdown);

const port = await freePort();
const executable = await downloadAndUnzipVSCode({ cachePath });
const child = spawn(
  executable,
  [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${path.join(work, 'user-data')}`,
    `--extensions-dir=${path.join(work, 'extensions')}`,
    `--extensionDevelopmentPath=${path.resolve('packages/vscode')}`,
    '--disable-workspace-trust',
    '--skip-welcome',
    '--skip-release-notes',
    '--disable-gpu',
    // Same flags @vscode/test-electron uses: without --no-sandbox Electron cannot start on CI Linux
    // runners (unprivileged user namespaces are restricted), and VS Code exits before opening CDP.
    '--no-sandbox',
    '--disable-gpu-sandbox',
    '--disable-updates',
    work,
    file,
  ],
  { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, NODE_OPTIONS: '' } },
);

// Fail fast, with VS Code's own output, if it dies before the preview is up.
let stderr = '';
let exitedEarly = null;
child.stderr.on('data', (chunk) => {
  stderr = (stderr + chunk).slice(-2000);
});
child.once('exit', (code, signal) => {
  exitedEarly = `VS Code exited early (code ${code}, signal ${signal}). Last stderr:\n${stderr}`;
});

let browser;
let failure;
process.on('exit', () => child.kill());
try {
  browser = await until('VS Code CDP endpoint', () => chromium.connectOverCDP(`http://127.0.0.1:${port}`));
  const page = await until('VS Code window', () => browser.contexts()[0]?.pages()[0]);
  const problems = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && /Content Security Policy|CSP|Unable to preload/i.test(m.text())) {
      problems.push(m.text().slice(0, 200));
    }
  });

  // Bundled fonts, chunks and CSS must all resolve inside the extension's dist folder.
  page.on('response', (r) => {
    if (r.status() >= 400 && r.url().includes('vscode-resource')) problems.push(`${r.status()} ${r.url()}`);
  });

  await until('editor to open', async () => (await page.title()).includes('mermaid.md'));
  await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+Shift+P`);
  // The command's title is "Doclume: Open in Doclume". Pick that row explicitly: fuzzy ranking also surfaces
  // other "Open Preview" commands (e.g. the built-in Markdown one), and their order differs per platform.
  await page.keyboard.type('Doclume: Open in Doclume');
  const entry = page.locator('.quick-input-widget .monaco-list-row', { hasText: 'Open in Doclume' }).first();
  await until('"Doclume: Open in Doclume" in the command palette', () => entry.isVisible());
  await entry.click();

  const snapshot = async () => {
    const frames = [];
    for (const frame of page.frames()) {
      const states = await frame
        .evaluate(() =>
          [...document.querySelectorAll('article.markdown .mermaid')].map((n) => ({
            svg: !!n.querySelector('svg'),
            error: n.querySelector('.mermaid__error-message')?.textContent ?? null,
          })),
        )
        .catch(() => null);
      frames.push({ url: frame.url().slice(0, 90), mermaid: states });
    }
    const tabs = await page.locator('.tabs-container .tab').allInnerTexts().catch(() => []);
    return JSON.stringify({ tabs, frames, problems }, null, 1);
  };

  const diagrams = await until('every diagram to render in the preview', async () => {
    for (const frame of page.frames()) {
      const states = await frame
        .evaluate(() =>
          [...document.querySelectorAll('article.markdown .mermaid')].map((n) => ({
            svg: !!n.querySelector('svg'),
            error: n.querySelector('.mermaid__error-message')?.textContent ?? null,
          })),
        )
        .catch(() => []);
      if (states.length === 3 && states.every((s) => s.svg || s.error)) return states;
    }
    return null;
  }).catch(async (error) => {
    // Say what the window looked like, so a CI timeout is diagnosable without a local repro.
    throw new Error(`${error.message}\nWindow state: ${await snapshot()}`);
  });

  const failed = diagrams.map((d, i) => ({ ...d, i })).filter((d) => !d.svg);
  if (failed.length) {
    throw new Error(`Mermaid diagram(s) failed in the webview: ${failed.map((d) => `#${d.i} ${d.error}`).join('; ')}`);
  }
  if (problems.length) throw new Error(`Webview resource or CSP errors:\n${problems.join('\n')}`);
  console.log('webview-mermaid: all 3 diagrams rendered in a real VS Code webview');
} catch (error) {
  failure = error;
} finally {
  await browser?.close().catch(() => undefined);
  // VS Code keeps writing to its profile while shutting down; wait for it, and never let cleanup mask the result.
  if (child.exitCode === null && child.signalCode === null) {
    const exited = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await Promise.race([exited, sleep(10_000)]);
  }
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

if (failure) {
  console.error(failure.message);
  process.exit(1);
}
process.exit(0);
