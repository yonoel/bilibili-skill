import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { buildCookieHeader } from './cookies.js';
import { formatTranscript } from './transcript.js';
import { normalizeSubtitleUrl, parseBilibiliId } from './urls.js';

export async function convertBilibiliVideo({
  url,
  outDir,
  cookieHeader = buildCookieHeader(),
  fetch: fetchImpl = globalThis.fetch,
  fallbackTranscriptLoader,
  comments = [],
}) {
  if (!url) {
    throw new Error('missing required Bilibili URL');
  }
  if (!outDir) {
    throw new Error('missing required output directory');
  }
  if (typeof fetchImpl !== 'function') {
    throw new Error('fetch is unavailable; use Node.js 20 or newer');
  }

  let transcript;
  let internalError;
  try {
    transcript = await loadTranscriptFromBilibiliApi({ url, cookieHeader, fetchImpl });
  } catch (error) {
    internalError = error;
  }

  if (!transcript && fallbackTranscriptLoader) {
    transcript = await fallbackTranscriptLoader({ url, cookieHeader });
    transcript.source ||= 'fallback';
  }

  if (!transcript) {
    throw internalError;
  }

  await mkdir(outDir, { recursive: true });
  const filePath = join(outDir, `${transcript.bvid}-${slugify(transcript.title || transcript.bvid)}.md`);
  await writeFile(
    filePath,
    formatTranscript({
      title: transcript.title,
      sourceUrl: transcript.sourceUrl || url,
      bvid: transcript.bvid,
      cid: transcript.cid,
      subtitles: transcript.subtitles,
      comments,
      transcriptSource: transcript.source || 'bilibili-api',
    }),
    'utf8',
  );

  return {
    bvid: transcript.bvid,
    cid: transcript.cid,
    title: transcript.title,
    filePath,
    subtitleCount: transcript.subtitles.length,
    source: transcript.source || 'bilibili-api',
  };
}

async function loadTranscriptFromBilibiliApi({ url, cookieHeader, fetchImpl }) {
  const resolvedUrl = await resolveUrl(url, fetchImpl, cookieHeader);
  const { bvid } = parseBilibiliId(resolvedUrl);
  if (!bvid) {
    throw new Error(`could not find BVID from URL: ${resolvedUrl}`);
  }

  const view = await fetchBilibiliJson(
    `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`,
    fetchImpl,
    cookieHeader,
  );
  const data = expectBilibiliData(view, 'video metadata');
  const page = data.pages?.[0];
  if (!page?.cid) {
    throw new Error(`video metadata does not include a cid for ${bvid}`);
  }

  const subtitleMeta = await fetchPlayerData({ bvid, aid: data.aid, cid: page.cid, fetchImpl, cookieHeader });
  const subtitle = chooseSubtitle(subtitleMeta.subtitle?.subtitles || []);
  const subtitleUrl = normalizeSubtitleUrl(subtitle.subtitle_url || subtitle.ai_subtitle_url || '');
  if (!subtitleUrl) {
    throw new Error(`selected subtitle track has no URL for ${bvid}`);
  }

  const subtitleJson = await fetchBilibiliJson(subtitleUrl, fetchImpl, cookieHeader);
  const subtitles = Array.isArray(subtitleJson.body) ? subtitleJson.body : [];
  if (subtitles.length === 0) {
    throw new Error(`subtitle body is empty for ${bvid}`);
  }

  return {
    bvid,
    cid: page.cid,
    title: data.title,
    sourceUrl: resolvedUrl,
    subtitles,
  };
}

async function resolveUrl(url, fetchImpl, cookieHeader) {
  const parsed = new URL(url);
  if (!['b23.tv', 'bili2233.cn'].includes(parsed.hostname)) {
    return url;
  }

  const response = await request(url, fetchImpl, cookieHeader, { redirect: 'manual' });
  const location = response.headers?.get?.('location');
  if (!location) {
    throw new Error(`short URL did not return a redirect location: ${url}`);
  }
  return new URL(location, url).toString();
}

async function fetchPlayerData({ bvid, aid, cid, fetchImpl, cookieHeader }) {
  const urls = [
    `https://api.bilibili.com/x/player/wbi/v2?bvid=${encodeURIComponent(bvid)}&cid=${encodeURIComponent(cid)}`,
    `https://api.bilibili.com/x/player/v2?bvid=${encodeURIComponent(bvid)}&cid=${encodeURIComponent(cid)}`,
    aid
      ? `https://api.bilibili.com/x/player/v2?aid=${encodeURIComponent(aid)}&cid=${encodeURIComponent(cid)}`
      : null,
    aid
      ? `https://api.bilibili.com/x/v2/dm/view?aid=${encodeURIComponent(aid)}&oid=${encodeURIComponent(cid)}&type=1`
      : null,
  ].filter(Boolean);

  const errors = [];
  for (const endpoint of urls) {
    try {
      const json = await fetchBilibiliJson(endpoint, fetchImpl, cookieHeader);
      return expectBilibiliData(json, 'player metadata');
    } catch (error) {
      errors.push(`${endpoint}: ${error.message}`);
    }
  }
  throw new Error(`could not fetch subtitle metadata:\n${errors.join('\n')}`);
}

async function fetchBilibiliJson(url, fetchImpl, cookieHeader) {
  const response = await request(url, fetchImpl, cookieHeader);
  if (!response.ok && (response.status < 300 || response.status > 399)) {
    throw new Error(`HTTP ${response.status} from ${url}`);
  }
  return response.json();
}

async function request(url, fetchImpl, cookieHeader, options = {}) {
  const maxAttempts = 2;
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        ...options,
        headers: requestHeaders(cookieHeader),
      });
      if (attempt < maxAttempts && [429, 500, 502, 503, 504].includes(response.status)) {
        lastError = new Error(`HTTP ${response.status} from ${url}`);
        continue;
      }
      return response;
    } catch (error) {
      lastError = error;
      if (attempt === maxAttempts) {
        break;
      }
    }
  }
  const causeCode = lastError.cause?.code ? ` (${lastError.cause.code})` : '';
  const causeMessage = lastError.cause?.message ? `: ${lastError.cause.message}` : '';
  throw new Error(`network request failed${causeCode} for ${url}${causeMessage}`);
}

function expectBilibiliData(json, label) {
  if (json?.code !== 0) {
    throw new Error(`Bilibili ${label} API returned code ${json?.code}: ${json?.message || 'unknown error'}`);
  }
  return json.data;
}

function chooseSubtitle(subtitles) {
  const subtitle = subtitles.find((item) => item.lan?.startsWith('zh')) || subtitles[0];
  if (!subtitle) {
    throw new Error('no subtitle track found; this video may not expose captions through Bilibili subtitle API');
  }
  return subtitle;
}

function requestHeaders(cookieHeader) {
  return {
    'user-agent':
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36',
    referer: 'https://www.bilibili.com',
    ...(cookieHeader ? { cookie: cookieHeader } : {}),
  };
}

function slugify(value) {
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'video';
}
