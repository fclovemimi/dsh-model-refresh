// Read-only check of the probe against the providers this profile configures.
// Prints endpoint results only; API keys are read from the profile's credential
// store and never printed.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { probeModels } from '../index.js';

// Defaults to the current user's DSH credential store; override with DSH_CREDENTIALS_FILE.
const credentialsPath = process.env.DSH_CREDENTIALS_FILE ?? join(homedir(), '.dsh', '.credentials.yaml');
const credentials = readFileSync(credentialsPath, 'utf8');
const keyOf = (name) => {
  const match = new RegExp(`^  ${name}: (.*)$`, 'm').exec(credentials);
  if (match === null) return undefined;
  const raw = match[1].trim().replace(/\r$/, '');
  return raw.startsWith('"') ? JSON.parse(raw) : raw;
};

// Example targets: edit to match the providers your own profile configures.
const targets = [
  { id: 'minimax-cn', baseURL: 'https://api.minimaxi.com/anthropic', api: '', ref: 'MINIMAX_CN_API_KEY' },
  { id: 'qwen-token-plan-cn', baseURL: 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1', api: '', ref: 'QWEN_TOKEN_PLAN_CN_API_KEY' },
  { id: 'local', baseURL: 'http://127.0.0.1:11434/v1', api: 'openai-completions', ref: 'LOCAL_API_KEY' },
];

for (const target of targets) {
  const apiKey = keyOf(target.ref);
  if (apiKey === undefined) {
    console.log(`${target.id}: no credential ${target.ref}`);
    continue;
  }
  try {
    const probed = await probeModels({ baseURL: target.baseURL, api: target.api, apiKey, headers: {} });
    console.log(`${target.id}: via ${probed.via}, ${probed.models.length} models`);
    console.log(`  ${probed.models.map((model) => model.id).join(', ')}`);
    const withCapacity = probed.models.filter((model) => model.contextWindow !== undefined || model.maxTokens !== undefined);
    console.log(`  with capacity from endpoint: ${withCapacity.length}`);
  } catch (error) {
    console.log(`${target.id}: FAILED ${error.message}`);
  }
}
