import test from 'node:test';
import assert from 'node:assert/strict';

import { parseArgs } from '../src/cliArgs.js';

test('parseArgs accepts repeated comments', () => {
  assert.deepEqual(
    parseArgs(['https://b23.tv/demo', '--out', 'output', '--comment', 'one', '--comment', 'two']),
    {
      url: 'https://b23.tv/demo',
      outDir: 'output',
      comments: ['one', 'two'],
    },
  );
});

test('parseArgs rejects options that require a value', () => {
  assert.throws(() => parseArgs(['https://b23.tv/demo', '--out']), /missing value for --out/);
});

test('parseArgs rejects unknown extra positional arguments', () => {
  assert.throws(() => parseArgs(['https://b23.tv/demo', 'extra']), /unknown argument: extra/);
});

test('parseArgs accepts cookie file path', () => {
  assert.deepEqual(parseArgs(['https://b23.tv/demo', '--out', 'output', '--cookie-file', '.cookie']), {
    url: 'https://b23.tv/demo',
    outDir: 'output',
    cookieFile: '.cookie',
  });
});

test('parseArgs accepts Volcengine ASR options', () => {
  assert.deepEqual(
    parseArgs([
      'https://b23.tv/demo',
      '--out',
      'output',
      '--asr',
      '--asr-app-key',
      'app-key',
      '--asr-access-key',
      'access-key',
      '--asr-api-key',
      'api-key',
      '--asr-audio-url',
      'https://audio.example.com/demo.m4a',
      '--asr-audio-file',
      'demo.m4a',
      '--asr-mode',
      'flash',
      '--asr-content-type',
      'interview',
      '--asr-speakers',
      'multiple',
      '--asr-max-attempts',
      '2',
      '--asr-poll-interval-ms',
      '0',
      '--asr-endpoint',
      'https://example.com/api/v3/auc/bigmodel',
    ]),
    {
      url: 'https://b23.tv/demo',
      outDir: 'output',
      asr: true,
      asrAppKey: 'app-key',
      asrAccessKey: 'access-key',
      asrApiKey: 'api-key',
      asrAudioUrl: 'https://audio.example.com/demo.m4a',
      asrAudioFile: 'demo.m4a',
      asrMode: 'flash',
      asrContentType: 'interview',
      asrSpeakers: 'multiple',
      asrMaxAttempts: 2,
      asrPollIntervalMs: 0,
      asrEndpoint: 'https://example.com/api/v3/auc/bigmodel',
    },
  );
});

test('parseArgs rejects invalid ASR mode', () => {
  assert.throws(
    () => parseArgs(['https://b23.tv/demo', '--out', 'output', '--asr-mode', 'turbo']),
    /invalid value for --asr-mode: turbo/,
  );
});

test('parseArgs rejects invalid ASR numeric values', () => {
  assert.throws(
    () => parseArgs(['https://b23.tv/demo', '--out', 'output', '--asr-max-attempts', 'NaN']),
    /invalid value for --asr-max-attempts: NaN/,
  );
  assert.throws(
    () => parseArgs(['https://b23.tv/demo', '--out', 'output', '--asr-poll-interval-ms', '-1']),
    /invalid value for --asr-poll-interval-ms: must be >= 0/,
  );
});
