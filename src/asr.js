import { execFile as execFileCallback } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const execFile = promisify(execFileCallback);
const DEFAULT_RESOURCE_ID = 'volc.bigasr.auc';
const FLASH_RESOURCE_ID = 'volc.bigasr.auc_turbo';
const DEFAULT_ENDPOINT = 'https://openspeech.bytedance.com/api/v3/auc/bigmodel';
const DEFAULT_MAX_ATTEMPTS = 120;
const DEFAULT_POLL_INTERVAL_MS = 5000;
const SUCCESS_CODE = '20000000';
const PROCESSING_CODES = new Set(['20000001', '20000002']);

export async function loadTranscriptWithVolcengineAsr({
  url,
  cookieHeader,
  audioUrl,
  audioFile,
  apiKey,
  appKey,
  accessKey,
  resourceId,
  endpoint = DEFAULT_ENDPOINT,
  contentType,
  speakers,
  mode,
  fetch: fetchImpl = globalThis.fetch,
  exec = execFile,
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
}) {
  if (!apiKey && (!appKey || !accessKey)) {
    throw new Error('missing Volcengine ASR credentials');
  }
  if (typeof fetchImpl !== 'function') {
    throw new Error('fetch is unavailable; use Node.js 20 or newer');
  }

  const resolvedMode = mode || defaultAsrMode({ url, audioUrl, audioFile });
  const downloaded = resolvedMode === 'flash' && !audioUrl && !audioFile;
  const metadata = downloaded
    ? await loadDownloadedAudioMetadata({ url, cookieHeader, exec })
    : { meta: await resolveAudioMetadata({ url, cookieHeader, audioUrl, audioFile, exec }), cleanup: null };
  const { meta, cleanup } = metadata;

  try {
    if (!meta.audio?.url) {
      if (!meta.audio?.data) {
        throw new Error('could not find audio input for Volcengine ASR');
      }
    }

    const client = createVolcengineAsrClient({
      apiKey,
      appKey,
      accessKey,
      resourceId,
      endpoint,
      fetch: fetchImpl,
    });
    const result = await client.recognize({
      audioUrl: meta.audio.url,
      audioData: meta.audio.data,
        format: normalizeAudioFormat(meta.audio.ext),
        mode: resolvedMode,
        contentType,
        speakers,
        maxAttempts,
        pollIntervalMs,
    });
    const subtitles = transcriptResultToSubtitles(result);

    if (subtitles.length === 0) {
      throw new Error('Volcengine ASR returned no recognized text');
    }

    return {
      title: meta.title || meta.bvid || 'bilibili-video',
      bvid: meta.bvid || extractBvid(url) || 'bilibili-video',
      cid: meta.cid || 'volcengine-asr',
      subtitles,
      sourceUrl: url,
      source: 'volcengine-asr',
    };
  } finally {
    await cleanup?.();
  }
}

export function createVolcengineAsrClient({
  apiKey,
  appKey,
  accessKey,
  resourceId,
  endpoint = DEFAULT_ENDPOINT,
  fetch: fetchImpl = globalThis.fetch,
  requestIdFactory = cryptoRandomUuid,
}) {
  if (!apiKey && (!appKey || !accessKey)) {
    throw new Error('missing Volcengine ASR credentials');
  }

  const baseUrl = String(endpoint).replace(/\/$/, '');

  return {
    async recognize({
      audioUrl,
      audioData,
      format = 'm4a',
      mode = 'standard',
      contentType,
      speakers,
      maxAttempts = DEFAULT_MAX_ATTEMPTS,
      pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
    }) {
      if (!['standard', 'flash'].includes(mode)) {
        throw new Error(`unsupported Volcengine ASR mode: ${mode}`);
      }
      if (!audioUrl && !audioData) {
        throw new Error('missing audio input for Volcengine ASR');
      }
      if (mode === 'standard' && audioData) {
        throw new Error('Volcengine ASR standard mode requires an audio URL; use flash mode for audio data');
      }

      const requestId = requestIdFactory();
      const headers = volcengineHeaders({
        apiKey,
        appKey,
        accessKey,
        resourceId: resourceId || defaultResourceId(mode),
        requestId,
      });
      const body = {
        user: { uid: 'bibili-skill' },
        audio: audioPayload({ audioUrl, audioData, format }),
        request: recognitionRequest({ contentType, speakers }),
      };

      if (mode === 'flash') {
        return recognizeFlashTask({
          url: `${baseUrl}/recognize/flash`,
          headers,
          body,
          fetchImpl,
        });
      }

      await submitAsrTask({
        url: `${baseUrl}/submit`,
        headers,
        body,
        fetchImpl,
      });

      return queryAsrTask({
        url: `${baseUrl}/query`,
        headers,
        fetchImpl,
        maxAttempts,
        pollIntervalMs,
      });
    },
  };
}

export async function loadAudioMetadata(url, cookieHeader, exec = execFile) {
  const { stdout } = await exec('yt-dlp', [
    '--dump-single-json',
    '--skip-download',
    ...cookieArgs(cookieHeader),
    url,
  ]);
  const meta = JSON.parse(stdout);
  const audio = chooseAudioFormat(meta.formats || []);

  return {
    title: meta.title || meta.id || extractBvid(url) || 'bilibili-video',
    bvid: meta.id || extractBvid(url),
    cid: meta.cid,
    audio,
  };
}

export async function loadDownloadedAudioMetadata({ url, cookieHeader, exec = execFile }) {
  const tempDir = await mkdtemp(join(tmpdir(), 'bibili-skill-asr-'));
  try {
    const meta = await loadAudioMetadata(url, cookieHeader, exec);
    await exec('yt-dlp', [
      '--no-playlist',
      '--format',
      'bestaudio/best',
      '--output',
      join(tempDir, '%(id)s.%(ext)s'),
      ...cookieArgs(cookieHeader),
      url,
    ]);
    const audioFile = await findDownloadedAudioFile(tempDir);
    const data = (await readFile(audioFile)).toString('base64');
    return {
      meta: {
        ...meta,
        audio: {
          data,
          ext: extensionFromPath(audioFile),
        },
      },
      cleanup: () => rm(tempDir, { recursive: true, force: true }),
    };
  } catch (error) {
    await rm(tempDir, { recursive: true, force: true });
    throw new Error(`yt-dlp audio download failed: ${error.message}`);
  }
}

export async function resolveAudioMetadata({ url, cookieHeader, audioUrl, audioFile, exec = execFile }) {
  if (audioFile) {
    const data = (await readFile(audioFile)).toString('base64');
    if (!audioUrl) {
      try {
        const meta = await loadAudioMetadata(url, cookieHeader, exec);
        return {
          ...meta,
          audio: {
            ...meta.audio,
            data,
            ext: meta.audio?.ext || extensionFromPath(audioFile),
          },
        };
      } catch {
        return {
          title: extractBvid(url) || 'bilibili-video',
          bvid: extractBvid(url) || 'bilibili-video',
          audio: { data, ext: extensionFromPath(audioFile) },
        };
      }
    }
  }

  if (!audioUrl) {
    return loadAudioMetadata(url, cookieHeader, exec);
  }

  try {
    const meta = await loadAudioMetadata(url, cookieHeader, exec);
    return {
      ...meta,
      audio: {
        ...meta.audio,
        url: audioUrl,
        ...(audioFile ? { data: (await readFile(audioFile)).toString('base64') } : {}),
      },
    };
  } catch {
    return {
      title: extractBvid(url) || 'bilibili-video',
      bvid: extractBvid(url) || 'bilibili-video',
      audio: {
        url: audioUrl,
        ...(audioFile ? { data: (await readFile(audioFile)).toString('base64'), ext: extensionFromPath(audioFile) } : {}),
      },
    };
  }
}

export function chooseAudioFormat(formats) {
  const candidates = formats
    .filter((format) => format.url && format.acodec && format.acodec !== 'none')
    .filter((format) => !format.vcodec || format.vcodec === 'none')
    .toSorted((a, b) => scoreAudioFormat(b) - scoreAudioFormat(a));

  return candidates[0]
    ? {
        url: candidates[0].url,
        ext: candidates[0].audio_ext || candidates[0].ext,
      }
    : null;
}

export function transcriptResultToSubtitles(payload) {
  const result = normalizeResult(payload);
  const utterances = result.utterances || result.utterance || result.segments || [];
  if (Array.isArray(utterances) && utterances.length > 0) {
    return utterances
      .map((item) => ({
        from: normalizeTimestamp(item.start_time ?? item.startTime ?? item.start ?? item.begin_time ?? item.beginTime),
        to: normalizeTimestamp(item.end_time ?? item.endTime ?? item.end ?? item.stop_time ?? item.stopTime),
        content: String(item.text || item.content || '').trim(),
        ...(speakerFromUtterance(item) ? { speaker: speakerFromUtterance(item) } : {}),
      }))
      .filter((item) => item.content);
  }

  const text = String(result.text || result.result_text || result.content || '').trim();
  return text ? [{ from: 0, content: text }] : [];
}

async function submitAsrTask({ url, headers, body, fetchImpl }) {
  const response = await fetchWithContext(fetchImpl, url, {
    method: 'POST',
    headers: {
      ...headers,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  await expectVolcengineResponse(response, 'submit');
}

async function recognizeFlashTask({ url, headers, body, fetchImpl }) {
  const response = await fetchWithContext(fetchImpl, url, {
    method: 'POST',
    headers: {
      ...headers,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  return expectVolcengineResponse(response, 'flash recognize');
}

async function queryAsrTask({ url, headers, fetchImpl, maxAttempts, pollIntervalMs }) {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const response = await fetchWithContext(fetchImpl, url, {
      method: 'POST',
      headers: {
        ...headers,
        'content-type': 'application/json',
      },
      body: '{}',
    });
    const body = await readJsonBody(response);
    const code = volcengineCode(response, body);
    if (code === SUCCESS_CODE) {
      return body;
    }
    if (!PROCESSING_CODES.has(code)) {
      throw new Error(volcengineErrorMessage('query', response, body));
    }
    if (attempt < maxAttempts && pollIntervalMs > 0) {
      await delay(pollIntervalMs);
    }
  }
  throw new Error(`Volcengine ASR query timed out after ${maxAttempts} attempts`);
}

async function fetchWithContext(fetchImpl, url, options) {
  try {
    return await fetchImpl(url, options);
  } catch (error) {
    const causeCode = error.cause?.code ? ` (${error.cause.code})` : '';
    const causeMessage = error.cause?.message ? `: ${error.cause.message}` : '';
    throw new Error(`network request failed${causeCode} for ${url}${causeMessage}`);
  }
}

async function expectVolcengineResponse(response, label) {
  const body = await readJsonBody(response);
  const code = volcengineCode(response, body);
  if (!response.ok || code !== SUCCESS_CODE) {
    throw new Error(volcengineErrorMessage(label, response, body));
  }
  return body;
}

function volcengineHeaders({ apiKey, appKey, accessKey, resourceId, requestId }) {
  return {
    ...(apiKey ? { 'X-Api-Key': apiKey } : { 'X-Api-App-Key': appKey, 'X-Api-Access-Key': accessKey }),
    'X-Api-Resource-Id': resourceId,
    'X-Api-Request-Id': requestId,
    'X-Api-Sequence': '-1',
  };
}

function audioPayload({ audioUrl, audioData, format }) {
  return {
    ...(audioUrl ? { url: audioUrl } : {}),
    ...(audioData ? { data: audioData } : {}),
    ...(format ? { format } : {}),
  };
}

function recognitionRequest({ contentType, speakers }) {
  const enableSpeakerInfo = shouldEnableSpeakerInfo({ contentType, speakers });
  return {
    model_name: 'bigmodel',
    enable_itn: true,
    enable_punc: true,
    enable_ddc: true,
    show_utterances: true,
    enable_speaker_info: enableSpeakerInfo,
    ...(enableSpeakerInfo ? { ssd_version: '200' } : {}),
  };
}

function shouldEnableSpeakerInfo({ contentType, speakers }) {
  if (speakers === 'multiple') {
    return true;
  }
  if (speakers === 'single') {
    return false;
  }
  if (contentType === 'interview') {
    return true;
  }
  if (contentType === 'narration') {
    return false;
  }
  return true;
}

function defaultResourceId(mode) {
  return mode === 'flash' ? FLASH_RESOURCE_ID : DEFAULT_RESOURCE_ID;
}

function defaultAsrMode({ url, audioUrl, audioFile }) {
  if (audioFile) {
    return 'flash';
  }
  if (!audioUrl && isBilibiliVideoUrl(url)) {
    return 'flash';
  }
  return 'standard';
}

async function readJsonBody(response) {
  const text = await response.text();
  if (!text) {
    return {};
  }
  try {
    return JSON.parse(text);
  } catch {
    return { message: text };
  }
}

function volcengineCode(response, body) {
  return response.headers?.get?.('X-Api-Status-Code') || body?.code || body?.status_code || String(response.status);
}

function volcengineErrorMessage(label, response, body) {
  const code = volcengineCode(response, body);
  const message = body?.message || body?.error || body?.status_text || response.statusText || 'unknown error';
  const logId = response.headers?.get?.('X-Tt-Logid');
  return `Volcengine ASR ${label} failed with code ${code}: ${message}${logId ? ` (logid: ${logId})` : ''}`;
}

function normalizeResult(payload) {
  if (Array.isArray(payload?.result)) {
    return payload.result[0] || {};
  }
  return payload?.result || payload || {};
}

function normalizeTimestamp(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) {
    return 0;
  }
  return number >= 1000 ? number / 1000 : number;
}

function speakerFromUtterance(item) {
  const speaker =
    item.speaker ??
    item.speaker_id ??
    item.speakerId ??
    item.additions?.speaker ??
    item.additions?.speaker_id ??
    item.additions?.speakerId;
  if (speaker === undefined || speaker === null || speaker === '') {
    return undefined;
  }
  return String(speaker);
}

function normalizeAudioFormat(value) {
  const format = String(value || 'm4a').toLowerCase();
  if (format === 'm4a_dash') {
    return 'm4a';
  }
  return format;
}

function extensionFromPath(value) {
  return String(value).split('.').pop()?.toLowerCase() || 'm4a';
}

function scoreAudioFormat(format) {
  return Number(format.abr || 0) * 1000000000 + Number(format.filesize || format.filesize_approx || 0);
}

function cookieArgs(cookieHeader) {
  return cookieHeader ? ['--add-header', `Cookie:${cookieHeader}`] : [];
}

async function findDownloadedAudioFile(tempDir) {
  const files = (await readdir(tempDir)).filter((file) => !file.endsWith('.part'));
  const file = files[0];
  if (!file) {
    throw new Error('yt-dlp did not download an audio file');
  }
  return join(tempDir, file);
}

function extractBvid(url) {
  return String(url).match(/BV[a-zA-Z0-9]{10}/)?.[0];
}

function isBilibiliVideoUrl(value) {
  try {
    const url = new URL(value);
    return /(^|\.)bilibili\.com$/.test(url.hostname) && url.pathname.includes('/video/');
  } catch {
    return false;
  }
}

function cryptoRandomUuid() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
