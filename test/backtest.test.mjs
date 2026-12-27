import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = name => readFileSync(new URL('../public/'+name,import.meta.url),'utf8');
const html=read('index.html');
const section=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
const panel={};
let csv;
const ctx={
  document:{getElementById:()=>panel},
  dlCsv:(file,header,rows)=>{csv={file,header,rows};},
  DATA:null, S:{fc:{mode:'backtest'},owner:'all'},
};
const {bt,run}=runInNewContext([
  read('backtest.js'),
  html.split('\n').find(x=>x.includes('function esc(s)')),
  section('function todayStr()', 'function diffDaysYMD('),
  section('const FC_SEASON_META =','function exportForecastCsv('),
  section('function evaluateEarlyReaction(', 'function exportEarlyReactionCsv('),
  section('function rForecast() {','const m = buildForecastModel();'),
  '}',
  '({bt:GooseBacktest,run:rows=>GooseBacktest.run(rows, FC_SEASON_META, evaluateEarlyReaction,"2026-12-26")})'
].join('\n'),ctx);
const row='G,SKU1,圣诞节,2025-08-20,2025-12-18,验证,否,1600,21,2,175,12000,2.1,38,16,40,54,52,7,440,28000,2.3,50,14,41,30'.split(',');
function change(entries){return Object.assign([...row],entries);}

test('paired targets exclude the observed portion of each season',()=>{
  const [a,b]=run([row])[0].windows;
  assert.equal(a.remaining,1577);
  assert.equal(b.remaining,1541);
  assert.equal(a.error,a.forecast-1577);
});
test('day 7 cannot see day 14 or season outcome',()=>{
  const first=run([row])[0].windows[0];
  const next=run([change({7:'2000',17:'180',21:'0.1',24:'-5'})])[0].windows[0];
  for(const k of ['tier','forecast','score','base']) assert.equal(first[k],next[k]);
});
test('exclude censored and insufficient rows from both windows',()=>{
  const rows=run([row,change({1:'x',6:'是'}),change({1:'y',6:'未知'}),change({1:'z',8:'0',9:'0',10:'1'})]);
  for(const j of [0,1]) assert.equal(bt.summarize(rows,j).n,1);
});
test('weighted errors, bias and zero denominator',()=>{
  const rows=[{reason:'可比较',windows:[{remaining:100,error:-20,base:120}]},{reason:'可比较',windows:[{remaining:50,error:5,base:30}]}];
  const stats=bt.summarize(rows,0);
  assert.equal(stats.mae,12.5);
  assert.equal(stats.bias,-10);
  assert.ok(Math.abs(stats.wape-100/6)<1e-8);
  assert.equal(bt.summarize(run([change({7:'59'})]),1).wape,null);
});
test('reject invalid, unfinished, duplicated and inconsistent inputs',()=>{
  for(const mod of [{4:'2027-01-01'},{3:'2025-02-30'},{7:'8'},{9:''},{17:'2'},{2:'未分类'}])
    assert.throws(()=>run([change(mod)]));
  assert.throws(()=>run([row,row]),/重复/);
});
test('launch tab, simulate, filter, import, escape, export, clear',async()=>{
  assert.match(ctx.rForecast(),/btPanel/);
  bt.example();
  assert.match(panel.innerHTML,/配对比较 2/);
  bt.filter('season','圣诞节');
  bt.exportResults();
  assert.equal(csv.rows.length,1);
  bt.template();
  assert.equal(csv.header.length,26);
  const text='\uFEFF'+csv.header.join(',')+'\r\n'+change({0:'"G,Store"',1:'<div>X</div>',5:'建模'}).join(',');
  await bt.upload({name:'test.csv',text:async()=>text});
  assert.match(panel.innerHTML,/&lt;div&gt;/);
  assert.match(panel.innerHTML,/建模组仅供复盘/);
  bt.exportResults();
  assert.equal(csv.rows[0][1],'G,Store');
  bt.clear();
  assert.doesNotMatch(panel.innerHTML,/test.csv/);
});

test('manual web action only, no key sent, unknown stock excluded until verified',async()=>{
  const p={asin:'B000000001',store:'Giga',seasonId:'christmas',adStartDate:row[3],model:'HM12345'};
  ctx.DATA={us:{products:[p]},ca:{products:[p]}};
  let calls=0;
  ctx.fetch=async(path,options)=>{
    calls++;
    assert.equal(path,'/api/backtest/history');
    const payload=JSON.parse(options.body);
    assert.equal(payload.end,row[4]);
    assert.equal(payload.items[0].ca,p.asin);
    assert.equal(options.body.includes('key'),false);
    return {ok:true,json:async()=>({records:[{asin:p.asin,total:1600,values:[row.slice(8,16),row.slice(17,25)]}]})};
  };
  bt.selectProduct(p.asin);
  assert.equal(calls,0);
  await bt.pull();
  assert.match(panel.innerHTML,/配对比较 0/);
  assert.match(panel.innerHTML,/库存未知/);
  Object.assign(bt.lx,{s7:'54',s14:'30',stock:'否'});
  await bt.pull();
  assert.equal(calls,2);
  assert.match(panel.innerHTML,/配对比较 1/);
  ctx.fetch=async()=>({ok:false,json:async()=>({error:'模拟失败'})});
  await bt.pull();
  assert.match(panel.innerHTML,/模拟失败/);
  assert.match(panel.innerHTML,/配对比较 1/);
});
