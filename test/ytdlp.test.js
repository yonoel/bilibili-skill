import test from 'node:test';
import assert from 'node:assert/strict';

import { parseWebVtt } from '../src/ytdlp.js';

test('parseWebVtt converts subtitle cues to transcript items', () => {
  const subtitles = parseWebVtt(`WEBVTT

00:00:01.250 --> 00:00:03.000
<c>第一句</c>

00:01:02.000 --> 00:01:04.000
第二句
`);

  assert.deepEqual(subtitles, [
    { from: 1.25, content: '第一句' },
    { from: 62, content: '第二句' },
  ]);
});
