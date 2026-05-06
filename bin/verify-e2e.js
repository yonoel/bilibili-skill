#!/usr/bin/env node
import { runE2eVerification } from '../src/e2e.js';

const url = process.argv[2] || 'https://b23.tv/F9jtR3O';
const outDir = process.argv[3] || 'output';
const extraArgs = process.argv.slice(4);

try {
  const file = await runE2eVerification({ url, outDir, extraArgs });
  console.log(`e2e verification passed: ${outDir}/${file}`);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
