# Testing maintenance notes

- Run the full suite: `pnpm test`
- Refresh screenshots: `pnpm test:update-snapshots`
- Refresh web screenshots only: `pnpm test:web -- --update-snapshots`
- Refresh VS Code screenshots only: `pnpm test:vscode:visual -- --update-snapshots`
- Run the VS Code smoke path: `pnpm test:vscode:smoke`
- If Playwright browsers are missing locally, install Chromium once: `pnpm exec playwright install chromium`
- Clean up local artifacts after ad hoc runs if needed: `.vscode-test/` and `test-results/`

Notes:

- CI installs Chromium before the browser jobs run.
- Screenshot baselines are committed with platform-neutral names.
- `pnpm test:vscode:smoke` prebuilds the VS Code extension bundle, then checks the build output for root-absolute asset URLs, runs the extension-host smoke runner, and opens a preview in a real VS Code webview (over CDP) to confirm Mermaid diagrams render there. The Playwright specs serve the webview from `/` and cannot catch webview-only asset or CSP failures.
