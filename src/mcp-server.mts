import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { object } from './input.mts';
import { FundQueryDateError, fundHistoryMetrics, fundObservation, selectFundHistory, selectFundObservation } from './fund-observation.mts';
import { selectSofrAsOf } from './sofr-history.mts';
import { readSofr } from './us-rates.mts';
import { readCpiU } from './us-cpi.mts';
import { fundDay } from './fund-observation.mts';
import { fundColumnBasisVersion, fundMetricDefinition } from './fund-column-basis.mts';
import { compareLocalFundColumnBasis } from './fund-basis-input.mts';

export const mcpCliHelp =
  'Usage: fundlix-data-mcp [--public-sofr] [--public-cpi-u]\n' +
  '       fundlix-data --mcp-server [--public-sofr] [--public-cpi-u]\n' +
  'Default: offline sample, caller-supplied observations and SOFR as-of replay.\n' +
  'Public reads require the corresponding flag: --public-sofr (NY Fed), --public-cpi-u (BLS).\n' +
  'No API key is needed. Listing tools or datasets never sends a provider request.';

const packageVersion: string = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8')
).version;

const sample = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../examples/fund-observations.v1.json', import.meta.url)),
    'utf8'
  )
) as { observations: unknown[] };
function sampleSeries() {
  const seen = new Set<string>();
  return sample.observations.flatMap((raw) => {
    const row = fundObservation(raw);
    const identity =
      row.fund.market +
      ':' +
      row.fund.code +
      (row.fund.shareClass ? ':' + row.fund.shareClass : '');
    const key = identity + '|' + row.metric;
    if (row.status !== 'available' || seen.has(key)) return [];
    seen.add(key);
    const query = { fund: row.fund, metric: row.metric };
    return [
      {
        metric: row.metric,
        title: row.metric.replaceAll('-', ' '),
        subject: identity,
        revision: '1',
        unit: row.unit,
        basis: row.basis,
        currency: row.currency,
        query,
        exampleQuery: { ...query, on: row.observedOn, knownBy: row.disclosedOn }
      }
    ];
  });
}
const bundledSeries = sampleSeries();
const observationMetrics = [...fundHistoryMetrics, 'holding-weight'] as const;
function observationDefinitions(bundled: boolean) {
  return observationMetrics.map(metric => ({
    metric,
    ...fundMetricDefinition(metric),
    // A supported metric is not proof that a particular fund/day is present.
    availability: bundled
      ? bundledSeries.some(series => series.metric === metric) ? 'example-row' : 'no-example-row'
      : 'caller-supplied'
  }));
}
const dataIds = ['fund-observations.sample', 'fund-observations.local'] as const;
const sofrId = 'reference-rates.sofr';
const fundDescriptor = [
  {
    id: dataIds[0],
    title: 'Bundled synthetic fund observations',
    description:
      'An offline synthetic sample with dated NAV, close, holding weight, missing-day and disclosure examples. Values are not market data. Metrics are accepted query fields; series identifies the represented example rows.',
    provider: 'fixture',
    metrics: observationMetrics,
    metricDefinitionVersion: fundColumnBasisVersion,
    metricDefinitions: observationDefinitions(true),
    fields: [
      'fund.market',
      'fund.code',
      'fund.shareClass',
      'metric',
      'basis',
      'currency',
      'unit',
      'value',
      'observedOn',
      'reportPeriodEnd',
      'disclosedOn',
      'retrievedAt',
      'status',
      'source.provider',
      'source.reference',
      'source.identityEvidence'
    ],
    queryFields: ['fund', 'metric', 'on', 'knownBy'],
    supportsHistory: true,
    historyMetrics: fundHistoryMetrics,
    localRowsArgument: false,
    series: bundledSeries
  },
  {
    id: dataIds[1],
    title: 'User-supplied local fund observations',
    description:
      'Read-only projection of observation rows explicitly supplied in this query. No paths, network calls or code are loaded.',
    provider: 'local',
    metrics: observationMetrics,
    metricDefinitionVersion: fundColumnBasisVersion,
    metricDefinitions: observationDefinitions(false),
    fields: [
      'fund.market',
      'fund.code',
      'fund.shareClass',
      'metric',
      'basis',
      'currency',
      'unit',
      'value',
      'observedOn',
      'reportPeriodEnd',
      'disclosedOn',
      'retrievedAt',
      'status',
      'source.provider',
      'source.reference',
      'source.identityEvidence'
    ],
    queryFields: ['fund', 'metric', 'on', 'knownBy'],
    supportsHistory: true,
    historyMetrics: fundHistoryMetrics,
    localRowsArgument: true,
    basisComparison: {
      operation: 'compare-basis',
      queryFields: ['operation', 'left', 'right', 'knownBy'],
      resultSchemaVersion: fundColumnBasisVersion,
      description: 'Compare two explicitly supplied original fund columns at a shared cutoff. No numeric return, provider read, or source verification.'
    }
  }
];
const sofrDescriptor = {
  id: sofrId,
  title: 'New York Fed SOFR',
  description:
    'Public overnight secured financing rate by exact effective date. Requires --public-sofr.',
  provider: 'NY Fed',
  metrics: ['rates.sofr'],
  fields: [
    'subject',
    'metric',
    'unit',
    'basis',
    'currency',
    'observedOn',
    'disclosedOn',
    'retrievedAt',
    'value',
    'status',
    'source.provider',
    'source.reference',
    'source.identityEvidence'
  ],
  queryFields: ['metric', 'on', 'asOf', 'history'],
  supportsHistory: false,
  historyMetrics: [],
  series: [
    {
      metric: 'rates.sofr',
      subject: 'SOFR',
      title: 'SOFR',
      unit: 'percent',
      currency: null,
      basis: 'effective-day',
      revision: '1',
      query: { metric: 'rates.sofr' },
      exampleQuery: { metric: 'rates.sofr', on: '2025-01-02' }
    }
  ]
};

// Same dataset and vintage contract. A local ledger is never a permission to fetch a rate.
const offlineSofrDescriptor = {
  ...sofrDescriptor,
  title: 'SOFR from a supplied publication history',
  description: 'Offline replay at a required asOf cutoff. Without a supplied history no rate is returned. A live effective-day lookup requires --public-sofr.',
  provider: 'caller-supplied',
  fields: ['series', 'unit', 'observedOn', 'asOf', 'status', 'value', 'version', 'source', 'identityEvidence'],
  series: sofrDescriptor.series.map(series => ({
    ...series,
    exampleQuery: { ...series.exampleQuery, asOf: '2025-01-03T13:00:00Z' }
  }))
};

const cpiId = 'reference-statistics.cpi-u';
const cpiDescriptor = {
  id: cpiId,
  title: 'US CPI-U (BLS)',
  description: 'Public monthly unadjusted CPI-U index, not an inflation rate or a historical vintage. Requires --public-cpi-u.',
  provider: 'BLS',
  metrics: ['statistics.cpi-u'],
  fields: ['series', 'source', 'frequency', 'unit', 'seasonallyAdjusted', 'requestedMonth', 'observedMonth', 'retrievedAt', 'status', 'value'],
  queryFields: ['metric', 'month'],
  supportsHistory: false,
  historyMetrics: [],
  series: [{
    metric: 'statistics.cpi-u',
    subject: 'CUUR0000SA0',
    title: 'US CPI-U (unadjusted)',
    unit: 'index (1982-84=100)',
    currency: null,
    basis: 'calendar-month',
    revision: '1',
    query: { metric: 'statistics.cpi-u' },
    exampleQuery: { metric: 'statistics.cpi-u', month: '2025-01' }
  }]
};

const basisColumnSchema = {
  type: 'object',
  oneOf: ['observation', 'fund-record', 'benchmark'].map(kind => ({
    properties: {
      kind: { const: kind },
      row: { type: 'object', description: 'The original typed observation, fund record or benchmark level.' },
      ...(kind === 'observation' ? {} : { profile: { type: 'object', description: 'The applicable FundProfile.' } })
    },
    required: kind === 'observation' ? ['kind', 'row'] : ['kind', 'profile', 'row'],
    additionalProperties: false
  }))
};
const toolDefinitions = [
  {
    name: 'list_data',
    description:
      'Discover the available read-only datasets and their series in a paged catalog.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 50 },
        cursor: { type: 'string' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'describe_data',
    description:
      'Read a dataset descriptor, including fields, metrics, provenance and query support. Fund metricDefinitions explain meanings, common misuse and sample availability.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', enum: [...dataIds] } },
      required: ['id'],
      additionalProperties: false
    }
  },
  {
    name: 'query_data',
    description:
      'Choose a dataset. Fund datasets require a fund identity and date; local rows must be supplied by the caller. Use a date range only on metrics that support history. For local fund-observations.local, operation compare-basis accepts two original columns and a shared cutoff without a numeric comparison.',
    inputSchema: {
      type: 'object',
      properties: {
        dataset: { type: 'string', enum: [...dataIds] },
        query: {
          type: 'object',
          oneOf: [
            {
              properties: {
                fund: {
                  type: 'object',
                  properties: {
                    market: { type: 'string', enum: ['CN-OTC', 'SSE', 'SZSE', 'HKEX'] },
                    code: { type: 'string' },
                    shareClass: { type: ['string', 'null'] }
                  },
                  required: ['market', 'code', 'shareClass'],
                  additionalProperties: false
                },
                metric: {
                  type: 'string',
                  enum: observationMetrics
                },
                on: { type: 'string', format: 'date' },
                knownBy: { type: ['string', 'null'], format: 'date' }
              },
              required: ['fund', 'metric', 'on', 'knownBy'],
              additionalProperties: false
            },
            {
              properties: {
                metric: { const: 'rates.sofr' },
                on: { type: 'string', format: 'date' },
                knownBy: { type: 'null' },
                asOf: { type: 'string' },
                history: { type: 'object' }
              },
              required: ['metric', 'on'],
              additionalProperties: false
            },
            {
              properties: {
                operation: { const: 'compare-basis' },
                left: basisColumnSchema,
                right: basisColumnSchema,
                knownBy: { type: 'string', format: 'date' }
              },
              required: ['operation', 'left', 'right', 'knownBy'],
              additionalProperties: false
            },
            {
              properties: {
                metric: { const: 'statistics.cpi-u' },
                month: { type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])$' }
              },
              required: ['metric', 'month'],
              additionalProperties: false
            }
          ]
        },
        observations: { type: 'array', maxItems: 256 },
        from: {
          type: 'string', format: 'date',
          description: 'First calendar day of a range. Use only for a metric in the dataset descriptor’s historyMetrics; omit for point observations.'
        },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
        cursor: { type: 'string' }
      },
      required: ['dataset', 'query'],
      additionalProperties: false
    }
  }
];

type ServerContext = {
  descriptors: Array<Record<string, unknown>>;
  readSofrImpl: typeof readSofr;
  publicSofr: boolean;
  readCpiUImpl: typeof readCpiU;
};

type JsonRpcRequest = {
  jsonrpc?: unknown;
  id?: unknown;
  method?: unknown;
  params?: unknown;
};

function fail(message: string): never {
  throw new Error(message);
}

function validRequestId(value: unknown): value is string | number {
  return typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));
}

function inputObject(value: unknown) {
  if (!object(value)) return fail('INVALID_ARGUMENTS');
  return value;
}

function inputFields(value: unknown, allowed: string[], required: string[] = []) {
  const input = inputObject(value);
  if (
    Object.keys(input).some((key) => !allowed.includes(key)) ||
    required.some((key) => !Object.hasOwn(input, key))
  )
    return fail('INVALID_ARGUMENTS');
  return input;
}

function pageOffset(cursor: unknown, prefix: string) {
  if (cursor === undefined) return 0;
  if (typeof cursor !== 'string') return fail('INVALID_CURSOR');
  const match = new RegExp(`^${prefix}:(\\d+)$`).exec(cursor);
  if (!match) return fail('INVALID_CURSOR');
  const offset = Number(match[1]);
  if (!Number.isSafeInteger(offset) || offset < 0) return fail('INVALID_CURSOR');
  return offset;
}

function boundedLimit(value: unknown, max: number, fallback: number) {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > max)
    return fail('INVALID_LIMIT');
  return value as number;
}

function descriptor(id: unknown, context: ServerContext) {
  if (typeof id !== 'string') return fail('INVALID_DATASET');
  const found = context.descriptors.find((entry) => entry.id === id);
  if (!found) return fail('UNKNOWN_DATASET');
  return found;
}

function callerRows(rows: unknown[]) {
  return rows.map((raw) => {
    if (!object(raw) || !object(raw.source)) return raw;
    const evidence = raw.source.identityEvidence;
    return {
      ...raw,
      source: {
        ...raw.source,
        identityEvidence:
          evidence === 'verified-response' || evidence === 'request-only'
            ? 'request-only'
            : evidence
      }
    };
  });
}

async function queryTool(raw: unknown, context: ServerContext, beginPublicRead: () => AbortSignal) {
  const args = inputFields(
    raw,
    ['dataset', 'query', 'observations', 'from', 'limit', 'cursor'],
    ['dataset', 'query']
  );
  const selected = descriptor(args.dataset, context);
  const query = args.query;
  if (object(query) && query.operation === 'compare-basis') {
    if (selected.id !== dataIds[1] || args.from !== undefined || args.cursor !== undefined ||
        args.limit !== undefined || args.observations !== undefined)
      return fail('UNSUPPORTED_QUERY_OPTIONS');
    const request = inputFields(query, ['operation', 'left', 'right', 'knownBy'], ['operation', 'left', 'right', 'knownBy']);
    return compareLocalFundColumnBasis({ left: request.left, right: request.right, knownBy: request.knownBy });
  }
  if (selected.id === sofrId) {
    if (
      args.from !== undefined ||
      args.cursor !== undefined ||
      args.limit !== undefined ||
      args.observations !== undefined
    )
      return fail('UNSUPPORTED_QUERY_OPTIONS');
    const request = inputFields(query, ['metric', 'on', 'knownBy', 'asOf', 'history'], ['metric', 'on']);
    if (
      request.metric !== 'rates.sofr' ||
      typeof request.on !== 'string' ||
      (request.knownBy !== undefined && request.knownBy !== null)
    )
      return fail('INVALID_QUERY');
    if (request.asOf !== undefined) {
      if (typeof request.asOf !== 'string') return fail('INVALID_QUERY');
      const vintage = selectSofrAsOf(request.on, request.asOf, request.history);
      return {
        schemaVersion: 'fundlix-sofr-vintage@1',
        query: { metric: 'rates.sofr', on: request.on, asOf: vintage.asOf },
        status: vintage.status,
        observation: vintage.status === 'available' ? vintage : null,
        reason: vintage.status === 'missing' ? vintage.reason : null
      };
    }
    if (request.history !== undefined) return fail('INVALID_QUERY');
    if (!context.publicSofr) return fail('PUBLIC_SOFR_NOT_ENABLED');
    const result = await context.readSofrImpl(request.on, { signal: beginPublicRead() });
    const available = result.status === 'available';
    return {
      schemaVersion: 'fundlix-reference-rate-observation@1',
      query: { metric: 'rates.sofr', on: request.on, knownBy: null },
      status: result.status,
      observation: available
        ? {
            subject: 'SOFR',
            metric: 'rates.sofr',
            unit: 'percent',
            basis: 'effective-day',
            currency: null,
            observedOn: result.observedOn,
            disclosedOn: null,
            retrievedAt: result.retrievedAt,
            value: result.value,
            status: result.status,
            source: {
              provider: 'NY Fed',
              reference: result.source,
              identityEvidence: 'verified-response'
            }
          }
        : null
    };
  }
  if (selected.id === cpiId) {
    if (args.from !== undefined || args.cursor !== undefined || args.limit !== undefined || args.observations !== undefined)
      return fail('UNSUPPORTED_QUERY_OPTIONS');
    const request = inputFields(query, ['metric', 'month'], ['metric', 'month']);
    if (request.metric !== 'statistics.cpi-u' || typeof request.month !== 'string' || !fundDay(request.month + '-01'))
      return fail('INVALID_QUERY');
    const result = await context.readCpiUImpl(request.month, { signal: beginPublicRead() });
    return {
      schemaVersion: 'fundlix-reference-index-observation@1',
      query: { metric: 'statistics.cpi-u', month: request.month },
      status: result.status,
      observation: result.status === 'available' ? result : null
    };
  }
  const suppliedRows = selected.id === dataIds[0] ? sample.observations : args.observations;
  if (!Array.isArray(suppliedRows)) return fail('LOCAL_OBSERVATIONS_REQUIRED');
  const rows = selected.id === dataIds[0] ? suppliedRows : callerRows(suppliedRows);
  if (selected.id === dataIds[0] && args.observations !== undefined)
    return fail('SAMPLE_ROWS_ARE_READ_ONLY');
  if (args.from === undefined) {
    if (args.cursor !== undefined) return fail('UNEXPECTED_CURSOR');
    if (args.limit !== undefined) boundedLimit(args.limit, 100, 100);
    return selectFundObservation(query, rows);
  }
  if (typeof args.from !== 'string') return fail('INVALID_RANGE');
  const history = selectFundHistory(query, rows, args.from);
  const limit = boundedLimit(args.limit, 100, 50);
  // Bind continuation to the normalized query and its complete returned history.
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([selected.id, history]))
    .digest('hex');
  const prefix = 'history-' + fingerprint;
  const offset = pageOffset(args.cursor, prefix);
  if (offset > history.days.length) return fail('INVALID_CURSOR');
  const items = history.days.slice(offset, offset + limit);
  const nextOffset = offset + items.length;
  return {
    schemaVersion: history.schemaVersion,
    query: history.query,
    from: history.from,
    items,
    latestAvailable: history.latestAvailable,
    nextCursor: nextOffset < history.days.length ? `${prefix}:${nextOffset}` : null
  };
}

function toolResult(value: unknown) {
  return { content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value };
}

async function callTool(raw: unknown, context: ServerContext, beginPublicRead: () => AbortSignal) {
  // MCP request metadata belongs to the protocol envelope, not tool arguments.
  // We do not send progress updates, so accept this optional object without using it.
  const args = inputFields(raw, ['name', 'arguments', '_meta'], ['name']);
  if (Object.hasOwn(args, '_meta')) inputObject(args._meta);
  if (typeof args.name !== 'string') return fail('INVALID_TOOL');
  // Only omission means no arguments. Explicit JSON null violates the MCP
  // object contract and must not become a successful catalog read.
  const toolArgs = Object.hasOwn(args, 'arguments') ? inputObject(args.arguments) : {};
  switch (args.name) {
    case 'list_data': {
      const input = inputFields(toolArgs, ['limit', 'cursor']);
      const limit = boundedLimit(input.limit, 50, 20);
      const offset = pageOffset(input.cursor, 'catalog');
      if (offset > context.descriptors.length) return fail('INVALID_CURSOR');
      const items = context.descriptors.slice(offset, offset + limit);
      const nextOffset = offset + items.length;
      return toolResult({
        items,
        nextCursor: nextOffset < context.descriptors.length ? `catalog:${nextOffset}` : null
      });
    }
    case 'describe_data': {
      const input = inputFields(toolArgs, ['id'], ['id']);
      return toolResult(descriptor(input.id, context));
    }
    case 'query_data':
      return toolResult(await queryTool(toolArgs, context, beginPublicRead));
    default:
      return fail('UNKNOWN_TOOL');
  }
}

function errorResponse(id: unknown, code: number, message: string) {
  return { jsonrpc: '2.0', id: validRequestId(id) ? id : null, error: { code, message } };
}

export function startMcpServer(
  options: {
    publicSofr?: boolean;
    publicCpiU?: boolean;
    readCpiUImpl?: typeof readCpiU;
    readSofrImpl?: typeof readSofr;
    input?: NodeJS.ReadableStream;
    output?: NodeJS.WritableStream;
  } = {}
) {
  const publicSofr = options.publicSofr ?? false;
  const publicCpiU = options.publicCpiU ?? false;
  const context: ServerContext = {
    descriptors: [...fundDescriptor, publicSofr ? sofrDescriptor : offlineSofrDescriptor, ...(publicCpiU ? [cpiDescriptor] : [])],
    readCpiUImpl: options.readCpiUImpl ?? readCpiU,
    readSofrImpl: options.readSofrImpl ?? readSofr,
    publicSofr
  };
  const output = (options.output ?? process.stdout) as NodeJS.WritableStream & {
    writableEnded?: boolean;
    destroyed?: boolean;
  };
  const input = createInterface({ input: options.input ?? process.stdin, crlfDelay: Infinity });
  const pendingReads = new Map<string | number, AbortController>();
  let outputClosed = false;
  // Input EOF can be a normal half-close: the client may still expect replies.
  // Once the output cannot accept them, this session alone stops local work.
  const stopOutput = () => {
    if (outputClosed) return;
    outputClosed = true;
    for (const read of pendingReads.values()) read.abort();
    pendingReads.clear();
    input.close();
  };
  output.once('finish', stopOutput);
  output.once('close', stopOutput);
  output.on('error', stopOutput);
  const canReply = () => {
    if (outputClosed || output.writableEnded || output.destroyed) {
      stopOutput();
      return false;
    }
    return true;
  };
  const reply = (message: unknown) => {
    if (!canReply()) return;
    const frame = JSON.stringify(message) + '\n';
    try { output.write(frame); } catch { stopOutput(); }
  };
  let negotiatedProtocol: string | undefined;
  input.on('line', async (line) => {
    if (!canReply()) return;
    if (Buffer.byteLength(line) > 512 * 1024) {
      reply(errorResponse(null, -32600, 'Request too large'));
      return;
    }
    let rawRequest: unknown;
    try {
      rawRequest = JSON.parse(line) as unknown;
    } catch {
      reply(errorResponse(null, -32700, 'Parse error'));
      return;
    }
    if (!object(rawRequest)) {
      reply(errorResponse(null, -32600, 'Invalid request'));
      return;
    }
    const request = rawRequest as JsonRpcRequest;
    if (
      request.jsonrpc !== '2.0' ||
      typeof request.method !== 'string'
    ) {
      reply(errorResponse(request.id, -32600, 'Invalid request'));
      return;
    }
    if (request.id === undefined) {
      if (request.method === 'notifications/cancelled' && object(request.params)) {
        const { requestId, reason } = request.params;
        if (validRequestId(requestId) && (reason === undefined || typeof reason === 'string')) {
          pendingReads.get(requestId)?.abort();
        }
      }
      return;
    }
    const id = request.id;
    if (!validRequestId(id) || pendingReads.has(id)) {
      reply(errorResponse(null, -32600, 'Invalid request'));
      return;
    }
    let read: AbortController | undefined;
    const beginPublicRead = () => {
      read = new AbortController();
      pendingReads.set(id, read);
      return read.signal;
    };
    try {
      let result: unknown;
      switch (request.method) {
        case 'initialize': {
          const params = inputObject(request.params);
          const requested = params.protocolVersion;
          const supported = ['2025-03-26', '2024-11-05'];
          if (typeof requested !== 'string') throw new Error('INVALID_PROTOCOL_VERSION');
          negotiatedProtocol = supported.includes(requested) ? requested : '2025-03-26';
          result = {
            protocolVersion: negotiatedProtocol,
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: 'fundlix-data', version: packageVersion },
            instructions:
              'Read-only official Data server. The bundled sample is synthetic. Local observations are accepted only when explicitly supplied by the caller. ' +
              (publicSofr
                ? 'Live SOFR is enabled for this session. '
                : 'Live SOFR is disabled for this session; offline as-of replay is available. The host operator may restart with --public-sofr to allow a NY Fed read. ') +
              (publicCpiU
                ? 'Live CPI-U is enabled for this session. '
                : 'Live CPI-U is disabled for this session. The host operator may restart with --public-cpi-u to allow a BLS read. ') +
              'Discovery never sends a provider request.'
          };
          break;
        }
        case 'ping':
          result = {};
          break;
        case 'tools/list': {
          const tools = structuredClone(toolDefinitions);
          tools[2].description += publicSofr
            ? ' SOFR takes an effective date (on), not a fund identity.'
            : ' SOFR replays caller-supplied history with an effective date (on) and a required asOf cutoff; no network lookup.';
          if (publicCpiU) tools[2].description += ' CPI-U takes a calendar month (YYYY-MM), not a fund identity.';
          const queryToolSchema = tools[2].inputSchema as { properties: Record<string, unknown> };
          (queryToolSchema.properties.dataset as { enum: string[] }).enum = context.descriptors.map(
            (entry) => entry.id as string
          );
          const describeSchema = tools[1].inputSchema as { properties: Record<string, unknown> };
          (describeSchema.properties.id as { enum: string[] }).enum = context.descriptors.map(
            (entry) => entry.id as string
          );
          const query = queryToolSchema.properties.query as { oneOf: { required: string[] }[] };
          if (!publicSofr) query.oneOf[1].required.push('asOf');
          if (!publicCpiU) query.oneOf.pop();
          // Read-only and external-reach hints are protocol metadata, not a
          // permission grant. Each public opt-in reaches only its declared official provider.
          // Keep the pre-annotation protocol’s descriptor shape unchanged.
          result = {
            tools: negotiatedProtocol === '2025-03-26'
              ? tools.map((tool) => ({
                  ...tool,
                  annotations: {
                    readOnlyHint: true,
                    openWorldHint: tool.name === 'query_data' && (publicSofr || publicCpiU)
                  }
                }))
              : tools
          };
          break;
        }
        case 'tools/call':
          result = await callTool(request.params, context, beginPublicRead);
          break;
        default:
          reply(errorResponse(request.id, -32601, 'Method not found'));
          return;
      }
      if (!read?.signal.aborted) reply({ jsonrpc: '2.0', id, result });
    } catch (error) {
      if (read?.signal.aborted) return;
      if (request.method === 'tools/call') {
        const message = error instanceof Error ? error.message : 'DATA_READ_FAILED';
        const content = [{ type: 'text', text: message }];
        const diagnostic = error instanceof FundQueryDateError
          ? { field: error.field, reason: error.reason }
          : undefined;
        if (diagnostic) {
          content.push({ type: 'text', text: diagnostic.reason === 'before-observation-date'
            ? 'query.knownBy precedes query.on. Check the observation day against the requested cutoff.'
            : `${diagnostic.field} must be a real calendar date in YYYY-MM-DD format.` });
        }
        reply(
          {
            jsonrpc: '2.0',
            id: request.id,
            result: {
              content,
              isError: true,
              structuredContent: diagnostic ? { error: message, diagnostic } : { error: message }
            }
          }
        );
      } else {
        reply(errorResponse(request.id, -32602, 'Invalid params'));
      }
    } finally {
      if (read) pendingReads.delete(id);
    }
  });
}
