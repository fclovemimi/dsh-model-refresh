import assert from 'node:assert/strict';
import http from 'node:http';
import { buildModel, isLikelyChatModel, parseListing, probeModels } from '../index.js';

// --- pure helpers -----------------------------------------------------------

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

// --- probe against mock endpoints -------------------------------------------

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
