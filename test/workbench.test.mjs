import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const root=new URL('../public/',import.meta.url);
const read=file=>fs.readFileSync(new URL(file,root),'utf8');
const index=read('index.html');
const scripts=[...index.matchAll(/<script defer src="\.\/([^"]+)"/g)].map(m=>m[1]);

const lazy=[...index.matchAll(/<script data-page="([^"]+)" data-entry="([^"]+)" src="([^"]+)"/g)]
  .map(([,page,entry,src])=>({dataset:{page,entry},getAttribute:()=>src}));
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('按网页顺序加载脚本，检查重复声明、资源缺失和入口顺序',()=>{
  assert.equal(new Set(scripts).size,scripts.length);
  assert.equal(scripts[0],'ops-save.js');
  assert.equal(scripts[1],'workbench/core.js');
  assert.equal(scripts.filter(x=>x.startsWith('workbench/')).at(-1),'workbench/sync.js');
  const names=new Set();
  for(const file of scripts) {
    const source=read(file);
    new vm.Script(source,{filename:file});
    if(!file.startsWith('workbench/')) continue;
    for(const [,name] of source.matchAll(/^    (?:async )?function (\w+)\(/gm)) {
      assert.ok(!names.has(name),'重复定义 '+name);
      names.add(name);
    }
  }
  for(const file of fs.readdirSync(new URL('workbench/',root)))
    assert.ok(index.includes('"./workbench/'+file+'"'),file);
});

function boot() {
  const nodes={pageAssets:{content:{querySelectorAll:()=>lazy}}};
  const requests=[];
  const element=()=>({dataset:{},remove(){},style:{},options:[],classList:{add(){},remove(){},toggle(){}},
    addEventListener(){},setAttribute(){},appendChild(){},querySelector(){return null;},querySelectorAll(){return []}});
  const context=vm.createContext({
    window:null,localStorage:{getItem(){return null;},setItem(){}},navigator:{onLine:true},
    document:{documentElement:{scrollTop:0},head:{appendChild:item=>requests.push(item)},body:element(),getElementById:id=>nodes[id]??=element(),createElement:element,
      addEventListener(){},querySelectorAll(){return [];},querySelector(){return null;}},
    setInterval(){return 1;},clearInterval(){},setTimeout(){},clearTimeout(){},
    AbortController,addEventListener(){},scrollTo(){},fetch:()=>new Promise(()=>{}),
    matchMedia:()=>({matches:false}),MutationObserver:class {observe(){}}
  });
  context.window=context;
  const run=code=>vm.runInContext(code,context);
  for(const file of scripts) new vm.Script(read(file),{filename:file}).runInContext(context);
  run(`
    function fixtureSite(country) {
      return {shop:{alias:'Demo',country},sym:'$',seasons:[],dr:{},products:[],shipments:[],historyShipments:[],
        ads:{roots:[],byAsin:[],campaigns:[],exp:{head:[],lt:[]}}};
    }
    DATA={baseDate:'2026-12-30',us:fixtureSite('US'),ca:fixtureSite('CA'),pricingCatalog:[]};
    opsSaver.hydrate({opsV4:{},opsRevision:'demo'},false,0);
  `);
  async function finish(fail='') {
    for(const node of requests.splice(0)) {
      if(node.src.endsWith(fail) && fail) node.onerror();
      else { run(read(node.src)); node.onload(); }
    }
    await tick();
  }
  return {nodes,run,requests,finish};
}

const pages=['today','sku_desk','daily','ads','inventory','pacing','listing','profit','anomaly','forecast','pricing','fbm_anomaly','goals'];
for(const site of ['US','CA','ALL']) {
  for(const tab of pages) test(site+' · '+tab+' 从首页直接打开及重复访问',async()=>{
    const {nodes,run,requests,finish}=boot();
    run("S.site='"+site+"';render()");
    assert.equal(requests.length,0);
    assert.doesNotMatch(nodes.app.innerHTML,/渲染异常|页面加载失败/);
    run("goTab('"+tab+"')");
    const files=lazy.filter(x=>x.dataset.page===tab).map(x=>x.getAttribute());
    assert.deepEqual(requests.map(x=>x.src),files);
    await finish();
    assert.ok(nodes.app.innerHTML?.length>20);
    assert.doesNotMatch(nodes.app.innerHTML,/渲染异常|正在加载页面|页面加载失败/);
    run("goTab('today'); goTab('"+tab+"')");
    assert.equal(requests.length,0);
    assert.doesNotMatch(nodes.app.innerHTML,/渲染异常|页面加载失败/);
  });
}
test('快速切页不重复请求，晚到的脚本不抢回首页',async()=>{
  const {nodes,run,requests,finish}=boot();
  run("goTab('ads'); render(); goTab('today')");
  assert.equal(requests.length,2);
  const before=nodes.app.innerHTML;
  await finish();
  assert.equal(nodes.app.innerHTML,before);
  assert.equal(run("S.tab"),'today');
});
test('广告页加载中断只重试缺失的文件',async()=>{
  const {nodes,run,requests,finish}=boot();
  run("goTab('ads')");
  await finish('/ads.js');
  assert.match(nodes.app.innerHTML,/重新加载/);
  run('render()');
  assert.deepEqual(requests.map(x=>x.src),['./workbench/ads.js']);
  await finish();
  assert.doesNotMatch(nodes.app.innerHTML,/重新加载|渲染异常/);
});
test('美加定价、实际费用优先和跨页面调用',()=>{
  const {run}=boot();
  assert.equal(run("S.site='US';calcPrcFba(179)"),4.25);
  assert.equal(run('calcPrcFba(180)'),4.75);
  assert.equal(run("S.site='CA';calcPrcFba(300)"),10.5);
  assert.equal(run("calcPrcLog(250,'real',{log:3.45})"),3.45);
  assert.equal(run("extractModelKey('CCT_HM100102_RED')"),'HM100102');
});

test('控速日历跨年、闰日及快照切换，商品库存互不影响',()=>{
  const {run}=boot();
  run("S.velMode='d7'; const pacingItem={w:{d7:{vel:2}},pc:{ships:[]},avail:6}");
  assert.equal(run("calcPacing(pacingItem).tl[1].md"),'01/01');
  assert.equal(run("calcPacing(pacingItem).fOut"),3);
  assert.equal(run("calcPacing({...pacingItem,avail:20}).fOut"),10);
  assert.equal(run("DATA.baseDate='2028-02-28';calcPacing(pacingItem).tl[0].md"),'02/29');
  assert.equal(run("DATA.baseDate='2027-02-28';calcPacing(pacingItem).tl[0].md"),'03/01');
  assert.equal(run("fM(-12345.6,'$')"),'-$12,345.60');
});
