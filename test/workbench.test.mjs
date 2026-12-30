import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const root=new URL('../public/',import.meta.url);
const read=file=>fs.readFileSync(new URL(file,root),'utf8');
const index=read('index.html');
const scripts=[...index.matchAll(/<script defer src="\.\/([^"]+)"/g)].map(m=>m[1]);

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
  const nodes={};
  const element=()=>({style:{},options:[],classList:{add(){},remove(){},toggle(){}},
    addEventListener(){},setAttribute(){},appendChild(){},querySelector(){return null;},querySelectorAll(){return []}});
  const context=vm.createContext({
    window:null,localStorage:{getItem(){return null;},setItem(){}},navigator:{onLine:true},
    document:{body:element(),getElementById:id=>nodes[id]??=element(),createElement:element,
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
  return {nodes,run};
}

const pages=['today','sku_desk','daily','ads','inventory','pacing','listing','profit','anomaly','forecast','pricing','fbm_anomaly','goals'];
test('13 个工作台页面在无销售记录时均能渲染',()=>{
  for(const site of ['US','CA','ALL']) {
    const {nodes,run}=boot();
    run("S.site='"+site+"'");
    for(const tab of pages) {
      run("S.tab='"+tab+"';render()");
      assert.ok(nodes.app.innerHTML?.length>20,tab);
      assert.doesNotMatch(nodes.app.innerHTML,/渲染异常/,site+' '+tab+' '+nodes.app.innerHTML.slice(0,110));
    }
  }
});
test('美加定价、实际费用优先和跨页面调用',()=>{
  const {run}=boot();
  assert.equal(run("S.site='US';calcPrcFba(179)"),4.25);
  assert.equal(run('calcPrcFba(180)'),4.75);
  assert.equal(run("S.site='CA';calcPrcFba(300)"),10.5);
  assert.equal(run("calcPrcLog(250,'real',{log:3.45})"),3.45);
  assert.equal(run("extractModelKey('CCT_HM100102_RED')"),'HM100102');
});
