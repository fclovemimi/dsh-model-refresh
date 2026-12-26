// Host-side behaviour with a stand-in ctx: which providers are listed, what an
// update writes, and that nothing is written when the endpoint has nothing new.
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describeProviders, updateProviders, describeBalances, handleArkCreds, handleBailianLogin } from '../index.js';

let advertised = ['MiniMax-M4', 'MiniMax-M5', 'text-embedding-3-small'];
let balanceFixture = {
  model_name: 'general',
  current_interval_used_percent: '0%', current_interval_status: 1, end_time: 1787554800,
  current_weekly_used_percent: '3%', current_weekly_status: 1, weekly_end_time: 1788105600,
};
const server = http.createServer((request, response) => {
  if (request.url.startsWith('/anthropic/v1/models') && request.headers['x-api-key'] === 'sk-test') {
    response.writeHead(200, { 'content-type': 'application/json' });
    return response.end(JSON.stringify({ data: advertised.map((id) => ({ id })), has_more: false }));
  }
  if (request.url.startsWith('/backend/account/token_plan/remains_percent') && request.headers.authorization === 'Bearer sk-test') {
    response.writeHead(200, { 'content-type': 'application/json' });
    return response.end(JSON.stringify({ model_remains: [balanceFixture] }));
  }
  response.writeHead(401, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ error: 'unauthorized' }));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}/anthropic`;

const dir = mkdtempSync(join(tmpdir(), 'model-refresh-'));
const documentPath = join(dir, 'cordis.patch.yml');
writeFileSync(documentPath, 'patch: original\n');

const piAi = {
  options: {
    id: 'llm-pi-ai',
    name: '@deepseek-ai/dsh-llm-pi-ai',
    config: {
      providers: {
        'minimax-cn': {
          apiKeyEnv: 'MINIMAX_CN_API_KEY',
          models: [
            { id: 'MiniMax-M4', name: 'MiniMax-M4', contextWindow: 1000000, maxTokens: 8192, input: ['text', 'image'] },
            { id: 'MiniMax-M2', name: 'MiniMax-M2', contextWindow: 1000000, maxTokens: 8192, input: ['text', 'image'] },
          ],
        },
        // Hidden: the official DeepSeek provider.
        deepseek: { apiKeyEnv: 'DEEPSEEK_API_KEY', baseURL: 'https://api.deepseek.com', models: [] },
        // Hidden: no API key binding (a plugin-owned proxy would look like this).
        'workbuddy-proxy': { models: [{ id: 'deepseek-v4-pro-ioa' }] },
        // Hidden: key but no endpoint of its own and none in the catalog.
        'key-only': { apiKeyEnv: 'KEY_ONLY', models: [] },
        // Listed: own baseURL.
        local: { apiKeyEnv: 'LOCAL_API_KEY', baseURL: 'http://127.0.0.1:1/v1', api: 'openai-completions', models: [] },
      },
    },
  },
};
let edits = 0;
const credStore = new Map();
// Keep the Ark credential tests independent of any ambient VOLC_* environment.
const arkEnvNames = [
  'VOLC_ARK_ACCESS_KEY_ID', 'VOLC_ACCESS_KEY_ID', 'VOLC_ACCESSKEY', 'VOLCENGINE_ACCESS_KEY_ID',
  'VOLC_ARK_ACCESS_KEY_SECRET', 'VOLC_ACCESS_KEY_SECRET', 'VOLC_SECRETKEY', 'VOLC_SECRET_KEY', 'VOLCENGINE_ACCESS_KEY_SECRET',
];
const savedArkEnv = arkEnvNames.map((name) => [name, process.env[name]]);
for (const name of arkEnvNames) delete process.env[name];
const ctx = {
  configEditor: {
    documentPath,
    entries: () => [
      piAi,
      { options: { id: 'other', name: '@deepseek-ai/dsh-llm-deepseek-api-key' } },
      // Another entry that still names a model the prune option may delete.
      {
        options: {
          id: 'agent-default-model',
          name: '@deepseek-ai/dsh-agent-default-model',
          config: { provider: 'minimax-cn', model: 'MiniMax-M2' },
        },
      },
    ],
    edit: async (entry, change) => {
      edits += 1;
      entry.options.config = change(structuredClone(entry.options.config), {});
    },
  },
  llm: {
    listConfigurableProviders: () => [
      { provider: 'minimax-cn', displayName: 'MiniMax', settingsNs: 'llm-pi-ai', defaultBaseURL: base },
      { provider: 'deepseek', displayName: 'DeepSeek', settingsNs: 'llm-pi-ai', defaultBaseURL: 'https://api.deepseek.com' },
      { provider: 'other-ns', displayName: 'Other', settingsNs: 'something-else', defaultBaseURL: 'https://example.invalid' },
    ],
  },
  credentials: {
    resolve: async (ref) => {
      if (credStore.has(ref)) return { value: credStore.get(ref), source: 'store' };
      if (ref === 'MINIMAX_CN_API_KEY') return { value: 'sk-test', source: 'env' };
      return undefined;
    },
    set: async (ref, value) => { credStore.set(ref, value); },
    unset: async (ref) => { credStore.delete(ref); },
  },
};

// Listing: API-bound providers only.
const listed = await describeProviders(ctx);
assert.equal(listed.ok, true);
assert.equal(listed.version, 6);
assert.deepEqual(listed.providers.map((provider) => provider.id), ['minimax-cn', 'local']);
assert.equal(listed.providers[0].name, 'MiniMax');
assert.equal(listed.providers[0].hasKey, true);
assert.equal(listed.providers[0].modelCount, 2);
assert.equal(listed.providers[1].hasKey, false);

// Update: only additions are written, non-chat ids are reported, the rest is kept.
const updated = await updateProviders(ctx, ['minimax-cn', 'deepseek', 'key-only']);
assert.equal(updated.ok, true);
assert.equal(updated.updated, 1);
assert.equal(edits, 1);
assert.deepEqual(updated.results.map((result) => result.provider), ['minimax-cn']);
const [result] = updated.results;
assert.equal(result.status, 'ok');
assert.equal(result.via, 'Anthropic');
assert.deepEqual(result.added, [{
  id: 'MiniMax-M5',
  name: 'MiniMax-M5',
  contextWindow: 1000000,
  maxTokens: 8192,
  input: ['text', 'image'],
  estimated: true,
}]);
assert.deepEqual(result.skipped, ['text-embedding-3-small']);
assert.deepEqual(result.missing, ['MiniMax-M2']);
// Default mode never deletes and has no references to report.
assert.deepEqual(result.removed, []);
assert.deepEqual(result.references, []);
const models = piAi.options.config.providers['minimax-cn'].models;
assert.deepEqual(models.map((model) => model.id), ['MiniMax-M4', 'MiniMax-M2', 'MiniMax-M5']);
assert.equal(readFileSync(updated.backup, 'utf8'), 'patch: original\n');
assert.deepEqual(piAi.options.config.providers.deepseek.models, []);

// Nothing new: no write, no backup.
advertised = ['MiniMax-M4', 'MiniMax-M2'];
const unchanged = await updateProviders(ctx, ['minimax-cn']);
assert.equal(unchanged.updated, 0);
assert.equal(edits, 1);
assert.equal(unchanged.backup, '');
assert.equal(unchanged.results[0].status, 'ok');

// No key: reported as an error for that provider only, others still update.
advertised = ['MiniMax-M4', 'MiniMax-M2', 'MiniMax-M6'];
const mixed = await updateProviders(ctx, ['local', 'minimax-cn']);
assert.equal(mixed.updated, 1);
assert.equal(mixed.results[0].provider, 'local');
assert.equal(mixed.results[0].status, 'error');
assert.equal(mixed.results[1].status, 'ok');
assert.equal(mixed.results[1].added[0].id, 'MiniMax-M6');
// The endpoint reports no modalities, so `input` is always copied from the
// provider's existing models and the row stays flagged as an estimate.
assert.equal(mixed.results[1].added[0].estimated, true);

// Nothing selectable.
assert.equal((await updateProviders(ctx, ['deepseek'])).ok, false);
assert.equal((await updateProviders(ctx, [])).ok, false);

// Prune: models the endpoint no longer advertises are deleted, and other
// configuration that still names them is reported.
advertised = ['MiniMax-M4', 'MiniMax-M5', 'MiniMax-M6', 'MiniMax-M7', 'text-embedding-3-small'];
const editsBeforePrune = edits;
const pruned = await updateProviders(ctx, ['minimax-cn'], { prune: true });
assert.equal(pruned.ok, true);
assert.equal(pruned.updated, 1);
assert.equal(edits, editsBeforePrune + 1);
const [prunedResult] = pruned.results;
assert.deepEqual(prunedResult.missing, ['MiniMax-M2']);
assert.deepEqual(prunedResult.removed, ['MiniMax-M2']);
assert.deepEqual(prunedResult.references, [{ model: 'MiniMax-M2', entry: 'agent-default-model', path: 'model' }]);
assert.deepEqual(prunedResult.added.map((model) => model.id), ['MiniMax-M7']);
assert.deepEqual(prunedResult.skipped, ['text-embedding-3-small']);
assert.deepEqual(
  piAi.options.config.providers['minimax-cn'].models.map((model) => model.id),
  ['MiniMax-M4', 'MiniMax-M5', 'MiniMax-M6', 'MiniMax-M7'],
);
assert.equal(readFileSync(pruned.backup, 'utf8'), 'patch: original\n');

// Prune with nothing to change: no write, no backup.
const quiet = await updateProviders(ctx, ['minimax-cn'], { prune: true });
assert.equal(quiet.updated, 0);
assert.equal(edits, editsBeforePrune + 1);
assert.equal(quiet.backup, '');
assert.deepEqual(quiet.results[0].removed, []);

// A provider whose probe failed is never pruned.
advertised = ['MiniMax-M4', 'MiniMax-M5', 'MiniMax-M6', 'MiniMax-M7'];
const failedProbe = await updateProviders(ctx, ['local', 'minimax-cn'], { prune: true });
assert.equal(failedProbe.updated, 0);
assert.equal(failedProbe.results[0].provider, 'local');
assert.equal(failedProbe.results[0].status, 'error');
assert.deepEqual(failedProbe.results[1].removed, []);

// Balance: a healthy plan raises no flag; a nearly-exhausted window does.
const healthy = await describeBalances(ctx, true);
assert.equal(healthy.ok, true);
assert.equal(healthy.version, 6);
assert.equal(healthy.low, false);
const mmBalance = healthy.balances.find((balance) => balance.provider === 'minimax-cn');
assert.equal(mmBalance.kind, 'ok');
assert.equal(mmBalance.plan, 'token');
assert.equal(mmBalance.windows.length, 2);
assert.equal(mmBalance.windows[0].remainingPercent, 100);
// Reset stamps come back as epoch milliseconds even when the provider sends seconds.
assert.equal(mmBalance.windows[0].resetAt, 1787554800000);
assert.equal(mmBalance.windows[1].resetAt, 1788105600000);
assert.equal(healthy.balances.find((balance) => balance.provider === 'local').kind, 'none');

balanceFixture = {
  model_name: 'general',
  current_interval_used_percent: '95%', current_interval_status: 1, end_time: 1787554800,
  current_weekly_used_percent: '3%', current_weekly_status: 1, weekly_end_time: 1788105600,
};
const lowBalance = await describeBalances(ctx, true);
assert.equal(lowBalance.low, true);
assert.equal(lowBalance.balances.find((balance) => balance.provider === 'minimax-cn').low, true);

// Ark credentials: stored in the DSH credential store, never in system env.
const arkUrl = 'http://localhost/api/model-refresh/ark-credentials';
const arkGet = () => handleArkCreds(ctx, new Request(arkUrl, { method: 'GET' }));
const arkPost = (body) => handleArkCreds(ctx, new Request(arkUrl, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
}));
const before = await (await arkGet()).json();
assert.equal(before.ok, true);
assert.equal(before.version, 6);
assert.equal(before.configured, false);
// Missing one half is rejected and nothing is stored.
assert.equal((await arkPost({ accessKey: 'AK-only' })).status, 400);
assert.equal(credStore.size, 0);
// Save both halves: configured, AK masked, secret never echoed, no env written.
const saved = await (await arkPost({ accessKey: 'AKIA1234567890EXAMPLE', secretKey: 'super-secret-value' })).json();
assert.equal(saved.ok, true);
assert.equal(saved.configured, true);
assert.equal(saved.accessKeyConfigured, true);
assert.equal(saved.secretKeyConfigured, true);
assert.equal(saved.accessKeyMasked, '…MPLE');
assert.equal(JSON.stringify(saved).includes('super-secret-value'), false);
assert.equal(credStore.get('VOLC_ARK_ACCESS_KEY_ID'), 'AKIA1234567890EXAMPLE');
assert.equal(credStore.get('VOLC_ARK_ACCESS_KEY_SECRET'), 'super-secret-value');
assert.equal(process.env.VOLC_ARK_ACCESS_KEY_ID, undefined);
assert.equal(process.env.VOLC_ARK_ACCESS_KEY_SECRET, undefined);
// GET now reports configured; clear removes both.
assert.equal((await (await arkGet()).json()).configured, true);
const cleared = await (await arkPost({ clear: true })).json();
assert.equal(cleared.configured, false);
assert.equal(credStore.size, 0);
for (const [name, value] of savedArkEnv) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }

// Bailian login: GET reports idle without launching anything; cancel on idle is a no-op.
// (A real POST start would spawn `bl auth login --oauth`, so the mock only exercises
// the read-only and cancel paths.)
const bailianUrl = 'http://localhost/api/model-refresh/bailian-login';
const bailianGet = await (await handleBailianLogin(ctx, new Request(bailianUrl, { method: 'GET' }))).json();
assert.equal(bailianGet.ok, true);
assert.equal(bailianGet.version, 6);
assert.equal(bailianGet.phase, 'idle');
const bailianCancel = await (await handleBailianLogin(ctx, new Request(bailianUrl, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cancel: true }),
}))).json();
assert.equal(bailianCancel.ok, true);
assert.equal(bailianCancel.phase, 'idle');

server.close();
console.log('host mock tests passed');
