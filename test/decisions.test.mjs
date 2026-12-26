import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script, runInNewContext } from 'node:vm';
import { buildPacing50d, computeNewProductGrade } from '../server/opsEngine.mjs';

// Exercise the shipped functions without booting the UI or calling Lingxing.
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const script = html.split('<script>')[1].split('</script>')[0];
new Script(script);
function section(start, end) {
  const a = script.indexOf(start), b = script.indexOf(end, a);
  assert.ok(a >= 0 && b > a, start);
  return script.slice(a, b);
}
function page(days = 90) {
  const baseDate = new Date(Date.parse('2027-03-22') - days * 86400000).toISOString().slice(0,10);
  const env = {
    DATA: { baseDate, us: { products: [] }, ca: { products: [] } },
    S: { owner: 'all', ops: { shipTd: {} }, fc: {}, enPick: {} },
    window: {}, toast() {}, copyTxt(value) { env.copied = value; },
    exportSpBulkCsv(rows) { env.csv = rows; }
  };
  runInNewContext([
    section('function todayStr(', 'function diffDaysYMD('),
    section('function calcPacing(', 'function getData('),
    section('function visibleNegatives(', 'function copyWcPicked('),
    section('const FC_SEASON_META =', 'function exportForecastCsv('),
    section('function evaluateEarlyReaction(', 'function exportEarlyReactionCsv('),
  ].join('\n'), env);
  return env;
}

function product(qty, unit) {
  const w = {vol:qty, price:20, cvr:15, ctr:2.1, natRate:50, tacos:10,
    hasOp:true, orderMargin:unit*5-10, preAdMargin:unit*5, unitPreAd:unit};
  const grade = computeNewProductGrade({ d7:w, d14:w, d30:w, monthsToPeak:3 });
  const win = { ...w, impr:5000, sess:190, nat:50, preM:unit*5, prc:20 };
  return {store:'Giga', model:'m', asin:'a', seasonId:'easter', fw:{f27:true},
    launchStage:'d7', avail:50, grade, w:{d7:win,d14:win,d30:win}};
}
for (const qty of [29,30]) for (const unit of [-2,0]) {
  test('profit gate ' + qty + ' units at ' + unit, () => {
    const app = page(), p = product(qty, unit);
    app.DATA.us.products.push(p);
    assert.equal(p.grade.code, 'TRAP');
    const full = app.buildForecastModel().rows[0];
    assert.ok(full.unitNetUsd < 0);
    assert.equal(full.actType, 'reprice');
    assert.equal(app.buildNewProductReactionModel().rows[0].ev.sugAddQty, 0);
  });
}
for (const [days, mode] of [[25,'late'],[34,'late'],[35,'air'],[57,'air'],[59,'air'],[60,'sea']]) {
  test('both forecasts at ' + days + ' days', () => {
    const app = page(days);
    app.DATA.us.products.push(product(30,8));
    const full = app.buildForecastModel().rows[0];
    assert.equal(full.actLabel, {late:'暂停追单', air:'仅评估小批空派', sea:'海运追单'}[mode]);
    assert.equal(app.buildNewProductReactionModel().rows[0].ev.shipCode, mode);
    assert.equal(app.shippingMode(45,'A',31),'late');
    assert.equal(app.shippingMode(45,'A',32),'air');
  });
}

for (const [stock,vel,loads,day,expected] of [
  [10,5,[[5,20]],5,15], [50,1,[[63,100]],50,0], [10,2,[[12,40],[3,2]],12,38],
]) {
  test('pacing day ' + day, () => {
    const back = buildPacing50d({availableStock:stock, weightedVel:vel,
      shipments:loads.map(([daysUntilEta,qtyInTransit]) => ({daysUntilEta,qtyInTransit}))});
    const front = page().calcPacing({avail:stock,vel,pc:{ships:loads.map(([dEta,qty])=>({dEta,qty}))}});
    assert.equal(back.timeline50d[day-1].stock, expected);
    assert.equal(front.tl[day-1].stock, expected);
    assert.equal(front.safeV,back.safeTargetVel);
    if (day === 12) assert.equal(front.safeV,1);
  });
}

test('only rendered zero-order terms selected, clear does not copy all', () => {
  const app = page();
  app.dataRows = Array.from({length:180}, (_,i)=>({_k:i,q:'q'+i,ord:i===0?1:0}));
  runInNewContext(section('const candidates = S.enTab', 'const pickedCnt = curRows'), app);
  app.exportExactNegBulk();
  assert.equal(app.csv.length,149);
  assert.equal(app.csv[0].kw,'q1');
  assert.equal(app.csv.at(-1).kw,'q149');
  app.S.enPick = {};
  app.copyExactNegPicked();
  assert.equal(app.copied, undefined);
});

test('reported zero is not replaced by an older positive margin', () => {
  const app = page(), p = product(30,8);
  p.w.d7 = {...p.w.d7, hasOp:true, preM:0};
  app.DATA.us.products.push(p);
  const result = app.buildNewProductReactionModel().rows[0].ev;
  assert.equal(result.effPreM,0);
  assert.equal(result.sugAddQty,0);
});

test('allocation uses site deficits and conserves quantity', () => {
  const app = page();
  for (const [us,ca,expected] of [[100,200,400],[600,0,0],[0,0,300]]) {
    const split = app.splitByNeed(400, 600, .75, us, ca);
    assert.equal(split.us, expected);
    assert.equal(split.us+split.ca,400);
  }
});

test('no new Canadian order when CA stock already covers its share', () => {
  const app = page();
  app.DATA.us.products.push(product(30,8));
  app.DATA.ca.products.push({...product(0,8),avail:250});
  const e = app.buildNewProductReactionModel().rows[0].ev;
  assert.ok(e.sugAddQty>0);
  assert.equal(e.addCa,0);
  assert.equal(e.addUs,e.sugAddQty);
});

test('a known three-day campaign cannot trigger either reorder path', () => {
  const app = page();
  app.DATA.us.products.push({...product(30,8), observedDays:3});
  assert.equal(app.buildForecastModel().rows[0].actType,'prep');
  assert.equal(app.buildNewProductReactionModel().rows[0].ev.shipCode,'wait');
});
test('day 9 defaults to rolling seven days and holds a forced fourteen day forecast', () => {
  const app = page();
  app.DATA.us.products.push({...product(30,8), launchStage:'d14', observedDays:9});
  assert.equal(app.buildNewProductReactionModel().rows[0].ev.winDays,7);
  app.S.fc.earlyWin = 'd14';
  assert.equal(app.buildNewProductReactionModel().rows[0].ev.shipCode,'wait');
});
test('FBM uses the net window once, retaining raw profit for other views', () => {
  const app = page(), p = product(30,8);
  Object.assign(p.w.d7,{hasOp:true,netPreM:-2,op:90,netOp:45});
  app.DATA.us.products.push(p);
  const e = app.buildNewProductReactionModel().rows[0].ev;
  assert.equal(e.effPreM,-2);
  assert.equal(e.sugAddQty,0);
  assert.equal(app.buildForecastModel().rows[0].realized30Usd,45);
  assert.equal(p.w.d30.op,90);
});
