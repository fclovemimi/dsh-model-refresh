// Host-side behaviour with a stand-in ctx: which providers are listed, what an
// update writes, and that nothing is written when the endpoint has nothing new.
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describeProviders, updateProviders } from '../index.js';

let advertised = ['MiniMax-M4', 'MiniMax-M5', 'text-embedding-3-small'];
const server = http.createServer((request, response) => {
  if (request.url.startsWith('/anthropic/v1/models') && request.headers['x-api-key'] === 'sk-test') {
    response.writeHead(200, { 'content-type': 'application/json' });
    return response.end(JSON.stringify({ data: advertised.map((id) => ({ id })), has_more: false }));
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
    resolve: async (ref) => (ref === 'MINIMAX_CN_API_KEY' ? { value: 'sk-test' } : undefined),
  },
};

// Listing: API-bound providers only.
const listed = await describeProviders(ctx);
assert.equal(listed.ok, true);
assert.equal(listed.version, 2);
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

server.close();
console.log('host mock tests passed');
