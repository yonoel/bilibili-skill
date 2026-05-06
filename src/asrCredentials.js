import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function resolveVolcengineAsrCredentials(args = {}, { env = process.env, cwd = process.cwd() } = {}) {
  const projectCredentials = loadProjectCredentials(cwd);
  const appKey =
    args.appKey ||
    args.asrAppKey ||
    env.VOLCENGINE_ASR_APP_KEY ||
    env.X_API_APP_KEY ||
    projectCredentials.appKey;
  const accessKey =
    args.accessKey ||
    args.asrAccessKey ||
    env.VOLCENGINE_ASR_ACCESS_KEY ||
    env.X_API_ACCESS_KEY ||
    projectCredentials.accessKey;
  const explicitApiKey =
    args.apiKey ||
    args.asrApiKey ||
    env.VOLCENGINE_ASR_API_KEY ||
    env.X_API_KEY ||
    projectCredentials.apiKey;

  return {
    appKey,
    accessKey,
    apiKey: explicitApiKey || inferApiKey({ appKey, accessKey }),
    endpoint: args.endpoint || args.asrEndpoint || env.VOLCENGINE_ASR_ENDPOINT || projectCredentials.endpoint,
  };
}

function loadProjectCredentials(cwd) {
  return {
    ...parseTaskMarkdown(readOptionalFile(join(cwd, 'task2.md'))),
    ...parseDotEnv(readOptionalFile(join(cwd, '.env'))),
  };
}

function readOptionalFile(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      return '';
    }
    throw error;
  }
}

function parseDotEnv(content) {
  const parsed = {};
  for (const line of content.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match) {
      continue;
    }

    const value = unquote(match[2]);
    if (match[1] === 'VOLCENGINE_ASR_APP_KEY' || match[1] === 'X_API_APP_KEY') {
      parsed.appKey = value;
    } else if (match[1] === 'VOLCENGINE_ASR_ACCESS_KEY' || match[1] === 'X_API_ACCESS_KEY') {
      parsed.accessKey = value;
    } else if (match[1] === 'VOLCENGINE_ASR_API_KEY' || match[1] === 'X_API_KEY') {
      parsed.apiKey = value;
    } else if (match[1] === 'VOLCENGINE_ASR_ENDPOINT') {
      parsed.endpoint = value;
    }
  }
  return parsed;
}

function parseTaskMarkdown(content) {
  return {
    appKey: matchValue(content, /X-Api-App-Key\s*[：:]\s*([^\s]+)/),
    accessKey: matchValue(content, /X-Api-Access-Key\s*[：:]\s*([^\s]+)/),
    apiKey: matchValue(content, /X-Api-Key\s*[：:]\s*([^\s]+)/),
  };
}

function matchValue(content, pattern) {
  return content.match(pattern)?.[1];
}

function unquote(value) {
  if ((value.startsWith("'") && value.endsWith("'")) || (value.startsWith('"') && value.endsWith('"'))) {
    return value.slice(1, -1);
  }
  return value;
}

function inferApiKey({ appKey, accessKey }) {
  if (String(appKey || '').startsWith('api-key-') && accessKey) {
    return accessKey;
  }
  return undefined;
}
