#!/usr/bin/env node
import { startMcpServer } from './mcp-server.mts';

const args = process.argv.slice(2);
if (args.some((argument) => argument !== '--public-sofr' && argument !== '--public-cpi-u')) {
  process.stderr.write('Usage: fundlix-data-mcp [--public-sofr] [--public-cpi-u]\n');
  process.exitCode = 2;
} else {
  startMcpServer({ publicSofr: args.includes('--public-sofr'), publicCpiU: args.includes('--public-cpi-u') });
}
