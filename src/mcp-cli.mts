#!/usr/bin/env node
import { startMcpServer } from './mcp-server.mts';

const args = process.argv.slice(2);
if (args.some((argument) => argument !== '--public-sofr')) {
  process.stderr.write('Usage: fundlix-data-mcp [--public-sofr]\n');
  process.exitCode = 2;
} else {
  startMcpServer({ publicSofr: args.includes('--public-sofr') });
}
