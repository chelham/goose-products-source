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
  const element=()=>{
    const classes=new Set();
    return {dataset:{},remove(){},style:{},options:[],events:{},attrs:{},children:[],
      classList:{add:k=>classes.add(k),remove:k=>classes.delete(k),contains:k=>classes.has(k),toggle(k,v){v?classes.add(k):classes.delete(k);}},
      addEventListener(k,f){this.events[k]=f;},setAttribute(k,v){this.attrs[k]=v;},
      appendChild(){},querySelector(){return null;},querySelectorAll(){return []}};
  };
  const context=vm.createContext({
    window:null,localStorage:{getItem(){return null;},setItem(){}},navigator:{onLine:true},
    document:{documentElement:{scrollTop:0},head:{appendChild:item=>requests.push(item)},body:element(),getElementById:id=>nodes[id]??=element(),createElement:element,
      listeners:{},addEventListener(k,f){(this.listeners[k]??=[]).push(f);},querySelectorAll(){return [];},querySelector(){return null;}},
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
    assert.equal(nodes.app.classList.contains("ops-view"), !["today","sku_desk"].includes(tab));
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

test('搜索支持上下选择、输入法选词、回车打开、Esc 收起和清空',()=>{
  const {nodes,run}=boot();
  const input=nodes.gSearch, list=nodes.gSearchDD;
  input.focus=()=>{};
  let clicked=-1;
  const hits=[0,1].map(i=>({children:[],setAttribute(){},scrollIntoView(){},click(){clicked=i;}}));
  list.querySelectorAll=()=>hits;
  run("DATA.inventoryLedger=[{code:'HM102'},{code:'HM106'}]");
  input.value='HM';
  input.events.input();
  assert.match(list.innerHTML,/HM102/);
  assert.equal(input.attrs['aria-expanded'],'true');
  const key=(key,isComposing=false)=>input.events.keydown({key,isComposing,preventDefault(){},stopPropagation(){}});
  key('ArrowUp');
  assert.equal(input.attrs['aria-activedescendant'],'goose-hit-1');
  key('Enter',true);
  assert.equal(clicked,-1);
  key('ArrowDown');
  key('Enter');
  assert.equal(clicked,0);
  key('Escape');
  assert.equal(input.attrs['aria-expanded'],'false');
  assert.equal(input.value,'HM');
  nodes.gSearchClear.events.click();
  assert.equal(input.value,'');
});
test('同步进度使用服务端数值，完成后收起',()=>{
  const {nodes,run}=boot();
  run("updateSyncUi({syncing:true,progressPct:46})");
  assert.equal(nodes.syncLine.style.transform,'scaleX(0.46)');
  assert.ok(nodes.syncLine.classList.contains('running'));
  run('updateSyncUi({syncing:false})');
  assert.ok(!nodes.syncLine.classList.contains('running'));
});

test('宽表提示支持键盘、左右滚动和触控回弹，恢复宽度后撤销焦点',()=>{
  const {nodes,run}=boot();
  const app=nodes.app;
  const track={};
  const box={
    classList:new Set(),dataset:{},clientWidth:200,scrollWidth:800,scrollLeft:0,
    hasAttribute(){return this.tabIndex!==undefined;},
    removeAttribute(){delete this.tabIndex;},
    style:{setProperty(k,v){track[k]=v;}}
  };
  box.classList.contains=box.classList.has;
  box.classList.toggle=(k,on)=>on?box.classList.add(k):box.classList.delete(k);
  app.classList.add('ops-view');
  app.querySelectorAll=()=>[{parentElement:box}];
  run(read('goose-ui.js'));
  assert.equal(box.tabIndex,0);
  assert.equal(track['--pan-end'],'25%');
  for(const [pos,start,end] of [[200,'25%','50%'],[-10,'0%','25%'],[700,'75%','100%']]){
    box.scrollLeft=pos;
    app.events.scroll({target:box});
    assert.equal(track['--pan-start'],start);
    assert.equal(track['--pan-end'],end);
  }
  box.clientWidth=800;
  app.events.scroll({target:box});
  assert.equal(box.tabIndex,undefined);
  assert.ok(!box.classList.has('table-pan'));
});

test('Esc 只关闭最上层，未加载采购模块时也能关闭全局搜索',()=>{
  const {run}=boot();
  const doc=run('document');
  const closed=[];
  const layer=id=>({querySelector:()=>({click:()=>closed.push(id)})});
  const drawers=[layer('drawer'),layer('po')];
  let preview=layer('preview');
  doc.querySelector=selector=>selector==='.lb.open'?preview:null;
  doc.querySelectorAll=selector=>selector==='.db.open'?drawers:[];
  const escape=()=>doc.listeners.keydown.forEach(fn=>fn({key:'Escape',preventDefault(){}}));
  escape();
  assert.deepEqual(closed,['preview']);
  preview=null;
  escape();
  assert.deepEqual(closed,['preview','po']);
  drawers.length=0;
  assert.doesNotThrow(escape);
});

test('弹层内 Tab 和 Shift+Tab 循环，输入法组合期间不触发快捷键',()=>{
  const {run}=boot();
  const doc=run('document');
  const items=[0,1].map(()=>({tabIndex:0,getClientRects:()=>[{}],focus(){doc.activeElement=this;}}));
  doc.querySelectorAll=()=>[{querySelectorAll:()=>items}];
  const tab=(shiftKey,isComposing=false)=>doc.listeners.keydown.forEach(fn=>
    fn({key:'Tab',shiftKey,isComposing,preventDefault(){}}));
  doc.activeElement=items[1];
  tab(false,true);
  assert.equal(doc.activeElement,items[1]);
  tab(false);
  assert.equal(doc.activeElement,items[0]);
  tab(true);
  assert.equal(doc.activeElement,items[1]);
});

test('打开图片预览后逐层恢复焦点',()=>{
  const {run}=boot();
  const doc=run('document');
  const control=()=>({isConnected:true,closest:()=>null,focus(){doc.activeElement=this;}});
  const start=control();
  const layers=[0,1].map(()=>{
    const button=control();
    return {button,classList:{contains:()=>false},querySelector:()=>button,contains:el=>el===button};
  });
  doc.querySelectorAll=()=>layers;
  run('MutationObserver=class {constructor(fn){window.syncTest=fn;} observe(){}}');
  run(read('goose-ui.js'));
  start.focus();
  for(const layer of layers) {
    layer.classList.contains=()=>true;
    run('syncTest()');
    assert.equal(doc.activeElement,layer.button);
  }
  layers[1].classList.contains=()=>false;
  run('syncTest()');
  assert.equal(doc.activeElement,layers[0].button);
  layers[0].classList.contains=()=>false;
  run('syncTest()');
  assert.equal(doc.activeElement,start);
});

test('同步有旧搜索词时提示部分更新，成功后撤下提示',()=>{
  const {nodes,run}=boot();
  run("updateSyncUi({enabled:true,warnings:['搜索词沿用缓存']})");
  assert.equal(nodes.syncBadge.textContent,'部分数据未更新');
  assert.equal(nodes.syncNotice.hidden,false);
  run("updateSyncUi({enabled:true,warnings:[]})");
  assert.equal(nodes.syncNotice.hidden,true);
  assert.match(nodes.syncBadge.textContent,/距下次/);
});
