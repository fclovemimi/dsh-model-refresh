/**
 * Host half of the model-refresh bundle.
 *
 * Lists the API-bound model providers configured for pi-ai and refreshes their
 * model lists from each provider's own `/models` endpoint.
 *
 * Default write is only-add: a configured model is never removed or reordered,
 * and a model the endpoint no longer advertises is reported, not deleted. With
 * the prune option the endpoint becomes the source of truth: configured models
 * it no longer advertises are deleted. Both modes back up the profile patch
 * before writing, and prune also reports other configuration that still names
 * a deleted model.
 *
 * The browser half (client.js) calls two exact connection routes:
 *   GET  /api/model-refresh/providers  -> { ok, version, providers }
 *   POST /api/model-refresh/update     -> { ok, results, updated, backup }
 *     body { providers: string[], prune?: boolean }
 */
import { copyFile } from 'node:fs/promises';

const PI_AI_PACKAGE = '@deepseek-ai/dsh-llm-pi-ai';
/** The official DeepSeek provider is curated by its own plugin; this page never touches it. */
const HIDDEN_PROVIDERS = new Set(['deepseek']);
// Exact Fetch routes are registered with their full path below /api
// (connection validates that the path starts with the API prefix).
const ROUTE_PROVIDERS = '/api/model-refresh/providers';
const ROUTE_UPDATE = '/api/model-refresh/update';
const REQUEST_TIMEOUT_MS = 30_000;
const ANTHROPIC_VERSION = '2023-06-01';
const LIST_LIMIT = 1000;
const MAX_PAGES = 10;
/**
 * Bumped whenever the route contract changes. The browser half compares it with
 * its own expectation, so a page that talks to a Host still running older code
 * can disable the prune option instead of silently writing only-add.
 */
export const HOST_VERSION = 2;

/** Whole tokens in a model id that mark a non-conversation model. */
const NON_CHAT_TOKENS = new Set([
  'embed', 'embedding', 'embeddings', 'rerank', 'reranker', 'reranking',
  'tts', 'asr', 'stt', 'speech', 'voice', 'audio', 'transcribe', 'transcription', 'whisper',
  'image', 'img', 'video', 'wan', 'wanx', 'flux', 'diffusion', 'kolors',
  'realtime', 'moderation', 'guard', 'guardrail',
]);
/** Substrings that mark a non-conversation model even when they are not whole tokens. */
const NON_CHAT_SUBSTRINGS = [
  'dall-e', 'gpt-image', 'text-embedding', 'omni-moderation', 'text-moderation',
  'jina-embeddings', 'jina-reranker', 'cosyvoice', 'sambert', 'paraformer',
  'sensevoice', 'stable-diffusion', 'gemini-embedding', 'gpt-4o-mini-tts',
  'gpt-4o-transcribe', 'gpt-4o-mini-transcribe', 'qwen-image', 'qwen-audio',
  'wan2', 'wanx', 'bge-', 'gte-', 'm3e-', 'jina-clip', 'sora', 'veo', 'imagen',
];

const messageOf = (error) => {
  if (!(error instanceof Error)) return String(error);
  // Node's fetch wraps the real reason in `cause`; without it "fetch failed" hides
  // whether the host was refused, unreachable or timed out.
  const cause = error.cause;
  const detail = cause instanceof Error ? (cause.code ?? cause.message) : typeof cause === 'string' ? cause : undefined;
  if (detail === undefined || error.message.includes(String(detail))) return error.message;
  return `${error.message} (${detail})`;
};

function text(...values) {
  for (const value of values) if (typeof value === 'string' && value.trim() !== '') return value.trim();
  return undefined;
}

function positiveInt(...values) {
  for (const value of values) {
    const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
    if (Number.isFinite(number) && number >= 1) return Math.floor(number);
  }
  return undefined;
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** True when a model id looks like a conversation model this configuration can serve. */
export function isLikelyChatModel(id) {
  const lower = id.toLowerCase();
  for (const fragment of NON_CHAT_SUBSTRINGS) if (lower.includes(fragment)) return false;
  return !lower.split(/[^a-z0-9]+/).some((token) => NON_CHAT_TOKENS.has(token));
}

/** Candidate listing endpoints, most likely protocol first. */
function listingAttempts(baseURL, api) {
  const base = baseURL.replace(/\/+$/, '');
  const root = base.endsWith('/v1') ? base.slice(0, -3) : base;
  const attempts = {
    openai: {
      label: 'OpenAI 兼容',
      url: `${base}/models?limit=${LIST_LIMIT}`,
      auth: (key) => ({ authorization: `Bearer ${key}` }),
    },
    anthropic: {
      label: 'Anthropic',
      url: `${root}/v1/models?limit=${LIST_LIMIT}`,
      auth: (key) => ({ 'x-api-key': key, 'anthropic-version': ANTHROPIC_VERSION }),
    },
    google: {
      label: 'Gemini',
      url: `${base}/models?pageSize=${LIST_LIMIT}`,
      auth: (key) => ({ 'x-goog-api-key': key }),
    },
  };
  const order = api === 'anthropic-messages' ? ['anthropic', 'openai', 'google']
    : api === 'google-generative-ai' ? ['google', 'openai', 'anthropic']
    : ['openai', 'anthropic', 'google'];
  return order.map((kind) => attempts[kind]);
}

/** Read one listing reply: OpenAI/Anthropic `data`, Gemini `models` array, or an enriched `models` map. */
export function parseListing(body) {
  if (!isRecord(body)) return [];
  const rows = [];
  if (Array.isArray(body.data)) {
    for (const raw of body.data) if (isRecord(raw)) rows.push({ raw });
  } else if (Array.isArray(body.models)) {
    for (const raw of body.models) if (isRecord(raw)) rows.push({ raw });
  } else if (isRecord(body.models)) {
    for (const [key, raw] of Object.entries(body.models)) if (isRecord(raw)) rows.push({ key, raw });
  } else {
    return [];
  }
  const models = [];
  for (const { key, raw } of rows) {
    // Gemini rows carry no `id`: their request id is `name` minus the `models/` prefix.
    const geminiId = typeof raw.name === 'string' && raw.name.startsWith('models/')
      ? raw.name.slice('models/'.length).trim()
      : undefined;
    const id = text(key) ?? text(raw.id) ?? (geminiId === undefined || geminiId === '' ? undefined : geminiId);
    if (id === undefined) continue;
    const methods = Array.isArray(raw.supportedGenerationMethods) ? raw.supportedGenerationMethods : undefined;
    if (methods !== undefined && !methods.includes('generateContent')) continue;
    const contextWindow = positiveInt(
      raw.contextWindow, raw.context_window, raw.context_length, raw.max_input_tokens,
      raw.inputTokenLimit, raw.limit?.context,
    );
    const maxTokens = positiveInt(
      raw.maxOutputTokens, raw.max_output_tokens, raw.maxTokens, raw.max_tokens,
      raw.outputTokenLimit, raw.limit?.output, raw.top_provider?.max_completion_tokens,
    );
    models.push({
      id,
      name: text(raw.display_name, raw.displayName, raw.name) ?? id,
      ...contextWindow === undefined ? {} : { contextWindow },
      ...maxTokens === undefined ? {} : { maxTokens },
    });
  }
  return models;
}

function nextPageUrl(url, body) {
  if (!isRecord(body)) return undefined;
  const separator = url.includes('?') ? '&' : '?';
  if (body.has_more === true && typeof body.last_id === 'string' && body.last_id !== '') {
    return `${url}${separator}after=${encodeURIComponent(body.last_id)}`;
  }
  if (typeof body.nextPageToken === 'string' && body.nextPageToken !== '') {
    return `${url}${separator}pageToken=${encodeURIComponent(body.nextPageToken)}`;
  }
  return undefined;
}

async function readAllPages(attempt, apiKey, headers) {
  const collected = [];
  const seen = new Set();
  let url = attempt.url;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const response = await fetch(url, {
      method: 'GET',
      headers: { accept: 'application/json', ...headers, ...attempt.auth(apiKey) },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 200).replace(/\s+/g, ' ').trim();
      throw new Error(`HTTP ${response.status}${detail === '' ? '' : ` ${detail}`}`);
    }
    const body = await response.json().catch(() => undefined);
    let fresh = 0;
    for (const model of parseListing(body)) {
      if (seen.has(model.id)) continue;
      seen.add(model.id);
      collected.push(model);
      fresh += 1;
    }
    const next = nextPageUrl(url, body);
    if (next === undefined || fresh === 0) break;
    url = next;
  }
  return collected;
}

/** Interrogate a provider endpoint for the models it advertises. */
export async function probeModels({ baseURL, api, apiKey, headers }) {
  const failures = [];
  for (const attempt of listingAttempts(baseURL, api)) {
    try {
      const models = await readAllPages(attempt, apiKey, headers);
      if (models.length > 0) return { models, via: attempt.label };
      failures.push(`${attempt.label}：返回的模型列表为空`);
    } catch (error) {
      failures.push(`${attempt.label}：${messageOf(error)}`);
    }
  }
  throw new Error(failures.join('；'));
}

function configuredModels(profile) {
  if (!Array.isArray(profile.models)) return [];
  return profile.models.filter((model) => isRecord(model) && typeof model.id === 'string');
}

/** The most frequent positive integer a provider's configured models use for `key`. */
function mostCommon(models, key) {
  const counts = new Map();
  for (const model of models) {
    const value = model[key];
    if (!Number.isInteger(value) || value < 1) continue;
    const entry = counts.get(value);
    if (entry === undefined) counts.set(value, { count: 1, order: counts.size });
    else entry.count += 1;
  }
  let best;
  for (const [value, entry] of counts) {
    if (best === undefined || entry.count > best.entry.count
      || (entry.count === best.entry.count && entry.order < best.entry.order)) best = { value, entry };
  }
  return best?.value;
}

function mostCommonInput(models) {
  const counts = new Map();
  for (const model of models) {
    if (!Array.isArray(model.input)) continue;
    const normalized = model.input.filter((value) => value === 'text' || value === 'image');
    if (normalized.length === 0) continue;
    const key = normalized.join(',');
    const entry = counts.get(key);
    if (entry === undefined) counts.set(key, { count: 1, order: counts.size, value: normalized });
    else entry.count += 1;
  }
  let best;
  for (const entry of counts.values()) {
    if (best === undefined || entry.count > best.count || (entry.count === best.count && entry.order < best.order)) best = entry;
  }
  return best === undefined ? undefined : [...best.value];
}

/** One new configuration row; capacities the endpoint omits are estimated from the provider's own models. */
export function buildModel(discovered, existing) {
  const model = { id: discovered.id, name: discovered.name };
  let estimated = false;
  const contextWindow = discovered.contextWindow ?? mostCommon(existing, 'contextWindow');
  if (contextWindow !== undefined) {
    model.contextWindow = contextWindow;
    if (discovered.contextWindow === undefined) estimated = true;
  }
  const maxTokens = discovered.maxTokens ?? mostCommon(existing, 'maxTokens');
  if (maxTokens !== undefined) {
    model.maxTokens = maxTokens;
    if (discovered.maxTokens === undefined) estimated = true;
  }
  const input = mostCommonInput(existing);
  if (input !== undefined) {
    model.input = input;
    estimated = true;
  }
  return { model, estimated };
}

function plainHeaders(value) {
  if (!isRecord(value)) return {};
  const headers = {};
  for (const [key, raw] of Object.entries(value)) if (typeof raw === 'string') headers[key] = raw;
  return headers;
}

function findPiAiEntry(ctx) {
  const entries = ctx.configEditor.entries();
  return entries.find((entry) => entry?.options?.name === PI_AI_PACKAGE);
}

function readProviders(entry) {
  const config = entry?.options?.config;
  return isRecord(config) && isRecord(config.providers) ? config.providers : {};
}

function catalogByProvider(ctx, settingsNs) {
  const catalog = new Map();
  let entries = [];
  try {
    entries = ctx.llm.listConfigurableProviders() ?? [];
  } catch {
    entries = [];
  }
  for (const item of entries) {
    if (!isRecord(item) || typeof item.provider !== 'string') continue;
    if (settingsNs !== undefined && item.settingsNs !== settingsNs) continue;
    catalog.set(item.provider, item);
  }
  return catalog;
}

async function resolveApiKey(ctx, ref) {
  const name = text(ref);
  if (name === undefined) return undefined;
  try {
    const hit = await ctx.credentials.resolve(name);
    if (typeof hit?.value === 'string' && hit.value !== '') return hit.value;
  } catch {
    // Fall through to the launch environment.
  }
  const ambient = process.env[name];
  return typeof ambient === 'string' && ambient !== '' ? ambient : undefined;
}

/** Every pi-ai provider bound to an API key and an endpoint. */
export async function describeProviders(ctx) {
  const entry = findPiAiEntry(ctx);
  if (entry === undefined) return { ok: false, error: `未找到 ${PI_AI_PACKAGE} 的配置项` };
  const profiles = readProviders(entry);
  const catalog = catalogByProvider(ctx, entry.options.id);
  const providers = [];
  for (const [id, profile] of Object.entries(profiles)) {
    if (HIDDEN_PROVIDERS.has(id) || !isRecord(profile)) continue;
    const apiKeyEnv = text(profile.apiKeyEnv);
    const inlineKey = text(profile.apiKey);
    if (apiKeyEnv === undefined && inlineKey === undefined) continue;
    const baseURL = text(profile.baseURL) ?? text(catalog.get(id)?.defaultBaseURL);
    if (baseURL === undefined) continue;
    const models = configuredModels(profile);
    const apiKey = inlineKey ?? await resolveApiKey(ctx, apiKeyEnv);
    providers.push({
      id,
      name: text(profile.displayName) ?? text(catalog.get(id)?.displayName) ?? id,
      baseURL,
      api: text(profile.api) ?? '',
      apiKeyEnv: apiKeyEnv ?? '',
      hasKey: apiKey !== undefined,
      modelCount: models.length,
      modelIds: models.map((model) => model.id),
    });
  }
  return { ok: true, version: HOST_VERSION, providers };
}

async function refreshOne(ctx, target, profile, prune) {
  const result = {
    provider: target.id,
    name: target.name,
    status: 'error',
    via: '',
    total: 0,
    added: [],
    skipped: [],
    missing: [],
    removed: [],
    references: [],
    message: '',
  };
  try {
    const apiKey = text(profile.apiKey) ?? await resolveApiKey(ctx, target.apiKeyEnv);
    if (apiKey === undefined) {
      throw new Error(target.apiKeyEnv === '' ? '未配置 API Key' : `未找到 API Key（${target.apiKeyEnv}）`);
    }
    const probed = await probeModels({
      baseURL: target.baseURL,
      api: target.api,
      apiKey,
      headers: plainHeaders(profile.headers),
    });
    const existing = configuredModels(profile);
    const existingIds = new Set(existing.map((model) => model.id));
    const additions = [];
    for (const discovered of probed.models) {
      if (existingIds.has(discovered.id)) continue;
      if (!isLikelyChatModel(discovered.id)) {
        result.skipped.push(discovered.id);
        continue;
      }
      const built = buildModel(discovered, existing);
      additions.push(built.model);
      result.added.push({ ...built.model, estimated: built.estimated });
    }
    const advertised = new Set(probed.models.map((model) => model.id));
    result.missing = existing.map((model) => model.id).filter((id) => !advertised.has(id));
    // Prune deletes exactly the configured models the endpoint stopped advertising,
    // whatever kind of model they are; the non-chat filter only guards additions.
    result.removed = prune ? [...result.missing] : [];
    result.status = 'ok';
    result.via = probed.via;
    result.total = probed.models.length;
    return { result, additions, removals: result.removed };
  } catch (error) {
    result.message = messageOf(error);
    return { result, additions: [], removals: [] };
  }
}

async function backupPatch(ctx) {
  const path = ctx.configEditor.documentPath;
  if (typeof path !== 'string' || path === '') return '';
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');
  const target = `${path}.bak-model-refresh-${stamp}`;
  try {
    await copyFile(path, target);
    return target;
  } catch {
    return '';
  }
}

function entryLabel(entry) {
  return text(entry?.options?.id) ?? text(entry?.options?.name) ?? '';
}

/**
 * Every configuration value outside pi-ai's own provider model lists that equals
 * one of `ids`, as `{ entry, path }`. A pruned model that something else still
 * names (default model, prompt rewriter, subagent selection) needs attention.
 */
function collectReferences(ctx, ids) {
  const references = new Map();
  if (ids.size === 0) return references;
  const MAX_PER_ID = 20;
  const visit = (value, path, entry) => {
    if (typeof value === 'string') {
      if (!ids.has(value)) return;
      const list = references.get(value) ?? [];
      if (list.length < MAX_PER_ID) list.push({ entry, path });
      references.set(value, list);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, `${path}[${index}]`, entry));
      return;
    }
    if (isRecord(value)) {
      for (const [key, item] of Object.entries(value)) visit(item, path === '' ? key : `${path}.${key}`, entry);
    }
  };
  let entries = [];
  try {
    entries = ctx.configEditor.entries() ?? [];
  } catch {
    entries = [];
  }
  for (const entry of entries) {
    const config = entry?.options?.config;
    if (!isRecord(config)) continue;
    const label = entryLabel(entry);
    for (const [key, value] of Object.entries(config)) {
      // pi-ai's own model lists are the thing being rewritten, not a reference to it.
      if (entry?.options?.name === PI_AI_PACKAGE && key === 'providers') continue;
      visit(value, key, label);
    }
  }
  return references;
}

/** Attach `{ model, entry, path }` references to every pruned model in the results. */
function attachReferences(ctx, results) {
  const removed = new Set(results.flatMap((item) => item.removed));
  if (removed.size === 0) return;
  const references = collectReferences(ctx, removed);
  for (const item of results) {
    item.references = item.removed.flatMap((model) =>
      (references.get(model) ?? []).map((reference) => ({ model, ...reference })));
  }
}

export async function updateProviders(ctx, requested, options) {
  const prune = options?.prune === true;
  const described = await describeProviders(ctx);
  if (described.ok !== true) return described;
  const byId = new Map(described.providers.map((provider) => [provider.id, provider]));
  const targets = [];
  for (const id of requested) {
    const target = byId.get(id);
    if (target !== undefined && !targets.includes(target)) targets.push(target);
  }
  if (targets.length === 0) return { ok: false, error: '没有可更新的供应商' };

  const entry = findPiAiEntry(ctx);
  const profiles = readProviders(entry);
  const refreshed = await Promise.all(targets.map((target) => refreshOne(ctx, target, profiles[target.id], prune)));
  const results = refreshed.map((item) => item.result);
  const changes = refreshed
    .map((item, index) => ({ id: targets[index].id, additions: item.additions, removals: item.removals }))
    .filter((change) => change.additions.length > 0 || change.removals.length > 0);
  if (prune) attachReferences(ctx, results);
  if (changes.length === 0) return { ok: true, results, updated: 0, backup: '' };

  const backup = await backupPatch(ctx);
  await ctx.configEditor.edit(entry, (current) => {
    if (!isRecord(current.providers)) throw new Error('llm-pi-ai 的 providers 配置不是普通对象，无法写入');
    const providers = { ...current.providers };
    for (const change of changes) {
      const profile = { ...(isRecord(providers[change.id]) ? providers[change.id] : {}) };
      const dropped = new Set(change.removals);
      const kept = (Array.isArray(profile.models) ? profile.models : [])
        .filter((model) => !(isRecord(model) && typeof model.id === 'string' && dropped.has(model.id)));
      profile.models = [...kept, ...change.additions];
      providers[change.id] = profile;
    }
    return { ...current, providers };
  });
  return { ok: true, results, updated: changes.length, backup };
}

async function handleProviders(ctx) {
  try {
    return Response.json(await describeProviders(ctx));
  } catch (error) {
    return Response.json({ ok: false, error: messageOf(error) }, { status: 500 });
  }
}

async function handleUpdate(ctx, request) {
  let requested = [];
  let prune = false;
  try {
    const body = await request.json();
    if (Array.isArray(body?.providers)) {
      requested = body.providers.filter((value) => typeof value === 'string' && value.trim() !== '').map((value) => value.trim());
    }
    prune = body?.prune === true;
  } catch {
    return Response.json({ ok: false, error: '请求体不是 JSON' }, { status: 400 });
  }
  if (requested.length === 0) return Response.json({ ok: false, error: '请先勾选至少一个供应商' }, { status: 400 });
  try {
    return Response.json(await updateProviders(ctx, requested, { prune }));
  } catch (error) {
    return Response.json({ ok: false, error: messageOf(error) }, { status: 500 });
  }
}

export const inject = ['connection', 'configEditor', 'llm', 'credentials'];

export function apply(ctx) {
  ctx.effect(
    () =>
      ctx.connection.fetch.register({
        path: ROUTE_PROVIDERS,
        methods: ['GET'],
        requestBody: 'buffered',
        fetch: () => handleProviders(ctx),
      }),
    'model-refresh: provider list route',
  );
  ctx.effect(
    () =>
      ctx.connection.fetch.register({
        path: ROUTE_UPDATE,
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: (request) => handleUpdate(ctx, request),
      }),
    'model-refresh: update route',
  );
}
