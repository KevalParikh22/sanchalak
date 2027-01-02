import fs from 'node:fs';
import path from 'node:path';
import { which, codeEnv } from './util.js';
import { runSandboxed } from './sandbox.js';
import { redactLoaded } from './packet.js';

/** Priority: settings.verify > the "Verify" line in AGENTS.md > auto-detect from project files. */
export function detectVerify(root, settings = {}) {
  if (settings.verify) return settings.verify;
  try {
    const agents = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8').replace(/\r\n?/g, '\n');
    const m = agents.match(/^\s*-\s*\*\*Verify[^\n]*?`([^`]+)`/m);
    if (m && !m[1].trim().startsWith('<')) return m[1].trim();
  } catch { /* no AGENTS.md */ }

  const has = (f) => fs.existsSync(path.join(root, f));
  const cmds = [];
  if (has('package.json')) {
    let scripts = {};
    try { scripts = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts || {}; } catch { /* bad json */ }
    const pm = has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : (has('bun.lockb') || has('bun.lock')) ? 'bun' : 'npm';
    for (const s of ['lint', 'typecheck', 'test']) {
      if (scripts[s] && !/no test specified/.test(scripts[s])) cmds.push(`${pm} run ${s}`);
    }
  }
  if (has('pyproject.toml') || has('requirements.txt') || has('setup.py') || has('setup.cfg') || has('pytest.ini')) {
    const read = (f) => { try { return fs.readFileSync(path.join(root, f), 'utf8'); } catch { return ''; } };
    const pyproject = read('pyproject.toml');
    // the project's own venv first (where its tools really are), then PATH
    const venv = ['.venv', 'venv'].find((v) => has(`${v}/bin/python`) || has(`${v}/Scripts/python.exe`));
    const tool = (name) => (venv && (has(`${venv}/bin/${name}`) || has(`${venv}/Scripts/${name}.exe`)) ? `${venv}/bin/${name}` : which(name) ? name : null);
    const ruffConfigured = /^\[tool\.ruff/m.test(pyproject) || has('ruff.toml') || has('.ruff.toml');
    const ruff = tool('ruff');
    if (ruff && (ruffConfigured || ruff === 'ruff')) cmds.push(`${ruff} check .`);
    // pytest configured, or a tests folder: run it even when pytest isn't on PATH (python -m pytest)
    const pytestConfigured = /^\[tool\.pytest/m.test(pyproject) || has('pytest.ini') || has('conftest.py') || /\[tool:pytest\]/.test(read('setup.cfg')) || /\[pytest\]/.test(read('tox.ini'))
      || (has('tests') && fs.readdirSync(path.join(root, 'tests')).some((f) => /^test_.*\.py$|_test\.py$/.test(f)));
    const pytest = tool('pytest');
    if (pytest) cmds.push(`${pytest} -q`);
    else if (pytestConfigured) cmds.push(`${venv ? `${venv}/bin/python` : 'python3'} -m pytest -q`);
  }
  if (has('composer.json')) {
    let scripts = {};
    try { scripts = JSON.parse(fs.readFileSync(path.join(root, 'composer.json'), 'utf8')).scripts || {}; } catch { /* bad json */ }
    if (scripts.test) cmds.push('composer test');
    else if (has('phpunit.xml') || has('phpunit.xml.dist')) cmds.push('vendor/bin/phpunit');
  }
  if (has('Cargo.toml')) cmds.push('cargo test');
  if (has('go.mod')) cmds.push('go test ./...');
  if (!cmds.length && has('Makefile') && /^test:/m.test(fs.readFileSync(path.join(root, 'Makefile'), 'utf8'))) cmds.push('make test');
  return cmds.join(' && ');
}

const BUILTINS = new Set(['cd', 'export', 'set', 'true', 'false', 'test', '[', 'echo', 'exit', 'env']);

// the package.json script a runner call starts: npm test / npm run x / yarn [run] x / pnpm [run] x → its name
function scriptName(words) {
  const [bin, a, b] = words;
  if (bin === 'npm') return ['test', 't', 'tst'].includes(a) ? 'test' : ['run', 'run-script'].includes(a) ? b : null;
  if (bin === 'yarn' || bin === 'pnpm') return a === 'run' ? b : a;
  return null;
}

/**
 * The programs a verify command starts that aren't installed: a check that can't run can't prove a worker's work.
 * `npm test` and friends are followed into package.json (two levels), where node_modules/.bin is on the PATH.
 */
export function missingVerifyTools(cmd, root = process.cwd(), depth = 0, scripts) {
  if (!cmd || cmd.includes('<')) return [];
  const missing = new Set();
  for (const part of cmd.split(/&&|\|\||;|\|/)) {
    const words = part.trim().split(/\s+/).filter((w) => !/^\w+=/.test(w)).map((w) => w.replace(/^["']|["']$/g, '')); // skip FOO=bar before the program
    const bin = words[0];
    if (!bin || BUILTINS.has(bin)) continue;
    const local = depth > 0 && !bin.includes('/') && ['', '.cmd'].some((ext) => fs.existsSync(path.join(root, 'node_modules', '.bin', bin + ext)));
    if (!local && !which(bin.includes('/') ? path.resolve(root, bin) : bin)) { missing.add(bin); continue; }
    const name = depth < 2 && scriptName(words);
    if (!name) continue;
    if (scripts === undefined) { try { scripts = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts || {}; } catch { scripts = {}; } }
    if (typeof scripts[name] === 'string') for (const m of missingVerifyTools(scripts[name], root, depth + 1, scripts)) missing.add(m);
  }
  return [...missing];
}

/** One warning line for doctor and plan check, or null. */
export function verifyToolWarning(cmd, root) {
  const missing = missingVerifyTools(cmd, root);
  return missing.length ? `the verify command \`${cmd}\` needs ${missing.join(', ')}, which isn't installed here: workers' work can't be proven. Install it, or set another command: sanchalak init --verify "<cmd>"` : null;
}

/** What the verify line adds about the sandbox; on a sandboxed failure, how to turn it off if the check needs network or home. */
export function sandboxNote(v) {
  if (v.sandboxError) return ` (sandbox: ${v.sandboxError})`;
  if (!v.sandbox || v.sandbox === 'none') return '';
  return ` (sandbox: ${v.sandbox}, no network)${v.status === 'FAIL' ? '\nIf this check needs the network or your home folder, run it without the sandbox: set "sandbox": "off" in the settings of .sanchalak/config.json, or SANCHALAK_SANDBOX=off' : ''}`;
}

export async function runVerify(root, settings, logFile) {
  const cmd = detectVerify(root, settings);
  if (!cmd) return { status: 'SKIPPED', cmd: '', note: 'no verify command: set it in AGENTS.md or sanchalak settings', sandbox: 'none' };
  // verify runs code the worker may have written: it gets your environment minus sanchalak's API keys
  const r = await runSandboxed(cmd, { cwd: root, env: codeEnv(), settings, timeoutMs: (settings.timeoutSec || 1200) * 1000 });
  if (logFile) fs.writeFileSync(logFile, redactLoaded(`$ ${cmd}\n--- exit ${r.code}\n${r.stdout}\n${r.stderr}`));
  return { status: r.code === 0 ? 'PASS' : 'FAIL', cmd, log: logFile, tail: redactLoaded((r.stdout + r.stderr).split('\n').slice(-25).join('\n')), sandbox: r.sandbox, ...(r.sandboxError ? { sandboxError: r.sandboxError } : {}) };
}
