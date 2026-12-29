#!/usr/bin/env node
import { selectSofrAsOf } from './sofr-history.mts';
import { readCpiU } from './us-cpi.mts';
import { readSofr, readFredDgs10 } from './us-rates.mts';
import { readAlpacaClose, readUsClose, compareUsCloses, type UsSymbol } from './us-close.mts';
import { selectFundHistory } from './fund-observation.mts';
import { checkEuroReferenceRate } from './eur-usd.mts';
import { readBankOfCanadaUsdCad } from './boc-fx.mts';
import { closeSync, openSync, readSync } from 'node:fs';
import { exact, parseInput } from './input.mts';
import { readFund, compareFundObservations } from './fund-source.mts';
import { readHiThinkHoldings } from './hithink-holdings.mts';
import { readHiThinkUnitNav, readHiThinkNavMonth } from './hithink-nav.mts';
import { createSecEdgarReader, SecEdgarError } from './sec-edgar-annual-revenue.mts';
import { mcpCliHelp, startMcpServer } from './mcp-server.mts';
import { findRoute } from './source-guide.mts';
import { callerFundObservation, compareLocalFundColumnBasis } from './fund-basis-input.mts';

function localJson(file: string | URL) {
  const fd = file === '-' ? 0 : openSync(file, 'r');
  try {
    const buffer = Buffer.alloc(131073);
    let length = 0;
    while (length < buffer.length) {
      const n = readSync(fd, buffer, length, buffer.length - length, null);
      if (!n) break;
      length += n;
    }
    return parseInput(buffer.subarray(0, length));
  } finally {
    if (fd !== 0) closeSync(fd);
  }
}

const sample = new URL('../examples/fund-observations.v1.json', import.meta.url);
const args = process.argv.slice(2);
if (args.length === 1 && args[0] === '--help')
  console.log('Offline source guide: fundlix-data route ["QUESTION"]');
try {
  if (args[0] === 'route') {
    if (args.length > 2) throw Error('FUND_DATA_USAGE');
    const result = findRoute(args[1]);
    console.log(JSON.stringify(result, null, 2));
    if (result.status === 'unsupported') process.exitCode = 1;
  } else if (args[0] === '--mcp-server') {
    const options = args.slice(1);
    if (options.length === 1 && options[0] === '--help') {
      console.log(mcpCliHelp);
    } else {
      if (options.some((option) => option !== '--public-sofr' && option !== '--public-cpi-u')) throw Error('FUND_DATA_USAGE');
      startMcpServer({ publicSofr: options.includes('--public-sofr'), publicCpiU: options.includes('--public-cpi-u') });
    }
  } else if (args.length === 1 && args[0] === '--help')
    console.log(
      'Usage: fundlix-data [--input FILE|-] (local)\n       fundlix-data --example (print editable JSON)\n       fundlix-data --mcp-server --help (offline MCP; explicit public-source flags)\n       fundlix-data fred-dgs10 --live DATE [--vintage DATE]\n       fundlix-data cpi-u --month YYYY-MM\n       fundlix-data sofr --on DATE [--as-of INSTANT [--history FILE|-]]\n       fundlix-data us-close --live alphavantage|twelvedata|alpaca SYMBOL DATE\n       fundlix-data compare-us-closes --live SYMBOL DATE [--tolerance DECIMAL]\n       fundlix-data hithink-holdings --live VERIFIED_THSCODE [stock|bond REPORT_TYPE END_DATE] [--known-by DATE]\n       fundlix-data --input FILE [--source ROWS.json|-] [--from YYYY-MM-DD]\n       fundlix-data --input FILE --compare ROWS.json|- [--tolerance DECIMAL]\n       fundlix-data --input FILE|- --basis (two local columns and cutoff)\n       fundlix-data hithink-month --live VERIFIED_THSCODE SHARE_CLASS CURRENCY [--check-snapshot]\n       fundlix-data hithink-nav --live VERIFIED_THSCODE SHARE_CLASS DATE CURRENCY (requires authorized Key)\n       fundlix-data sec-edgar --issuer AAPL --period-end YYYY-MM-DD (SEC contact, no Key)\n       fundlix-data boc-usd-cad --on YYYY-MM-DD (public, no Key)\n       fundlix-data check-eur-usd --on YYYY-MM-DD (ECB and Bundesbank)'
    );
  else if (args.length === 1 && args[0] === '--example') {
    console.log(JSON.stringify(localJson(sample), null, 2));
  } else if (
    args[0] === 'fred-dgs10' &&
    args[1] === '--live' &&
    (args.length === 3 || (args.length === 5 && args[3] === '--vintage'))
  ) {
    const result = await readFredDgs10(args[2], {
      apiKey: process.env.FRED_API_KEY,
      vintage: args[4]
    });
    console.log(JSON.stringify(result, null, 2));
    if (result.status !== 'available') process.exitCode = 1;
  } else if (args[0] === 'cpi-u' && args[1] === '--month' && args.length === 3) {
    const result = await readCpiU(args[2]);
    console.log(JSON.stringify(result, null, 2));
    if (result.status !== 'available') process.exitCode = 1;
  } else if (
    args[0] === 'sofr' && args[1] === '--on' && args[3] === '--as-of' &&
    (args.length === 5 || (args.length === 7 && args[5] === '--history'))
  ) {
    const result = selectSofrAsOf(args[2], args[4], args.length === 7 ? localJson(args[6]) : undefined);
    console.log(JSON.stringify(result, null, 2));
    if (result.status !== 'available') process.exitCode = 1;
  } else if (args[0] === 'sofr' && args[1] === '--on' && args.length === 3) {
    const result = await readSofr(args[2]);
    console.log(JSON.stringify(result, null, 2));
    if (result.status !== 'available') process.exitCode = 1;
  } else if (
    args.length === 5 &&
    args[0] === 'us-close' &&
    args[1] === '--live' &&
    args[2] === 'alpaca'
  ) {
    const result = await readAlpacaClose(args[3] as UsSymbol, args[4], {
      keyId: process.env.APCA_API_KEY_ID,
      secret: process.env.APCA_API_SECRET_KEY
    });
    const hints: Partial<Record<string, string>> = {
      'credentials-required': 'No request was sent. Configure APCA_API_KEY_ID and APCA_API_SECRET_KEY locally.',
      'provider-forbidden': 'Alpaca refused this request. Check the key pair and its IEX market-data permission.',
      'historical-only': 'Choose a completed New York calendar day.',
      'rate-limited': 'Wait for the provider quota to reset.'
    };
    const hint = hints['reason' in result ? result.reason : result.status];
    const report = hint ? {
      ...result, nextStep: hint,
      offlineExample: { command: 'fundlix-data --example', description: 'Synthetic fund observations, not an Alpaca quote.' }
    } : result;
    console.log(JSON.stringify(report, null, 2));
    if (result.status !== 'available') process.exitCode = 1;
  } else if (
    args[0] === 'us-close' &&
    args[1] === '--live' &&
    args.length === 5 &&
    (args[2] === 'alphavantage' || args[2] === 'twelvedata')
  ) {
    const result = await readUsClose(args[2], args[3] as UsSymbol, args[4], {
      apiKey:
        args[2] === 'alphavantage'
          ? process.env.ALPHA_VANTAGE_API_KEY
          : process.env.TWELVE_DATA_API_KEY
    });
    console.log(JSON.stringify(result, null, 2));
    if (result.status !== 'available') process.exitCode = 1;
  } else if (
    args[0] === 'compare-us-closes' &&
    args[1] === '--live' &&
    (args.length === 4 || (args.length === 6 && args[4] === '--tolerance'))
  ) {
    const result = await compareUsCloses(args[2] as UsSymbol, args[3], {
      alphaVantageKey: process.env.ALPHA_VANTAGE_API_KEY,
      tolerance: args[5],
      twelveDataKey: process.env.TWELVE_DATA_API_KEY
    });
    console.log(JSON.stringify(result, null, 2));
    if (result.status !== 'match') process.exitCode = 1;
  } else if (args[0] === 'hithink-holdings' && args[1] === '--live') {
    const [, , thscode, ...rest] = args;
    let knownBy: string | undefined;
    if (rest.at(-2) === '--known-by') {
      knownBy = rest.pop();
      rest.pop();
    }
    const [asset, reportType, end] = rest;
    if (rest.length !== 0 && (rest.length !== 3 || (asset !== 'stock' && asset !== 'bond')))
      throw Error('FUND_DATA_USAGE');
    const result = await readHiThinkHoldings({
      thscode,
      knownBy,
      history: asset === 'stock' || asset === 'bond' ? { asset, reportType, end } : undefined,
      apiKey: process.env.HITHINK_FINANCE_API_KEY
    });
    console.log(JSON.stringify(result, null, 2));
    if (result.status !== 'available') process.exitCode = 1;
  } else if (args.length === 3 && args[0] === 'check-eur-usd' && args[1] === '--on') {
    const result = await checkEuroReferenceRate(args[2]);
    console.log(JSON.stringify(result, null, 2));
    if (result.status !== 'match') process.exitCode = 1;
  } else if (args.length === 3 && args[0] === 'boc-usd-cad' && args[1] === '--on') {
    const result = await readBankOfCanadaUsdCad(args[2]);
    console.log(JSON.stringify(result, null, 2));
    if (result.status !== 'available') process.exitCode = 1;
  } else if (
    args.length === 5 &&
    args[0] === 'sec-edgar' &&
    args[1] === '--issuer' &&
    args[3] === '--period-end'
  ) {
    const reader = createSecEdgarReader({
      userAgent: process.env.FUNDLIX_SEC_USER_AGENT ?? ''
    });
    console.log(
      JSON.stringify(await reader.annualRevenue({ issuer: args[2], periodEnd: args[4] }), null, 2)
    );
  } else if (
    args[0] === 'hithink-month' &&
    args[1] === '--live' &&
    (args.length === 5 || (args.length === 6 && args[5] === '--check-snapshot'))
  ) {
    const [thscode, shareClass, currency] = args.slice(2);
    const result = await readHiThinkNavMonth({
      checkSnapshot: args.length === 6,
      fund: { market: 'CN-OTC', code: thscode.slice(0, 6), shareClass },
      thscode,
      currency,
      apiKey: process.env.HITHINK_FINANCE_API_KEY
    });
    console.log(JSON.stringify(result, null, 2));
    if (result.status !== 'available') process.exitCode = 1;
  } else if (args.length === 6 && args[0] === 'hithink-nav' && args[1] === '--live') {
    const [thscode, shareClass, on, currency] = args.slice(2);
    const result = await readHiThinkUnitNav({
      fund: { market: 'CN-OTC', code: thscode.slice(0, 6), shareClass },
      thscode,
      on,
      currency,
      apiKey: process.env.HITHINK_FINANCE_API_KEY
    });
    const report = result.reason === 'no-exact-observation'
      ? { ...result, nextStep: 'This queries the provider’s monthly window, not the fund’s full history. For an older date, check a dated fund-manager disclosure.' }
      : result;
    console.log(JSON.stringify(report, null, 2));
    if (result.status !== 'available') process.exitCode = 1;
  } else if (args.length === 3 && args[0] === '--input' && args[2] === '--basis') {
    const input = exact(localJson(args[1]), ['schemaVersion', 'left', 'right', 'knownBy']);
    if (input.schemaVersion !== 'fundlix-fund-column-basis-input@1') throw Error('FUND_DATA_INVALID_CONTRACT');
    const report = compareLocalFundColumnBasis({ left: input.left, right: input.right, knownBy: input.knownBy });
    console.log(JSON.stringify(report, null, 2));
    if (report.status !== 'comparable') process.exitCode = 1;
  } else {
    const history = (args.length === 4 || args.length === 6) && args.at(-2) === '--from';
    const localArgs = history ? args.slice(0, -2) : args;
    const [flag, file, action, rowsFile, option, tolerance] = localArgs;
    const replace = action === '--source' && localArgs.length === 4;
    const compare =
      !history &&
      action === '--compare' &&
      (args.length === 4 || (args.length === 6 && option === '--tolerance'));
    if (
      args.length &&
      (flag !== '--input' ||
        !file ||
        (localArgs.length !== 2 && !replace && !compare) ||
        (file === '-' && rowsFile === '-'))
    )
      throw Error('FUND_DATA_USAGE');
    const data = exact(localJson(file ?? sample), ['schemaVersion', 'query', 'observations']);
    if (
      data.schemaVersion !== 'fundlix-fund-observation-fixture@1' ||
      !Array.isArray(data.observations)
    )
      throw Error('FUND_DATA_INVALID_INPUT');
    const rows = action ? localJson(rowsFile) : data.observations;
    if (!Array.isArray(rows)) throw Error('FUND_DATA_INVALID_INPUT');
    const localRows = rows.map(callerFundObservation);
    if (history) {
      console.log(JSON.stringify(selectFundHistory(data.query, localRows, args.at(-1)!), null, 2));
    } else if (compare) {
      const report = compareFundObservations(data.query, data.observations.map(callerFundObservation), localRows, tolerance);
      console.log(JSON.stringify(report, null, 2));
      if (report.status !== 'match') process.exitCode = 1;
    } else {
      console.log(JSON.stringify(await readFund(data.query, localRows), null, 2));
    }
  }
} catch (error) {
  console.error(
    error instanceof SecEdgarError
      ? error.code
      : error instanceof Error && /^FUND_DATA_[A-Z_]+$/.test(error.message)
        ? error.message
        : 'FUND_DATA_INVALID_INPUT'
  );
  process.exitCode = 1;
}
