#!/usr/bin/env node
import { readFile } from 'node:fs/promises';

import { createVolcengineAsrClient, loadDownloadedAudioMetadata, transcriptResultToSubtitles } from '../src/asr.js';
import { resolveVolcengineAsrCredentials } from '../src/asrCredentials.js';

try {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || (!args.audioUrl && !args.audioFile)) {
    printHelp();
    process.exit(args.help ? 0 : 1);
  }

  const { apiKey, appKey, accessKey, endpoint } = resolveVolcengineAsrCredentials(args);
  if (!apiKey && (!appKey || !accessKey)) {
    throw new Error('missing Volcengine ASR credentials');
  }
  const audio = await resolveVerifierAudio(args);

  try {
    const client = createVolcengineAsrClient({
      apiKey,
      appKey,
      accessKey,
      resourceId: args.resourceId,
      endpoint,
    });
    const result = await client.recognize({
      audioUrl: audio.url,
      audioData: audio.data,
      format: audio.format,
      mode: args.mode || audio.mode || (args.audioFile ? 'flash' : 'standard'),
      contentType: args.contentType,
      speakers: args.speakers,
      maxAttempts: args.maxAttempts,
      pollIntervalMs: args.pollIntervalMs,
    });
    const subtitles = transcriptResultToSubtitles(result);
    console.log(`ASR verified: ${subtitles.length} recognized segment(s)`);
    if (subtitles[0]?.content) {
      console.log(subtitles[0].content.slice(0, 120));
    }
  } finally {
    await audio.cleanup?.();
  }
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

function parseArgs(argv) {
  const parsed = {
    format: 'm4a',
    maxAttempts: 120,
    pollIntervalMs: 5000,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === '--help' || item === '-h') {
      parsed.help = true;
    } else if (item === '--audio-url') {
      parsed.audioUrl = normalizeShellEscapedUrl(readOptionValue(argv, ++index, item));
    } else if (item === '--audio-file') {
      parsed.audioFile = readOptionValue(argv, ++index, item);
    } else if (item === '--mode') {
      parsed.mode = readOneOf(argv, ++index, item, ['standard', 'flash']);
    } else if (item === '--content-type') {
      parsed.contentType = readOneOf(argv, ++index, item, ['narration', 'interview']);
    } else if (item === '--speakers') {
      parsed.speakers = readOneOf(argv, ++index, item, ['single', 'multiple']);
    } else if (item === '--format') {
      parsed.format = readOptionValue(argv, ++index, item);
    } else if (item === '--app-key') {
      parsed.appKey = readOptionValue(argv, ++index, item);
    } else if (item === '--access-key') {
      parsed.accessKey = readOptionValue(argv, ++index, item);
    } else if (item === '--api-key') {
      parsed.apiKey = readOptionValue(argv, ++index, item);
    } else if (item === '--resource-id') {
      parsed.resourceId = readOptionValue(argv, ++index, item);
    } else if (item === '--endpoint') {
      parsed.endpoint = readOptionValue(argv, ++index, item);
    } else if (item === '--max-attempts') {
      parsed.maxAttempts = readPositiveInteger(argv, ++index, item);
    } else if (item === '--poll-interval-ms') {
      parsed.pollIntervalMs = readNonNegativeInteger(argv, ++index, item);
    } else {
      throw new Error(`unknown argument: ${item}`);
    }
  }
  return parsed;
}

async function resolveVerifierAudio(args) {
  if (args.audioFile) {
    return {
      data: (await readFile(args.audioFile)).toString('base64'),
      format: args.format,
    };
  }
  if (isBilibiliVideoUrl(args.audioUrl)) {
    const { meta, cleanup } = await loadDownloadedAudioMetadata({ url: args.audioUrl });
    return {
      data: meta.audio?.data,
      format: meta.audio?.ext || args.format,
      mode: 'flash',
      cleanup,
    };
  }
  return {
    url: args.audioUrl,
    format: args.format,
  };
}

function isBilibiliVideoUrl(value) {
  try {
    const url = new URL(value);
    return /(^|\.)bilibili\.com$/.test(url.hostname) && url.pathname.includes('/video/');
  } catch {
    return false;
  }
}

function normalizeShellEscapedUrl(value) {
  return value.replaceAll('\\?', '?').replaceAll('\\&', '&').replaceAll('\\=', '=');
}

function readOptionValue(argv, index, option) {
  const value = argv[index];
  if (!value || value.startsWith('--')) {
    throw new Error(`missing value for ${option}`);
  }
  return value;
}

function readOneOf(argv, index, option, allowed) {
  const value = readOptionValue(argv, index, option);
  if (!allowed.includes(value)) {
    throw new Error(`invalid value for ${option}: ${value}`);
  }
  return value;
}

function readPositiveInteger(argv, index, option) {
  const value = readInteger(argv, index, option);
  if (value < 1) {
    throw new Error(`invalid value for ${option}: must be >= 1`);
  }
  return value;
}

function readNonNegativeInteger(argv, index, option) {
  const value = readInteger(argv, index, option);
  if (value < 0) {
    throw new Error(`invalid value for ${option}: must be >= 0`);
  }
  return value;
}

function readInteger(argv, index, option) {
  const raw = readOptionValue(argv, index, option);
  const value = Number(raw);
  if (!Number.isInteger(value)) {
    throw new Error(`invalid value for ${option}: ${raw}`);
  }
  return value;
}

function printHelp() {
  console.log(`Usage:
  npm run verify:asr -- --audio-url <public-audio-url> [--format m4a]
  npm run verify:asr -- --audio-file <local-audio-file> --mode flash [--format m4a]

Credentials can be provided with:
  VOLCENGINE_ASR_APP_KEY, VOLCENGINE_ASR_ACCESS_KEY
  or project .env / task2.md

Options:
  --app-key <key>
  --access-key <key>
  --api-key <key>
  --resource-id <resource-id>
  --endpoint <endpoint>
  --mode <standard|flash>
  --content-type <narration|interview>
  --speakers <single|multiple>
  --max-attempts <number>
  --poll-interval-ms <number>`);
}
