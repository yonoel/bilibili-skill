import test from 'node:test';
import assert from 'node:assert/strict';

import { buildVerifyCommand } from '../src/e2e.js';

test('buildVerifyCommand creates cli arguments for e2e verification', () => {
  assert.deepEqual(buildVerifyCommand('https://b23.tv/demo', 'output'), [
    'bin/bibili-skill.js',
    'https://b23.tv/demo',
    '--out',
    'output',
  ]);
});

test('buildVerifyCommand passes through extra cli arguments', () => {
  assert.deepEqual(buildVerifyCommand('https://b23.tv/demo', 'output', ['--asr', '--asr-mode', 'flash']), [
    'bin/bibili-skill.js',
    'https://b23.tv/demo',
    '--out',
    'output',
    '--asr',
    '--asr-mode',
    'flash',
  ]);
});
