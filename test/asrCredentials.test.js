import { mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';

import { resolveVolcengineAsrCredentials } from '../src/asrCredentials.js';

test('resolveVolcengineAsrCredentials prefers cli args over env and project files', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'bibili-skill-credentials-'));
  await writeFile(
    join(cwd, 'task2.md'),
    ['# 密钥', 'X-Api-App-Key：task-app-key', 'X-Api-Access-Key：task-access-key', ''].join('\n'),
  );

  assert.deepEqual(
    resolveVolcengineAsrCredentials(
      { appKey: 'arg-app-key', accessKey: 'arg-access-key' },
      {
        cwd,
        env: {
          VOLCENGINE_ASR_APP_KEY: 'env-app-key',
          VOLCENGINE_ASR_ACCESS_KEY: 'env-access-key',
        },
      },
    ),
    {
      appKey: 'arg-app-key',
      accessKey: 'arg-access-key',
      apiKey: undefined,
      endpoint: undefined,
    },
  );
});

test('resolveVolcengineAsrCredentials reads task2.md credentials', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'bibili-skill-credentials-'));
  await writeFile(
    join(cwd, 'task2.md'),
    ['# 密钥', 'X-Api-App-Key：task-app-key', 'X-Api-Access-Key：task-access-key', ''].join('\n'),
  );

  assert.deepEqual(resolveVolcengineAsrCredentials({}, { cwd, env: {} }), {
    appKey: 'task-app-key',
    accessKey: 'task-access-key',
    apiKey: undefined,
    endpoint: undefined,
  });
});

test('resolveVolcengineAsrCredentials treats task2 access key as new api key when app key is an api-key label', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'bibili-skill-credentials-'));
  await writeFile(
    join(cwd, 'task2.md'),
    ['# 密钥', 'X-Api-App-Key：api-key-20260506084617', 'X-Api-Access-Key：task-api-key', ''].join('\n'),
  );

  assert.deepEqual(resolveVolcengineAsrCredentials({}, { cwd, env: {} }), {
    appKey: 'api-key-20260506084617',
    accessKey: 'task-api-key',
    apiKey: 'task-api-key',
    endpoint: undefined,
  });
});

test('resolveVolcengineAsrCredentials reads explicit api key before legacy keys', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'bibili-skill-credentials-'));
  await writeFile(
    join(cwd, '.env'),
    [
      'VOLCENGINE_ASR_API_KEY=dotenv-api-key',
      'VOLCENGINE_ASR_APP_KEY=dotenv-app-key',
      'VOLCENGINE_ASR_ACCESS_KEY=dotenv-access-key',
      '',
    ].join('\n'),
  );

  assert.deepEqual(resolveVolcengineAsrCredentials({ apiKey: 'arg-api-key' }, { cwd, env: {} }), {
    appKey: 'dotenv-app-key',
    accessKey: 'dotenv-access-key',
    apiKey: 'arg-api-key',
    endpoint: undefined,
  });
});

test('resolveVolcengineAsrCredentials reads .env credentials before task2.md', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'bibili-skill-credentials-'));
  await writeFile(
    join(cwd, '.env'),
    [
      "VOLCENGINE_ASR_APP_KEY='dotenv-app-key'",
      'VOLCENGINE_ASR_ACCESS_KEY="dotenv-access-key"',
      'VOLCENGINE_ASR_ENDPOINT=https://example.com/api/v3/auc/bigmodel',
      '',
    ].join('\n'),
  );
  await writeFile(
    join(cwd, 'task2.md'),
    ['# 密钥', 'X-Api-App-Key：task-app-key', 'X-Api-Access-Key：task-access-key', ''].join('\n'),
  );

  assert.deepEqual(resolveVolcengineAsrCredentials({}, { cwd, env: {} }), {
    appKey: 'dotenv-app-key',
    accessKey: 'dotenv-access-key',
    apiKey: undefined,
    endpoint: 'https://example.com/api/v3/auc/bigmodel',
  });
});
