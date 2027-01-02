// 7b: API keys in the operating system's keychain instead of a plain file. secrets.env then holds `NAME=@keychain`,
// and the value is read from the keychain when sanchalak loads its keys. macOS: the login keychain (`security`).
// Linux: the Secret Service (`secret-tool`, GNOME Keyring or KWallet). Windows has no keychain tool that can read a
// password back from the command line, so keys stay in the file there.
import { execFileSync } from 'node:child_process';
import { which } from './util.js';

export const MARKER = '@keychain';
const SERVICE = 'sanchalak';
const cache = new Map();

/** 'macos' | 'secret-service' | null (no keychain this machine can use). */
export function keychainKind() {
  if (process.env.SANCHALAK_KEYCHAIN === 'off') return null;
  if (process.platform === 'darwin' && which('security')) return 'macos';
  if (process.platform !== 'win32' && which('secret-tool')) return 'secret-service';
  return null;
}

const run = (bin, args, input) => execFileSync(bin, args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 15_000 });

/** Store a key. The value never goes on a command line (other users can see those): it is passed on stdin. */
export function keychainSet(name, value) {
  const kind = keychainKind();
  if (!kind) throw new Error('no keychain on this machine (macOS: security; Linux: secret-tool from libsecret-tools)');
  if (kind === 'macos') {
    // `security -i` reads commands from stdin; its quoting can't carry a " or \, so such a value stays in the file
    if (!/^[\x21-\x7e]+$/.test(value) || /["\\]/.test(value)) throw new Error(`${name}: this value has characters the macOS keychain command can't take safely; it stays in the file`);
    run('security', ['-i'], `add-generic-password -U -s ${SERVICE} -a ${name} -l "${SERVICE} ${name}" -w "${value}"\n`);
  } else run('secret-tool', ['store', `--label=${SERVICE} ${name}`, 'service', SERVICE, 'account', name], value);
  cache.set(name, value);
}

/** The stored value, or null when the keychain has none (or can't be reached: a locked keyring, no session bus). */
export function keychainGet(name) {
  if (cache.has(name)) return cache.get(name);
  const kind = keychainKind();
  let value = null;
  try {
    if (kind === 'macos') value = run('security', ['find-generic-password', '-s', SERVICE, '-a', name, '-w']).replace(/\n$/, '');
    else if (kind === 'secret-service') value = run('secret-tool', ['lookup', 'service', SERVICE, 'account', name]).replace(/\n$/, '');
  } catch { value = null; }
  if (value === '') value = null;
  cache.set(name, value);
  return value;
}

export function keychainDelete(name) {
  cache.delete(name);
  const kind = keychainKind();
  try {
    if (kind === 'macos') run('security', ['delete-generic-password', '-s', SERVICE, '-a', name]);
    else if (kind === 'secret-service') run('secret-tool', ['clear', 'service', SERVICE, 'account', name]);
  } catch { /* nothing stored */ }
}

/** For tests: forget values read in this process. */
export function clearKeychainCache() { cache.clear(); }
