import { lookup as lookupCallback } from 'node:dns';
import { execFile as execFileCallback } from 'node:child_process';
import { connect as connectCallback } from 'node:net';
import { promisify } from 'node:util';

const lookupDefault = promisify(lookupCallback);
const execFile = promisify(execFileCallback);
const PROXY_KEYS = ['HTTPS_PROXY', 'HTTP_PROXY', 'ALL_PROXY', 'https_proxy', 'http_proxy', 'all_proxy'];
const DEFAULT_DOMAINS = ['www.bilibili.com', 'api.bilibili.com', 'b23.tv', 'openspeech.bytedance.com'];

export async function collectDoctorReport({
  domains = DEFAULT_DOMAINS,
  env = process.env,
  lookup = lookupDefault,
  commandExists = hasYtDlp,
  checkProxy = checkProxyReachable,
} = {}) {
  const dns = [];
  for (const domain of domains) {
    try {
      const result = await lookup(domain);
      dns.push({ domain, ok: true, address: result.address });
    } catch (error) {
      dns.push({ domain, ok: false, error: error.message });
    }
  }

  const proxies = [];
  for (const proxy of PROXY_KEYS.filter((key) => env[key]).map((key) => ({ key, value: env[key] }))) {
    proxies.push({
      ...proxy,
      reachable: await checkProxy(proxy.value),
    });
  }

  return {
    dns,
    proxies,
    nodeEnvProxy: nodeEnvProxyEnabled(env),
    ytDlp: await commandExists(),
  };
}

export function formatDoctorReport(report) {
  const lines = ['bibili-skill doctor', ''];
  lines.push('DNS:');
  for (const item of report.dns) {
    lines.push(`- ${item.domain}: ${item.ok ? `ok (${item.address})` : `failed (${item.error})`}`);
  }
  lines.push('', 'Proxy env:');
  if (report.proxies.length === 0) {
    lines.push('- none');
  } else {
    for (const proxy of report.proxies) {
      const status = proxy.reachable == null ? '' : ` (${proxy.reachable.ok ? 'reachable' : `unreachable: ${proxy.reachable.error}`})`;
      lines.push(`- ${proxy.key}=${proxy.value}${status}`);
    }
  }
  lines.push('', `Node env proxy: ${report.nodeEnvProxy ? 'enabled' : 'disabled'}`);
  lines.push('', `yt-dlp: ${report.ytDlp ? 'available' : 'not found'}`);
  return lines.join('\n');
}

async function checkProxyReachable(value) {
  const target = parseProxyTarget(value);
  if (!target) {
    return { ok: false, error: 'unsupported proxy value' };
  }

  return new Promise((resolve) => {
    const socket = connectCallback({ host: target.host, port: target.port, timeout: 1500 });
    socket.on('connect', () => {
      socket.destroy();
      resolve({ ok: true });
    });
    socket.on('timeout', () => {
      socket.destroy();
      resolve({ ok: false, error: 'timeout' });
    });
    socket.on('error', (error) => {
      resolve({ ok: false, error: error.message });
    });
  });
}

function parseProxyTarget(value) {
  try {
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `http://${value}`;
    const url = new URL(withScheme);
    return {
      host: url.hostname,
      port: Number(url.port || (url.protocol === 'https:' ? 443 : 80)),
    };
  } catch {
    return null;
  }
}

function nodeEnvProxyEnabled(env) {
  return process.execArgv.includes('--use-env-proxy') || String(env.NODE_OPTIONS || '').includes('--use-env-proxy');
}

async function hasYtDlp() {
  try {
    await execFile('yt-dlp', ['--version']);
    return true;
  } catch {
    return false;
  }
}
