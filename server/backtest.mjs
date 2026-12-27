// Explicit user action only. All credentials and raw reports stay on the server.
const DAY = 86400000;
function date(s) {
  const t = Date.parse(s + 'T00:00:00Z');
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0,10) !== s) throw Error('日期无效');
  return t;
}
const ymd = t => new Date(t).toISOString().slice(0,10);
function number(x, label) {
  if (x == null || !String(x).trim() || !Number.isFinite(Number(x))) throw Error('缺少' + label);
  return Number(x);
}
function match(rows, asin, label) {
  const hits = rows.filter(r => (r.asin || r.relation_key || r.asin_list?.[0] || r.asins?.[0]?.asin) === asin);
  if (hits.length !== 1) throw Error(label + (hits.length ? '匹配多行' : '无记录'));
  return hits[0];
}
function metrics(p, op, ca, freight) {
  if (op.sids?.length !== 1 || op.asin_list?.length > 1 || op.asins?.length > 1) throw Error('利润行合并了多个店铺或款式');
  const vol = number(p.volume,'销量');
  const impr = number(p.impressions,'曝光');
  const amt = number(p.amount,'销售额');
  const spend = Math.abs(number(p.spend ?? op.spend ?? (p.ads_sp_cost != null ?
    ['ads_sp_cost','ads_sd_cost','shared_ads_sb_cost','shared_ads_sbv_cost'].reduce((s,k)=>s+Number(p[k]||0),0) : null),'广告费'));
  const nat = p.nature_order_items ?? (vol ? Math.max(0,vol-number(p.ad_order_quantity,'自然订单')) : 0);
  const mfn = number(op.mfn_volume ?? (Number(op.afn_volume)===Number(op.volume) ? 0 : null),'FBM件数');
  if (mfn && !(Number(freight)>0 && Number.isFinite(Number(freight)))) throw Error('含FBM，请填当期每件运费（美元）');
  const revenue = Number(mfn ? op.net_amount : op.amount) || Number(op.amount) || amt;
  if (!(revenue>0 && amt>0)) throw Error('无有效销售额');
  const ad = Math.abs(Number(op.spend)) ||
    ['ads_sp_cost','ads_sd_cost','shared_cost_of_advertising'].reduce((s,k)=>s+Math.abs(Number(op[k]||0)),0) || spend;
  const gross = number(op.gross_profit,'订单利润') + ad - (mfn ? mfn*Number(freight) : 0);
  const pct = (v,d) => Math.round(1000*v/d)/10;
  return [vol,ca,number(p.sessions_total ?? p.sessions,'访客'),impr,
    impr ? Math.round(10000*number(p.clicks,'点击')/impr)/100 : 0,
    vol ? Math.min(100,pct(number(nat,'自然订单'),vol)) : 0,pct(spend,amt),pct(gross,revenue)];
}

export async function queryHistory(service, input, today) {
  const {start,end,store,items,usOnly,freight} = input;
  const first=date(start), last=date(end);
  if (last>=date(today) || last-first<14*DAY || last-first>365*DAY) throw Error('请选择已结束的15至366天周期');
  if (!['Giga','InGozen'].includes(store) || !Array.isArray(items) || !items.length || items.length>100 ||
      items.some(x=>!x || !/^[A-Z0-9]{10}$/.test(x.us) || (!usOnly && !/^[A-Z0-9]{10}$/.test(x.ca)))) throw Error('请检查店铺及美加ASIN');
  if (!service.client.isConfigured()) throw Error('请先在工作台配置领星 MCP');
  const shops=await service.getShops(false);
  function find(country) {
    const hits=shops.filter(s=>s.country===country && s.alias.toLowerCase().includes(store.toLowerCase()));
    if (hits.length!==1) throw Error(store+' '+country+' 授权店铺无法唯一匹配');
    return hits[0];
  }
  const us=find('US'), ca=usOnly?null:find('CA');
  const perf=(shop,a,b)=>service.fetchAllProductPerformance({sid:shop.sid,currency:shop.currency,startDate:ymd(a),endDate:ymd(b)});
  const windows=[];
  for (const n of [7,14]) {
    const until=first+(n-1)*DAY;
    windows.push({
      us:await perf(us,first,until),ca:ca?await perf(ca,first,until):null,
      profit:await service.fetchOrderProfitList({sid:us.sid,currency:'USD',startDate:start,endDate:ymd(until)})
    });
  }
  // Non-overlapping intervals keep seasonal totals within the report window limit.
  const parts=[];
  for(let a=first;a<=last;a+=30*DAY) {
    const b=Math.min(last,a+29*DAY);
    parts.push({us:await perf(us,a,b),ca:ca?await perf(ca,a,b):null});
  }
  return items.map(({us:asin,ca:caAsin})=>{
    try {
      const caQty=w=>w.ca ? number(match(w.ca,caAsin,'加拿大销量').volume,'加拿大销量') : 0;
      const values=windows.map(w=>metrics(match(w.us,asin,'美国表现'),match(w.profit,asin,'美国利润'),caQty(w),freight));
      const total=parts.reduce((sum,w)=>sum+number(match(w.us,asin,'美国分段销量').volume,'美国销量')+caQty(w),0);
      return {asin,total,values};
    } catch(e) {return {asin,error:e.message};}
  });
}
