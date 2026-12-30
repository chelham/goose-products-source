import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import {readOps,commitOps,writeStore,listCopies,backupAll,preview,restore} from '../server/safeJson.mjs';

function setup(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'goose-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return path.join(dir,'ops-v4.json');
}
function draft(file,rev) {
  const {ops,revision}=readOps(file);
  return {...ops,baseRevision:revision,tasks:[{id:1,rev}]};
}
test('旧版记录兼容，扩展字段不丢失，等长修改更新版本',t=>{
  const f=setup(t);
  fs.writeFileSync(f,JSON.stringify({tasks:[],lp:{},shipTd:{},done:{},other:1}));
  const a=commitOps(f,draft(f,'A'));
  const b=commitOps(f,draft(f,'B'));
  assert.equal(b.ok,true);
  assert.notEqual(a.revision,b.revision);
  assert.equal(readOps(f).ops.other,1);
});
test('重复提交幂等，过时的页面不能覆盖已保存内容',t=>{
  const f=setup(t), a=draft(f,'A'), b=draft(f,'B');
  const result=commitOps(f,a);
  assert.equal(result.status,200);
  assert.deepEqual(commitOps(f,a),result);
  assert.equal(commitOps(f,b).status,409);
  assert.equal(readOps(f).ops.tasks[0].rev,'A');
});
test('拒绝畸形和不完整记录',t=>{
  const f=setup(t);
  assert.equal(commitOps(f,{}).status,400);
  assert.equal(commitOps(f,{...draft(f,'A'),tasks:[null]}).status,400);
  assert.equal(fs.existsSync(f),false);
});
test('备份失败原文件不变',t=>{
  const f=setup(t);
  const a=draft(f,'A');
  fs.writeFileSync(f,JSON.stringify(a));
  fs.writeFileSync(path.join(path.dirname(f),'backups-v1'),'blocked');
  assert.throws(()=>commitOps(f,draft(f,'B')));
  assert.equal(fs.readFileSync(f,'utf8'),JSON.stringify(a));
});
test('同日不重复，保存前保留20份，手动备份独立',t=>{
  const f=setup(t);
  for(let n=0;n<24;n++) commitOps(f,draft(f,n));
  const dir=path.dirname(f);
  fs.writeFileSync(path.join(dir,'.env'),'test');
  assert.equal(backupAll(dir,true).count,1);
  backupAll(dir);
  const count=type=>listCopies(f).filter(x=>x.type===type).length;
  assert.equal(count('change'),20);
  for (const k of ['day','month','week','manual']) assert.equal(count(k),1);
  backupAll(dir,false,Date.now()+40*86400000);
  for (const k of ['day','month','week']) assert.equal(count(k),2);
});
test('恢复前校验版本，先备份当前状态',t=>{
  const f=setup(t);
  commitOps(f,draft(f,'A'));
  const id=listCopies(f)[0].id;
  const stale=preview(f,id);
  commitOps(f,draft(f,'B'));
  assert.throws(()=>restore(f,id,stale.stamp));
  restore(f,id,preview(f,id).stamp);
  assert.equal(readOps(f).ops.tasks[0].rev,'A');
  const back=listCopies(f).find(x=>x.type==='restore');
  restore(f,back.id,preview(f,back.id).stamp);
  assert.equal(readOps(f).ops.tasks[0].rev,'B');
});
test('文件损坏和缺失均不会自动写空；恢复保留损坏原件',t=>{
  const f=setup(t);
  commitOps(f,draft(f,'A'));
  const id=listCopies(f)[0].id;
  fs.unlinkSync(f);
  assert.throws(()=>readOps(f));
  fs.writeFileSync(f,'{');
  assert.throws(()=>readOps(f));
  restore(f,id,preview(f,id).stamp);
  const folder=path.join(path.dirname(f),'backups-v1',path.basename(f));
  const broken=fs.readdirSync(folder).find(n=>n.endsWith('.bin'));
  assert.equal(fs.readFileSync(path.join(folder,broken),'utf8'),'{');
  assert.equal(readOps(f).ops.tasks[0].rev,'A');
});
test('损坏的备份不能用于恢复，禁止任意路径',t=>{
  const f=setup(t);
  commitOps(f,draft(f,'A'));
  const id=listCopies(f)[0].id;
  fs.writeFileSync(path.join(path.dirname(f),'backups-v1',path.basename(f),id),'bad');
  assert.throws(()=>preview(f,id));
  assert.throws(()=>preview(f,'../ops-v4.json'));
  assert.equal(readOps(f).ops.tasks[0].rev,'A');
});
test('配置、目标与物流等独立备份，排除凭据文件和缓存',t=>{
  const dir=path.dirname(setup(t));
  for(const [name,v] of Object.entries({'cct-goals.json':{years:{}},'user-config.json':{},
    'freight-tracks.json':{tracks:{}},'ops-store.json':{},'fbm-anomalies.json':{records:{}}}))
    writeStore(path.join(dir,name),v);
  for(const n of ['cache.json','freight-config.json']) fs.writeFileSync(path.join(dir,n),'{}');
  assert.deepEqual(backupAll(dir,true),{count:5,errors:[]});
});
function client(fetch) {
  const state={}, notices=[],storage={},panel={style:{},setAttribute(){},appendChild(){}};
  const sandbox={fetch,localStorage:Object.assign(storage,{setItem(k,v){this[k]=v},removeItem(k){delete this[k]}}),
    AbortController,window:{addEventListener(){}},navigator:{onLine:false},
    document:{createElement:()=>panel,body:{appendChild(){}}},setTimeout,clearTimeout};
  vm.runInNewContext(fs.readFileSync(new URL('../public/ops-save.js',import.meta.url),'utf8'),sandbox);
  const api=sandbox.createOpsSaver(state,s=>notices.push(s));
  api.hydrate({opsV4:{},opsRevision:'v1'},false,0);
  return {api,state,notices,panel,storage};
}
const tick=()=>new Promise(r=>setTimeout(r,20));
for(const status of [500,409]) test('HTTP '+status+' 绝不误报成功，草稿不被刷新覆盖',async()=>{
  const {api,state,notices,storage}=client(async()=>({status,ok:false}));
  state.ops.tasks=[{id:1}];
  api.save('成功');
  await tick();
  api.hydrate({opsV4:{tasks:[]}},false,1);
  assert.equal(state.ops.tasks.length,1);
  assert.equal(notices.length,0);
  assert.ok(Object.keys(storage).some(k=>k.startsWith('goose_ops_pending')));
});
test('连续编辑串行提交，后一次使用服务器确认的版本',async()=>{
  const calls=[];
  let release;
  const {api,state,notices}=client(async(_,init)=>{
    calls.push(JSON.parse(init.body));
    if(calls.length===1) await new Promise(resolve=>{release=resolve});
    return {ok:true,json:async()=>({ok:true,revision:'v'+(calls.length+1)})};
  });
  api.save('首次');
  await tick();
  state.ops.tasks=[{id:1}];
  api.save('第二次');
  assert.deepEqual(notices,[]);
  release();
  await tick();
  assert.deepEqual(calls.map(c=>c.baseRevision),['v1','v2']);
  assert.deepEqual(notices,['第二次']);
});
