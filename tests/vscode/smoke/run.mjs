import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runTests } from '@vscode/test-electron';

// The VS Code download (~370 MB) is cached outside the repo, so cleaning `.vscode-test/`
// or re-cloning does not force a re-download. Override with VSCODE_TEST_CACHE.
const cachePath =
  process.env.VSCODE_TEST_CACHE ?? path.join(os.homedir(), '.cache', 'doclume', 'vscode-test');

fs.mkdirSync(cachePath, { recursive: true });

await runTests({
  cachePath,
  extensionDevelopmentPath: path.resolve('packages/vscode'),
  extensionTestsPath: path.resolve('tests/vscode/smoke/index.js'),
});
