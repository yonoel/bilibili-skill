#!/usr/bin/env node
import { convertBilibiliVideo } from '../src/converter.js';
import { loadTranscriptWithVolcengineAsr } from '../src/asr.js';
import { loadTranscriptWithYtDlp } from '../src/ytdlp.js';
import { parseArgs } from '../src/cliArgs.js';
import { resolveCookieHeader } from '../src/cookies.js';
import { resolveVolcengineAsrCredentials } from '../src/asrCredentials.js';

try {
  const args = parseArgs(process.argv.slice(2));

  if (args.help || !args.url || !args.outDir) {
    printHelp();
    process.exit(args.help ? 0 : 1);
  }

  const result = await convertBilibiliVideo({
    url: args.url,
    outDir: args.outDir,
    cookieHeader: await resolveCookieHeader(args),
    fallbackTranscriptLoader: createFallbackTranscriptLoader(args),
    comments: args.comments,
  });
  console.log(`saved ${result.subtitleCount} lines to ${result.filePath}`);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

function printHelp() {
  console.log(`Usage:
  bibili-skill <bilibili-url> --out <directory> [--cookie <cookie-header>] [--cookie-file <path>] [--comment <text>] [--asr]

Credentials can also be provided with environment variables:
  SESSDATA, bili_jct, buvid3, buvid4

Volcengine ASR credentials can be provided with:
  VOLCENGINE_ASR_APP_KEY, VOLCENGINE_ASR_ACCESS_KEY
  or project .env / task2.md

ASR options:
  --asr
  --asr-app-key <key>
  --asr-access-key <key>
  --asr-audio-url <public-audio-url>
  --asr-audio-file <local-audio-file>
  --asr-mode <standard|flash>
  --asr-resource-id <resource-id>
  --asr-endpoint <endpoint>
  --asr-max-attempts <number>
  --asr-poll-interval-ms <number>`);
}

function createFallbackTranscriptLoader(args) {
  const asrCredentials = resolveVolcengineAsrCredentials(args);
  return async (context) => {
    try {
      return await loadTranscriptWithYtDlp(context);
    } catch (subtitleError) {
      if (!shouldUseAsr(args)) {
        throw subtitleError;
      }
      try {
        return await loadTranscriptWithVolcengineAsr({
          ...context,
          audioUrl: args.asrAudioUrl,
          audioFile: args.asrAudioFile,
          apiKey: asrCredentials.apiKey,
          appKey: asrCredentials.appKey,
          accessKey: asrCredentials.accessKey,
          resourceId: args.asrResourceId,
          endpoint: asrCredentials.endpoint,
          mode: args.asrMode,
          contentType: args.asrContentType,
          speakers: args.asrSpeakers,
          maxAttempts: args.asrMaxAttempts,
          pollIntervalMs: args.asrPollIntervalMs,
        });
      } catch (asrError) {
        throw new Error(`subtitle fallback failed: ${subtitleError.message}; ASR fallback failed: ${asrError.message}`);
      }
    }
  };
}

function shouldUseAsr(args) {
  if (args.asr === false) {
    return false;
  }
  const credentials = resolveVolcengineAsrCredentials(args);
  return args.asr || Boolean(credentials.apiKey || (credentials.appKey && credentials.accessKey));
}
