import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { PassThrough } from 'node:stream';
import { setImmediate as turn } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readBankOfCanadaUsdCad } from '../src/boc-fx.mts';
import { startMcpServer } from '../src/mcp-server.mts';

const id = 'reference-fx.usd-cad', metric = 'fx.usd-cad', on = '2025-10-01';
const request = (id,method,params) => ({jsonrpc:'2.0',id,method,params});

test('both CLI entries advertise only explicitly enabled FX alongside independent public datasets', () => {
  for (const [filename,prefix] of [['mcp-cli.mts',[]],['cli.mts',['--mcp-server']]]) {
    const file = fileURLToPath(new URL('../src/'+filename, import.meta.url));
    for (const opts of [[],['--public-boc-fx'],['--public-cpi-u','--public-sofr','--public-boc-fx']]) {
      const fx = opts.includes('--public-boc-fx');
      const requests = [request(1,'initialize',{protocolVersion:'2025-03-26'}),request(2,'tools/list',{}),
        request(3,'tools/call',{name:'describe_data',arguments:{id}})];
      const run=spawnSync(process.execPath,[file,...prefix,...opts],
        {input: requests.map(x=>JSON.stringify(x)).join('\n')+'\n',encoding:'utf8',timeout:5000});
      assert.equal(run.status,0,run.stderr);
      const replies = new Map(run.stdout.trim().split('\n').map(s=>{const r=JSON.parse(s);return [r.id,r.result];}));
      const tool = replies.get(2).tools.find(t=>t.name==='query_data');
      assert.equal(tool.inputSchema.properties.dataset.enum.includes(id), fx);
      assert.equal(tool.inputSchema.properties.query.oneOf.some(x=>x.properties.metric.const===metric),fx);
      assert.equal(tool.inputSchema.properties.dataset.enum.length, 2+opts.length);
      assert.equal(tool.annotations.openWorldHint,opts.length>0);
      if (fx) assert.deepEqual(replies.get(3).structuredContent.series[0].exampleQuery,{metric,on});
      else assert.equal(replies.get(3).structuredContent.error,'UNKNOWN_DATASET');
    }
  }
});

test('one official FX reader supplies source, direction, missing/failure and a cancellable exact date', async () => {
  const input = new PassThrough(), output = new PassThrough(), replies = new Map(), calls = [];
  output.on('data',c=>{const x=JSON.parse(String(c));replies.set(x.id,x.result);});
  const fixtureFetch = async (url,options) => {
    const day=new URL(url).searchParams.get('start_date');
    assert.equal(new URL(url).origin,'https://www.bankofcanada.ca');
    assert.equal(new URL(url).searchParams.get('end_date'),day);
    calls.push({day,signal:options.signal});
    if (day==='2025-10-02') return new Response(null,{status:429});
    if (day==='2025-10-03') return new Response(null,{status:503});
    if (day==='2025-10-06') return new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(Error('cancelled')),{once:true}));
    return Response.json({observations:day===on?[{d:on,FXUSDCAD:{v:'1.2345'}}]:[]});
  };
  startMcpServer({input,output,publicBocFx:true,
    readBocFxImpl:(day,signal)=>readBankOfCanadaUsdCad(day,fixtureFetch,signal)});
  const send=x=>input.write(JSON.stringify(x)+'\n');
  const call=(n,name,args)=>send(request(n,'tools/call',{name,arguments:args}));
  const read=(n,query,extra={})=>call(n,'query_data',{dataset:id,query,...extra});
  try {
    call(1,'list_data',{}); call(2,'describe_data',{id}); await turn();
    const series=replies.get(1).structuredContent.items.find(d=>d.id===id).series[0];
    assert.deepEqual(series.exampleQuery,replies.get(2).structuredContent.series[0].exampleQuery);
    assert.deepEqual(series.exampleQuery,{metric,on}); assert.equal(calls.length,0);
    read(3,series.exampleQuery); await turn();
    const data=replies.get(3).structuredContent;
    assert.equal(data.status,'available'); assert.equal(data.observation.value,'1.2345');
    assert.equal(data.observation.unit,'CAD per 1 USD'); assert.equal(data.observation.observedOn,on);
    assert.equal(data.observation.baseCurrency,'USD'); assert.equal(data.observation.quoteCurrency,'CAD');
    assert.equal(data.source.publisher,'Bank of Canada'); assert.equal(data.source.series,'FXUSDCAD');
    assert.equal(data.source.terms,'https://www.bankofcanada.ca/terms/'); assert.ok(data.retrievedAt);
    for (const [n,day,expected] of [[4,'2025-10-04','not-reported'],[5,'2025-10-02','rate-limited'],[6,'2025-10-03','unavailable']]) {
      read(n,{metric,on:day}); await turn();
      const result=replies.get(n).structuredContent;
      assert.equal(result.status,expected); assert.equal(result.observation,null);
      assert.equal(result.retrievedAt!==null,expected==='not-reported');
    }
    for(const [n,query,extra] of [[7,{metric,on:'2025-02-30'},{}],[8,{metric:'fx.cad-usd',on},{}],[9,{metric,on},{from:on}]]) {
      read(n,query,extra); await turn(); assert.equal(replies.get(n).isError,true);
    }
    assert.equal(calls.length,4,'invalid or out-of-scope queries do not fetch');
    read(10,{metric,on:'2025-10-06'}); await turn();
    send({jsonrpc:'2.0',method:'notifications/cancelled',params:{requestId:10}}); await turn();
    assert.equal(calls.at(-1).signal.aborted,true);
    assert.equal(replies.has(10),false);
  } finally { input.end(); output.end(); }
});
