import test from 'node:test';
import assert from 'node:assert/strict';

import { collectDoctorReport } from '../src/doctor.js';

test('collectDoctorReport records dns and tool availability', async () => {
  const report = await collectDoctorReport({
    domains: ['example.com'],
    env: { HTTPS_PROXY: '127.0.0.1:7890' },
    lookup: async () => ({ address: '93.184.216.34' }),
    commandExists: async () => true,
    checkProxy: async () => ({ ok: false, error: 'ECONNREFUSED' }),
  });

  assert.deepEqual(report.dns, [{ domain: 'example.com', ok: true, address: '93.184.216.34' }]);
  assert.deepEqual(report.proxies, [
    { key: 'HTTPS_PROXY', value: '127.0.0.1:7890', reachable: { ok: false, error: 'ECONNREFUSED' } },
  ]);
  assert.equal(report.nodeEnvProxy, false);
  assert.equal(report.ytDlp, true);
});
