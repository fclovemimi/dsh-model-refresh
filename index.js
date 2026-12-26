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
 * The browser half (client.js) calls three exact connection routes:
 *   GET  /api/model-refresh/providers  -> { ok, version, providers }
 *   POST /api/model-refresh/update     -> { ok, results, updated, backup }
 *     body { providers: string[], prune?: boolean }
 *   GET  /api/model-refresh/balance    -> { ok, version, balances, low, updatedAt }
 *     ?force=1 bypasses the short balance cache.
 */
import { copyFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';

const PI_AI_PACKAGE = '@deepseek-ai/dsh-llm-pi-ai';
/** The official DeepSeek provider is curated by its own plugin; this page never touches it. */
const HIDDEN_PROVIDERS = new Set(['deepseek']);
// Exact Fetch routes are registered with their full path below /api
// (connection validates that the path starts with the API prefix).
const ROUTE_PROVIDERS = '/api/model-refresh/providers';
const ROUTE_UPDATE = '/api/model-refresh/update';
const ROUTE_BALANCE = '/api/model-refresh/balance';
const ROUTE_ARK_CREDS = '/api/model-refresh/ark-credentials';
const ROUTE_BAILIAN = '/api/model-refresh/bailian-login';
const REQUEST_TIMEOUT_MS = 30_000;
const BALANCE_TIMEOUT_MS = 15_000;
/** A subscription window at or below this remaining share counts as low. */
const LOW_REMAINING_PERCENT = 10;
/** Coalesce balance polls that land close together; manual refresh bypasses. */
const BALANCE_CACHE_MS = 60_000;
/** Bound a `bl usage token-plan` child process; it self-updates on first idle run. */
const BAILIAN_QUERY_TIMEOUT_MS = 45_000;
const ANTHROPIC_VERSION = '2023-06-01';
const LIST_LIMIT = 1000;
const MAX_PAGES = 10;
/**
 * Bumped whenever the route contract changes. The browser half compares it with
 * its own expectation, so a page that talks to a Host still running older code
 * can disable the prune option instead of silently writing only-add.
 */
export const HOST_VERSION = 6;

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

// ---------------------------------------------------------------------------
// Subscription (code plan) balance
// ---------------------------------------------------------------------------

/** Which subscription a provider sells, decided by its id / endpoint host. */
export function balanceKind(provider) {
  const id = (text(provider.id) ?? '').toLowerCase();
  let host = '';
  try { host = new URL(provider.baseURL).hostname.toLowerCase(); } catch { host = ''; }
  if (id.includes('minimax') || host.includes('minimax')) return 'minimax';
  if (id.includes('qwen') || host.includes('qianwenaiapi') || host.includes('dashscope') || host.includes('aliyuncs')) return 'qwen';
  if (host.includes('volces.com') || id.includes('ark') || id.includes('volc')) return 'ark';
  return 'none';
}

const numberOf = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
};

/** Provider reset stamps arrive as epoch seconds or milliseconds; normalize to milliseconds. */
export const epochMs = (value) => {
  const n = numberOf(value);
  if (n === undefined || n <= 0) return undefined;
  return n < 1e12 ? n * 1000 : n;
};

/** Parse a percentage that may arrive as a number or a string like "3%". */
const percent = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string') return undefined;
  const parsed = Number(value.replace('%', '').trim());
  return Number.isFinite(parsed) ? parsed : undefined;
};

/** A window is low when exhausted (status 2) or its remaining share is tiny. */
export function windowLow(window) {
  if (window.status === 2) return true;
  return typeof window.remainingPercent === 'number' && window.remainingPercent <= LOW_REMAINING_PERCENT;
}

/** Any live subscription window at/below the threshold makes the provider low. */
export function balanceLow(windows) {
  return (windows ?? []).some((window) => window.status !== 3 && windowLow(window));
}

/**
 * MiniMax reports used percent; remaining is 100 - used. status: 1 normal,
 * 2 exhausted, 3 not applicable. -1 counts mean only percentages are published.
 */
export function parseMiniMaxRemains(body) {
  const rows = isRecord(body) && Array.isArray(body.model_remains) ? body.model_remains : [];
  const windows = [];
  for (const row of rows) {
    if (!isRecord(row)) continue;
    const scopes = [
      ['interval', 'current_interval_used_percent', 'current_interval_status', 'end_time'],
      ['weekly', 'current_weekly_used_percent', 'current_weekly_status', 'weekly_end_time'],
    ];
    for (const [scope, usedKey, statusKey, resetKey] of scopes) {
      const status = numberOf(row[statusKey]);
      if (status === undefined) continue;
      const used = percent(row[usedKey]);
      windows.push({
        scope,
        label: text(row.model_name) ?? 'general',
        usedPercent: used,
        remainingPercent: used === undefined ? undefined : Math.max(0, 100 - used),
        status,
        resetAt: epochMs(row[resetKey]),
      });
    }
  }
  return windows;
}

/** Volcano Ark Coding Plan: Result.QuotaUsage[] with a used Percent per level. */
const ARK_LEVEL_SCOPE = { session: 'interval', weekly: 'weekly', monthly: 'monthly' };
export function parseArkQuota(result) {
  const rows = isRecord(result) && Array.isArray(result.QuotaUsage) ? result.QuotaUsage : [];
  const windows = [];
  for (const row of rows) {
    if (!isRecord(row)) continue;
    const used = numberOf(row.Percent);
    const reset = numberOf(row.ResetTimestamp);
    const level = (text(row.Level) ?? '').toLowerCase();
    windows.push({
      scope: ARK_LEVEL_SCOPE[level] ?? 'quota',
      label: text(row.Level) ?? 'coding',
      usedPercent: used,
      remainingPercent: used === undefined ? undefined : Math.max(0, 100 - used),
      status: used === undefined ? 1 : (used >= 100 ? 2 : 1),
      resetAt: epochMs(reset),
    });
  }
  return windows;
}

async function probeMiniMaxBalance(baseURL, apiKey) {
  let origin;
  try { origin = new URL(baseURL).origin; } catch { return { kind: 'error', windows: [], message: '无效的接口地址' }; }
  const response = await fetch(`${origin}/backend/account/token_plan/remains_percent`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(BALANCE_TIMEOUT_MS),
  });
  const body = await response.json().catch(() => undefined);
  const base = isRecord(body) && isRecord(body.base_resp) ? body.base_resp : undefined;
  if (!response.ok || (base !== undefined && numberOf(base.status_code) !== 0)) {
    const detail = base !== undefined ? text(base.status_msg) : undefined;
    return { kind: 'error', windows: [], message: `余额接口 HTTP ${response.status}${detail ? `：${detail}` : ''}` };
  }
  const windows = parseMiniMaxRemains(body);
  if (windows.length === 0) return { kind: 'error', windows: [], message: '余额接口未返回配额数据' };
  return { kind: 'ok', windows, message: '' };
}

const encodeRfc3986 = (value) => encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
const lowerKeys = (obj) => Object.fromEntries(Object.entries(obj ?? {}).map(([key, value]) => [key.toLowerCase(), value]));
const sha256Hex = (data) => createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => createHmac('sha256', key).update(data).digest();

/** Volcano Engine V4 signature (HMAC-SHA256; the raw secret is the root key). */
export function signVolcano({ method, url, headers, body, accessKey, secretKey, region, service, now }) {
  const target = new URL(url);
  const date = now ?? new Date();
  const xDate = date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const shortDate = xDate.slice(0, 8);
  const credentialScope = `${shortDate}/${region}/${service}/request`;
  const allHeaders = { host: target.host, 'x-date': xDate, ...lowerKeys(headers) };
  const signedNames = Object.keys(allHeaders).sort();
  const canonicalHeaders = signedNames.map((name) => `${name}:${String(allHeaders[name]).trim()}\n`).join('');
  const signedHeaders = signedNames.join(';');
  const query = [...target.searchParams.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${encodeRfc3986(key)}=${encodeRfc3986(value)}`)
    .join('&');
  const canonicalRequest = [method.toUpperCase(), target.pathname || '/', query, canonicalHeaders, signedHeaders, sha256Hex(body ?? '')].join('\n');
  const stringToSign = ['HMAC-SHA256', xDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
  const kSigning = hmac(hmac(hmac(hmac(secretKey, shortDate), region), service), 'request');
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');
  return {
    authorization: `HMAC-SHA256 Credential=${accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    xDate,
  };
}

const ARK_AK_ALIASES = ['VOLC_ARK_ACCESS_KEY_ID', 'VOLC_ACCESS_KEY_ID', 'VOLC_ACCESSKEY', 'VOLCENGINE_ACCESS_KEY_ID'];
const ARK_SK_ALIASES = ['VOLC_ARK_ACCESS_KEY_SECRET', 'VOLC_ACCESS_KEY_SECRET', 'VOLC_SECRETKEY', 'VOLC_SECRET_KEY', 'VOLCENGINE_ACCESS_KEY_SECRET'];
/** Canonical credential refs the page writes; resolve also honours the aliases and ambient env. */
const ARK_AK_REF = ARK_AK_ALIASES[0];
const ARK_SK_REF = ARK_SK_ALIASES[0];

/** Resolve Ark AK/SK from the DSH credential store first, then ambient fallbacks. */
async function resolveArkKeys(ctx) {
  let accessKey;
  let secretKey;
  for (const ref of ARK_AK_ALIASES) {
    accessKey = await resolveApiKey(ctx, ref);
    if (accessKey !== undefined) break;
  }
  for (const ref of ARK_SK_ALIASES) {
    secretKey = await resolveApiKey(ctx, ref);
    if (secretKey !== undefined) break;
  }
  return { accessKey, secretKey };
}

async function probeArkBalance(ctx) {
  const { accessKey, secretKey } = await resolveArkKeys(ctx);
  if (accessKey === undefined || secretKey === undefined) {
    return { kind: 'unavailable', windows: [], message: 'Coding Plan 余额需在「更新模型」页面填写火山 AK/SK（保存到 DSH 凭据，无需系统环境变量）' };
  }
  const url = 'https://open.volcengineapi.com/?Action=GetCodingPlanUsage&Region=cn-beijing&Version=2024-01-01';
  const body = '{}';
  const headers = { 'content-type': 'application/json' };
  const { authorization, xDate } = signVolcano({ method: 'POST', url, headers, body, accessKey, secretKey, region: 'cn-beijing', service: 'ark' });
  const response = await fetch(url, {
    method: 'POST',
    headers: { ...headers, 'x-date': xDate, Authorization: authorization },
    body,
    signal: AbortSignal.timeout(BALANCE_TIMEOUT_MS),
  });
  const data = await response.json().catch(() => undefined);
  if (!response.ok) {
    const meta = isRecord(data) && isRecord(data.ResponseMetadata) ? data.ResponseMetadata : undefined;
    const err = meta !== undefined && isRecord(meta.Error) ? meta.Error : undefined;
    const detail = err !== undefined ? `${text(err.Code) ?? ''} ${text(err.Message) ?? ''}`.trim() : '';
    return { kind: 'error', windows: [], message: `Coding Plan 接口 HTTP ${response.status}${detail ? `：${detail}` : ''}` };
  }
  const windows = parseArkQuota(isRecord(data) ? data.Result : undefined);
  if (windows.length === 0) return { kind: 'error', windows: [], message: 'Coding Plan 接口未返回配额数据' };
  return { kind: 'ok', windows, message: '' };
}

/**
 * Bailian Token Plan usage is not exposed by the API key; it is read through the
 * `bl` CLI (Console OAuth). `bl usage token-plan --output json --quiet` prints
 * {per1MonthPercentage (used fraction 0..1), per1MonthResetTime (ms), hasQuotaData}.
 * Banner / skill-sync noise goes to stderr, so we parse stdout only.
 */
function runBailian(args) {
  return new Promise((resolve) => {
    const entry = findBailianEntry();
    if (entry === undefined) { resolve({ code: -1, stdout: '', stderr: '' }); return; }
    let child;
    try {
      child = spawn(process.execPath, [entry, ...args], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    } catch (error) {
      resolve({ code: -2, stdout: '', stderr: messageOf(error) });
      return;
    }
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk) => { stdout = (stdout + chunk.toString()).slice(-65_536); });
    child.stderr?.on('data', (chunk) => { stderr = (stderr + chunk.toString()).slice(-4000); });
    let settled = false;
    const finish = (code) => {
      if (settled) return;
      settled = true;
      try { clearTimeout(timer); } catch { /* already cleared */ }
      resolve({ code, stdout, stderr });
    };
    const timer = setTimeout(() => { try { child.kill(); } catch { /* gone */ } finish(-3); }, BAILIAN_QUERY_TIMEOUT_MS);
    child.on('error', () => finish(-4));
    child.on('exit', (code) => finish(code ?? -5));
  });
}

/** Pull the monthly Token Plan usage out of `bl usage token-plan` stdout, tolerating any prefix noise. */
export function parseTokenPlanUsage(stdout) {
  const used = String(stdout ?? '').match(/"per1MonthPercentage"\s*:\s*(-?[0-9.eE+]+)/);
  if (used === null) return undefined;
  const fraction = Number(used[1]);
  if (!Number.isFinite(fraction)) return undefined;
  const has = String(stdout).match(/"hasQuotaData"\s*:\s*(true|false)/);
  const reset = String(stdout).match(/"per1MonthResetTime"\s*:\s*([0-9]+)/);
  const usedPercent = Math.min(100, Math.max(0, fraction * 100));
  return {
    usedPercent,
    remainingPercent: Math.max(0, 100 - usedPercent),
    hasQuota: has ? has[1] === 'true' : true,
    resetAt: epochMs(reset?.[1]),
  };
}

async function probeQwenBalance() {
  const out = await runBailian(['usage', 'token-plan', '--output', 'json', '--quiet', '--timeout', '30']);
  if (out.code === -1) {
    return { kind: 'unavailable', login: 'bailian', windows: [], message: '未找到 bl CLI（bailian-cli）；安装后可点「登录百炼」并读取额度' };
  }
  const parsed = parseTokenPlanUsage(out.stdout);
  if (parsed === undefined) {
    const hint = out.code !== 0 ? `（bl 退出码 ${out.code}）` : '';
    return { kind: 'unavailable', login: 'bailian', windows: [], message: `未取到 Token Plan 额度${hint}；请先点「登录百炼」完成 OAuth 登录` };
  }
  if (parsed.hasQuota !== true) {
    return { kind: 'unavailable', login: 'bailian', windows: [], message: '该百炼账号暂无 Token Plan 额度数据（可能未订阅该套餐）' };
  }
  const window = {
    scope: 'monthly',
    label: 'token plan',
    usedPercent: parsed.usedPercent,
    remainingPercent: parsed.remainingPercent,
    status: parsed.usedPercent >= 100 ? 2 : 1,
    resetAt: parsed.resetAt,
  };
  return { kind: 'ok', login: 'bailian', windows: [window], message: '' };
}

async function probeBalance(ctx, provider) {
  const kind = balanceKind(provider);
  const base = { provider: provider.id, name: provider.name, plan: '', kind, windows: [], low: false, message: '' };
  if (kind === 'none') return { ...base, message: '无订阅计划' };
  if (kind === 'qwen') {
    const out = await probeQwenBalance();
    return { ...base, plan: 'token', ...out, low: balanceLow(out.windows) };
  }
  const apiKey = await resolveApiKey(ctx, provider.apiKeyEnv);
  if (apiKey === undefined && kind !== 'ark') return { ...base, plan: 'token', kind: 'unavailable', message: '未解析到 API Key' };
  const plan = kind === 'ark' ? 'coding' : 'token';
  try {
    const out = kind === 'minimax' ? await probeMiniMaxBalance(provider.baseURL, apiKey) : await probeArkBalance(ctx);
    return { ...base, plan, ...out, low: balanceLow(out.windows) };
  } catch (error) {
    return { ...base, plan, kind: 'error', message: messageOf(error) };
  }
}

let balanceCache = { at: 0, payload: undefined };

/** Every listed provider's subscription balance, plus the aggregate low flag. */
export async function describeBalances(ctx, force = false) {
  const now = Date.now();
  if (!force && balanceCache.payload !== undefined && now - balanceCache.at < BALANCE_CACHE_MS) return balanceCache.payload;
  const listed = await describeProviders(ctx);
  if (listed.ok !== true) return { ok: false, error: listed.error };
  const balances = await Promise.all(listed.providers.map((provider) => probeBalance(ctx, provider)));
  const payload = { ok: true, version: HOST_VERSION, balances, low: balances.some((balance) => balance.low === true), updatedAt: now };
  balanceCache = { at: now, payload };
  return payload;
}

async function handleBalance(ctx, request) {
  let force = false;
  try { force = new URL(request.url).searchParams.get('force') === '1'; } catch { force = false; }
  return Response.json(await describeBalances(ctx, force));
}

/** Whether Ark AK/SK resolve, with a masked AK tail; never exposes the secret. */
async function arkCredStatus(ctx) {
  const { accessKey, secretKey } = await resolveArkKeys(ctx);
  return {
    configured: accessKey !== undefined && secretKey !== undefined,
    accessKeyConfigured: accessKey !== undefined,
    secretKeyConfigured: secretKey !== undefined,
    accessKeyMasked: accessKey !== undefined ? `…${accessKey.slice(-4)}` : '',
  };
}

/** GET reports configuration state; POST stores (or clears) Ark AK/SK in the DSH credential store. */
export async function handleArkCreds(ctx, request) {
  if (request.method === 'GET') {
    return Response.json({ ok: true, version: HOST_VERSION, ...(await arkCredStatus(ctx)) });
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: '请求体不是 JSON' }, { status: 400 });
  }
  if (!isRecord(body)) return Response.json({ ok: false, error: '请求体不是 JSON 对象' }, { status: 400 });
  if (body.clear === true) {
    await ctx.credentials.unset(ARK_AK_REF);
    await ctx.credentials.unset(ARK_SK_REF);
    balanceCache = { at: 0, payload: undefined };
    return Response.json({ ok: true, version: HOST_VERSION, ...(await arkCredStatus(ctx)) });
  }
  const accessKey = text(body.accessKey);
  const secretKey = text(body.secretKey);
  if (accessKey === undefined || secretKey === undefined) {
    return Response.json({ ok: false, error: '需要同时填写 Access Key ID 和 Secret Access Key' }, { status: 400 });
  }
  try {
    await ctx.credentials.set(ARK_AK_REF, accessKey);
    await ctx.credentials.set(ARK_SK_REF, secretKey);
  } catch (error) {
    return Response.json({ ok: false, error: `保存凭据失败：${messageOf(error)}` }, { status: 500 });
  }
  balanceCache = { at: 0, payload: undefined };
  return Response.json({ ok: true, version: HOST_VERSION, ...(await arkCredStatus(ctx)) });
}

// ---------------------------------------------------------------------------
// Bailian (Aliyun Model Studio) OAuth login. The `bl` CLI owns the browser and
// the local callback; we only launch it, surface the authorization URL, and
// track the child's exit. We never call `bl auth status` (it can hang on a slow
// console refresh); exit code 0 is the success signal.
// ---------------------------------------------------------------------------
const BAILIAN_LOGIN_TIMEOUT_MS = 300_000;

/** Locate the bailian-cli JS entry without hardcoding a user profile path. */
function findBailianEntry() {
  const rel = join('node_modules', 'bailian-cli', 'dist', 'bailian.mjs');
  const roots = [];
  if (process.env.APPDATA) roots.push(join(process.env.APPDATA, 'npm'));
  const sep = process.platform === 'win32' ? ';' : ':';
  for (const dir of (process.env.PATH ?? '').split(sep)) if (dir !== '') roots.push(dir);
  for (const root of roots) {
    const candidate = join(root, rel);
    try { if (existsSync(candidate)) return candidate; } catch { /* unreadable root */ }
  }
  return undefined;
}

/** First authorization-looking URL the CLI prints, for manual opening. */
function extractAuthUrl(output) {
  const urls = output.match(/https?:\/\/[^\s"'<>]+/g) ?? [];
  const auth = urls.find((u) => /oauth|signin|authorize|login|account\.aliyun|console\.aliyun/i.test(u));
  return auth ?? urls.find((u) => u.includes('?')) ?? '';
}

let bailianLogin = { phase: 'idle', url: '', message: '', exitCode: null, startedAt: 0, child: undefined, timer: undefined, output: '' };

function bailianState() {
  return { phase: bailianLogin.phase, url: bailianLogin.url, message: bailianLogin.message, exitCode: bailianLogin.exitCode, startedAt: bailianLogin.startedAt };
}

function finishBailianLogin(phase, exitCode, message) {
  if (bailianLogin.timer !== undefined) clearTimeout(bailianLogin.timer);
  bailianLogin = { phase, url: bailianLogin.url, message, exitCode, startedAt: bailianLogin.startedAt, child: undefined, timer: undefined, output: bailianLogin.output };
  if (phase === 'success') balanceCache = { at: 0, payload: undefined };
}

function startBailianLogin() {
  if (bailianLogin.phase === 'waiting') return bailianState();
  const entry = findBailianEntry();
  if (entry === undefined) {
    bailianLogin = { phase: 'failed', url: '', message: '未找到 bl CLI（bailian-cli）。请先安装：npm i -g bailian-cli', exitCode: null, startedAt: 0, child: undefined, timer: undefined, output: '' };
    return bailianState();
  }
  let child;
  try {
    child = spawn(process.execPath, [entry, 'auth', 'login', '--oauth'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  } catch (error) {
    bailianLogin = { phase: 'failed', url: '', message: `启动登录失败：${messageOf(error)}`, exitCode: null, startedAt: 0, child: undefined, timer: undefined, output: '' };
    return bailianState();
  }
  bailianLogin = { phase: 'waiting', url: '', message: '已启动 OAuth 登录，请在浏览器完成授权', exitCode: null, startedAt: Date.now(), child, timer: undefined, output: '' };
  const onData = (chunk) => {
    bailianLogin.output = (bailianLogin.output + chunk.toString()).slice(-8000);
    const url = extractAuthUrl(bailianLogin.output);
    if (url !== '') bailianLogin.url = url;
  };
  child.stdout?.on('data', onData);
  child.stderr?.on('data', onData);
  child.on('error', (error) => finishBailianLogin('failed', null, `登录进程错误：${messageOf(error)}`));
  child.on('exit', (code) => finishBailianLogin(code === 0 ? 'success' : 'failed', code, code === 0 ? '百炼登录成功' : `登录未完成（退出码 ${code ?? 'null'}）`));
  bailianLogin.timer = setTimeout(() => {
    try { child.kill(); } catch { /* already gone */ }
    finishBailianLogin('failed', null, '登录超时（5 分钟未完成授权）');
  }, BAILIAN_LOGIN_TIMEOUT_MS);
  return bailianState();
}

export async function handleBailianLogin(ctx, request) {
  if (request.method === 'GET') return Response.json({ ok: true, version: HOST_VERSION, ...bailianState() });
  let body = {};
  try { body = await request.json(); } catch { body = {}; }
  if (isRecord(body) && body.cancel === true) {
    if (bailianLogin.child !== undefined) { try { bailianLogin.child.kill(); } catch { /* already gone */ } }
    finishBailianLogin('idle', null, '');
    return Response.json({ ok: true, version: HOST_VERSION, ...bailianState() });
  }
  return Response.json({ ok: true, version: HOST_VERSION, ...startBailianLogin() });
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
  ctx.effect(
    () =>
      ctx.connection.fetch.register({
        path: ROUTE_BALANCE,
        methods: ['GET'],
        requestBody: 'buffered',
        fetch: (request) => handleBalance(ctx, request),
      }),
    'model-refresh: balance route',
  );
  ctx.effect(
    () =>
      ctx.connection.fetch.register({
        path: ROUTE_ARK_CREDS,
        methods: ['GET', 'POST'],
        requestBody: 'buffered',
        fetch: (request) => handleArkCreds(ctx, request),
      }),
    'model-refresh: ark credentials route',
  );
  ctx.effect(
    () =>
      ctx.connection.fetch.register({
        path: ROUTE_BAILIAN,
        methods: ['GET', 'POST'],
        requestBody: 'buffered',
        fetch: (request) => handleBailianLogin(ctx, request),
      }),
    'model-refresh: bailian login route',
  );
}
