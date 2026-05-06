import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';

import { buildCookieHeader } from '../src/cookies.js';
import { resolveCookieHeader } from '../src/cookies.js';
import { convertBilibiliVideo } from '../src/converter.js';
import { formatTranscript } from '../src/transcript.js';
import { parseBilibiliId } from '../src/urls.js';

test('parseBilibiliId extracts bvid from normal video url', () => {
  assert.deepEqual(
    parseBilibiliId('https://www.bilibili.com/video/BV1xx411c7mD/?spm_id_from=333.1007'),
    { bvid: 'BV1xx411c7mD' },
  );
});

test('buildCookieHeader includes only provided Bilibili credential values', () => {
  assert.equal(
    buildCookieHeader({
      SESSDATA: 'sess',
      bili_jct: 'csrf',
      buvid3: 'device3',
      buvid4: '',
    }),
    'SESSDATA=sess; bili_jct=csrf; buvid3=device3',
  );
});

test('resolveCookieHeader prefers explicit cookie file over environment values', async () => {
  const cookie = await resolveCookieHeader({
    cookieFile: '.cookie',
    env: { SESSDATA: 'env-session' },
    readFile: async () => 'SESSDATA=file-session; bili_jct=file-csrf\n',
  });

  assert.equal(cookie, 'SESSDATA=file-session; bili_jct=file-csrf');
});

test('formatTranscript renders Bilibili subtitle body as dialogue script', () => {
  const text = formatTranscript({
    title: 'Example Video',
    sourceUrl: 'https://www.bilibili.com/video/BV1xx411c7mD',
    bvid: 'BV1xx411c7mD',
    cid: 123,
    subtitles: [
      { from: 2.4, content: '第二句' },
      { from: 0, content: '第一句' },
    ],
  });

  assert.match(text, /^# Example Video/m);
  assert.match(text, /^---\ntitle: "Example Video"/);
  assert.match(text, /^create_date: "\d{4}-\d{2}-\d{2}"/m);
  assert.match(text, /^update_date: "\d{4}-\d{2}-\d{2}"/m);
  assert.doesNotMatch(text, /^description:/m);
  assert.doesNotMatch(text, /!\[\]\(/);
  assert.match(text, /\[00:00:00\] 第一句/);
  assert.match(text, /\[00:00:02\] 第二句/);
});

test('formatTranscript omits cid when it duplicates transcript_source', () => {
  const text = formatTranscript({
    title: 'Fallback Video',
    sourceUrl: 'https://www.bilibili.com/video/BV1xx411c7mD',
    bvid: 'BV1xx411c7mD',
    cid: 'volcengine-asr',
    transcriptSource: 'volcengine-asr',
    subtitles: [{ from: 0, content: '第一句' }],
  });

  assert.match(text, /^transcript_source: "volcengine-asr"/m);
  assert.doesNotMatch(text, /^cid:/m);
  assert.doesNotMatch(text, /^CID:/m);
});

test('formatTranscript preserves selected comments when provided', () => {
  const text = formatTranscript({
    title: 'Example Video',
    sourceUrl: 'https://www.bilibili.com/video/BV1xx411c7mD',
    bvid: 'BV1xx411c7mD',
    cid: 123,
    subtitles: [{ from: 0, content: '第一句' }],
    comments: ['这条评论很重要', '另一条评论'],
  });

  assert.match(text, /## Selected Comments/);
  assert.match(text, /- 这条评论很重要/);
  assert.match(text, /- 另一条评论/);
});

test('formatTranscript renders speaker labels when present', () => {
  const text = formatTranscript({
    title: 'Speaker Video',
    sourceUrl: 'https://www.bilibili.com/video/BV1xx411c7mD',
    bvid: 'BV1xx411c7mD',
    cid: 123,
    subtitles: [{ from: 0, content: '第一句', speaker: '1' }],
  });

  assert.match(text, /\[00:00:00\] Speaker 1: 第一句/);
});

test('convertBilibiliVideo resolves short url and writes transcript file from subtitle api', async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'bibili-skill-'));
  const calls = [];
  const fetch = async (url) => {
    calls.push(String(url));
    if (String(url) === 'https://b23.tv/demo') {
      return new Response(null, {
        status: 302,
        headers: { location: 'https://www.bilibili.com/video/BV1xx411c7mD/' },
      });
    }
    if (String(url).startsWith('https://api.bilibili.com/x/web-interface/view')) {
      return Response.json({
        code: 0,
        data: {
          bvid: 'BV1xx411c7mD',
          aid: 42,
          title: 'Example Video',
          pages: [{ cid: 123 }],
        },
      });
    }
    if (String(url).startsWith('https://api.bilibili.com/x/player/wbi/v2')) {
      return Response.json({
        code: 0,
        data: {
          subtitle: {
            subtitles: [
              {
                lan: 'zh-CN',
                subtitle_url: '//subtitle.example.com/subtitle.json',
              },
            ],
          },
        },
      });
    }
    if (String(url) === 'https://subtitle.example.com/subtitle.json') {
      return Response.json({
        body: [
          { from: 0, to: 1.5, content: '你好' },
          { from: 2, to: 3, content: '欢迎' },
        ],
      });
    }
    throw new Error(`unexpected url: ${url}`);
  };

  try {
    const result = await convertBilibiliVideo({
      url: 'https://b23.tv/demo',
      outDir,
      fetch,
    });

    assert.equal(result.bvid, 'BV1xx411c7mD');
    assert.equal(result.subtitleCount, 2);
    assert.equal(result.filePath, join(outDir, 'BV1xx411c7mD-example-video.md'));
    const content = await readFile(result.filePath, 'utf8');
    assert.match(content, /transcript_source: "bilibili-api"/);
    assert.match(content, /\[00:00:00\] 你好/);
    assert.match(calls.at(0), /b23\.tv/);
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
});

test('convertBilibiliVideo reports fetch cause when network request fails', async () => {
  const cause = new Error('getaddrinfo ENOTFOUND api.bilibili.com');
  cause.code = 'ENOTFOUND';
  const fetch = async () => {
    throw new TypeError('fetch failed', { cause });
  };

  await assert.rejects(
    convertBilibiliVideo({
      url: 'https://www.bilibili.com/video/BV1xx411c7mD',
      outDir: '/tmp/unused',
      fetch,
    }),
    /network request failed.*ENOTFOUND.*api\.bilibili\.com/s,
  );
});

test('convertBilibiliVideo falls back to external subtitle loader when api request fails', async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'bibili-skill-'));
  const fetch = async () => {
    throw new TypeError('fetch failed');
  };

  try {
    const result = await convertBilibiliVideo({
      url: 'https://www.bilibili.com/video/BV1xx411c7mD',
      outDir,
      fetch,
      fallbackTranscriptLoader: async () => ({
        title: 'Fallback Video',
        bvid: 'BV1xx411c7mD',
        cid: 'yt-dlp',
        subtitles: [{ from: 1, content: '来自 fallback 的字幕' }],
      }),
    });

    assert.equal(result.source, 'fallback');
    assert.match(await readFile(result.filePath, 'utf8'), /\[00:00:01\] 来自 fallback 的字幕/);
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
});

test('convertBilibiliVideo preserves ASR fallback source', async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'bibili-skill-'));
  const fetch = async () => {
    throw new TypeError('fetch failed');
  };

  try {
    const result = await convertBilibiliVideo({
      url: 'https://www.bilibili.com/video/BV1xx411c7mD',
      outDir,
      fetch,
      fallbackTranscriptLoader: async () => ({
        title: 'ASR Video',
        bvid: 'BV1xx411c7mD',
        cid: 'volcengine-asr',
        source: 'volcengine-asr',
        subtitles: [{ from: 1, content: '来自 ASR 的字幕' }],
      }),
    });

    assert.equal(result.source, 'volcengine-asr');
    assert.match(await readFile(result.filePath, 'utf8'), /transcript_source: "volcengine-asr"/);
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
});

test('convertBilibiliVideo tries dm view endpoint when player endpoints do not return subtitles', async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'bibili-skill-'));
  const fetch = async (url) => {
    if (String(url).startsWith('https://api.bilibili.com/x/web-interface/view')) {
      return Response.json({
        code: 0,
        data: {
          bvid: 'BV1xx411c7mD',
          aid: 42,
          title: 'DM View Video',
          pages: [{ cid: 123 }],
        },
      });
    }
    if (
      String(url).startsWith('https://api.bilibili.com/x/player/wbi/v2') ||
      String(url).startsWith('https://api.bilibili.com/x/player/v2')
    ) {
      return Response.json({ code: -400, message: 'no subtitle here' });
    }
    if (String(url).startsWith('https://api.bilibili.com/x/v2/dm/view')) {
      return Response.json({
        code: 0,
        data: {
          subtitle: {
            subtitles: [
              {
                lan: 'zh-CN',
                subtitle_url: '//subtitle.example.com/dm-view.json',
              },
            ],
          },
        },
      });
    }
    if (String(url) === 'https://subtitle.example.com/dm-view.json') {
      return Response.json({
        body: [{ from: 3, to: 4, content: 'dm view 字幕' }],
      });
    }
    throw new Error(`unexpected url: ${url}`);
  };

  try {
    const result = await convertBilibiliVideo({
      url: 'https://www.bilibili.com/video/BV1xx411c7mD',
      outDir,
      fetch,
    });

    assert.equal(result.subtitleCount, 1);
    assert.match(await readFile(result.filePath, 'utf8'), /\[00:00:03\] dm view 字幕/);
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
});

test('convertBilibiliVideo retries transient network failures', async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'bibili-skill-'));
  let viewAttempts = 0;
  const fetch = async (url) => {
    if (String(url).startsWith('https://api.bilibili.com/x/web-interface/view')) {
      viewAttempts += 1;
      if (viewAttempts === 1) {
        throw new TypeError('fetch failed');
      }
      return Response.json({
        code: 0,
        data: {
          bvid: 'BV1xx411c7mD',
          aid: 42,
          title: 'Retried Video',
          pages: [{ cid: 123 }],
        },
      });
    }
    if (String(url).startsWith('https://api.bilibili.com/x/player/wbi/v2')) {
      return Response.json({
        code: 0,
        data: {
          subtitle: {
            subtitles: [{ lan: 'zh-CN', subtitle_url: '//subtitle.example.com/retry.json' }],
          },
        },
      });
    }
    if (String(url) === 'https://subtitle.example.com/retry.json') {
      return Response.json({ body: [{ from: 5, to: 6, content: '重试成功' }] });
    }
    throw new Error(`unexpected url: ${url}`);
  };

  try {
    const result = await convertBilibiliVideo({
      url: 'https://www.bilibili.com/video/BV1xx411c7mD',
      outDir,
      fetch,
    });

    assert.equal(viewAttempts, 2);
    assert.equal(result.subtitleCount, 1);
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
});
