// Guards the VS Code webview build against root-absolute asset URLs.
//
// The webview is served from the extension's dist folder, not the origin root, so a `/assets/...`
// URL 401s. Vite emits those when `base` is '/' (its default): lazy-chunk CSS preloads and font
// URLs break, and Mermaid diagrams silently fail to load (see CHANGELOG, "Mermaid in VS Code").
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve('packages/vscode/dist/webview');
const assets = path.join(dir, 'assets');
if (!fs.existsSync(assets)) {
  console.error(`check-build: ${assets} is missing; build the extension first (pnpm build:ext).`);
  process.exit(1);
}

const rootAbsolute = /["'(`]\/assets\//;
const offenders = [path.join(dir, 'index.html'), ...fs.readdirSync(assets).map((f) => path.join(assets, f))]
  .filter((f) => /\.(html|js|css)$/.test(f))
  .filter((f) => rootAbsolute.test(fs.readFileSync(f, 'utf8')))
  .map((f) => path.relative(process.cwd(), f));

if (offenders.length) {
  console.error('check-build: root-absolute "/assets/" URLs in the webview build (set vite `base: "./"`):');
  for (const f of offenders.slice(0, 10)) console.error(`  ${f}`);
  process.exit(1);
}
console.log('check-build: webview build has no root-absolute asset URLs');
