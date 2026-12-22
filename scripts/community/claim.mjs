// Adapted from Fundlix Eval's starter intake. Only trusted GitHub metadata is used.
import { readFile, appendFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const commands = new Set(['claim', '/claim', '/assign']);
const excluded = new Set(['security', 'blocked', 'do not claim', 'duplicate', 'invalid', 'wontfix']);
const same = (a,b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();

export async function intake(event, {repo, api}) {
  const {issue, comment, sender} = event;
  if (event.action !== 'created' || !issue || issue.pull_request ||
      event.repository?.full_name !== repo || !/^[\w.-]+\/[\w.-]+$/.test(repo) ||
      !Number.isSafeInteger(issue.number) || issue.number <= 0 ||
      !Number.isSafeInteger(comment?.id) || comment.id <= 0 ||
      !commands.has(comment.body) || comment.user?.type !== 'User' || sender?.type !== 'User' ||
      !same(sender.login, comment.user.login) || !/^[a-z0-9][a-z0-9-]{0,38}$/i.test(sender.login)) return 'ignored';

  const who = sender.login, root = '/repos/' + repo, p = root + '/issues/' + issue.number;
  const labelNames = i => i?.labels?.map(x => x.name?.toLowerCase());
  function eligible(i) {
    const labels = labelNames(i);
    return i?.number === issue.number && i.state === 'open' && i.locked === false && !i.pull_request &&
      Array.isArray(labels) && labels.includes('good first issue') &&
      !labels.some(l => !l || excluded.has(l)) && Array.isArray(i.assignees);
  }
  function assigned(i) { return i.assignees.length === 1 && same(i.assignees[0].login, who); }
  async function check() {
    const current = await api(p);
    if (!eligible(current)) return 'not-open-starter';
    if (current.assignees.length) return assigned(current) ? 'already-assigned' : 'assignment-conflict';
    const [original, assignedIssues, timeline] = await Promise.all([
      api(root + '/issues/comments/' + comment.id),
      api(root + '/issues?state=open&assignee=' + encodeURIComponent(who) + '&labels=good%20first%20issue&per_page=100'),
      api(p + '/timeline?per_page=100')
    ]);
    if (![assignedIssues, timeline].every(Array.isArray)) return 'incomplete';
    if (original?.id !== comment.id || original.user?.type !== 'User' || !same(original.user.login, who) || original.body !== comment.body) return 'stale-comment';
    // A declined or released claim comment is not a reservation. The current
    // assignee and the serialized queue arbitrate conflicting eligible requests.
    if (assignedIssues.some(i => !i.pull_request && i.number !== issue.number)) return 'another-starter';
    if (timeline.some(x => x.event === 'connected' ||
        (x.event === 'cross-referenced' && x.source?.issue?.pull_request && x.source.issue.state !== 'closed'))) return 'linked-work';
    return 'eligible';
  }
  let state = await check();
  if (state !== 'eligible') return state;
  // Default-branch workflow serializes claim jobs per repository. Re-read state
  // just before adding, never replace or remove anyone, including manual assignments.
  state = await check();
  if (state !== 'eligible') return state;
  await api(p + '/assignees', {assignees:[who]});
  const after = await api(p);
  if (!eligible(after) || !assigned(after)) throw new Error('Assignment was not confirmed; inspect the issue');
  return 'assigned';
}

async function main() {
  const {GITHUB_EVENT_PATH, GITHUB_REPOSITORY:repo, GITHUB_TOKEN:token, GITHUB_STEP_SUMMARY} = process.env;
  const api = async (path, body) => {
    const res = await fetch('https://api.github.com'+path, {method:body ? 'POST' : 'GET', redirect:'error',
      headers:{Authorization:'Bearer '+token, Accept:'application/vnd.github+json','Content-Type':'application/json','X-GitHub-Api-Version':'2022-11-28'},
      body:body ? JSON.stringify(body) : undefined, signal:AbortSignal.timeout(15000)});
    if (!body && res.status === 404 && /\/issues\/comments\/\d+$/.test(path)) return null;
    if (!res.ok) throw new Error('GitHub claim API HTTP '+res.status);
    if (/rel="next"/.test(res.headers.get('link') ?? '')) return null; // never infer eligibility from a partial list
    return res.json();
  };
  const result = await intake(JSON.parse(await readFile(GITHUB_EVENT_PATH,'utf8')), {repo,api});
  await appendFile(GITHUB_STEP_SUMMARY, 'Starter claim: '+result+'\n');
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main();
