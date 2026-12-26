import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { buildModel, isLikelyChatModel, parseListing, probeModels, balanceKind, parseMiniMaxRemains, parseArkQuota, balanceLow, signVolcano, parseTokenPlanUsage, epochMs } from '../index.js';

// --- pure helpers -----------------------------------------------------------

// bl usage token-plan --output json: per1MonthPercentage is the USED fraction (0..1).
{
  const clean = '{\n  "per1MonthPercentage": 0.06211052595,\n  "per1MonthResetTime": 1800460800000,\n  "hasQuotaData": true\n}';
  const p = parseTokenPlanUsage(clean);
  assert.ok(Math.abs(p.usedPercent - 6.211052595) < 1e-6, 'used percent');
  assert.ok(Math.abs(p.remainingPercent - 93.788947405) < 1e-6, 'remaining ~93.8% -> shows 94');
  assert.equal(p.hasQuota, true);
  assert.equal(p.resetAt, 1800460800000);
  // Banner / skill-sync noise must not break extraction from stdout.
  const noisy = '┌ Token Plan ┐\n' + clean + '\n{"warning":{"message":"skill sync"}}';
  assert.ok(Math.abs(parseTokenPlanUsage(noisy).usedPercent - 6.211052595) < 1e-6, 'noise tolerant');
  // Fully exhausted still parses; used clamps to 100.
  assert.equal(parseTokenPlanUsage('{"per1MonthPercentage":1.0,"hasQuotaData":true}').remainingPercent, 0);
  assert.equal(parseTokenPlanUsage('{"per1MonthPercentage":1.4,"hasQuotaData":true}').usedPercent, 100);
  // Missing data / no quota.
  assert.equal(parseTokenPlanUsage('{}'), undefined);
  assert.equal(parseTokenPlanUsage(''), undefined);
  assert.equal(parseTokenPlanUsage('not json'), undefined);
  assert.equal(parseTokenPlanUsage('{"per1MonthPercentage":0.5,"hasQuotaData":false}').hasQuota, false);
}

for (const id of ['MiniMax-M4', 'qwen4-max', 'deepseek-v4-pro', 'tuned-r1-distill-qwen-7b-128k:latest', 'decision-model', 'auto']) {
  assert.equal(isLikelyChatModel(id), true, id);
}
for (const id of [
  'text-embedding-3-small', 'qwen3-asr-flash', 'wan2.5-t2v', 'speech-02-hd', 'gpt-4o-audio-preview',
  'bge-large-zh', 'qwen-image-edit', 'omni-moderation-latest', 'qwen3-reranker-4b', 'jina-reranker-v2',
]) {
  assert.equal(isLikelyChatModel(id), false, id);
}

assert.deepEqual(parseListing({ data: [{ id: 'a' }, { id: 'b', name: 'B' }, { nope: 1 }] }), [
  { id: 'a', name: 'a' },
  { id: 'b', name: 'B' },
]);
assert.deepEqual(parseListing({
  data: [{ id: 'm1', display_name: 'M1', max_input_tokens: 1000, max_tokens: 200 }],
}), [{ id: 'm1', name: 'M1', contextWindow: 1000, maxTokens: 200 }]);
assert.deepEqual(parseListing({
  models: [
    { name: 'models/g1', displayName: 'G1', inputTokenLimit: 100, outputTokenLimit: 10, supportedGenerationMethods: ['generateContent'] },
    { name: 'models/emb', supportedGenerationMethods: ['embedContent'] },
  ],
}), [{ id: 'g1', name: 'G1', contextWindow: 100, maxTokens: 10 }]);
assert.deepEqual(parseListing({ models: { alias: { id: 'canonical', limit: { context: 4096, output: 512 } }, note: 'x' } }), [
  { id: 'alias', name: 'alias', contextWindow: 4096, maxTokens: 512 },
]);
assert.deepEqual(parseListing({ error: 'nope' }), []);
assert.deepEqual(parseListing(null), []);

const existing = [
  { id: 'x', contextWindow: 100, maxTokens: 10, input: ['text', 'image'] },
  { id: 'y', contextWindow: 100, maxTokens: 20, input: ['text', 'image'] },
  { id: 'z', contextWindow: 50, input: ['text'] },
];
assert.deepEqual(buildModel({ id: 'n', name: 'N' }, existing), {
  model: { id: 'n', name: 'N', contextWindow: 100, maxTokens: 10, input: ['text', 'image'] },
  estimated: true,
});
assert.deepEqual(buildModel({ id: 'n', name: 'N', contextWindow: 7, maxTokens: 8 }, []), {
  model: { id: 'n', name: 'N', contextWindow: 7, maxTokens: 8 },
  estimated: false,
});
assert.deepEqual(buildModel({ id: 'n', name: 'N' }, []), { model: { id: 'n', name: 'N' }, estimated: false });

// --- balance helpers --------------------------------------------------------

assert.equal(balanceKind({ id: 'minimax-cn', baseURL: 'https://api.minimaxi.com/anthropic' }), 'minimax');
assert.equal(balanceKind({ id: 'qwen-token-plan-cn', baseURL: 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1' }), 'qwen');
assert.equal(balanceKind({ id: 'volcengine-plan', baseURL: 'https://ark.cn-beijing.volces.com/api/coding/v3' }), 'ark');
assert.equal(balanceKind({ id: 'local', baseURL: 'http://127.0.0.1:1/v1' }), 'none');

const mmWindows = parseMiniMaxRemains({
  model_remains: [{
    model_name: 'general',
    current_interval_total_count: -1, current_interval_usage_count: -1,
    current_interval_used_percent: '0%', current_interval_status: 1, end_time: 1787554800,
    current_weekly_total_count: -1, current_weekly_usage_count: -1,
    current_weekly_used_percent: '3%', current_weekly_status: 1, weekly_end_time: 1788105600,
  }],
});
assert.equal(mmWindows.length, 2);
assert.equal(mmWindows[0].scope, 'interval');
assert.equal(mmWindows[0].usedPercent, 0);
assert.equal(mmWindows[0].remainingPercent, 100);
assert.equal(mmWindows[1].scope, 'weekly');
assert.equal(mmWindows[1].remainingPercent, 97);
// Reset stamps are normalized to epoch milliseconds: seconds get multiplied, ms pass through.
assert.equal(mmWindows[0].resetAt, 1787554800000);
assert.equal(mmWindows[1].resetAt, 1788105600000);
const mmMs = parseMiniMaxRemains({
  model_remains: [{ model_name: 'general', current_interval_status: 1, current_interval_used_percent: '12%', end_time: 1798273068036, current_weekly_status: 1, current_weekly_used_percent: '53%', weekly_end_time: 1798819758072 }],
});
assert.equal(mmMs[0].resetAt, 1798273068036);
assert.equal(mmMs[1].resetAt, 1798819758072);
assert.equal(mmMs[0].remainingPercent, 88);
assert.equal(balanceLow(mmWindows), false);
// A nearly-exhausted live window trips the low flag; an inactive one never does.
assert.equal(balanceLow([{ scope: 'interval', status: 1, remainingPercent: 9 }]), true);
assert.equal(balanceLow([{ scope: 'interval', status: 3, remainingPercent: 0 }]), false);
assert.equal(balanceLow([{ scope: 'weekly', status: 2, remainingPercent: 50 }]), true);

const arkWindows = parseArkQuota({
  QuotaUsage: [{ Level: 'model_usage', Percent: 12, ResetTimestamp: 1788249600 }],
});
assert.equal(arkWindows.length, 1);
assert.equal(arkWindows[0].scope, 'quota');
assert.equal(arkWindows[0].usedPercent, 12);
assert.equal(arkWindows[0].remainingPercent, 88);
assert.equal(arkWindows[0].resetAt, 1788249600000);
assert.equal(epochMs(undefined), undefined);
assert.equal(epochMs(0), undefined);
assert.equal(epochMs('not-a-number'), undefined);
assert.equal(balanceLow(arkWindows), false);
assert.equal(parseArkQuota({ QuotaUsage: [{ Level: 'x', Percent: 95 }] })[0].remainingPercent, 5);
assert.equal(parseArkQuota({ QuotaUsage: [{ Level: 'x', Percent: 100 }] })[0].status, 2);
// Real GetCodingPlanUsage levels map to the 5h / weekly / monthly windows.
const arkLevels = parseArkQuota({ QuotaUsage: [
  { Level: 'session', Percent: 39 },
  { Level: 'weekly', Percent: 20 },
  { Level: 'monthly', Percent: 30 },
] });
assert.deepEqual(arkLevels.map((window) => window.scope), ['interval', 'weekly', 'monthly']);

// Volcano V4 signature: well-formed, and the secret actually feeds the signature.
const signInput = {
  method: 'POST',
  url: 'https://open.volcengineapi.com/?Action=GetCodingPlanUsage&Region=cn-beijing&Version=2024-01-01',
  headers: { 'content-type': 'application/json' },
  body: '{}',
  accessKey: 'AKTEST',
  region: 'cn-beijing',
  service: 'ark',
  now: new Date('2026-12-25T12:00:00Z'),
};
const signed = signVolcano({ ...signInput, secretKey: 'SKTEST' });
assert.equal(signed.xDate, '20261225T120000Z');
assert.ok(signed.authorization.startsWith('HMAC-SHA256 Credential=AKTEST/20261225/cn-beijing/ark/request,'));
assert.ok(/SignedHeaders=content-type;host;x-date/.test(signed.authorization));
assert.ok(/Signature=[0-9a-f]{64}$/.test(signed.authorization));
assert.notEqual(signVolcano({ ...signInput, secretKey: 'OTHER' }).authorization, signed.authorization);

// --- probe against mock endpoints -------------------------------------------

// --- browser helpers: reset countdown ----------------------------------------

const clientSource = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
let clientEntry;
new Function('window', clientSource)({ __ModuleLoader__: { load(entry) { clientEntry = entry; } } });
const reactStub = {
  createElement: () => null,
  useCallback: (fn) => fn,
  useEffect: () => {},
  useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
};
const clientHelpers = clientEntry.factory(() => reactStub).__test;
const fixedNow = 1_800_000_000_000;
const zh = clientHelpers.TEXT.zh;
const en = clientHelpers.TEXT.en;
assert.equal(clientHelpers.resetText(fixedNow + 5 * 3_600_000 + 12 * 60_000, zh, fixedNow), '5 小时 12 分钟后刷新');
assert.equal(clientHelpers.resetText(fixedNow + 5 * 3_600_000 + 12 * 60_000, en, fixedNow), 'resets in 5h 12m');
assert.equal(clientHelpers.resetText(fixedNow + 2 * 86_400_000 + 3 * 3_600_000, zh, fixedNow), '2 天 3 小时后刷新');
assert.equal(clientHelpers.resetText(fixedNow + 2 * 86_400_000 + 3 * 3_600_000, en, fixedNow), 'resets in 2d 3h');
assert.equal(clientHelpers.resetText(fixedNow + 45 * 60_000 + 20_000, zh, fixedNow), '45 分钟后刷新');
assert.equal(clientHelpers.resetText(fixedNow + 45 * 60_000 + 20_000, en, fixedNow), 'resets in 45 min');
assert.equal(clientHelpers.resetText(fixedNow + 59_000, zh, fixedNow), '即将刷新');
assert.equal(clientHelpers.resetText(fixedNow - 1, en, fixedNow), 'resetting soon');
assert.equal(clientHelpers.resetText(undefined, zh, fixedNow), '');
assert.equal(clientHelpers.resetText(0, en, fixedNow), '');
assert.equal(clientHelpers.resetText(fixedNow + 86_400_000, zh, fixedNow), '1 天后刷新');
assert.equal(clientHelpers.fmtStamp(new Date(2026, 11, 27, 8, 5, 59).getTime()), '2026-12-27 08:05');

// --- browser helpers: balance auto-refresh interval setting ------------------
assert.equal(clientHelpers.BALANCE_INTERVAL_DEFAULT, 2);
assert.equal(clientHelpers.BALANCE_INTERVAL_KEY, 'dsh-model-refresh:balance-interval-minutes');
for (const [value, expected] of [[2, 2], ['15', 15], [' 1440 ', 1440], ['1', 1], [1, 1]]) {
  assert.equal(clientHelpers.parseIntervalMinutes(value), expected, String(value));
}
for (const bad of [0, 1441, -5, 1.5, '1.5', '', '  ', 'abc', null, undefined, true, {}]) {
  assert.equal(clientHelpers.parseIntervalMinutes(bad), null, `reject ${String(bad)}`);
}
assert.equal(clientHelpers.intervalMsFor(2), 120_000);
assert.equal(clientHelpers.intervalMsFor(7), 420_000);
// Loading the client without browser storage must not throw, and uses 2 minutes.
assert.equal(typeof clientHelpers.readStoredIntervalMinutes(), 'number');
assert.equal(clientHelpers.balanceInterval.minutes, clientHelpers.BALANCE_INTERVAL_DEFAULT);

// A module instance given a working storage remembers the chosen interval across loads.
const loadClientWithStorage = (storage) => {
  let entry;
  new Function('window', 'localStorage', clientSource)({ __ModuleLoader__: { load(value) { entry = value; } } }, storage);
  return entry.factory(() => reactStub).__test;
};
const memoryStore = new Map();
const fakeStorage = {
  getItem: (key) => (memoryStore.has(key) ? memoryStore.get(key) : null),
  setItem: (key, value) => { memoryStore.set(key, String(value)); },
  removeItem: (key) => { memoryStore.delete(key); },
};
const storedHelpers = loadClientWithStorage(fakeStorage);
assert.equal(storedHelpers.balanceInterval.minutes, 2);
assert.equal(storedHelpers.setBalanceIntervalMinutes(15), true);
assert.equal(memoryStore.get('dsh-model-refresh:balance-interval-minutes'), '15');
assert.equal(storedHelpers.balanceInterval.minutes, 15);
assert.equal(storedHelpers.readStoredIntervalMinutes(), 15);
// A fresh load (reload / next DSH start on the same origin) restores the stored value.
assert.equal(loadClientWithStorage(fakeStorage).balanceInterval.minutes, 15);
// Corrupt or out-of-range stored values fall back to the default.
memoryStore.set('dsh-model-refresh:balance-interval-minutes', 'soon');
assert.equal(storedHelpers.readStoredIntervalMinutes(), 2);
memoryStore.set('dsh-model-refresh:balance-interval-minutes', '0');
assert.equal(storedHelpers.readStoredIntervalMinutes(), 2);
memoryStore.set('dsh-model-refresh:balance-interval-minutes', '1441');
assert.equal(storedHelpers.readStoredIntervalMinutes(), 2);
// Storage that refuses reads/writes: default is used, a save still applies for this session.
const refusedStorage = {
  getItem: () => { throw new Error('storage denied'); },
  setItem: () => { throw new Error('storage denied'); },
};
const refusedHelpers = loadClientWithStorage(refusedStorage);
assert.equal(refusedHelpers.balanceInterval.minutes, 2);
assert.equal(refusedHelpers.setBalanceIntervalMinutes(10), false);
assert.equal(refusedHelpers.balanceInterval.minutes, 10);
assert.equal(refusedHelpers.readStoredIntervalMinutes(), 2);

const listen = (handler) => new Promise((resolve) => {
  const server = http.createServer(handler);
  server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
});
const json = (response, status, body) => {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
};

// OpenAI-compatible: bearer auth at {base}/models.
const openai = await listen((request, response) => {
  if (request.url.startsWith('/v1/models') && request.headers.authorization === 'Bearer sk-test') {
    return json(response, 200, { data: [{ id: 'o1' }, { id: 'o2' }] });
  }
  return json(response, 401, { error: 'unauthorized' });
});
const openaiResult = await probeModels({ baseURL: `http://127.0.0.1:${openai.port}/v1`, api: 'openai-completions', apiKey: 'sk-test', headers: {} });
assert.equal(openaiResult.via, 'OpenAI 兼容');
assert.deepEqual(openaiResult.models.map((model) => model.id), ['o1', 'o2']);
openai.server.close();

// Anthropic-style gateway: bearer 401, x-api-key at {root}/v1/models with has_more paging.
const anthropic = await listen((request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  if (url.pathname === '/anthropic/v1/models' && request.headers['x-api-key'] === 'sk-test') {
    if (url.searchParams.get('after') === 'm1') return json(response, 200, { data: [{ id: 'm2' }], has_more: false });
    return json(response, 200, {
      data: [{ id: 'm1', display_name: 'M1', max_input_tokens: 1000, max_tokens: 200 }],
      has_more: true,
      last_id: 'm1',
    });
  }
  return json(response, 401, { error: 'unauthorized' });
});
const anthropicResult = await probeModels({ baseURL: `http://127.0.0.1:${anthropic.port}/anthropic`, api: '', apiKey: 'sk-test', headers: {} });
assert.equal(anthropicResult.via, 'Anthropic');
assert.deepEqual(anthropicResult.models, [
  { id: 'm1', name: 'M1', contextWindow: 1000, maxTokens: 200 },
  { id: 'm2', name: 'm2' },
]);
anthropic.server.close();

// Gemini: x-goog-api-key at {base}/models, entries without generateContent are skipped.
const google = await listen((request, response) => {
  if (request.url.startsWith('/v1beta/models') && request.headers['x-goog-api-key'] === 'sk-test') {
    return json(response, 200, {
      models: [
        { name: 'models/g1', displayName: 'G1', inputTokenLimit: 100, outputTokenLimit: 10, supportedGenerationMethods: ['generateContent'] },
        { name: 'models/emb', supportedGenerationMethods: ['embedContent'] },
      ],
    });
  }
  return json(response, 403, { error: 'forbidden' });
});
const googleResult = await probeModels({ baseURL: `http://127.0.0.1:${google.port}/v1beta`, api: 'google-generative-ai', apiKey: 'sk-test', headers: {} });
assert.equal(googleResult.via, 'Gemini');
assert.deepEqual(googleResult.models, [{ id: 'g1', name: 'G1', contextWindow: 100, maxTokens: 10 }]);
google.server.close();

// Every attempt failing reports each one.
const broken = await listen((request, response) => json(response, 500, { error: 'boom' }));
await assert.rejects(
  () => probeModels({ baseURL: `http://127.0.0.1:${broken.port}/v1`, api: '', apiKey: 'sk-test', headers: {} }),
  (error) => /OpenAI 兼容：HTTP 500/.test(error.message) && /Anthropic：HTTP 500/.test(error.message) && /Gemini：HTTP 500/.test(error.message),
);
broken.server.close();

console.log('unit tests passed');
