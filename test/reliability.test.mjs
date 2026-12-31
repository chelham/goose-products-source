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
  const sandbox={fetch,render(){},isUserEditingInput:()=>false,localStorage:Object.assign(storage,{setItem(k,v){this[k]=v},removeItem(k){delete this[k]}}),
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

test('两页保存不同任务和标记，第二页自动合并并重新提交',async t=>{
  const file=setup(t), initial=readOps(file);
  const calls=[];
  const {state,api,notices}=client(async(_,init)=>{
    const body=JSON.parse(init.body);
    calls.push(body);
    const result=commitOps(file,body);
    return {status:result.status,ok:result.status===200,json:async()=>result};
  });
  api.hydrate({opsV4:initial.ops,opsRevision:initial.revision},false,0);
  const other=commitOps(file,{...initial.ops,tasks:[{id:'other'}],done:{a:true},baseRevision:initial.revision});
  state.ops.tasks.push({id:'mine'});
  state.ops.done.b=true;
  api.save();
  for(let i=0;i<20 && !notices.length;i++) await tick();
  assert.deepEqual(calls.map(c=>c.baseRevision),[initial.revision,other.revision]);
  assert.deepEqual(readOps(file).ops.done,{a:true,b:true});
  assert.deepEqual(readOps(file).ops.tasks,[{id:'mine'},{id:'other'}]);
  assert.match(notices[0],/合并/);
});

test('删除与编辑冲突时暂停保存，保留本页草稿',async()=>{
  let attempts=0;
  const {state,api,storage,notices}=client(async()=>{
    attempts++;
    return {status:409,json:async()=>({revision:'v2',current:{...state.ops,tasks:[]}})};
  });
  state.ops.tasks=[{id:'a',rev:'old'}];
  api.hydrate({opsV4:state.ops,opsRevision:'v1'},false,0);
  state.ops.tasks[0].rev='new';
  api.save();
  await tick();
  assert.equal(attempts,1);
  assert.equal(notices.length,0);
  assert.equal(JSON.parse(storage[Object.keys(storage).find(k=>k.startsWith('goose_ops_pending'))]).tasks[0].rev,'new');
});

// Run the real cache writer only under an isolated temporary project root.
async function fixture(t) {
  const dir=path.dirname(setup(t));
  const {pathToFileURL}=await import('node:url');
  fs.cpSync(new URL('../server/',import.meta.url),path.join(dir,'server'),{recursive:true});
  const {GooseDataService}=await import(pathToFileURL(path.join(dir,'server/dataService.mjs')));
  const service=new GooseDataService();
  const file=path.join(dir,'data','cache.json');
  service.client={isConfigured:()=>true,getAuthShops:async()=>[{sid:1,alias:'Giga',country:'US',profile_id:2}],
    action:async()=>{throw Error('unexpected request')}};
  service.cache.shops=[{sid:'1'}];
  service.cache.listingsCache={list:Array.from({length:20},()=>({_sid:'1'}))};
  service.v4BundleCache={generatedAt:'old'};
  fs.writeFileSync(file,JSON.stringify(service.cache));
  return {service,file};
}
const live={forceRefresh:true,syncMode:'manual'};
for (const scenario of ['中途断页','商品骤减','店铺丢失','报表格式错误']) test(scenario+'时磁盘和在用数据均保持不变',async t=>{
  const {service,file}=await fixture(t);
  if(scenario==='店铺丢失') service.client.getAuthShops=async()=>[{sid:2}];
  service.client.action=async(name,{offset})=>{
    if(scenario==='商品骤减') return [{asin:'A'}];
    if(scenario==='报表格式错误') return {message:'error'};
    if(offset) throw Error('timeout');
    return Array.from({length:200},()=>({asin:'A'}));
  };
  const before=fs.readFileSync(file,'utf8');
  await assert.rejects(service.getV4Bundle(live),/商品清单|商品条数|店铺数量/);
  assert.equal(JSON.stringify(service.cache),before);
  assert.equal(fs.readFileSync(file,'utf8'),before);
  assert.equal((await service.getV4Bundle()).generatedAt,'old');
  assert.ok(service.getSyncStatus().lastSyncError);
});
test('成功返回空销量和空广告时不继承旧数值，广告异常时拒绝覆盖',async t=>{
  const {service}=await fixture(t);
  service.cache.snapshots['1_30_v4']={raw:{perfList:[{}],camp30:[{}]}};
  const params={sid:1,profileId:2,forceRefresh:true};
  service.client.action=async()=>[];
  const result=await service.fetchRawSnapshot(params);
  assert.deepEqual(result.raw.perfList,[]);
  assert.deepEqual(result.raw.camp30,[]);
  service.client.action=async name=>name==='ad_campaign_report'?{success:false,list:[]}:[];
  await assert.rejects(service.fetchRawSnapshot(params),/广告活动/);
  assert.equal(service.cache.snapshots['1_30_v4'].raw,result.raw);
});
test('完整同步成功后才发布新缓存并清除错误提示',async t=>{
  const {service,file}=await fixture(t);
  service.v4Sync.lastSyncError='old failure';
  service.client.action=async name=>name==='erp_listing' ? Array.from({length:15},(_,n)=>({asin:'SKU'+n})) : [];
  service.fetchCumulativeSales=async()=>({bySidAsin:{},bySiteModel:{}});
  service.fetchFbmHistFreight=async()=>null;
  const result=await service.getV4Bundle(live);
  assert.notEqual(result.generatedAt,'old');
  assert.equal(result.syncMeta.lastSyncError,'');
  assert.equal(JSON.parse(fs.readFileSync(file)).listingsCache.list.length,15);
});

test('自动同步搜索词中途失败，库存继续更新，整组保留原时间，恢复后清除提示',async t=>{
  const {service,file}=await fixture(t);
  service.fetchCumulativeSales=async()=>({bySidAsin:{},bySiteModel:{}});
  service.fetchFbmHistFreight=async()=>null;
  let fail=false, qty=10, active=0,peak=0;
  service.client.action=async(name,q)=>{
    if(name==='erp_listing') return Array.from({length:15},(_,n)=>({asin:'SKU'+n,available:qty}));
    if(name!=='ad_campaign_search_term_report') return [];
    active++;
    peak=Math.max(peak,active);
    await new Promise(resolve=>setImmediate(resolve));
    active--;
    const [start,end]=q.report_date.split(' - ').map(Date.parse);
    if(fail && end-start===13*86400000 && q.sort_field==='orders') throw Error('HTTP 429 private-value');
    return [];
  };
  await service.getV4Bundle(live);
  const old=service.cache.snapshots['1_30_v4'];
  delete old.raw.termsAtMs; // Upgrade from 6.4.2
  const stamp=old.fetchedAtMs=Date.now()-3600000;
  for(const k of ['searchTermRows','searchTermRows14','searchTermRows7']) old.raw[k]=[{query:'old'+k}];
  fail=true;
  qty=12;
  for(let n=0;n<2;n++) {
    const out=await service.getV4Bundle({...live,syncMode:'auto'});
    assert.match(out.syncMeta.warnings.join(),/Giga US 14天搜索词读取失败.*订单第1页.*请求受限.*沿用/);
    assert.doesNotMatch(out.syncMeta.warnings.join(),/private-value/);
    const disk=JSON.parse(fs.readFileSync(file));
    assert.equal(disk.listingsCache.list[0].available,12);
    const raw=disk.snapshots['1_30_v4'].raw;
    assert.equal(raw.termsAtMs,stamp);
    for(const k of ['searchTermRows','searchTermRows14','searchTermRows7']) assert.deepEqual(raw[k],old.raw[k]);
  }
  fail=false;
  const result=await service.getV4Bundle(live);
  assert.deepEqual(result.syncMeta.warnings,[]);
  assert.deepEqual(service.cache.snapshots['1_30_v4'].raw.searchTermRows,[]);
  assert.equal(peak,1);
});

test('无缓存、跨账号、未来时间、过期或不完整搜索词均拒绝回退',async t=>{
  const {service}=await fixture(t);
  service._staging=true;
  service._stageShops=[{profileId:'2',alias:'InGozen',country:'CA'}];
  service._warnings=new Set();
  service.fetchSearchTerms=async()=>{throw Object.assign(Error('搜索词读取失败'),{code:'SYNC_INCOMPLETE'});};
  const good={profileId:'2',fetchedAtMs:Date.now(),searchTermRows:[],searchTermRows7:[],searchTermRows14:[]};
  const read=prev=>service.fetchTermWindows('2',30,{},{},{},prev);
  for(const invalid of [null,{...good,profileId:'3'},{...good,termsAtMs:Date.now()+60000},
    {...good,termsAtMs:Date.now()-25*3600000},{...good,searchTermRows7:null}]) {
    await assert.rejects(read(invalid),/无可用/);
  }
  assert.equal(service._warnings.size,0);
  assert.equal((await read(good)).termsAtMs,good.fetchedAtMs);
});

test('花费空页不再请求后续花费页，其他排序仍正常读取',async t=>{
  const {service}=await fixture(t);
  const queries=[];
  service.client.action=async(name,q)=>{
    queries.push(q.sort_field+q.page);
    return q.sort_field==='orders'?[{query:'orders-only'}]:[];
  };
  const rows=await service.fetchSearchTerms({profileId:'2',reportDate:'2026-12-01 - 2026-12-30'});
  assert.deepEqual(queries,['spends1','clicks1','orders1','impressions1']);
  assert.equal(rows[0].query,'orders-only');
});

test('广告活动失败时沿用旧版完整广告缓存，自动同步仍更新库存，恢复后清除提示',async t=>{
  const {service,file}=await fixture(t);
  service.fetchCumulativeSales=async()=>({bySidAsin:{},bySiteModel:{}});
  service.fetchFbmHistFreight=async()=>null;
  service.v4Sync.enabled=false;
  let broken=false;
  service.client.action=async(name,q)=>{
    if(name==='erp_listing') return Array.from({length:15},(_,n)=>({asin:'SKU'+n,available:broken?21:10}));
    if(name==='ad_campaign_report'){
      if(broken) throw Error('HTTP 429 private-response');
      return [{campaign_id:'C1',spends:3}];
    }
    return [];
  };
  await service.getV4Bundle(live);
  const before=service.cache.snapshots['1_30_v4'];
  delete before.raw.adsAtMs;
  delete before.raw.termsAtMs;
  const stamp=before.fetchedAtMs=Date.now()-3600000;
  broken=true;
  for(let i=0;i<2;i++){
    const result=await service.triggerBackgroundSync({source:'auto'});
    assert.equal(result.ok,true);
    assert.match(result.status.warnings.join(),/Giga US 30天广告活动读取失败.*请求受限.*广告沿用/);
    assert.doesNotMatch(result.status.warnings.join(),/private-response/);
    const disk=JSON.parse(fs.readFileSync(file));
    assert.equal(disk.listingsCache.list[0].available,21);
    const raw=disk.snapshots['1_30_v4'].raw;
    assert.equal(raw.camp30[0].campaign_id,'C1');
    assert.equal(raw.adsAtMs,stamp);
    assert.equal(raw.termsAtMs,stamp);
  }
  broken=false;
  const fresh=await service.triggerBackgroundSync({source:'manual',forceAll:true});
  assert.equal(fresh.ok,true);
  assert.deepEqual(fresh.status.warnings,[]);
  assert.ok(service.cache.snapshots['1_30_v4'].raw.adsAtMs>stamp);
});

test('广告商品第二页、广告组或七天活动失败时不混入本轮半成品',async t=>{
  const {service}=await fixture(t);
  service._staging=true;
  service._warnings=new Set();
  service._stageShops=[{profileId:'2',alias:'Giga',country:'US'}];
  const old={camp30:[{campaign_id:'old'}],camp14:[],camp7:[],adProductRows:[],adGroupRows:[],
    searchTermRows:[],searchTermRows7:[],searchTermRows14:[],termsAtMs:Date.now()-7200000};
  const previous={profileId:'2',fetchedAtMs:Date.now()-3600000,raw:old};
  const opts={profileId:2,days:30,withGroups:true,previous,selected:{},dr30:{},dr14:{},dr7:{reportDate:'week'}};
  for(const [failure,reason] of [['product',/广告商品读取失败.*第2页/],['group',/广告组读取失败/],['week',/7天广告活动读取失败/]]){
    service._warnings.clear();
    service.client.action=async(name,q)=>{
      if(name==='ad_campaign_report'){
        if(q.report_date==='week') throw Error('timeout');
        return [{campaign_id:'new'}];
      }
      if(name==='ad_campaign_product_report' && failure==='product'){
        if(q.offset) throw Error('HTTP 502');
        return Array(500).fill({asin:'A',spends:1});
      }
      if(name==='ad_campaign_group_report' && failure==='group') return {success:false};
      return [];
    };
    const rows=await service.fetchAdReports(opts);
    assert.match([...service._warnings].join(),reason);
    assert.equal(rows.camp30[0].campaign_id,'old');
    assert.deepEqual(rows.adProductRows,[]);
    assert.equal(rows.termsAtMs,old.termsAtMs);
  }
});

test('InGozen 缓存校验账户、原始时效与完整性，拒绝越界，真实空结果可覆盖',async t=>{
  const {service}=await fixture(t);
  service._staging=true;
  service._warnings=new Set();
  service._stageShops=[{profileId:'4',alias:'InGozen',country:'CA'}];
  const old={profileId:'4',fetchedAtMs:Date.now()-10000,camp30:[{campaign_id:'CA'}],
    camp14:[],camp7:[],adProductRows:[],searchTermRows:[],searchTermRows14:[],searchTermRows7:[]};
  const read=()=>service.fetchStoreAdSnapshot({profileId:'4',currency:'CAD',forceRefresh:true});
  service.client.action=async()=>{throw Error('timeout');};
  const expired=Date.now()-25*3600000;
  for(const bad of [null,{...old,profileId:'5'},{...old,adsAtMs:expired},{...old,termsAtMs:expired},
    {...old,camp7:null},{...old,camp14:[{}]},{...old,adsAtMs:Date.now()+60000}]){
    service.cache.igAdsCache={'4_CAD':bad};
    await assert.rejects(read(),/InGozen CA.*请求超时.*无可用/);
    assert.equal(service.cache.igAdsCache['4_CAD'],bad);
  }
  service.cache.igAdsCache={'4_CAD':old};
  assert.equal((await read()).camp30[0].campaign_id,'CA');
  service.client.action=async()=>[];
  assert.deepEqual((await read()).camp30,[]);
});
