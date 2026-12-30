import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {prepare,copyChanges,validate,install} from '../server/updater.mjs';
import {verifyTunnel} from '../scripts/verify-tunnel.mjs';
import {updateEnv} from '../server/env.mjs';

function fixture(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'鹅服 (2) '));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const src=path.join(root,'candidate'),backup=path.join(root,'previous');
  fs.mkdirSync(src);
  fs.writeFileSync(path.join(root,'one.bat'),'old');
  fs.writeFileSync(path.join(src,'one.bat'),'new');
  fs.writeFileSync(path.join(src,'two.vbs'),'added');
  return {root,src,backup};
}

test('安装后自检失败，恢复原脚本并移除新增文件',async t=>{
  const {root,src,backup}=fixture(t);
  const changes=prepare(root,src,['one.bat','two.vbs'],backup);
  const events=[];
  await assert.rejects(install({version:'bad'},{
    stop:()=>events.push('stop'),begin:()=>events.push('backup'),
    apply:()=>copyChanges(root,src,changes),
    check:v=>{events.push(v||'old'); if(v) throw Error('bad');},
    undo:()=>copyChanges(root,backup,changes,true),finish:()=>events.push('finish')
  }),/已恢复原版本/);
  assert.equal(fs.readFileSync(path.join(root,'one.bat'),'utf8'),'old');
  assert.ok(!fs.existsSync(path.join(root,'two.vbs')));
  assert.deepEqual(events,['stop','backup','bad','stop','old','finish']);
});
test('安装中途失败，可从磁盘清单重复恢复',t=>{
  const {root,src,backup}=fixture(t);
  const changes=prepare(root,src,['one.bat','two.vbs'],backup);
  fs.rmSync(path.join(src,'two.vbs'));
  assert.throws(()=>copyChanges(root,src,changes));
  assert.equal(fs.readFileSync(path.join(root,'one.bat'),'utf8'),'new');
  for(let i=0;i<2;i++) copyChanges(root,backup,JSON.parse(JSON.stringify(changes)),true);
  assert.equal(fs.readFileSync(path.join(root,'one.bat'),'utf8'),'old');
});
test('错误更新包、配置、数据与越界路径不进入安装',t=>{
  const {root,src,backup}=fixture(t);
  assert.throws(()=>validate(src),/缺少/);
  for(const rel of ['.env','data/cache.json','DATA/one.bat','../two.vbs','server/../.env','server/.env','node_modules/a.js'])
    assert.throws(()=>prepare(root,src,[rel],backup),/不允许/);
});
test('更新 MCP 时保留本地手机口令和其他自定义配置',t=>{
  const {root}=fixture(t);
  const file=path.join(root,'.env');
  fs.writeFileSync(file,'MOBILE_PASSCODE=example\nCUSTOM=1\nLINGXING_MCP_KEY=old');
  updateEnv({LINGXING_MCP_KEY:'new'},file);
  const text=fs.readFileSync(file,'utf8');
  assert.match(text,/MOBILE_PASSCODE=example/);
  assert.match(text,/CUSTOM=1/);
  assert.match(text,/LINGXING_MCP_KEY=new/);
  assert.doesNotMatch(text,/old/);
});
test('只发布受登录保护且 HTTPS 验证通过的临时链接',async()=>{
  const url='https://demo.trycloudflare.com';
  const valid=async()=>Response.json({needAuth:true},{status:401});
  assert.ok(await verifyTunnel(url,valid));
  assert.ok(!await verifyTunnel(url+'.invalid',valid));
  assert.ok(!await verifyTunnel(url,async()=>{throw Error('TLS');}));
  for(const status of [200,401,502]) assert.ok(!await verifyTunnel(url,async()=>Response.json({},{status})));
});
test('Windows 入口只引用 ASCII 路径，不按端口或进程名强杀',()=>{
  for(const file of ['一键更新GooseOps.bat','开启手机外网访问.bat','后台无黑框开启手机外网.vbs','停止手机外网访问.vbs','scripts/start-mobile.vbs','scripts/start-silent.vbs']) {
    const text=fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');
    assert.doesNotMatch(text,/[^\x00-\x7f]|taskkill/i);
  }
});

test('更新前拒绝页面引用缺失和空白的脚本或样式',t=>{
  const {src}=fixture(t);
  for(const name of ['server/index.mjs','server/runtime.mjs','server/updater.mjs','public/ops-save.js','scripts/start-mobile-tunnel.mjs','package.json']) {
    fs.mkdirSync(path.dirname(path.join(src,name)),{recursive:true});
    fs.writeFileSync(path.join(src,name),'{}');
  }
  for(const [tag,name] of [['<script defer src="./pricing.js"></script>','pricing.js'],['<link rel="stylesheet" href="./base.css">','base.css']]) {
    fs.writeFileSync(path.join(src,'public/index.html'),tag);
    assert.throws(()=>validate(src),e=>e.message.endsWith('public/'+name));
    fs.writeFileSync(path.join(src,'public',name),'');
    assert.throws(()=>validate(src),e=>e.message.endsWith('public/'+name));
  }
});
