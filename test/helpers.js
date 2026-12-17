import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export function tmpdir(prefix = 'sanchalak-test-') { return fs.mkdtempSync(path.join(os.tmpdir(), prefix)); }

/** Isolated SANCHALAK_HOME. Call before importing src modules. */
export function isolateHome() {
  const home = tmpdir('sanchalak-home-');
  process.env.SANCHALAK_HOME = home;
  // every provider key, not a list: a developer's own exported keys (FREEMODEL_API_KEY…) changed what tests saw
  for (const k of Object.keys(process.env)) if (/_API_KEY$/.test(k) || k === 'SANCHALAK_TEAM_TOKEN') delete process.env[k];
  return home;
}

export function makeRepo({ branch = 'feat/x', files = {} } = {}) {
  const dir = tmpdir('sanchalak-repo-');
  const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' }).toString();
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 't@t'); git('config', 'user.name', 't');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'r', scripts: { test: 'node -e "process.exit(0)"' } }));
  for (const [f, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), c); }
  git('add', '-A'); git('commit', '-qm', 'init');
  if (branch) git('switch', '-qc', branch);
  return { dir, git };
}

/** Create fake CLI binaries (node scripts) and prepend them to PATH. */
export function fakeBins(scripts) {
  const bin = tmpdir('sanchalak-bin-');
  for (const [name, body] of Object.entries(scripts)) {
    const p = path.join(bin, name);
    fs.writeFileSync(p, `#!/usr/bin/env node\nconst fs=require('fs');const args=process.argv.slice(2);\n${body}\n`);
    fs.chmodSync(p, 0o755);
    // Windows runs neither shebangs nor files without an extension: a .cmd shim, like npm's own
    if (process.platform === 'win32') fs.writeFileSync(`${p}.cmd`, `@node "%~dp0\\${name}" %*\r\n`);
  }
  process.env.PATH = `${bin}${path.delimiter}${process.env.PATH}`;
  return bin;
}

export const PLAN = `# Plan: demo

## Design notes
- add() lives in src/add.js

## Tasks

### T1: add function
- **role:** build
- **files:** \`src/add.js\`
- **steps:** implement
- **acceptance:**
  - [ ] add(2, 3) returns 5

### T2: docs
- **role:** docs
- **files:** \`README.md\`
- **acceptance:**
  - [ ] README explains add(a, b)
`;

/** The UI's whole source (page, stylesheet, script), for tests that look for text in any of them. */
export const uiSource = () => ['index.html', 'app.css'].map((f) => fs.readFileSync(new URL(`../src/ui/${f}`, import.meta.url), 'utf8')).join('\n') + '\n' + uiScript();
/** The page's scripts, in the order index.html loads them (they share one global scope). */
export const uiScripts = () => [...fs.readFileSync(new URL('../src/ui/index.html', import.meta.url), 'utf8').matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
export const uiScript = () => uiScripts().map((f) => fs.readFileSync(new URL(`../src/ui/${f}`, import.meta.url), 'utf8')).join('\n');
