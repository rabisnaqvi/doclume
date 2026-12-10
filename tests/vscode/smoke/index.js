const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vscode = require('vscode');

async function waitForTabLabel(prefix) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const tabLabels = vscode.window.tabGroups.all.flatMap((group) => group.tabs.map((tab) => tab.label));
    if (tabLabels.some((label) => label.startsWith(prefix))) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Timed out waiting for tab label starting with ${prefix}`);
}

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'doclume-smoke-'));
  const file = path.join(dir, 'smoke.prompt');
  fs.writeFileSync(file, '# Smoke\n\nThis is a smoke test.\n');

  const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
  await vscode.window.showTextDocument(doc);
  await vscode.commands.executeCommand('doclume.openPreview', doc.uri);

  await waitForTabLabel('Doclume: smoke.prompt');
  const tabLabels = vscode.window.tabGroups.all.flatMap((group) => group.tabs.map((tab) => tab.label));
  assert.ok(tabLabels.some((label) => label.startsWith('Doclume: smoke.prompt')));

  // Find in Preview: contributed, and safe to run with a preview open (the bar itself is covered by the webview specs).
  const commands = await vscode.commands.getCommands(true);
  assert.ok(commands.includes('doclume.find'), 'doclume.find should be registered');
  await vscode.commands.executeCommand('doclume.find');

  // Cmd/Ctrl+F must work while the preview tab is active but its webview has no keyboard focus yet
  // (right after opening); the host keybinding covers that, the webview's own handler covers the rest.
  const bindings = vscode.extensions.getExtension('rabisnaqvi.doclume')?.packageJSON?.contributes?.keybindings ?? [];
  assert.ok(
    bindings.some((b) => b.command === 'doclume.find' && b.key === 'ctrl+f' && b.mac === 'cmd+f'),
    'doclume.find should be bound to Cmd/Ctrl+F for the preview',
  );

  // Templates open without any files.associations taking over their language mode.
  const template = path.join(dir, 'post.md.njk');
  fs.writeFileSync(template, '# {{ title }}\n\n{% if draft %}\nDraft.\n{% endif %}\n');
  const templateDoc = await vscode.workspace.openTextDocument(vscode.Uri.file(template));
  assert.notEqual(templateDoc.languageId, 'markdown', '.njk must not be forced to markdown');
  await vscode.window.showTextDocument(templateDoc);
  await vscode.commands.executeCommand('doclume.openPreview', templateDoc.uri);
  await waitForTabLabel('Doclume: post.md.njk');
}

module.exports = { run };
