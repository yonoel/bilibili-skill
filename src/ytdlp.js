import { execFile as execFileCallback } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFile = promisify(execFileCallback);

export async function loadTranscriptWithYtDlp({ url, cookieHeader, exec = execFile }) {
  const tempDir = await mkdtemp(join(tmpdir(), 'bibili-skill-ytdlp-'));
  try {
    const meta = await loadMetadata(url, cookieHeader, exec);
    await downloadSubtitles({ url, cookieHeader, tempDir, exec });
    const subtitlePath = await findSubtitleFile(tempDir);
    const subtitles = parseWebVtt(await readFile(subtitlePath, 'utf8'));

    if (subtitles.length === 0) {
      throw new Error('yt-dlp exported a subtitle file, but it did not contain cues');
    }

    return {
      title: meta.title || meta.id || 'bilibili-video',
      bvid: meta.id || extractBvid(url) || 'bilibili-video',
      cid: 'yt-dlp',
      subtitles,
    };
  } catch (error) {
    throw new Error(`yt-dlp fallback failed: ${error.message}`);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

export function parseWebVtt(content) {
  const cues = [];
  const blocks = String(content).replace(/\r\n/g, '\n').split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const timeIndex = lines.findIndex((line) => line.includes('-->'));
    if (timeIndex === -1) {
      continue;
    }

    const from = parseTimestamp(lines[timeIndex].split('-->')[0].trim());
    const contentLines = lines.slice(timeIndex + 1).map(stripVttMarkup).filter(Boolean);
    if (Number.isFinite(from) && contentLines.length > 0) {
      cues.push({ from, content: contentLines.join(' ') });
    }
  }
  return cues;
}

async function loadMetadata(url, cookieHeader, exec) {
  const { stdout } = await exec('yt-dlp', [
    '--dump-single-json',
    '--skip-download',
    ...cookieArgs(cookieHeader),
    url,
  ]);
  return JSON.parse(stdout);
}

async function downloadSubtitles({ url, cookieHeader, tempDir, exec }) {
  await exec('yt-dlp', [
    '--skip-download',
    '--write-subs',
    '--write-auto-subs',
    '--sub-langs',
    'zh-Hans,zh-CN,zh,zh-Hant,en',
    '--sub-format',
    'vtt',
    '--output',
    join(tempDir, '%(id)s.%(ext)s'),
    ...cookieArgs(cookieHeader),
    url,
  ]);
}

async function findSubtitleFile(tempDir) {
  const files = await readdir(tempDir);
  const subtitle = files.find((file) => file.endsWith('.vtt'));
  if (!subtitle) {
    throw new Error('yt-dlp did not export a .vtt subtitle file');
  }
  return join(tempDir, subtitle);
}

function cookieArgs(cookieHeader) {
  return cookieHeader ? ['--add-header', `Cookie:${cookieHeader}`] : [];
}

function parseTimestamp(value) {
  const parts = value.split(':');
  if (parts.length === 2) {
    const [minutes, seconds] = parts;
    return Number(minutes) * 60 + Number(seconds);
  }
  if (parts.length === 3) {
    const [hours, minutes, seconds] = parts;
    return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
  }
  return Number.NaN;
}

function stripVttMarkup(line) {
  return line.replace(/<[^>]+>/g, '').trim();
}

function extractBvid(url) {
  return String(url).match(/BV[a-zA-Z0-9]{10}/)?.[0];
}

