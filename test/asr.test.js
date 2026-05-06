import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  chooseAudioFormat,
  createVolcengineAsrClient,
  loadDownloadedAudioMetadata,
  loadAudioMetadata,
  loadTranscriptWithVolcengineAsr,
  resolveAudioMetadata,
  transcriptResultToSubtitles,
} from '../src/asr.js';

test('chooseAudioFormat selects the best audio-only format', () => {
  assert.deepEqual(
    chooseAudioFormat([
      { url: 'video-url', acodec: 'mp4a', vcodec: 'avc1', abr: 256, ext: 'mp4' },
      { url: 'low-audio-url', acodec: 'mp4a', vcodec: 'none', abr: 64, ext: 'm4a' },
      { url: 'high-audio-url', acodec: 'mp4a', vcodec: 'none', abr: 128, ext: 'm4a' },
    ]),
    { url: 'high-audio-url', ext: 'm4a' },
  );
});

test('loadAudioMetadata reads yt-dlp metadata and extracts audio url', async () => {
  const exec = async (command, args) => {
    assert.equal(command, 'yt-dlp');
    assert.deepEqual(args, [
      '--dump-single-json',
      '--skip-download',
      '--add-header',
      'Cookie:SESSDATA=session',
      'https://www.bilibili.com/video/BV1xx411c7mD',
    ]);
    return {
      stdout: JSON.stringify({
        id: 'BV1xx411c7mD',
        title: 'ASR Video',
        formats: [{ url: 'audio-url', acodec: 'mp4a', vcodec: 'none', abr: 128, ext: 'm4a' }],
      }),
    };
  };

  assert.deepEqual(await loadAudioMetadata('https://www.bilibili.com/video/BV1xx411c7mD', 'SESSDATA=session', exec), {
    title: 'ASR Video',
    bvid: 'BV1xx411c7mD',
    cid: undefined,
    audio: { url: 'audio-url', ext: 'm4a' },
  });
});

test('resolveAudioMetadata keeps video title while overriding audio url', async () => {
  const exec = async () => ({
    stdout: JSON.stringify({
      id: 'BV1xx411c7mD',
      title: 'Video Title',
      formats: [{ url: 'yt-dlp-audio-url', acodec: 'mp4a', vcodec: 'none', abr: 128, ext: 'm4a' }],
    }),
  });

  assert.deepEqual(
    await resolveAudioMetadata({
      url: 'https://www.bilibili.com/video/BV1xx411c7mD',
      audioUrl: 'https://audio.example.com/manual.m4a',
      exec,
    }),
    {
      title: 'Video Title',
      bvid: 'BV1xx411c7mD',
      cid: undefined,
      audio: { url: 'https://audio.example.com/manual.m4a', ext: 'm4a' },
    },
  );
});

test('resolveAudioMetadata falls back when manual audio url is provided and yt-dlp fails', async () => {
  const exec = async () => {
    throw new Error('yt-dlp failed');
  };

  assert.deepEqual(
    await resolveAudioMetadata({
      url: 'https://www.bilibili.com/video/BV1xx411c7mD',
      audioUrl: 'https://audio.example.com/manual.m4a',
      exec,
    }),
    {
      title: 'BV1xx411c7mD',
      bvid: 'BV1xx411c7mD',
      audio: { url: 'https://audio.example.com/manual.m4a' },
    },
  );
});

test('resolveAudioMetadata reads local audio file for flash mode', async () => {
  const tempDir = await mkdtemp(join(tmpdir(), 'bibili-skill-asr-'));
  const audioFile = join(tempDir, 'demo.m4a');
  await writeFile(audioFile, Buffer.from('audio'));

  try {
    const exec = async () => {
      throw new Error('yt-dlp failed');
    };

    assert.deepEqual(
      await resolveAudioMetadata({
        url: 'https://www.bilibili.com/video/BV1xx411c7mD',
        audioFile,
        exec,
      }),
      {
        title: 'BV1xx411c7mD',
        bvid: 'BV1xx411c7mD',
        audio: { data: Buffer.from('audio').toString('base64'), ext: 'm4a' },
      },
    );
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('loadDownloadedAudioMetadata downloads audio to a temporary file', async () => {
  const calls = [];
  const exec = async (command, args) => {
    calls.push({ command, args });
    if (args.includes('--dump-single-json')) {
      return {
        stdout: JSON.stringify({
          id: 'BV1xx411c7mD',
          title: 'Downloaded Audio Video',
          formats: [{ url: 'audio-url', acodec: 'mp4a', vcodec: 'none', abr: 128, ext: 'm4a' }],
        }),
      };
    }
    const output = args[args.indexOf('--output') + 1];
    await writeFile(join(dirname(output), 'BV1xx411c7mD.m4a'), Buffer.from('downloaded-audio'));
    return { stdout: '' };
  };

  const result = await loadDownloadedAudioMetadata({
    url: 'https://www.bilibili.com/video/BV1xx411c7mD',
    cookieHeader: 'SESSDATA=session',
    exec,
  });

  try {
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1].args.slice(0, 6), [
      '--no-playlist',
      '--format',
      'bestaudio/best',
      '--output',
      calls[1].args[4],
      '--add-header',
    ]);
    assert.equal(result.meta.title, 'Downloaded Audio Video');
    assert.deepEqual(result.meta.audio, {
      data: Buffer.from('downloaded-audio').toString('base64'),
      ext: 'm4a',
    });
  } finally {
    await result.cleanup();
  }
});

test('loadTranscriptWithVolcengineAsr defaults to flash mode for Bilibili video urls', async () => {
  const tempDir = await mkdtemp(join(tmpdir(), 'bibili-skill-asr-default-'));
  const calls = [];
  const exec = async (command, args) => {
    calls.push({ command, args });
    if (args.includes('--dump-single-json')) {
      return {
        stdout: JSON.stringify({
          id: 'BV1xx411c7mD',
          title: 'Default Flash Video',
          formats: [{ url: 'audio-url', acodec: 'mp4a', vcodec: 'none', abr: 128, ext: 'm4a' }],
        }),
      };
    }
    const output = args[args.indexOf('--output') + 1];
    await writeFile(join(dirname(output), 'BV1xx411c7mD.m4a'), Buffer.from('downloaded-audio'));
    return { stdout: '' };
  };
  const fetch = async (url, options) => {
    calls.push({ url, options });
    return Response.json(
      { result: { utterances: [{ start_time: 0, end_time: 1000, text: '默认极速识别' }] } },
      { headers: { 'X-Api-Status-Code': '20000000' } },
    );
  };

  try {
    const result = await loadTranscriptWithVolcengineAsr({
      url: 'https://www.bilibili.com/video/BV1xx411c7mD',
      appKey: 'app-key',
      accessKey: 'access-key',
      endpoint: 'https://example.com/api/v3/auc/bigmodel',
      exec,
      fetch,
    });

    const fetchCall = calls.find((call) => String(call.url || '').endsWith('/recognize/flash'));
    assert.ok(fetchCall);
    assert.deepEqual(JSON.parse(fetchCall.options.body).audio, {
      data: Buffer.from('downloaded-audio').toString('base64'),
      format: 'm4a',
    });
    assert.deepEqual(result.subtitles, [{ from: 0, to: 1, content: '默认极速识别' }]);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});


test('createVolcengineAsrClient submits and queries a recognition task', async () => {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push({ url, options });
    if (String(url).endsWith('/submit')) {
      return new Response('{}', {
        status: 200,
        headers: { 'X-Api-Status-Code': '20000000' },
      });
    }
    if (calls.filter((call) => String(call.url).endsWith('/query')).length === 1) {
      return new Response('{}', {
        status: 200,
        headers: { 'X-Api-Status-Code': '20000001' },
      });
    }
    return Response.json(
      {
        result: {
          utterances: [
            {
              start_time: 1000,
              end_time: 2500,
              text: '识别结果',
            },
          ],
        },
      },
      { headers: { 'X-Api-Status-Code': '20000000' } },
    );
  };
  const client = createVolcengineAsrClient({
    appKey: 'app-key',
    accessKey: 'access-key',
    resourceId: 'volc.bigasr.auc',
    endpoint: 'https://example.com/api/v3/auc/bigmodel',
    fetch,
    requestIdFactory: () => 'request-id',
  });

  const result = await client.recognize({
    audioUrl: 'https://audio.example.com/demo.m4a',
    format: 'm4a',
    maxAttempts: 2,
    pollIntervalMs: 0,
  });

  assert.equal(calls.length, 3);
  assert.equal(calls[0].url, 'https://example.com/api/v3/auc/bigmodel/submit');
  assert.equal(calls[0].options.headers['X-Api-App-Key'], 'app-key');
  assert.equal(calls[0].options.headers['X-Api-Access-Key'], 'access-key');
  assert.equal(calls[0].options.headers['X-Api-Resource-Id'], 'volc.bigasr.auc');
  assert.equal(calls[0].options.headers['X-Api-Request-Id'], 'request-id');
  assert.equal(calls[0].options.headers['X-Api-Sequence'], '-1');
  assert.deepEqual(JSON.parse(calls[0].options.body).audio, {
    url: 'https://audio.example.com/demo.m4a',
    format: 'm4a',
  });
  assert.deepEqual(JSON.parse(calls[0].options.body).request, {
    model_name: 'bigmodel',
    enable_itn: true,
    enable_punc: true,
    enable_ddc: true,
    show_utterances: true,
    enable_speaker_info: true,
    ssd_version: '200',
  });
  assert.equal(calls[2].url, 'https://example.com/api/v3/auc/bigmodel/query');
  assert.deepEqual(transcriptResultToSubtitles(result), [{ from: 1, to: 2.5, content: '识别结果' }]);
});

test('createVolcengineAsrClient disables speaker info for narration or single speaker audio', async () => {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push({ url, options });
    return Response.json(
      { result: { utterances: [{ start_time: 0, end_time: 1000, text: '单人解说' }] } },
      { headers: { 'X-Api-Status-Code': '20000000' } },
    );
  };
  const client = createVolcengineAsrClient({
    appKey: 'app-key',
    accessKey: 'access-key',
    endpoint: 'https://example.com/api/v3/auc/bigmodel',
    fetch,
    requestIdFactory: () => 'request-id',
  });

  await client.recognize({
    audioUrl: 'https://audio.example.com/demo.m4a',
    contentType: 'narration',
    speakers: 'single',
    maxAttempts: 1,
    pollIntervalMs: 0,
  });

  const request = JSON.parse(calls[0].options.body).request;
  assert.equal(request.show_utterances, true);
  assert.equal(request.enable_speaker_info, false);
  assert.equal(request.ssd_version, undefined);
});

test('createVolcengineAsrClient enables speaker info for interview or multiple speaker audio', async () => {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push({ url, options });
    return Response.json(
      { result: { utterances: [{ start_time: 0, end_time: 1000, text: '多人访谈' }] } },
      { headers: { 'X-Api-Status-Code': '20000000' } },
    );
  };
  const client = createVolcengineAsrClient({
    appKey: 'app-key',
    accessKey: 'access-key',
    endpoint: 'https://example.com/api/v3/auc/bigmodel',
    fetch,
    requestIdFactory: () => 'request-id',
  });

  await client.recognize({
    audioUrl: 'https://audio.example.com/demo.m4a',
    contentType: 'interview',
    speakers: 'multiple',
    maxAttempts: 1,
    pollIntervalMs: 0,
  });

  const request = JSON.parse(calls[0].options.body).request;
  assert.equal(request.show_utterances, true);
  assert.equal(request.enable_speaker_info, true);
  assert.equal(request.ssd_version, '200');
});

test('createVolcengineAsrClient supports new X-Api-Key authentication and sends query json body', async () => {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push({ url, options });
    return Response.json(
      {
        result: {
          utterances: [{ start_time: 0, end_time: 1000, text: '新版鉴权识别结果' }],
        },
      },
      { headers: { 'X-Api-Status-Code': '20000000' } },
    );
  };
  const client = createVolcengineAsrClient({
    apiKey: 'api-key',
    appKey: 'ignored-app-key',
    accessKey: 'ignored-access-key',
    endpoint: 'https://example.com/api/v3/auc/bigmodel',
    fetch,
    requestIdFactory: () => 'request-id',
  });

  const result = await client.recognize({
    audioUrl: 'https://audio.example.com/demo.m4a',
    format: 'm4a',
    maxAttempts: 1,
    pollIntervalMs: 0,
  });

  assert.equal(calls[0].options.headers['X-Api-Key'], 'api-key');
  assert.equal(calls[0].options.headers['X-Api-App-Key'], undefined);
  assert.equal(calls[0].options.headers['X-Api-Access-Key'], undefined);
  assert.equal(calls[1].url, 'https://example.com/api/v3/auc/bigmodel/query');
  assert.equal(calls[1].options.headers['content-type'], 'application/json');
  assert.equal(calls[1].options.body, '{}');
  assert.deepEqual(transcriptResultToSubtitles(result), [{ from: 0, to: 1, content: '新版鉴权识别结果' }]);
});

test('createVolcengineAsrClient supports flash recognition with audio data', async () => {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push({ url, options });
    return Response.json(
      { result: { text: '极速版识别结果' } },
      { headers: { 'X-Api-Status-Code': '20000000' } },
    );
  };
  const client = createVolcengineAsrClient({
    appKey: 'app-key',
    accessKey: 'access-key',
    endpoint: 'https://example.com/api/v3/auc/bigmodel',
    fetch,
    requestIdFactory: () => 'request-id',
  });

  const result = await client.recognize({
    audioData: Buffer.from('audio').toString('base64'),
    format: 'm4a',
    mode: 'flash',
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://example.com/api/v3/auc/bigmodel/recognize/flash');
  assert.equal(calls[0].options.headers['X-Api-Resource-Id'], 'volc.bigasr.auc_turbo');
  assert.deepEqual(JSON.parse(calls[0].options.body).audio, {
    data: Buffer.from('audio').toString('base64'),
    format: 'm4a',
  });
  assert.deepEqual(transcriptResultToSubtitles(result), [{ from: 0, content: '极速版识别结果' }]);
});

test('loadTranscriptWithVolcengineAsr returns transcript metadata and subtitles', async () => {
  const exec = async () => ({
    stdout: JSON.stringify({
      id: 'BV1xx411c7mD',
      title: 'ASR Loader Video',
      formats: [{ url: 'https://audio.example.com/demo.m4a', acodec: 'mp4a', vcodec: 'none', abr: 128, ext: 'm4a' }],
    }),
  });
  const fetch = async (url) => {
    if (String(url).endsWith('/submit')) {
      return new Response('{}', {
        status: 200,
        headers: { 'X-Api-Status-Code': '20000000' },
      });
    }
    return Response.json(
      {
        result: {
          utterances: [{ start_time: 0, end_time: 1200, text: '完整 loader 识别结果' }],
        },
      },
      { headers: { 'X-Api-Status-Code': '20000000' } },
    );
  };

  assert.deepEqual(
    await loadTranscriptWithVolcengineAsr({
      url: 'https://www.bilibili.com/video/BV1xx411c7mD',
      appKey: 'app-key',
      accessKey: 'access-key',
      endpoint: 'https://example.com/api/v3/auc/bigmodel',
      mode: 'standard',
      exec,
      fetch,
      maxAttempts: 1,
      pollIntervalMs: 0,
    }),
    {
      title: 'ASR Loader Video',
      bvid: 'BV1xx411c7mD',
      cid: 'volcengine-asr',
      subtitles: [{ from: 0, to: 1.2, content: '完整 loader 识别结果' }],
      sourceUrl: 'https://www.bilibili.com/video/BV1xx411c7mD',
      source: 'volcengine-asr',
    },
  );
});

test('createVolcengineAsrClient reports network failure cause', async () => {
  const cause = new Error('getaddrinfo ENOTFOUND openspeech.bytedance.com');
  cause.code = 'ENOTFOUND';
  const client = createVolcengineAsrClient({
    appKey: 'app-key',
    accessKey: 'access-key',
    endpoint: 'https://openspeech.bytedance.com/api/v3/auc/bigmodel',
    fetch: async () => {
      throw new TypeError('fetch failed', { cause });
    },
    requestIdFactory: () => 'request-id',
  });

  await assert.rejects(
    client.recognize({
      audioUrl: 'https://audio.example.com/demo.m4a',
      maxAttempts: 1,
      pollIntervalMs: 0,
    }),
    /network request failed.*ENOTFOUND.*openspeech\.bytedance\.com/,
  );
});

test('transcriptResultToSubtitles falls back to a single full-text cue', () => {
  assert.deepEqual(transcriptResultToSubtitles({ result: { text: '整段识别文本' } }), [
    { from: 0, content: '整段识别文本' },
  ]);
});

test('transcriptResultToSubtitles preserves speaker info from utterance additions', () => {
  assert.deepEqual(
    transcriptResultToSubtitles({
      result: {
        utterances: [
          {
            start_time: 0,
            end_time: 1200,
            text: '第一位说话人',
            additions: { speaker: '1' },
          },
        ],
      },
    }),
    [{ from: 0, to: 1.2, content: '第一位说话人', speaker: '1' }],
  );
});
