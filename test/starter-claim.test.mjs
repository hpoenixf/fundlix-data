import test from 'node:test';
import assert from 'node:assert/strict';
import {intake} from '../scripts/community/claim.mjs';

function fixture(command='claim', login='newcomer', id=12) {
  const repo='example/project', user={type:'User',login};
  const comment={id,body:command,user};
  const issue={number:3,state:'open',locked:false,labels:[{name:'good first issue'}],assignees:[]};
  const event={action:'created',repository:{full_name:repo},issue:{number:3},comment,sender:{...user}};
  const f={event,issue,history:[structuredClone(comment)],other:[],timeline:[],writes:[],calls:[],repo};
  f.api=async(path,body)=>{
    f.calls.push(path);
    if(body){assert.equal(path,'/repos/example/project/issues/3/assignees');assert.deepEqual(body,{assignees:[login]});
      f.writes.push(body);if(!f.noConfirm) f.issue.assignees=[{login}];return {};}
    if(path.includes('/issues/comments/')) return f.history.find(c=>path.endsWith('/'+c.id)) ?? null;
    if(path.includes('assignee=')){assert.match(path,/labels=good%20first%20issue/);return f.other;}
    if(path.includes('/timeline?')) return f.timeline;
    assert.equal(path,'/repos/example/project/issues/3');
    return f.issue;
  };
  return f;
}
for(const command of ['claim','/claim','/assign']) test(command+' assigns once and redelivery does not write',async()=>{
  const f=fixture(command);assert.equal(await intake(f.event,f),'assigned');
  assert.equal(await intake(f.event,f),'already-assigned');assert.equal(f.writes.length,1);
});
test('only exact single human commands on new issue comments can run',async()=>{
  for(const change of [f=>f.event.comment.body='claim someone',f=>f.event.comment.body='claim\nfoo',
    f=>f.event.action='edited',f=>f.event.sender.login='other',f=>f.event.comment.user.type='Bot',
    f=>f.event.issue.pull_request={},f=>f.event.repository.full_name='outside/other']){
    const f=fixture();change(f);assert.equal(await intake(f.event,f),'ignored');assert.deepEqual(f.calls,[]);
  }
});
test('only an open unassigned good first issue qualifies',async()=>{
  for(const change of [f=>f.issue.locked=true,f=>f.issue.state='closed',f=>f.issue.labels=[],
    f=>f.issue.labels.push({name:'security'}),f=>f.issue.assignees=[{login:'someone'}]]){
    const f=fixture();change(f);await intake(f.event,f);assert.equal(f.writes.length,0);
  }
});
test('another starter, linked PR, partial data or withdrawn request blocks writes',async()=>{
  for(const [change,reason] of [[f=>f.other=[{number:9}],'another-starter'],
    [f=>f.history[0].body='withdrawn','stale-comment'],[f=>f.history=[],'stale-comment'],[f=>f.other=null,'incomplete'],
    [f=>f.timeline=[{event:'cross-referenced',source:{issue:{state:'open',pull_request:{}}}}],'linked-work']]){
    const f=fixture();change(f);assert.equal(await intake(f.event,f),reason);assert.equal(f.writes.length,0);
  }
});
test('the second read observes assignment made meanwhile; missing readback is not success',async()=>{
  const f=fixture(), read=f.api;let reads=0;
  f.api=async(p,b)=>{if(p.endsWith('/issues/3') && ++reads===2)f.issue.assignees=[{login:'someone'}];return read(p,b);};
  assert.equal(await intake(f.event,f),'assignment-conflict');assert.equal(f.writes.length,0);
  const g=fixture();g.noConfirm=true;await assert.rejects(intake(g.event,g),/not confirmed/);assert.equal(g.writes.length,1);
});

function pair() {
  const first=fixture('claim','first',10), next=fixture('claim','second',12);
  next.issue=first.issue;
  first.history=next.history=[...first.history,...next.history];
  return [first,next];
}
test('a rejected claim never reserves the issue against an eligible contributor',async()=>{
  const [first,next]=pair();first.other=[{number:9}];
  assert.equal(await intake(first.event,first),'another-starter');
  assert.equal(first.writes.length,0);assert.equal(await intake(next.event,next),'assigned');
  assert.deepEqual(next.issue.assignees,[{login:'second'}]);
});
test('a released assignment can be claimed despite the original unchanged claim comment',async()=>{
  const [first,next]=pair();assert.equal(await intake(first.event,first),'assigned');
  first.issue.assignees=[]; // Released by a maintainer.
  assert.equal(await intake(next.event,next),'assigned');assert.deepEqual(next.issue.assignees,[{login:'second'}]);
});
test('the first successful serialized claim protects the assignee, not the oldest comment',async()=>{
  const [first,next]=pair();
  // Delivery order is not guaranteed: a later comment can be processed first.
  assert.equal(await intake(next.event,next),'assigned');
  assert.equal(await intake(first.event,first),'assignment-conflict');
  assert.equal(first.writes.length,0);assert.deepEqual(first.issue.assignees,[{login:'second'}]);
});
