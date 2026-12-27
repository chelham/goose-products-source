import test from 'node:test';
import assert from 'node:assert/strict';
import {queryHistory} from '../server/backtest.mjs';
const asin='B000000001';
const input={start:'2025-12-20',end:'2026-01-19',items:[{us:asin,ca:asin}],store:'Giga'};
function mock(calls,fbm=0) {
  return {
    client:{isConfigured:()=>true},
    getShops:async()=>['US','CA'].map(country=>({country,alias:'Giga '+country,sid:country,currency:country==='US'?'USD':'CAD'})),
    fetchAllProductPerformance:async q=>{
      calls.push(q);
      const n=1+(Date.parse(q.endDate)-Date.parse(q.startDate))/86400000;
      return [{asin,volume:n,amount:n*20,sessions_total:n*10,impressions:n*100,clicks:n*2,nature_order_items:n,spend:n*2}];
    },
    fetchOrderProfitList:async q=>{
      const n=1+(Date.parse(q.endDate)-Date.parse(q.startDate))/86400000;
      return [{asin_list:[asin],sids:['US'],gross_profit:n*4,amount:n*20,mfn_volume:n*fbm,spend:n*2}];
    },
  };
}
const query=(s,x={})=>queryHistory(s,{...input,...x},'2026-03-01');
test('inclusive dates, no duplicated segment boundary, US/CA totals and window metrics',async()=>{
  const calls=[];
  const [r]=await query(mock(calls));
  assert.equal(r.total,62);
  assert.deepEqual(r.values[0],[7,7,70,700,2,100,10,30]);
  assert.deepEqual(calls.filter(c=>c.sid==='US').map(c=>[c.startDate,c.endDate]),[
    [input.start,'2025-12-26'],[input.start,'2026-01-02'],[input.start,'2026-01-18'],['2026-01-19',input.end]]);
});
test('same cohort reuses report pages, missing ASIN is not zero',async()=>{
  const calls=[];
  const rows=await query(mock(calls),{items:[...input.items,{us:'B000000002',ca:'B000000002'}]});
  assert.equal(calls.length,8);
  assert.match(rows[1].error,/无记录/);
});
test('FBM needs shipping, US only never queries CA',async()=>{
  const svc=mock([],1);
  assert.match((await query(svc))[0].error,/FBM/);
  const calls=[];
  const [r]=await query(mock(calls,1),{freight:3,usOnly:true});
  assert.equal(r.values[0][7],15);
  assert.equal(r.total,31);
  assert.ok(calls.every(q=>q.sid==='US'));
});
test('reject invalid dates and credentials before reports',async()=>{
  const calls=[],s=mock(calls);
  await assert.rejects(query(s,{end:'2026-03-02'}),/周期/);
  s.client.isConfigured=()=>false;
  await assert.rejects(query(s),/配置/);
  assert.equal(calls.length,0);
});
