import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import {pathToFileURL} from 'node:url';
import {num,round,adCostPercent,ratePercent} from '../server/metrics.mjs';
import {AssetCache} from '../server/assetCache.mjs';
import {ReadQueue} from '../server/readQueue.mjs';
import {LingxingMcpClient} from '../server/mcpClient.mjs';

test('四店同步只复用本轮跨店报表，保留不同站点、币种和日期',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'goose-four-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.cpSync(new URL('../server/',import.meta.url),path.join(dir,'server'),{recursive:true});
  const {GooseDataService}=await import(pathToFileURL(path.join(dir,'server/dataService.mjs')));
  const service=new GooseDataService(),calls=[];
  const ids=[1,2,3,4];
  service.client={
    isConfigured:()=>true,
    getAuthShops:async()=>ids.map(sid=>({sid,alias:sid<3?'Giga':'InGozen',country:sid%2?'US':'CA',profile_id:100+sid})),
    async action(name,q) {
      calls.push([name,q]);
      if(name==='erp_listing') return [{asin:'TEST'+q.sids,msku:'CCT_HM100102_RED',local_sku:'HM100102',item_name:'Valentine Porch Goose',available:10}];
      if(name==='query_order_profit_list') return ids.map(sid=>({sids:[sid],asin_list:['TEST'+sid],volume:sid,amount:19*sid}));
      return [];
    }
  };
  service.fetchCumulativeSales=async()=>({bySidAsin:{},bySiteModel:{}});
  service.fetchFbmHistFreight=async()=>null;
  for(let i=0;i<2;i++) {
    calls.length=0;
    const options={forceRefresh:true,syncMode:'manual'};
    const [out,second]=await Promise.all([service.getV4Bundle(options),service.getV4Bundle(options)]);
    assert.equal(out.us,second.us);
    assert.deepEqual(out.us.products.map(p=>p.asin).sort(),['TEST1','TEST3']);
    assert.deepEqual(out.ca.products.map(p=>p.asin).sort(),['TEST2','TEST4']);
    assert.equal(calls.filter(([name])=>name==='query_fba_valid_list').length,1);
    const reports=calls.filter(([name])=>name==='query_order_profit_list');
    assert.equal(reports.length,6);
    assert.equal(new Set(reports.map(r=>JSON.stringify(r))).size,6);
    assert.deepEqual(service.cache.snapshots['1_30_v4'].raw.op7.map(r=>r.sids),[[1]]);
    assert.deepEqual(service.cache.igPerfCache['3_USD'].op7.map(r=>r.sids),[[3]]);
    assert.equal(new Set(calls.map(r=>JSON.stringify(r))).size,calls.length);
    t.diagnostic('四店同步请求数 '+calls.length);
  }
});

test('同一领星读取并发去重，调用方分别得到独立结果',async()=>{
  const c=new LingxingMcpClient();
  let calls=0;
  c.callTool=async()=>({data:[{id:++calls}]});
  const users=await Promise.all(Array.from({length:10},()=>c.action('erp_listing',{sid:4})));
  users[0][0].id=99;
  assert.equal(users[1][0].id,1);
  assert.equal(calls,1);
  await c.action('erp_listing',{sid:4});
  assert.equal(calls,2);
});
test('修改连接时阻止旧请求混入新结果',async()=>{
  const c=new LingxingMcpClient();
  c.callTool=async()=>({data:[1]});
  const old=c.action('erp_listing');
  c.configure('https://example.invalid','demo');
  await assert.rejects(old,/配置已变化/);
  assert.deepEqual(await c.action('erp_listing'),[1]);
});
test('只读白名单先于调度，拒绝未知工具',async()=>{
  const c=new LingxingMcpClient();
  let sent=false;
  c.callTool=async()=>{sent=true;};
  await assert.rejects(c.action('unknown'),/Blocked/);
  assert.equal(sent,false);
});
test('读取队列限制并发数量并按顺序释放',async()=>{
  const q=new ReadQueue(3);
  let active=0,peak=0;
  const order=[];
  await Promise.all(Array.from({length:20},(_,i)=>q.run(i,async()=>{
    order.push(i);peak=Math.max(peak,++active);
    await new Promise(r=>setImmediate(r));
    active--;
  })));
  assert.equal(peak,3);
  assert.deepEqual(order,Array.from({length:20},(_,i)=>i));
});
test('队列满时相同请求仍可合并，失败后释放重试',async()=>{
  const q=new ReadQueue(1,0);
  let reject;
  const pending=q.run('a',()=>new Promise((_,r)=>{reject=r;}));
  const duplicate=q.run('a',()=>0);
  await assert.rejects(q.run('b',()=>1),/已满/);
  reject(Error('example'));
  await Promise.all([assert.rejects(pending,/example/),assert.rejects(duplicate,/example/)]);
  assert.equal(await q.run('a',()=>2),2);
});
test('静态缓存淘汰最久未用项、识别版本变更并跳过超大文件',()=>{
  const c=new AssetCache(8,2);
  let writes=0;
  const read=(key,v='v1',size=4)=>c.resolve(key,v,()=>Buffer.alloc(size,++writes));
  read('A');read('B');read('A');read('C');
  assert.equal(read('A')[0],1);
  assert.equal(read('B')[0],4);
  assert.equal(read('B','v2')[0],5);
  read('D','v1',9);
  assert.equal(c.bytes,8);
  assert.equal(c.size,2);
  for(let i=0;i<1000;i++) {
    read(i,'v1',i%10);
    assert.ok(c.bytes<=8 && c.size<=2);
  }
});
test('首屏脚本体积和按需加载边界',t=>{
  const root=new URL('../public/',import.meta.url);
  const html=fs.readFileSync(new URL('index.html',root),'utf8');
  const scripts=[...html.matchAll(/<script defer src="([^"]+)"/g)].map(m=>m[1]);
  const bytes=scripts.reduce((sum,file)=>sum+zlib.gzipSync(fs.readFileSync(new URL(file,root)),{level:6}).length,0);
  t.diagnostic('首屏 gzip 脚本字节 '+bytes);
  assert.ok(bytes<125*1024);
  assert.ok(!scripts.some(file=>/\/(ads|forecast|goals)\.js$/.test(file)));
});
for(const [spend,sales,expected] of [[0,0,0],[3,0,999],[15,75,20],[1,3,33.3],[0,20,0],[5,-1,999]])
  test('广告成本占比 '+spend+' / '+sales,()=>assert.equal(adCostPercent(spend,sales),expected));
test('CTR、CVR、缺失数值与金额舍入沿用原有计算规则',()=>{
  assert.equal(ratePercent(1,6),16.67);
  assert.equal(ratePercent(0,0,2.5),2.5);
  assert.equal(num('--',7),7);
  assert.equal(num('1.75'),1.75);
  assert.equal(round(1.005),1.01);
});
