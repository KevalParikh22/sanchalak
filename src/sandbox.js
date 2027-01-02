// S1: code a worker may have written (verify, repro, acceptance checks) runs in a sandbox: no network, your home
// folder hidden, only the task's folder writable. On by default where bwrap works (Linux); settings.sandbox or
// SANCHALAK_SANDBOX picks another or turns it off.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { run, which, envOf } from './util.js';
import { DEFAULT_LINKS } from './worktree.js';

export const SANDBOX_KINDS = ['bwrap', 'docker', 'podman'];
// has bash, unlike the alpine images; fully qualified, because podman refuses a short name without a TTY where no alias covers it
export const DEFAULT_IMAGE = 'docker.io/library/node:22-bookworm';

let bwrapWorks;
/** Can bwrap make its namespaces here? Installed isn't enough: some kernels or AppArmor setups refuse them. Checked once. */
function probeBwrap() {
  bwrapWorks ??= spawnSync('bwrap', ['--die-with-parent', '--unshare-all', '--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', 'true'], { stdio: 'ignore', timeout: 10_000 }).status === 0;
  return bwrapWorks;
}

/**
 * Which sandbox to use → { kind: 'bwrap'|'docker'|'podman'|null, error?, note? }.
 * Unset → bwrap where it's installed and works (Linux), else none, quietly: no image pulls or containers
 * nobody asked for. off → null; auto → the best installed one, or null (runs unsandboxed, and says so); a named
 * one that isn't installed → an error, and the caller must not run the command.
 */
export function sandboxKind(settings = {}, { env = process.env, which: find = which, platform = process.platform, probe = probeBwrap } = {}) {
  const requested = String(envOf('SANDBOX', env) || settings.sandbox || 'default').toLowerCase();
  if (requested === 'off' || requested === 'none' || requested === 'false') return { kind: null };
  // already inside one of our sandboxes: a nested one can't be created (bwrap refuses), and the outer one still holds
  if (env.SANCHALAK_SANDBOXED === '1') return { kind: null, note: 'already inside a sandbox' };
  if (requested === 'default') return platform === 'linux' && find('bwrap') && probe() ? { kind: 'bwrap' } : { kind: null };
  if (requested === 'auto') {
    for (const kind of platform === 'linux' ? ['bwrap', 'podman', 'docker'] : ['podman', 'docker']) if (find(kind)) return { kind };
    return { kind: null, note: 'none available' };
  }
  if (!SANDBOX_KINDS.includes(requested)) return { kind: null, error: `unknown sandbox "${requested}" (use off, auto, bwrap, docker or podman)` };
  if (requested === 'bwrap' && platform !== 'linux') return { kind: null, error: 'sandbox "bwrap" works on Linux only' };
  return find(requested) ? { kind: requested } : { kind: null, error: `sandbox "${requested}" is not installed` };
}

/** Real paths of the dependency folders sanchalak symlinks into a worktree (node_modules…) that live outside it. */
export function linkedTargets(cwd) {
  let root; try { root = fs.realpathSync(cwd); } catch { return []; }
  const targets = [];
  for (const name of DEFAULT_LINKS) {
    try {
      const link = path.join(cwd, name);
      if (!fs.lstatSync(link).isSymbolicLink()) continue;
      const target = fs.realpathSync(link);
      if (target !== root && !target.startsWith(root + path.sep)) targets.push(target);
    } catch { /* missing or dangling link */ }
  }
  return targets;
}

/** The repo's git folder when it lies outside cwd (a worktree's points into the main checkout's .git): verify's git commands need it. */
export function gitCommonDir(cwd) {
  try {
    const dir = path.resolve(cwd, execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim());
    const root = fs.realpathSync(cwd), real = fs.realpathSync(dir);
    return real === root || real.startsWith(root + path.sep) ? [] : [real];
  } catch { return []; } // not a repo
}

const exists = (p) => { try { fs.statSync(p); return true; } catch { return false; } };
const under = (p, dir) => p === dir || p.startsWith(dir + path.sep);

/** The sandbox's command line → { file, args }. Env values never go into args. */
export function sandboxArgv(kind, { line, cwd, ro = [], env = process.env, home = os.homedir(), path: searchPath = process.env.PATH || '', image = DEFAULT_IMAGE,
  uid = process.getuid?.() ?? 1000, gid = process.getgid?.() ?? 1000 }) {
  // read-only: git commands can read history, and a task can't rewrite the main checkout's refs from inside
  const extra = [...new Set([...ro, ...linkedTargets(cwd), ...gitCommonDir(cwd)])].filter(exists);
  if (kind === 'bwrap') {
    const args = ['--die-with-parent', '--unshare-all', '--new-session', '--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp'];
    // hide your home (keys, ~/.ssh, other projects), then put back read-only only what the command needs to run
    const homes = [...new Set([].concat(home, env.HOME).filter((h) => h && h !== '/' && exists(h)))];
    for (const h of homes) args.push('--tmpfs', h);
    const homeBins = searchPath.split(path.delimiter).filter((d) => d && homes.some((h) => under(d, h)) && exists(d));
    for (const dir of [...new Set([...homeBins, ...extra])]) args.push('--ro-bind', dir, dir);
    args.push('--bind', cwd, cwd); // last: the task's folder is the one writable place
    args.push('--setenv', 'HOME', '/tmp', '--setenv', 'SANCHALAK_SANDBOXED', '1', '--chdir', cwd, '--', 'bash', '-c', line);
    return { file: 'bwrap', args };
  }
  if (kind === 'docker' || kind === 'podman') {
    // mounted at the same paths, so absolute symlinks (node_modules → the main checkout) keep working
    const args = ['run', '--rm', '--network', 'none', '--user', `${uid}:${gid}`, '-v', `${cwd}:${cwd}`];
    // rootless podman maps your uid to another one inside, so the task folder wasn't writable: keep-id keeps it yours
    if (kind === 'podman') args.splice(2, 0, '--userns=keep-id');
    for (const dir of extra) args.push('-v', `${dir}:${dir}:ro`);
    args.push('-w', cwd);
    for (const key of Object.keys(env)) if (key !== 'HOME' && key !== 'PATH') args.push('-e', key); // value comes from our env
    args.push('-e', 'HOME=/tmp', '-e', 'SANCHALAK_SANDBOXED=1', image, 'bash', '-c', line);
    return { file: kind, args };
  }
  throw new Error(`unknown sandbox kind: ${kind}`);
}

/** Run a shell line in the sandbox the settings ask for → runShell's result plus `sandbox` ('bwrap'|'docker'|'podman'|'none'). */
export async function runSandboxed(line, { cwd, env = process.env, timeoutMs, settings = {}, ro = [], runShell } = {}) {
  const pick = sandboxKind(settings, { env });
  if (pick.error) return { code: 1, stdout: '', stderr: `sanchalak: ${pick.error}: the command was not run\n`, timedOut: false, sandbox: 'none', sandboxError: pick.error };
  if (!pick.kind) {
    const sh = runShell || (await import('./util.js')).runShell;
    return { ...(await sh(line, { cwd, env, timeoutMs })), sandbox: 'none', ...(pick.note ? { sandboxNote: pick.note } : {}) };
  }
  const { file, args } = sandboxArgv(pick.kind, { line, cwd, ro, env, image: settings.sandboxImage || DEFAULT_IMAGE });
  return { ...(await run(file, args, { cwd, env, timeoutMs })), sandbox: pick.kind };
}
