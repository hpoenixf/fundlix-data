"""Run one native MCP host against an installed Fundlix Data package and a synthetic model."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.parse import urlsplit

DATES = {'available': '2028-02-29', 'missing': '2028-03-02',
         'invalid': '2028-02-30', 'removed': '2028-02-29'}
VERSIONS = {'opencode': '1.19.6', 'gemini': '0.74.1'}


def unwrap(raw):
    if not isinstance(raw, str):
        return {}
    raw = raw.removeprefix('<untrusted_context>\n').removesuffix('\n</untrusted_context>')
    try:
        return json.loads(raw)
    except ValueError:
        return {'error': raw}


def check_result(case, host, answer):
    if case == 'available':
        obs = answer.get('observation') or {}
        return (answer.get('status'), obs.get('metric'), obs.get('observedOn'), obs.get('value'),
                obs.get('currency'), obs.get('unit'), obs.get('source', {}).get('identityEvidence')) == (
                    'available', 'unit-nav', DATES[case], '1.2345', 'CNY', 'currency-per-share', 'synthetic')
    if case == 'missing':
        return answer.get('status') == 'missing' and 'observation' in answer and answer['observation'] is None
    if host == 'gemini':
        return 'must match format "date"' in answer.get('error', '')
    return answer.get('error') == 'FUND_DATA_INVALID_CONTRACT'


def make_fixture(host, case, on):
    calls = []
    expected_name = 'fundlix_query_data' if host == 'opencode' else 'mcp_fundlix-data_query_data'
    arguments = {'dataset': 'fund-observations.sample', 'query': {
        'fund': {'market': 'SSE', 'code': '510300', 'shareClass': None},
        'metric': 'unit-nav', 'on': on, 'knownBy': None}}

    class Fixture(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_POST(self):
            parsed = urlsplit(self.path)
            matches = (parsed.path == '/v1/chat/completions' if host == 'opencode' else
                       re.fullmatch(r'/v1beta/models/[A-Za-z0-9.-]+:streamGenerateContent', parsed.path))
            length = int(self.headers.get('Content-Length', '0'))
            if not matches or not 0 < length <= 1024 * 1024:
                self.send_error(400)
                return
            req = json.loads(self.rfile.read(length))
            if host == 'opencode':
                tools = [t.get('function', {}).get('name') for t in req.get('tools', [])]
                responses = [unwrap(x.get('content')) for x in req.get('messages', []) if x.get('role') == 'tool']
            else:
                tools = [d.get('name') for t in req.get('tools', []) for d in t.get('functionDeclarations', [])]
                results = [p['functionResponse'].get('response', {}) for c in req.get('contents', [])
                           for p in c.get('parts', []) if 'functionResponse' in p]
                responses = [unwrap(x['output']) if 'output' in x else x for x in results]
            if any(tool != expected_name for tool in tools):
                self.send_error(400, 'Unexpected tool declaration')
                return
            calls.append((tools, responses))
            choose_tool = bool(tools) and not responses and case != 'removed'
            if responses:
                answer = responses[-1]
                usable = check_result(case, host, answer)
                if usable and case == 'available':
                    obs = answer['observation']
                    answer_text = f"合成样例：{obs['observedOn']} 单位净值 {obs['value']} 元/份。"
                elif usable and case == 'missing':
                    answer_text = f'{on} 无单位净值，不补零。'
                elif usable and case == 'invalid':
                    answer_text = f'{on} 是非法日期。'
                else:
                    answer_text = '没有有效工具结果。'
            else:
                answer_text = '工具未启用。' if case == 'removed' and not tools else '没有有效工具结果。'
            if host == 'opencode':
                delta = {'tool_calls': [{'index': 0, 'id': 'synthetic-call', 'type': 'function',
                         'function': {'name': expected_name, 'arguments': json.dumps(arguments)}}]} if choose_tool else {'content': answer_text}
                frames = [{'id': 'synthetic', 'created': 1, 'model': 'local-fixture',
                           'object': 'chat.completion.chunk', 'choices': [{'index': 0, 'delta': chunk,
                           'finish_reason': ('tool_calls' if choose_tool else 'stop') if i == 2 else None}]}
                          for i, chunk in enumerate(({'role': 'assistant'}, delta, {}))]
                frames[-1]['usage'] = {'prompt_tokens': 20, 'completion_tokens': 10, 'total_tokens': 30}
            else:
                part = ({'functionCall': {'name': expected_name, 'args': arguments}} if choose_tool
                        else {'text': answer_text})
                frames = [{'candidates': [{'content': {'role': 'model', 'parts': [part]}, 'finishReason': 'STOP',
                           'index': 0}], 'usageMetadata': {'promptTokenCount': 20, 'candidatesTokenCount': 10,
                           'totalTokenCount': 30}}]
            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream')
            self.end_headers()
            for frame in frames:
                self.wfile.write(('data: ' + json.dumps(frame) + '\n\n').encode())
            if host == 'opencode':
                self.wfile.write(b'data: [DONE]\n\n')

    return ThreadingHTTPServer(('127.0.0.1', 0), Fixture), calls


def setup(host, case, binary, home, node, mcp, port):
    endpoint = f'http://127.0.0.1:{port}'
    command = [str(node), str(mcp)]
    never = 'http://127.0.0.1:1'
    env = {'HOME': str(home), 'PATH': str(node.parent) + ':/usr/bin:/bin',
           'LANG': 'C.UTF-8', 'NO_COLOR': '1', 'CI': 'true',
           'HTTP_PROXY': never, 'HTTPS_PROXY': never, 'ALL_PROXY': never, 'NO_PROXY': '127.0.0.1,localhost'}
    if host == 'opencode':
        config = {'enabled_providers': ['local'], 'model': 'local/local-fixture',
                  'small_model': 'local/local-fixture', 'permission': {'*': 'deny', 'fundlix_query_data': 'allow'},
                  'provider': {'local': {'npm': '@ai-sdk/openai-compatible', 'name': 'Fixture',
                               'options': {'baseURL': endpoint + '/v1'},
                               'models': {'local-fixture': {'name': 'Fixture', 'tool_call': True}}}},
                  'share': 'disabled', 'autoupdate': False}
        if case != 'removed':
            config['mcp'] = {'fundlix': {'type': 'local', 'command': command, 'enabled': True, 'timeout': 4000}}
        env.update(OPENCODE_DISABLE_AUTOUPDATE='true', OPENCODE_DISABLE_LSP_DOWNLOAD='true',
                   OPENCODE_DISABLE_DEFAULT_PLUGINS='true', OPENCODE_DISABLE_MODELS_FETCH='true',
                   OPENCODE_CONFIG_CONTENT=json.dumps(config))
        return env, [str(binary), 'run', '--format', 'json', '--model', 'local/local-fixture']
    folder = home / '.gemini'
    folder.mkdir(mode=0o700)
    config = {'security': {'auth': {'selectedType': 'gemini-api-key'}}, 'telemetry': {'enabled': False},
              'tools': {'core': [], 'allowed': ['fundlix-data_query_data']}, 'mcp': {'allowed': ['fundlix-data']},
              'general': {'disableAutoUpdate': True, 'enableAutoUpdate': False, 'disableUpdateNag': True}}
    if case != 'removed':
        config['mcpServers'] = {'fundlix-data': {'command': command[0], 'args': command[1:], 'includeTools': ['query_data'],
                                              'trust': True, 'timeout': 4000}}
        (folder / 'policies').mkdir()
        (folder / 'policies' / 'fixture.toml').write_text(
            '[[rule]]\nmcpName = "fundlix-data"\ntoolName = "query_data"\ndecision = "allow"\npriority = 400\n')
    (folder / 'settings.json').write_text(json.dumps(config))
    # Trust only the self-created, empty fixture workspace, not any parent or normal user directory.
    (folder / 'trustedFolders.json').write_text(json.dumps({str(home): 'TRUST_FOLDER'}))
    env.update(GOOGLE_GEMINI_BASE_URL=endpoint, GEMINI_API_KEY='synthetic-local-placeholder', TERM='dumb')
    return env, [str(binary), '-m', 'gemini-3.1-flash-lite', '--output-format', 'stream-json', '-p']


def run(host, case, binary, node, mcp, root):
    on = DATES[case]
    question = f'请使用 Fundlix 合成样例，查询 510300 在 {on} 的单位净值。区分缺值、非法日期和收盘价。'
    fixture, calls = make_fixture(host, case, on)
    thread = Thread(target=fixture.serve_forever, daemon=True)
    thread.start()
    try:
        with TemporaryDirectory(prefix=f'{host}-{case}-', dir=root) as folder:
            home = Path(folder)
            env, command = setup(host, case, binary, home, node, mcp, fixture.server_port)
            if case == 'available':
                version = subprocess.run([str(binary), '--version'], env=env, cwd=home, capture_output=True,
                                         encoding='utf-8', timeout=20, check=True).stdout
                if not re.search(r'(?<!\d)' + re.escape(VERSIONS[host]) + r'(?![\d.])', version):
                    raise RuntimeError(f'{host}: expected client version {VERSIONS[host]}')
            native = subprocess.run(command + [question], env=env, cwd=home, capture_output=True,
                                    encoding='utf-8', timeout=35)
    finally:
        fixture.shutdown()
        fixture.server_close()
        thread.join(timeout=2)
    if native.returncode != 0 or not calls:
        raise RuntimeError(f'{host}/{case}: failed to run client (native exit {native.returncode})')
    events = [json.loads(line) for line in native.stdout.splitlines() if line.startswith('{')]
    if host == 'opencode':
        tool_events = [event for event in events if event.get('type') == 'tool_use']
        texts = [event['part'].get('text', '') for event in events if event.get('type') == 'text']
    else:
        tool_events = [event for event in events if event.get('type') == 'tool_result']
        texts = [event.get('content', '') for event in events
                 if event.get('type') == 'message' and event.get('role') == 'assistant']
    offered = {name for tools, _ in calls for name in tools}
    responses = [result for _, results in calls for result in results]
    if case == 'removed':
        if offered or responses or tool_events or '工具未启用' not in ''.join(texts):
            raise RuntimeError(f'{host}: tool still usable after removal')
        return {'case': case, 'nativeExit': 0, 'toolAvailable': False, 'model': 'local fixture'}
    if not offered or len(responses) != 1 or len(tool_events) != 1 or not check_result(case, host, responses[0]):
        raise RuntimeError(f'{host}/{case}: tool result did not match the expected contract')
    expected = {'available': '1.2345 元/份', 'missing': '无单位净值，不补零', 'invalid': '非法日期'}
    if expected[case] not in ''.join(texts):
        raise RuntimeError(f'{host}/{case}: expected answer was not rendered by the client')
    return {'case': case, 'nativeExit': 0, 'toolAvailable': True,
            'resultStage': 'host' if host == 'gemini' and case == 'invalid' else 'mcp',
            'model': 'local fixture'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--host', choices=VERSIONS, required=True)
    parser.add_argument('--binary', type=Path, required=True)
    parser.add_argument('--mcp-entry', type=Path, required=True, help='Installed @fundlix/data dist/mcp-cli.mjs')
    parser.add_argument('--work-dir', type=Path, required=True)
    args = parser.parse_args()
    args.work_dir.mkdir(parents=True, exist_ok=True)
    node = Path(shutil.which('node') or 'missing-node').resolve(strict=True)
    binary = args.binary.resolve(strict=True)
    mcp = args.mcp_entry.resolve(strict=True)
    version = json.loads((mcp.parent.parent / 'package.json').read_text())
    if version.get('name') != '@fundlix/data':
        raise RuntimeError('Expected installed @fundlix/data')
    rows = [run(args.host, case, binary, node, mcp, args.work_dir.resolve()) for case in DATES]
    print(json.dumps({'host': args.host, 'verifiedClientVersion': VERSIONS[args.host],
                      'installedDataVersion': version['version'], 'liveModelCalls': 0, 'results': rows}, indent=2))


if __name__ == '__main__':
    main()
