import test from 'node:test';
import assert from 'node:assert/strict';
import { GooseDataService } from '../server/dataService.mjs';

// Avoid live credentials, schedulers and writes to the user's data directory.
function mock(action) {
  return Object.assign(Object.create(GooseDataService.prototype), {
    client:{action}, cache:{}, inflight:new Map(),
  });
}
const rows = Array.from({length:200},(_,i)=>({campaign_id:i+1,ad_group_id:i+1}));
test('campaign pages continue past 200 and keep legitimate 100% campaigns',async()=>{
  const svc=mock(async (name,{page})=>({data:page===1 ? rows : [{campaign_id:201,spends_percent:'100%'}]}));
  assert.equal((await svc.fetchCampaignReport({profileId:1})).length,201);
});
test('ad groups advance by offset',async()=>{
  const svc=mock(async (name,{offset})=>({list:offset===0 ? rows : [{ad_group_id:201}]}));
  assert.equal((await svc.fetchAdGroupReport({profileId:1})).length,201);
});
test('repeated pages abort instead of duplicating',async()=>{
  await assert.rejects(mock(async()=>rows).fetchCampaignReport({profileId:1}),/重复/);
});
test('failed second shipment page preserves previous cache',async()=>{
  const svc=mock(async (tool,{offset})=>{
    if(offset==='0') return rows;
    throw new Error('page failed');
  });
  const prev={list:[{shipment_id:3}]};
  svc.cache.shipmentsCache=prev;
  await assert.rejects(svc.fetchOpenShipments(true,[1]),/page failed/);
  assert.equal(svc.cache.shipmentsCache,prev);
});
test('malformed report is distinct from a valid empty result',async()=>{
  await assert.rejects(mock(async()=>({error:'bad'})).fetchAllFbaValid(),/格式异常/);
  assert.deepEqual(await mock(async()=>({list:[]})).fetchAllFbaValid(),[]);
});
test('failed profit page does not silently change reporting dates',async()=>{
  const svc=mock(async(tool,{offset})=>{
    if(offset==='0') return {list:rows};
    throw new Error('profit page');
  });
  await assert.rejects(svc.fetchOrderProfitList({sid:1,startDate:'2026-12-01',endDate:'2026-12-07'}),/profit page/);
});

import { analyzeCampaignsMultiWindow } from '../server/opsEngine.mjs';
import { DEFAULT_CONFIG } from '../server/configStore.mjs';
test('analysis keeps a real 100% campaign and excludes the summary', () => {
  const result = analyzeCampaignsMultiWindow({config: DEFAULT_CONFIG, camp30:[
    {campaign_id:1,spends_percent:'100%',spends:23},
    {campaign_id:'0',spends_percent:'100%',spends:23}
  ]});
  assert.equal(result.length,1);
  assert.equal(result[0].w.d30.spends,23);
});
