import { readFile as readFileFromFs } from 'node:fs/promises';

const COOKIE_KEYS = ['SESSDATA', 'bili_jct', 'buvid3', 'buvid4'];

export function buildCookieHeader(values = process.env) {
  return COOKIE_KEYS
    .map((key) => [key, values[key]])
    .filter(([, value]) => typeof value === 'string' && value.length > 0)
    .map(([key, value]) => `${key}=${value}`)
    .join('; ');
}

export async function resolveCookieHeader({
  cookie,
  cookieFile,
  env = process.env,
  readFile = readFileFromFs,
} = {}) {
  if (cookie) {
    return cookie;
  }
  if (cookieFile) {
    return String(await readFile(cookieFile, 'utf8')).trim();
  }
  return buildCookieHeader(env);
}
