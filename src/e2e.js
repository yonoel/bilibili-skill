import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';

export function buildVerifyCommand(url, outDir, extraArgs = []) {
  return ['bin/bibili-skill.js', url, '--out', outDir, ...extraArgs];
}

export async function runE2eVerification({ url, outDir, extraArgs = [], spawnImpl = spawn }) {
  const args = buildVerifyCommand(url, outDir, extraArgs);
  await runProcess(process.execPath, args, spawnImpl);
  const files = await readdir(outDir);
  const markdown = files.find((file) => file.endsWith('.md'));
  if (!markdown) {
    throw new Error(`no markdown transcript generated in ${outDir}`);
  }
  return markdown;
}

function runProcess(command, args, spawnImpl) {
  return new Promise((resolve, reject) => {
    const child = spawnImpl(command, args, { stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`command exited with code ${code}: ${command} ${args.join(' ')}`));
      }
    });
  });
}
