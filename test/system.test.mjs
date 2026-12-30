import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import vm from 'node:vm';
import path from 'node:path';
import {backupInventory,writeStore,listCopies,stores} from '../server/safeJson.mjs';
import {createSystemPanel} from '../server/systemPanel.mjs';

function fixture(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'goose-panel-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'ops-v4.json');
  const data={tasks:[{id:1,title:'private-value'}],done:{},shipTd:{},lp:{}};
  const panel=createSystemPanel(dir,'test-version');
  const ops=()=>backupInventory(dir).find(row=>row.label===stores['ops-v4.json']);
  return {dir,file,data,panel,ops};
}
const request={headers:{'x-goose-action':'backup','sec-fetch-site':'same-origin'}};

test('最新副本与当前文件区分，手动备份不改业务数据',t=>{
  const {file,data,panel,ops}=fixture(t);
  assert.equal(ops().copy,'none');
  writeStore(file,data);
  assert.equal(ops().copy,'current');
  writeStore(file,{...data,tasks:[]});
  assert.equal(ops().copy,'previous');
  const before=fs.readFileSync(file);
  assert.deepEqual(panel.backup(request).body,{count:1,failed:0});
  assert.equal(ops().copy,'current');
  assert.deepEqual(fs.readFileSync(file),before);
  assert.equal(panel.backup(request).status,429);
});
test('缺失原文件和损坏副本分别报告，不自动恢复',t=>{
  const {dir,file,data,ops}=fixture(t);
  writeStore(file,data);
  fs.rmSync(file);
  assert.equal(ops().source,'missing');
  assert.equal(ops().copy,'previous');
  fs.writeFileSync(path.join(dir,'backups-v1','ops-v4.json',listCopies(file)[0].id),'invalid');
  assert.equal(ops().copy,'invalid');
  assert.ok(!fs.existsSync(file));
});
test('面板只返回状态摘要，不输出记录、路径、地址及错误原文',t=>{
  const {dir,file,data,panel}=fixture(t);
  writeStore(file,data);
  fs.mkdirSync(path.join(dir,'updater'));
  fs.writeFileSync(path.join(dir,'updater','pending.json'),'{}');
  const info=panel.status({lastSyncError:'private-value',warnings:['private-value']},{tunnelUrl:'private-value'});
  assert.ok(info.pendingUpdate && info.mobile.verified && info.sync.lastSyncError);
  assert.equal(info.sync.warningCount,1);
  assert.ok(!JSON.stringify(info).includes('private-value'));
  assert.ok(!JSON.stringify(info).includes(dir));
});
test('备份要求明确操作标记，跨站请求不产生副本，部分损坏时显示失败数',t=>{
  const {dir,file,panel,ops}=fixture(t);
  fs.writeFileSync(file,'not JSON');
  fs.writeFileSync(path.join(dir,'user-config.json'),'{}');
  assert.equal(panel.backup({headers:{}}).status,403);
  assert.equal(panel.backup({headers:{...request.headers,'sec-fetch-site':'cross-site'}}).status,403);
  assert.equal(listCopies(path.join(dir,'user-config.json')).length,0);
  assert.deepEqual(panel.backup(request).body,{count:1,failed:1});
  assert.equal(ops().source,'invalid');
});

test('面板交互覆盖同步、确认备份、断网重试和手机入口',async t=>{
  const {file,data,panel}=fixture(t);
  writeStore(file,data);
  const html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
  const elements={};
  let mobile=false, offline=false, consent=false;
  const element=()=>({append(){},replaceChildren(){},showModal(){this.open=true;},close(){this.open=false;}});
  const ctx={AbortController,setTimeout,clearTimeout,window:{},closeMobNav(){},openMobileModal(){mobile=true;},
    confirm:()=>consent,document:{createElement:element,getElementById(id){
      assert.ok(html.includes('id="'+id+'"'),id);
      return elements[id]??=element();
    }},
    fetch:async(url,options)=>{
      if(offline) return {ok:false,status:503};
      if(options.method==='POST') return {ok:true,json:()=>panel.backup(request).body};
      return {ok:true,json:()=>panel.status({configured:false},{})};
    }};
  vm.runInNewContext(fs.readFileSync(new URL('../public/system-panel.js',import.meta.url),'utf8'),ctx);
  const tick=()=>new Promise(r=>setImmediate(r));
  elements.systemOpen.onclick();
  await tick();
  assert.equal(elements.systemVersion.textContent,'GooseOps test-version');
  assert.equal(elements.systemSyncNow.disabled,true);
  ctx.window.updateSystemSync({configured:true,syncing:true,progressPct:67});
  assert.equal(elements.systemProgress.value,67);
  const count=listCopies(file).length;
  elements.systemBackup.onclick();
  assert.equal(listCopies(file).length,count);
  consent=true;
  elements.systemBackup.onclick();
  await tick();
  assert.match(elements.systemFeedback.textContent,/已备份 1 个文件/);
  offline=true;
  await elements.systemReload.onclick();
  assert.equal(elements.systemContent.hidden,true);
  offline=false;
  await elements.systemReload.onclick();
  assert.equal(elements.systemContent.hidden,false);
  elements.systemMobile.onclick();
  assert.ok(mobile && !elements.systemPanel.open);
});
