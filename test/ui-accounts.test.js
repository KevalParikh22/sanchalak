import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { isolateHome, tmpdir, fakeBins, uiSource, uiScripts, uiScript } from './helpers.js';

const stateJs = fs.readFileSync(new URL('../src/ui/state.js', import.meta.url), 'utf8');
/** One function's source from state.js, matched by the braces, so a vm test runs the real loader. */
function functionSource(name) {
  const start = stateJs.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`${name} is not in state.js`);
  let depth = 0;
  for (let i = stateJs.indexOf('{', start); i < stateJs.length; i++) {
    if (stateJs[i] === '{') depth++;
    else if (stateJs[i] === '}' && --depth === 0) return stateJs.slice(start, i + 1);
  }
  throw new Error(`${name} has no closing brace`);
}
/** loadAccounts on the page's globals: S, api and toast are fakes; accountsData starts empty. */
function accountsHarness({ S: state, api }) {
  const calls = [], toasts = [];
  const ctx = vm.createContext({
    S: state,
    tab: 'providers',
    Date,
    render: () => {},
    toast: (m) => toasts.push(m),
    api: (...args) => { calls.push(args); return api(...args); },
  });
  vm.runInContext(`let accountsData = null, accountsAt = 0;\n${functionSource('loadAccounts')}`, ctx);
  return {
    calls,
    toasts,
    run: (force = false) => vm.runInContext(`loadAccounts(${force})`, ctx),
    accountsData: () => JSON.parse(vm.runInContext('JSON.stringify(accountsData)', ctx)),
  };
}

process.env.SANCHALAK_EXPERIMENTAL = 'accounts';
const home = isolateHome();
const { createUiServer } = await import('../src/ui/server.js');
const { accountDir, accountKey } = await import('../src/accounts.js');
const { setCooldown } = await import('../src/cooldowns.js');

test('UI manages global CLI accounts and requires confirmation before deleting a login', async () => {
  const dir = tmpdir('sanchalak-ui-accounts-');
  const ui = createUiServer({ cwd: dir, token: 'tok' });
  const port = await ui.listen(0);
  const call = async (method, route, body) => {
    const r = await fetch(`http://127.0.0.1:${port}${route}`, { method, headers: { 'x-sanchalak-token': 'tok', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json() };
  };
  try {
    let r = await call('POST', '/api/accounts/add', { provider: 'codex-cli', label: 'work2' });
    assert.equal(r.status, 200);
    assert.ok(r.json.accounts.some((a) => a.label === 'work2'));
    r = await call('POST', '/api/accounts/add', { provider: 'codex-cli', label: '../x' });
    assert.equal(r.status, 400);
    assert.match(r.json.error, /label is 1-32 characters/);
    r = await call('POST', '/api/accounts/order', { provider: 'codex-cli', labels: ['work2', 'default'] });
    assert.deepEqual(r.json.accounts.map((a) => a.label), ['work2', 'default']);
    r = await call('POST', '/api/accounts/remove', { provider: 'codex-cli', label: 'work2' });
    assert.equal(r.status, 400);
    assert.equal(fs.existsSync(accountDir('codex-cli', 'work2')), true);
    const get = await call('GET', '/api/accounts');
    assert.ok(get.json.providers['codex-cli']);
    assert.match(uiSource(), /sanchalak accounts login/);
    assert.ok(home);
  } finally { ui.server.closeAllConnections?.(); ui.server.close(); }
});

test('UI account status shows cooldowns and the other account actions work', async () => {
  fakeBins({ codex: 'process.exit(0)' });
  const dir = tmpdir('sanchalak-ui-accounts-more-');
  const ui = createUiServer({ cwd: dir, token: 'tok' });
  const port = await ui.listen(0);
  const call = async (method, route, body) => {
    const r = await fetch(`http://127.0.0.1:${port}${route}`, { method, headers: { 'x-sanchalak-token': 'tok', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json() };
  };
  try {
    assert.equal((await call('POST', '/api/accounts/add', { provider: 'codex-cli', label: 'workx' })).status, 200);
    setCooldown(accountKey('codex-cli', 'workx'), 60, 'rate limited');
    let r = await call('GET', '/api/accounts');
    const cooling = r.json.providers['codex-cli'].find((a) => a.label === 'workx');
    assert.equal(cooling.state, 'cooling');
    assert.ok(cooling.until > Date.now());
    r = await call('POST', '/api/accounts/rename', { provider: 'codex-cli', from: 'workx', to: 'worky' });
    assert.ok(r.json.accounts.some((a) => a.label === 'worky'));
    await call('POST', '/api/cooldowns/clear', { name: accountKey('codex-cli', 'worky') });
    r = await call('POST', '/api/accounts/check', { provider: 'codex-cli', label: 'worky' });
    assert.equal(r.json.accounts.find((a) => a.label === 'worky').state, 'ready');
    r = await call('POST', '/api/accounts/toggle', { provider: 'codex-cli', label: 'worky', enabled: false });
    assert.equal(r.json.accounts.find((a) => a.label === 'worky').state, 'disabled');
    r = await call('POST', '/api/accounts/remove', { provider: 'codex-cli', label: 'worky', confirm: true });
    assert.equal(r.status, 200);
    assert.equal(fs.existsSync(accountDir('codex-cli', 'worky')), false);
  } finally { ui.server.closeAllConnections?.(); ui.server.close(); }
});

test('the served UI page has the account badge and the terminal sign-in dialog', async () => {
  const html = fs.readFileSync(new URL('../src/ui/index.html', import.meta.url), 'utf8');
  assert.equal(html.includes('Sign in in a terminal'), false);
  const dir = tmpdir('sanchalak-ui-accounts-page-');
  const ui = createUiServer({ cwd: dir, token: 'tok' });
  const port = await ui.listen(0);
  try {
    const r = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type') || '', /text\/html/);
    const page = await r.text();
    assert.equal(page, html); // the UI server serves this exact page
    const script = (await Promise.all(uiScripts().map(async (f) => (await fetch(`http://127.0.0.1:${port}/${f}`)).text()))).join('\n');
    assert.equal(script, uiScript()); // and its scripts
    for (const text of ['Supports several accounts', 'data-account-signin', 'sanchalak never sees your password or token']) {
      assert.ok((page + script).includes(text), `the served page is missing: ${text}`);
    }
    assert.match(page, /<dialog id="account-signin"[\s\S]*sanchalak never sees your password or token[\s\S]*<\/dialog>/);
    assert.ok(script.includes('cmd(`sanchalak accounts login ${provider} ${label}`)'));
  } finally { ui.server.closeAllConnections?.(); ui.server.close(); }
});

test('accounts off: loadAccounts makes no request and shows no toast, even when forced', async () => {
  for (const state of [{}, { accountKinds: [] }, null]) {
    const h = accountsHarness({ S: state, api: async () => { throw new Error('not available'); } });
    await h.run();
    await h.run(true);
    assert.deepEqual(h.calls, [], `no /api/accounts request for ${JSON.stringify(state)}`);
    assert.deepEqual(h.toasts, [], `no toast for ${JSON.stringify(state)}`);
    assert.equal(h.accountsData(), null);
  }
});

test('accounts on: loadAccounts asks /api/accounts and keeps its data without a toast', async () => {
  const data = { providers: { 'codex-cli': [{ label: 'default', state: 'ready', enabled: true }] } };
  const h = accountsHarness({ S: { accountKinds: ['codex-cli'] }, api: async () => data });
  await h.run();
  assert.deepEqual(h.calls, [['GET', '/api/accounts']]);
  assert.deepEqual(h.toasts, []);
  assert.deepEqual(h.accountsData(), data);
});

test('a 404 while the page is open clears the accounts data without a toast, other errors still toast', async () => {
  const gone = accountsHarness({ S: { accountKinds: ['codex-cli'] }, api: async () => { throw new Error('not available'); } });
  await gone.run();
  assert.deepEqual(gone.toasts, [], 'a switched-off feature is not an error to show');
  assert.deepEqual(gone.accountsData(), { providers: {} });

  const broken = accountsHarness({ S: { accountKinds: ['codex-cli'] }, api: async () => { throw new Error('db is locked'); } });
  await broken.run();
  assert.deepEqual(broken.toasts, ['db is locked']);
});
