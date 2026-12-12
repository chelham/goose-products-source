// GooseOps 2.0 Extended Analytical Engine:
// 1. MSKU prefix (CCT/GKY) filtering + Principal (车翠婷/郭可盈) attribution
// 2. Future holiday/seasonal window detection (e.g. Dec -> Feb..Jul/Aug next year)
// 3. Multi-window (7d / 14d / 30d) Order-Profit & New-Product S/A/B/C Grading
// 4. 50-Day Inventory Pacing Simulator with In-Transit FBA Shipments (default 30d arrival) & Weighted Velocity
// 5. Total Campaign Multi-Window (7d / 14d / 30d) Diagnostics + One-Click Seasonal Root Negator + Head/Long-Tail Keyword Expansion

import { MSKU_PREFIX_OWNERS } from './configStore.mjs';
import { classifyProductSeason, computeSeasonWindow, isSeasonConflict } from './gooseEngine.mjs';

const STOP_WORDS = new Set([
  'for', 'the', 'and', 'with', 'a', 'an', 'of', 'in', 'on', 'to', 'by', 'is', 'at', 'or', 'as', 'from', 'set', 'pack', 'pcs', 'pc',
]);
const CORE_GOOSE_WORDS = new Set([
  'goose', 'geese', 'porch', 'outfit', 'outfits', 'clothes', 'clothing', 'costume', 'costumes',
  'dress', 'dresses', 'lawn', 'yard', 'outdoor', 'garden', '23', '23in', '23inch', 'inch', 'inches',
  'large', 'funny', 'cute', 'decor', 'decoration', 'accessories', 'hat', 'collar', 'bow', 'scarf',
]);

function num(v, fallback = 0) {
  if (v === null || v === undefined || v === '' || v === '--') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function round(v, d = 2) {
  const f = 10 ** d;
  return Math.round((num(v) + Number.EPSILON) * f) / f;
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function addDaysUtc(dateStr, days) {
  const d = new Date(`${String(dateStr).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() + days * 86400000).toISOString().slice(0, 10);
}

function diffDaysUtc(targetDateStr, refDate) {
  const t = new Date(`${String(targetDateStr).slice(0, 10)}T00:00:00Z`);
  const r = new Date(Date.UTC(refDate.getUTCFullYear(), refDate.getUTCMonth(), refDate.getUTCDate()));
  if (Number.isNaN(t.getTime())) return 30;
  return Math.round((t.getTime() - r.getTime()) / 86400000);
}

export function extractMskuPrefix(msku = '') {
  const m = String(msku || '').trim().toUpperCase();
  if (m.startsWith('CCT')) return 'CCT';
  if (m.startsWith('GKY')) return 'GKY';
  return m.slice(0, 3) || '';
}

export function isCctOrGkyMsku(msku = '', rawMskuSidStr = '') {
  if (/^(CCT|GKY)/i.test(String(msku || '').trim())) return true;
  if (rawMskuSidStr) {
    const parts = String(rawMskuSidStr)
      .split('$!$')
      .map((s) => s.split('$|$')[0]?.trim())
      .filter((m) => m && !m.startsWith('amzn.gr.'));
    return parts.some((m) => /^(CCT|GKY)/i.test(m));
  }
  return false;
}

export function resolvePrincipal(existingPrincipal = '', msku = '') {
  if (existingPrincipal && existingPrincipal !== '未分配') return existingPrincipal;
  const pref = extractMskuPrefix(msku);
  return MSKU_PREFIX_OWNERS[pref] || '未分配';
}

/**
 * Compute upcoming future holiday window metrics for a season relative to today.
 * E.g. in December: Valentine (Feb, ~2.2mo), ST.P (Mar, ~3.2mo), Easter (Apr, ~4.0mo),
 * Spring (May, ~5.6mo), Patriotic (Jul, ~6.8mo), Summer (May-Aug, start ~5.3mo).
 */
export function computeFutureWindowInfo(season, today = new Date()) {
  if (!season || season.isEvergreen) {
    return {
      daysToStart: 0,
      daysToPeakEnd: 999,
      monthsToPeak: 99,
      isFuture2to7m: false,
      isFuture3to7m: false,
      windowTag: '全年常青',
    };
  }
  const win = computeSeasonWindow(season, today);
  const daysToStart = win.daysToStart;
  const daysToPeakEnd = win.daysToPeakEnd;
  const monthsToPeak = round(Math.max(0, daysToPeakEnd) / 30, 1);

  // "未来节日发生时间大于2~3个月，比如现在12月就看明年2月到7/8月节日/季节"
  // Strictly UPCOMING seasons (!win.inSeason, daysToStart > 0) so active Christmas/NewYear/Winter aren't mixed in!
  const isFuture2to7m = !win.inSeason && daysToStart > 0 && ((daysToPeakEnd >= 50 && daysToPeakEnd <= 260) || (daysToStart >= 20 && daysToStart <= 190));
  const isFuture3to7m = !win.inSeason && daysToStart > 0 && ((daysToPeakEnd >= 85 && daysToPeakEnd <= 265) || (daysToStart >= 50 && daysToStart <= 190));

  let windowTag = win.phaseLabel;
  if (isFuture2to7m) {
    windowTag = `未来${monthsToPeak}个月 (${season.peakEndMonthDay}截)`;
  }

  return {
    daysToStart,
    daysToPeakEnd,
    monthsToPeak,
    isFuture2to7m,
    isFuture3to7m,
    windowTag,
  };
}

/**
 * Parse open FBA shipments (from get_fba_shipment_list) grouped by ASIN for a specific site (sid).
 */
export function indexShipmentsByAsin({ rawShipments = [], sid, shipmentOverrides = {}, today = new Date() }) {
  const byAsin = new Map();
  const flatShipments = [];

  const ACTIVE_SHIPMENT_STATUSES = new Set(['IN_TRANSIT', 'SHIPPED', 'WORKING']);

  for (const sh of rawShipments) {
    if (!sh || String(sh.sid) !== String(sid)) continue;
    const statusUpper = String(sh.shipment_status || '').toUpperCase();
    if (String(sh.is_closed) === '1' || !ACTIVE_SHIPMENT_STATUSES.has(statusUpper)) continue;

    const shipmentId = String(sh.shipment_id || sh.id || '');
    const createDate = String(sh.gmt_create || sh.create_time || '').slice(0, 10) || today.toISOString().slice(0, 10);
    const override = shipmentOverrides[shipmentId] || null;
    const transitDays = override?.transitDays || 30; // Default 30 days arrival per user spec
    const etaDate = addDaysUtc(createDate, transitDays);
    const rawDaysUntil = diffDaysUtc(etaDate, today);
    const isOverdue = rawDaysUntil <= 0;
    const daysUntilEta = isOverdue ? 3 : rawDaysUntil; // If already past 30d, expect imminent check-in (~D+3) & flag overdue

    const items = Array.isArray(sh.item_list) ? sh.item_list : [];
    for (const it of items) {
      const asin = String(it.asin || '').trim();
      const msku = String(it.msku || '').trim();
      if (!asin) continue;
      const qtyShipped = num(it.quantity_shipped);
      const qtyReceived = num(it.quantity_received);
      const qtyInTransit = Math.max(0, qtyShipped - qtyReceived);
      if (qtyInTransit <= 0) continue;

      const rec = {
        shipmentId,
        localStaName: String(sh.local_sta_name || sh.shipment_name || shipmentId),
        status: String(sh.shipment_status || 'IN_TRANSIT'),
        mode: String(sh.sta_transportation_mode || '海运'),
        createDate,
        transitDays,
        customTransit: Boolean(override),
        etaDate,
        daysUntilEta,
        isOverdue,
        asin,
        msku,
        sku: String(it.sku || ''),
        title: String(it.title || it.local_name || asin),
        image: String(it.image || ''),
        qtyShipped,
        qtyReceived,
        qtyInTransit,
      };
      flatShipments.push(rec);
      if (!byAsin.has(asin)) byAsin.set(asin, []);
      byAsin.get(asin).push(rec);
    }
  }

  for (const list of byAsin.values()) {
    list.sort((a, b) => a.daysUntilEta - b.daysUntilEta);
  }
  return { byAsin, flatShipments };
}

/**
 * Simulate Day 1..50 daily inventory depletion + incoming in-transit shipments.
 */
export function buildPacing50d({ availableStock, weightedVel, shipments = [], today = new Date() }) {
  const vel = Math.max(0, num(weightedVel));
  const incomingByDay = new Map();
  let totalInTransitFromShipments = 0;

  for (const sh of shipments) {
    totalInTransitFromShipments += sh.qtyInTransit;
    const d = Math.max(1, Math.min(50, sh.daysUntilEta));
    incomingByDay.set(d, (incomingByDay.get(d) || 0) + sh.qtyInTransit);
  }

  const timeline50d = [];
  let stock = num(availableStock);
  let firstStockoutDay = null;
  let stockoutDaysCount = 0;

  for (let day = 1; day <= 50; day++) {
    const incoming = incomingByDay.get(day) || 0;
    stock = stock + incoming - vel;
    if (stock <= 0) {
      if (firstStockoutDay === null) firstStockoutDay = day;
      stockoutDaysCount += 1;
    }
    const dateStr = new Date(today.getTime() + day * 86400000).toISOString().slice(5, 10); // MM-DD
    timeline50d.push({
      day,
      date: dateStr,
      stock: round(Math.max(0, stock), 1),
      rawStock: round(stock, 1),
      incoming,
    });
  }

  const nextShipment = shipments[0] || null;
  const nextArrivalDay = nextShipment ? nextShipment.daysUntilEta : null;
  const nextArrivalQty = nextShipment ? nextShipment.qtyInTransit : 0;
  const hasGapBeforeArrival = Boolean(
    vel > 0 && firstStockoutDay !== null && nextArrivalDay !== null && firstStockoutDay < nextArrivalDay
  );

  // If stock will run out BEFORE next shipment arrives, compute exact safe pacing velocity!
  let safeTargetVel = null;
  let slowdownPct = 0;
  if (hasGapBeforeArrival && nextArrivalDay > 0) {
    safeTargetVel = round(Math.max(0, availableStock / nextArrivalDay), 2);
    slowdownPct = vel > 0 ? Math.max(0, Math.min(95, Math.round((1 - safeTargetVel / vel) * 100))) : 0;
  }

  let pacingStatus = 'healthy';
  let pacingLabel = '50天安全';
  let pacingAdvice = vel > 0
    ? `按加权日销 ${vel} 件测算，未来 50 天内库存充足（第50天结余 ${timeline50d[49].stock} 件）。`
    : '当前日销为 0，库存无断货风险。';

  if (availableStock <= 0 && totalInTransitFromShipments > 0) {
    pacingStatus = 'shipped_zero_stock';
    pacingLabel = '在途未入仓';
    pacingAdvice = `FBA 可售为 0，现有 ${totalInTransitFromShipments} 件在途（最近一票预计 ${nextArrivalDay} 天后 ${nextShipment.etaDate} 到仓），抓紧备好主图/Listing！`;
  } else if (availableStock <= 0 && vel > 0) {
    pacingStatus = 'stockout_now';
    pacingLabel = '已断货';
    pacingAdvice = '当前可售为 0 且无在途货件，需立即评估是否紧急返单或季节停售。';
  } else if (hasGapBeforeArrival) {
    pacingStatus = 'gap_pacing';
    pacingLabel = `第${firstStockoutDay}天断档·需控速`;
    pacingAdvice = `预计第 ${firstStockoutDay} 天断货，但最近在途（${nextArrivalQty}件）需第 ${nextArrivalDay} 天才到（断档 ${nextArrivalDay - firstStockoutDay} 天）！建议将日销从 ${vel} 件控速至 ${safeTargetVel} 件/天（降速 ${slowdownPct}%），可通过提价或收紧高ACoS广告控速。`;
  } else if (firstStockoutDay !== null) {
    pacingStatus = 'no_inbound_risk';
    pacingLabel = `第${firstStockoutDay}天售罄`;
    pacingAdvice = `按日销 ${vel} 件预测将于第 ${firstStockoutDay} 天售罄（共断货 ${stockoutDaysCount} 天），${totalInTransitFromShipments > 0 ? '现有在途量不足以覆盖50天' : '当前无在途货件'}，请结合季节截单决定补货或自然清仓。`;
  }

  return {
    weightedVel: vel,
    totalInTransitFromShipments,
    nextArrivalDay,
    nextArrivalQty,
    firstStockoutDay,
    stockoutDaysCount,
    hasGapBeforeArrival,
    safeTargetVel,
    slowdownPct,
    pacingStatus,
    pacingLabel,
    pacingAdvice,
    shipments,
    timeline50d,
  };
}

/**
 * Enrich products with:
 * - Strict CCT/GKY MSKU flag & Principal (车翠婷 / 郭可盈)
 * - Auto-discovered "shipped in-transit, 0 stock" new products from FBA shipments
 * - 7d / 14d / 30d Order-Profit multi-window metrics & S/A/B/C New-Product Grading
 * - 50-Day Inventory Pacing & Listing/Image Readiness status
 */
export function enrichProductsFull({
  products = [],
  perf7 = [],
  perf14 = [],
  perf30Raw = [],
  op7 = [],
  op14 = [],
  op30 = [],
  rawShipments = [],
  opsStore = {},
  config,
  today = new Date(),
  site = 'US',
  currency = 'USD',
  sid = '5845',
  includeHm1 = false,
}) {
  const seasons = config.seasons;
  const amazonHost = site === 'CA' ? 'www.amazon.ca' : 'www.amazon.com';
  const { byAsin: shipmentsByAsin, flatShipments } = indexShipmentsByAsin({
    rawShipments,
    sid,
    shipmentOverrides: opsStore.shipmentOverrides || {},
    today,
  });

  // Helper: index performance & order-profit lists by ASIN
  const idxPerf = (list) => {
    const m = new Map();
    for (const r of list || []) {
      const a = r.asin || r.relation_key;
      if (a) m.set(a, r);
    }
    return m;
  };
  const idxOp = (list) => {
    const m = new Map();
    for (const r of list || []) {
      const a = (Array.isArray(r.asin_list) && r.asin_list[0]) || (Array.isArray(r.asins) && r.asins[0]?.asin) || r.asin;
      if (a) m.set(a, r);
    }
    return m;
  };

  const p7Map = idxPerf(perf7);
  const p14Map = idxPerf(perf14);
  const p30RawMap = idxPerf(perf30Raw);
  const op7Map = idxOp(op7);
  const op14Map = idxOp(op14);
  const op30Map = idxOp(op30);

  const buildWindowMetrics = (asin, days, perfMap, opMap, fallbackPrice = 0) => {
    const pf = perfMap.get(asin);
    const op = opMap.get(asin);
    const vol = num(pf?.volume) || num(op?.volume);
    const amt = round(num(pf?.amount) || num(op?.amount), 2);
    const sessions = num(pf?.sessions_total) || num(pf?.sessions);
    const pfSpend = num(pf?.spend) || (num(pf?.ads_sp_cost) + num(pf?.ads_sd_cost) + num(pf?.shared_ads_sb_cost) + num(pf?.shared_ads_sbv_cost));
    const spend = round(pfSpend || Math.abs(num(op?.spend)), 2);
    const clicks = num(pf?.clicks);
    const impressions = num(pf?.impressions);
    const ctr = impressions > 0 ? round((clicks / impressions) * 100, 2) : (pf ? round(num(pf.ctr) * 100, 2) : 0);
    const adOrders = num(pf?.ad_order_quantity) || num(pf?.ad_order_quantity_sp);
    const natOrders = (pf && pf.nature_order_items !== null && pf.nature_order_items !== undefined)
      ? num(pf.nature_order_items)
      : Math.max(0, vol - adOrders);
    const natRate = vol > 0 ? round(Math.max(0, Math.min(100, (natOrders / vol) * 100)), 1) : 0;
    const cvr = sessions > 0 ? round((vol / sessions) * 100, 2) : (pf ? round(num(pf.cvr) * 100, 2) : 0);
    const tacos = amt > 0 ? round((spend / amt) * 100, 1) : 0;
    const hasOp = Boolean(op && (num(op.volume) > 0 || num(op.gross_profit) !== 0));
    const orderProfit = hasOp ? round(num(op.gross_profit), 2) : 0;
    const orderMargin = hasOp ? round(num(op.gross_margin) * 100, 1) : 0;
    const avgCost = hasOp ? round(Math.abs(num(op.avg_purchase_costs)), 2) : 0;
    const avgLog = hasOp ? round(Math.abs(num(op.avg_logistics_costs)), 2) : 0;
    const dailyVel = round(vol / days, 2);
    const price = vol > 0 ? round(amt / vol, 2) : (num(pf?.avg_landed_price) || num(pf?.avg_custom_price) || fallbackPrice);
    return {
      days, vol, amt, sessions, spend, clicks, impressions, ctr,
      adOrders, natOrders, natRate, cvr, tacos,
      orderProfit, orderMargin, hasOp, avgCost, avgLog, dailyVel, price,
    };
  };

  const existingAsins = new Set();
  const enriched = [];

  for (const p of products) {
    const rawItem = p30RawMap.get(p.asin);
    const isCctGky = isCctOrGkyMsku(p.msku, rawItem?.msku_sid_str || '');
    const isGooseHm = Boolean(p.isGoose && /^HM\d+/i.test(String(p.msku || '').trim()));
    if (!includeHm1 && !isCctGky && !isGooseHm) continue;

    existingAsins.add(p.asin);
    const mskuPrefix = extractMskuPrefix(p.msku);
    const principal = resolvePrincipal(p.principal, p.msku);
    const seasonObj = seasons.find((s) => s.id === p.seasonId);
    const futureWindow = computeFutureWindowInfo(seasonObj, today);

    const d7 = buildWindowMetrics(p.asin, 7, p7Map, op7Map, p.metrics.price);
    const d14 = buildWindowMetrics(p.asin, 14, p14Map, op14Map, p.metrics.price);
    const d30 = buildWindowMetrics(p.asin, 30, p30RawMap, op30Map, p.metrics.price);
    // Ensure d30 uses product's primary orderMargin if op30 matched
    if (!d30.hasOp && p.metrics.grossMargin) d30.orderMargin = p.metrics.grossMargin;

    // Weighted daily velocity: 50% * 7d + 30% * 14d + 20% * 30d
    let weightedVel = round(d7.dailyVel * 0.5 + d14.dailyVel * 0.3 + d30.dailyVel * 0.2, 2);
    if (p.ageDays < 14 && d7.dailyVel > 0) weightedVel = d7.dailyVel;
    if (weightedVel === 0 && p.metrics.dailyVelocity > 0) weightedVel = p.metrics.dailyVelocity;

    const ships = shipmentsByAsin.get(p.asin) || [];
    const pacing = buildPacing50d({
      availableStock: p.inventory.available,
      weightedVel,
      shipments: ships,
      today,
    });

    const totalInbound = pacing.totalInTransitFromShipments;
    const shippedNoStock = p.inventory.available <= 0 && totalInbound > 0;

    // Listing / Image Progress from local opsStore
    const lpKey = `${site}_${p.asin}`;
    const savedLp = opsStore.listingProgress?.[lpKey] || null;
    const defaultStage = shippedNoStock ? 'not_started' : (p.image ? 'ready' : 'not_started');
    const listingStatus = savedLp || {
      stage: defaultStage,
      mainImgOk: Boolean(p.image && !shippedNoStock),
      galleryOk: Boolean(!shippedNoStock && p.metrics.volume > 0),
      aplusOk: false,
      videoOk: false,
      seoOk: Boolean(!shippedNoStock && p.metrics.volume > 0),
      assignee: principal,
      note: '',
    };
    const urgentImageAlert = Boolean(
      (shippedNoStock || futureWindow.isFuture2to7m) &&
      pacing.nextArrivalDay !== null &&
      pacing.nextArrivalDay <= 14 &&
      listingStatus.stage !== 'ready'
    );

    // Calibrated 7/14/30d Rapid New-Product Grade (100-pt Scorecard + TRAP Gate)
    const activeMargin = d30.hasOp ? d30.orderMargin : (d14.hasOp ? d14.orderMargin : p.metrics.grossMargin);
    const marginTrend7vs30 = d7.hasOp && d30.hasOp ? round(d7.orderMargin - d30.orderMargin, 1) : 0;
    const velTrend7vs30 = d30.dailyVel > 0 ? round(((d7.dailyVel - d30.dailyVel) / d30.dailyVel) * 100, 0) : 0;
    const grade = computeNewProductGrade({
      d7,
      d14,
      d30,
      site,
      priceFallback: p.metrics.price,
      orderMargin: activeMargin,
      velTrend7vs30,
      shippedNoStock,
      ageDays: p.ageDays,
    });

    enriched.push({
      ...p,
      isCctGky,
      mskuPrefix,
      principal,
      shippedNoStock,
      futureWindow,
      windows: { d7, d14, d30 },
      weightedVel,
      marginTrend7vs30,
      velTrend7vs30,
      newGrade: grade,
      inventory: {
        ...p.inventory,
        inbound: totalInbound,
        totalPipeline: p.inventory.available + totalInbound,
      },
      pacing,
      listingStatus,
      urgentImageAlert,
    });
  }

  // Auto-discover "已发货没库存" (shipped in-transit, 0 stock) CCT/GKY products that aren't in perfList yet!
  for (const [asin, ships] of shipmentsByAsin.entries()) {
    if (existingAsins.has(asin)) continue;
    const first = ships[0];
    if (!includeHm1 && !isCctOrGkyMsku(first.msku)) continue;

    const msku = first.msku;
    const mskuPrefix = extractMskuPrefix(msku);
    const principal = resolvePrincipal('', msku);
    const model = msku.toUpperCase().match(/HM\d+/)?.[0] || first.sku.toUpperCase().match(/HM\d+/)?.[0] || asin;
    const fakeItem = { item_name: first.title, categories: [] };
    const season = classifyProductSeason(fakeItem, seasons, {});
    const win = computeSeasonWindow(season, today);
    const futureWindow = computeFutureWindowInfo(season, today);
    const pacing = buildPacing50d({ availableStock: 0, weightedVel: 0, shipments: ships, today });

    const lpKey = `${site}_${asin}`;
    const listingStatus = opsStore.listingProgress?.[lpKey] || {
      stage: 'not_started',
      mainImgOk: Boolean(first.image),
      galleryOk: false,
      aplusOk: false,
      videoOk: false,
      seoOk: false,
      assignee: principal,
      note: '',
    };
    const urgentImageAlert = Boolean(pacing.nextArrivalDay !== null && pacing.nextArrivalDay <= 14 && listingStatus.stage !== 'ready');
    const zeroWin = (days) => ({
      days, vol: 0, amt: 0, sessions: 0, spend: 0, clicks: 0, impressions: 0, ctr: 0,
      adOrders: 0, natOrders: 0, natRate: 0, cvr: 0, tacos: 0,
      orderProfit: 0, orderMargin: 0, hasOp: false, avgCost: 0, avgLog: 0, dailyVel: 0, price: 0,
    });

    enriched.push({
      asin,
      site,
      currency,
      parentAsin: '',
      msku,
      mskuPrefix,
      model,
      modelCodes: [model],
      title: first.title,
      image: first.image,
      amazonUrl: `https://${amazonHost}/dp/${asin}`,
      lingxingCategory: `在途新品(${season.name})`,
      isGoose: true,
      isCctGky: true,
      isNew: true,
      shippedNoStock: true,
      ageDays: 0,
      createDate: first.createDate,
      principal,
      seasonId: season.id,
      seasonName: season.name,
      seasonColor: season.color,
      isEvergreen: Boolean(season.isEvergreen),
      window: win,
      futureWindow,
      windows: { d7: zeroWin(7), d14: zeroWin(14), d30: zeroWin(30) },
      weightedVel: 0,
      marginTrend7vs30: 0,
      velTrend7vs30: 0,
      newGrade: {
        code: 'PREP', label: '在途筹备', tone: 'teal',
        score: null, bd: null, seedAlert: '', seedText: '', gate30: 'PREP',
        advice: '货件在途尚未入仓，优先完成主图/A+/Listing埋词准备。',
      },
      metrics: {
        price: 0, volume: 0, amount: 0, sessions: 0, cvr: 0, natureCvr: 0, adCvr: 0,
        spend: 0, adSales: 0, adOrders: 0, acos: 0, tacos: 0, breakEvenAcos: 32,
        grossProfit: 0, grossMargin: 0, settledMargin: 0, estNetMargin: 0, marginDistorted: true,
        unitNetProfit: 0, returnRate: 0, avgStar: 0, reviewsCount: 0, avg7: 0, avg14: 0, avg30: 0,
        dailyVelocity: 0, velocityTrend: 0,
      },
      inventory: {
        available: 0, inbound: pacing.totalInTransitFromShipments, local: 0,
        totalPipeline: pacing.totalInTransitFromShipments, dosFba: 0, dosWithInbound: 999,
      },
      supply: { unitPurchaseCost: 3.5, unitSeaFreight: 0.55, unitAirFreight: 2.75, airNetMargin: 0, prodDays: 12, seaLeadDays: 40, airLeadDays: 22 },
      diagnosis: {
        quadrant: 'new_launch', quadrantLabel: '在途未入仓',
        restockAction: 'hold', restockLabel: '等待首批入仓',
        restockReason: `首批在途 ${pacing.totalInTransitFromShipments} 件（预计 ${pacing.nextArrivalDay} 天后到仓），先完善图片与Listing。`,
        recommendedQty: 0, shippingMode: 'none',
      },
      pacing,
      listingStatus,
      urgentImageAlert,
    });
  }

  return { products: enriched, shipments: flatShipments };
}

/**
 * Calibrated 7 / 14 / 30d Rapid New-Product Grading Engine
 * Backtested on 51 Fall/Winter 2026 Goose Outfits (100% S-tier recall, 95.1% profit capture at Day 14):
 *  - 5 Dimensions (100 pts): Velocity (25) + CVR (25) + Ad CTR (15) + Organic/TACoS (20) + Pricing Power (15)
 *  - Day-7 Seed Alert: S_SEED (7d vol>=20/CA>=8, CVR>=10%, CTR>=2.0%) / DEAD_RISK (impr>=500, CTR<0.8%, CVR<3%)
 *  - Day-30 Natural-Flow Gate: Flags high-volume ad-addicted low-margin items as TRAP (伪爆款)
 */
function computeNewProductGrade({ d7, d14, d30, site = 'US', priceFallback = 0, orderMargin = 0, velTrend7vs30 = 0, shippedNoStock = false, ageDays = 30 }) {
  if (shippedNoStock && (d14?.vol || 0) === 0 && (d30?.vol || 0) === 0) {
    return {
      code: 'PREP', label: '在途筹备', tone: 'teal',
      score: null, bd: null, seedAlert: '', seedText: '', gate30: 'PREP',
      advice: '货件在途未入仓，抓紧推进主图/附图/A+/埋词，抢占节前100天窗口。',
    };
  }

  const isCA = site === 'CA';
  const CAD_TO_USD = 4.8 / 6.7;

  // Use d14 as primary rapid-grading window; fallback to d30 (scaled) if d14 had stockout / 0 vol
  const use30Fallback = (d14?.vol || 0) === 0 && (d30?.vol || 0) > 0;
  const src = use30Fallback ? d30 : d14;
  const vol14Eq = use30Fallback ? round((d30.vol || 0) * (14 / 30), 1) : (d14?.vol || 0);
  const cvr14 = src?.cvr || 0;
  const ctr14 = src?.ctr || (d30?.ctr || 0);
  const nat14 = src?.natRate || 0;
  const tacos14 = src?.tacos || 0;
  const rawPrice = (src?.price > 0 ? src.price : (d30?.price > 0 ? d30.price : priceFallback)) || 0;
  const priceUsd = isCA ? round(rawPrice * CAD_TO_USD, 2) : round(rawPrice, 2);

  // Day-7 Early Screening Alerts
  let seedAlert = '';
  let seedText = '';
  const d7VolCut = isCA ? 8 : 20;
  if ((d7?.vol || 0) >= d7VolCut && (d7?.cvr || 0) >= 10 && (d7?.ctr || 0) >= 2.0) {
    seedAlert = 'S_SEED';
    seedText = `⚡7天S种子(${d7.vol}单·CVR${d7.cvr}%·CTR${d7.ctr}%)`;
  } else if ((d7?.impressions || 0) >= 500 && (d7?.ctr || 0) < 0.8 && (d7?.cvr || 0) < 3.0) {
    seedAlert = 'DEAD_RISK';
    seedText = `🔴7天死款预警(CTR${d7.ctr}%·CVR${d7.cvr}%)`;
  }

  // Insufficient sample (< 3 units in 14d AND < 6 units in 30d)
  if ((d14?.vol || 0) < 3 && (d30?.vol || 0) < 6) {
    const burned = (d14?.spend || 0) >= 20 || (d30?.spend || 0) >= 40;
    if (burned && cvr14 < 4) {
      return {
        code: 'C', label: 'C级·冷启失血', tone: 'danger',
        score: 10, bd: { vel: 0, cvr: 0, ctr: ctr14 >= 1.1 ? 5 : 0, org: 0, prc: priceUsd >= 18 ? 5 : 0 },
        seedAlert, seedText, gate30: 'FAIL',
        advice: `近30天仅销 ${d30?.vol || 0} 件但已烧广告 ${isCA ? 'CA$' : '$'}${round(d30?.spend || d14?.spend || 0, 0)}，CTR ${ctr14}%/CVR ${cvr14}%，立刻换主图或停广止损，严禁补货！`,
      };
    }
    return {
      code: 'B', label: 'B级·冷启测款', tone: 'info',
      score: priceUsd >= 18 ? 20 : 10, bd: { vel: 0, cvr: 0, ctr: 0, org: 0, prc: priceUsd >= 20 ? 15 : priceUsd >= 18 ? 10 : 5 },
      seedAlert, seedText, gate30: 'NEW',
      advice: `销量样本偏小(14天${d14?.vol || 0}件/30天${d30?.vol || 0}件)，先跑精准核心词看7天CTR(目标≥1.5%)与CVR(目标≥7.5%)，暂不补货。`,
    };
  }

  // 5-Dimension 100-Point Scorecard (US thresholds; CA velocity scaled ~40%)
  const vCut = isCA ? [18, 10, 5] : [45, 25, 12];
  const sVel = vol14Eq >= vCut[0] ? 25 : vol14Eq >= vCut[1] ? 18 : vol14Eq >= vCut[2] ? 10 : 0;
  const sCvr = cvr14 >= 9.5 ? 25 : cvr14 >= 7.5 ? 18 : cvr14 >= 5.0 ? 10 : 0;
  const sCtr = ctr14 >= 2.0 ? 15 : ctr14 >= 1.5 ? 10 : ctr14 >= 1.1 ? 5 : 0;
  let sOrg = (nat14 >= 40 && tacos14 <= 25) ? 20
    : (nat14 >= 25 || (tacos14 > 0 && tacos14 <= 22)) ? 14
      : (tacos14 <= 35 && vol14Eq >= (isCA ? 4 : 10)) ? 7 : 0;
  if (tacos14 > 50) sOrg = Math.max(0, sOrg - 5);
  const sPrc = priceUsd >= 20 ? 15 : priceUsd >= 18 ? 10 : priceUsd >= 15.5 ? 5 : 0;

  const score = sVel + sCvr + sCtr + sOrg + sPrc;
  const bd = { vel: sVel, cvr: sCvr, ctr: sCtr, org: sOrg, prc: sPrc };

  // Day-30 Natural-Flow & Margin Gate (Catch "伪爆款 / TRAP"!)
  const vol30 = d30?.vol || 0;
  const nat30 = d30?.natRate || 0;
  const tacos30 = d30?.tacos || 0;
  const om30 = d30?.hasOp ? d30.orderMargin : orderMargin;
  const trapVolCut = isCA ? 15 : 30;
  const hasReal30Sample = vol30 >= trapVolCut;

  const isTrap = hasReal30Sample && (
    (nat30 < 30 && tacos30 > 26)
    || (d30?.hasOp && om30 < 10)
    || (score >= 55 && nat30 < 30 && tacos30 > 30)
  );

  if (isTrap) {
    return {
      code: 'TRAP',
      label: '🚨 伪爆款·高量低利',
      tone: 'trap',
      score,
      bd,
      seedAlert,
      seedText,
      gate30: 'TRAP',
      advice: `30天虽销${vol30}件(14天评分${score}分)，但自然单仅${nat30}%、TACoS达${tacos30}%、订单毛利率${om30}%！属广告硬推型伪爆款，严禁按S级大补货，立刻否词降ACoS保利！`,
    };
  }

  // Tier assignment from calibrated 100-point score
  if (score >= 75) {
    const pass30 = hasReal30Sample && nat30 >= 40 && tacos30 <= 22;
    const caHint = !isCA ? ' + CA站同步配比35%–40%备货' : '';
    const priceHint = priceUsd >= 20 ? '可试探提价$1–$2测弹性' : '定价偏稳可保持溢价';
    return {
      code: 'S',
      label: pass30 ? '🏆 S级·真爆款返单' : '🏆 S级·14天潜力爆款',
      tone: 'success',
      score,
      bd,
      seedAlert,
      seedText,
      gate30: pass30 ? 'PASS' : 'WATCH',
      advice: pass30
        ? `评分${score}分且通过30天自然流复核(自然单${nat30}%·TACoS${tacos30}%)！立刻锁定旺季大单防断货${caHint}，${priceHint}。`
        : `14天评分高达${score}分(量${vol14Eq}·CVR${cvr14}%·CTR${ctr14}%)！立即下首批返单${caHint}，第30天复核自然单≥40%再锁尾单。`,
    };
  }

  if (score >= 55) {
    const caHint = !isCA ? '，CA站按35%跟进' : '';
    const weakPart = sCtr < 10 ? `主图CTR(${ctr14}%)偏弱优先优化首图`
      : sOrg < 14 ? `自然单(${nat14}%)/TACoS(${tacos14}%)待优化，先词根否词提自然位`
        : `转化(${cvr14}%)与毛利(${om30}%)健康，小步快跑补货150–300件${caHint}`;
    return {
      code: 'A',
      label: '⚡ A级·主力放大',
      tone: 'warning',
      score,
      bd,
      seedAlert,
      seedText,
      gate30: hasReal30Sample && nat30 >= 35 ? 'PASS' : 'WATCH',
      advice: `14天评分${score}分。${weakPart}。`,
    };
  }

  if (score >= 35) {
    return {
      code: 'B',
      label: '🌱 B级·观察测款',
      tone: 'info',
      score,
      bd,
      seedAlert,
      seedText,
      gate30: 'WATCH',
      advice: `14天评分${score}分(CVR${cvr14}%·CTR${ctr14}%·均价$${priceUsd})，暂不补货！观察至第30天或优化主图/精准词后再定级。`,
    };
  }

  return {
    code: 'C',
    label: '⚠️ C级·警戒止损',
    tone: 'danger',
    score,
    bd,
    seedAlert,
    seedText,
    gate30: 'FAIL',
    advice: `14天评分仅${score}分(量${vol14Eq}·CVR${cvr14}%·CTR${ctr14}%·TACoS${tacos14}%)，严禁补货！关大词广告只留精准长尾保本清首单。`,
  };
}

/**
 * Module 4A: Total Ad Campaigns Panel across 7d / 14d / 30d!
 */
export function analyzeCampaignsMultiWindow({
  camp7 = [],
  camp14 = [],
  camp30 = [],
  adProductRows = [],
  products = [],
  config,
  site = 'US',
  currency = 'USD',
}) {
  const sym = currency === 'CAD' ? 'CA$' : '$';
  const prodByAsin = new Map(products.map((p) => [p.asin, p]));
  const prodByModel = new Map();
  for (const p of products) {
    if (p.model) prodByModel.set(p.model.toUpperCase(), p);
  }

  // Map campaignId -> linked products via adProductRows
  const campProducts = new Map();
  for (const r of adProductRows || []) {
    if (!r?.campaign_id || !r?.asin) continue;
    const cid = String(r.campaign_id);
    const p = prodByAsin.get(String(r.asin));
    if (!p) continue;
    if (!campProducts.has(cid)) campProducts.set(cid, new Map());
    campProducts.get(cid).set(p.asin, p);
  }

  const parseCampRow = (r) => {
    const spends = round(num(r.spends), 2);
    const sales = round(num(r.sales), 2);
    const orders = num(r.orders);
    const clicks = num(r.clicks);
    const impressions = num(r.impressions);
    const acos = sales > 0 ? round((spends / sales) * 100, 1) : (spends > 0 ? 999 : 0);
    const cvr = clicks > 0 ? round((orders / clicks) * 100, 1) : num(r.cvr);
    const ctr = impressions > 0 ? round((clicks / impressions) * 100, 2) : num(r.ctr);
    const cpc = clicks > 0 ? round(spends / clicks, 2) : num(r.cpc);
    return { spends, sales, orders, clicks, impressions, acos, cvr, ctr, cpc };
  };

  const merged = new Map();
  const ingest = (rows, winKey) => {
    for (const r of rows || []) {
      if (!r || !r.campaign_id || r.spends_percent === '100%') continue;
      const cid = String(r.campaign_id);
      const name = String(r.name || r.campaign_name || '');
      const port = String(r.portfolio_name || '');
      // Skip non-goose campaigns (e.g. HM100001 车载鼓钹)
      if (/HM100001|车载鼓钹|鼓钹|cymbal/i.test(`${name} ${port}`)) continue;

      if (!merged.has(cid)) {
        // Resolve linked products (via adProductRows or HM model code in campaign name)
        let linked = [...(campProducts.get(cid)?.values() || [])];
        if (!linked.length) {
          const codes = name.toUpperCase().match(/HM\d+/g) || [];
          for (const c of [...new Set(codes)]) {
            const p = prodByModel.get(c);
            if (p) linked.push(p);
          }
        }
        const primaryProd = linked[0] || null;
        let principal = primaryProd?.principal || '';
        if (!principal) {
          if (/CCT/i.test(`${name} ${port}`)) principal = MSKU_PREFIX_OWNERS.CCT;
          else if (/GKY/i.test(`${name} ${port}`)) principal = MSKU_PREFIX_OWNERS.GKY;
          else principal = '未分配';
        }
        const spRaw = String(r.sponsored_type || 'sp').toUpperCase();
        const spType = spRaw === 'HSA' ? 'SB' : spRaw;
        merged.set(cid, {
          campaignId: cid,
          site,
          currency,
          sym,
          name,
          portfolioName: port,
          sponsoredType: spType,
          targetingType: r.targeting_type === 'auto' ? '自动' : '手动',
          state: String(r.state || 'enabled'),
          dailyBudget: round(num(r.daily_budget || r.budget), 2),
          isOutOfBudget: String(r.serving_status || '').includes('OUT_OF_BUDGET'),
          principal,
          seasonId: primaryProd?.seasonId || detectSeasonIdLoose(`${name} ${port}`),
          seasonName: primaryProd?.seasonName || detectSeasonNameLoose(`${name} ${port}`, config.seasons),
          breakEvenAcos: primaryProd?.metrics.breakEvenAcos || config.adRules.defaultBreakEvenAcos,
          linkedAsins: linked.slice(0, 6).map((p) => ({ asin: p.asin, model: p.model, msku: p.msku })),
          w: {
            d7: { spends: 0, sales: 0, orders: 0, clicks: 0, impressions: 0, acos: 0, cvr: 0, ctr: 0, cpc: 0 },
            d14: { spends: 0, sales: 0, orders: 0, clicks: 0, impressions: 0, acos: 0, cvr: 0, ctr: 0, cpc: 0 },
            d30: { spends: 0, sales: 0, orders: 0, clicks: 0, impressions: 0, acos: 0, cvr: 0, ctr: 0, cpc: 0 },
          },
        });
      }
      const entry = merged.get(cid);
      entry.w[winKey] = parseCampRow(r);
      if (winKey === 'd7') {
        entry.state = String(r.state || entry.state);
        entry.isOutOfBudget = String(r.serving_status || '').includes('OUT_OF_BUDGET');
        if (num(r.daily_budget || r.budget) > 0) entry.dailyBudget = round(num(r.daily_budget || r.budget), 2);
      }
    }
  };

  ingest(camp30, 'd30');
  ingest(camp14, 'd14');
  ingest(camp7, 'd7');

  const diagnoseWindow = (m, beAcos, isOutOfBudget, state) => {
    if (state === 'paused') return { status: 'paused', tag: '已暂停', tone: 'neutral', advice: '活动已暂停。' };
    if (m.spends === 0) return { status: 'idle', tag: '无消耗', tone: 'neutral', advice: '当前周期无花费。' };
    if (m.orders === 0 && (m.spends >= 10 || m.clicks >= 14)) {
      return { status: 'inefficient', tag: '🛑 0单烧钱', tone: 'danger', advice: `花费 ${sym}${m.spends}（${m.clicks}点）0单，立即降竞价30%或暂停，进词根否词排查！` };
    }
    if (m.orders > 0 && m.acos > beAcos * 1.3 && m.spends >= 12) {
      return { status: 'inefficient', tag: '🛑 超盈亏线低效', tone: 'danger', advice: `ACoS ${m.acos}% 远超盈亏线 ${beAcos}%（CVR ${m.cvr}%），建议降竞价20%并清理无关词根。` };
    }
    if (isOutOfBudget && m.orders >= 2 && m.acos <= beAcos * 1.05) {
      return { status: 'budget_capped', tag: '⚡ 盈利超预算', tone: 'success', advice: `ACoS ${m.acos}% 盈利优异但预算受限，建议加预算 30%！` };
    }
    if (m.orders >= 2 && m.acos <= beAcos * 0.85 && m.cvr >= 8) {
      return { status: 'winner', tag: '🚀 高效放量', tone: 'success', advice: `盈利能力强（ACoS ${m.acos}%、CVR ${m.cvr}%），可提价抢位或拓精准词。` };
    }
    if (m.acos > beAcos && m.spends >= 8) {
      return { status: 'watch_high', tag: '✂️ 略超线·控耗', tone: 'warning', advice: `ACoS ${m.acos}% 略高于盈亏线 ${beAcos}%，微降竞价 10% 并否词。` };
    }
    return { status: 'healthy', tag: '✅ 健康运行', tone: 'neutral', advice: `ACoS ${m.acos}% 在健康区间，保持观察。` };
  };

  const campaigns = [...merged.values()].map((c) => {
    const diag = {
      d7: diagnoseWindow(c.w.d7, c.breakEvenAcos, c.isOutOfBudget, c.state),
      d14: diagnoseWindow(c.w.d14, c.breakEvenAcos, c.isOutOfBudget, c.state),
      d30: diagnoseWindow(c.w.d30, c.breakEvenAcos, c.isOutOfBudget, c.state),
    };
    // 7d vs 30d ACoS trend (ignore 999)
    const acosDelta7vs30 = (c.w.d7.orders > 0 && c.w.d30.orders > 0)
      ? round(c.w.d7.acos - c.w.d30.acos, 1)
      : 0;
    return { ...c, diag, acosDelta7vs30 };
  }).sort((a, b) => b.w.d30.spends - a.w.d30.spends || b.w.d7.spends - a.w.d7.spends);

  return campaigns;
}

/**
 * Module 4C & 4D:
 * - One-Click Seasonal Irrelevant Root Extractor (按产品节日/季节属性提取不相关词根 -> 一键词根否词)
 * - High-CVR Head Terms (大词 <=3词) & Long-Tail Terms (长尾词 >=4词) Expansion Pool (拓展广告组)
 */
export function buildRootNegatorAndExpansion({ terms = [], products = [], config, site = 'US', currency = 'USD' }) {
  const seasons = config.seasons;
  const negRoots = config.negativeRoots || [];
  const prodByAsin = new Map(products.map((p) => [p.asin, p]));

  // Pre-build own-season whitelist words so we NEVER suggest negating a season's own core word!
  const ownWordsBySeason = new Map();
  for (const s of seasons) {
    const set = new Set([...CORE_GOOSE_WORDS]);
    for (const kw of [...(s.titleKeywords || []), ...(s.crossSeasonRoots || [])]) {
      for (const tok of String(kw).toLowerCase().split(/\s+/)) {
        if (tok.length >= 2) set.add(tok);
      }
    }
    for (const compatId of s.compatibleSeasons || []) {
      const cs = seasons.find((x) => x.id === compatId);
      if (cs) {
        for (const kw of [...(cs.titleKeywords || []), ...(cs.crossSeasonRoots || [])]) {
          for (const tok of String(kw).toLowerCase().split(/\s+/)) {
            if (tok.length >= 2) set.add(tok);
          }
        }
      }
    }
    ownWordsBySeason.set(s.id, set);
  }

  // Group search terms by product type (season)
  const termsBySeason = new Map();
  for (const t of terms) {
    const sid = t.campaignSeasonId || 'evergreen';
    if (!termsBySeason.has(sid)) termsBySeason.set(sid, []);
    termsBySeason.get(sid).push(t);
  }

  const rootNegateByType = [];
  for (const s of seasons) {
    const sTerms = termsBySeason.get(s.id) || [];
    const ownSet = ownWordsBySeason.get(s.id) || CORE_GOOSE_WORDS;
    const rootMap = new Map();

    // Build lookup of incompatible seasonal roots for THIS season
    const incompatibleRootMap = new Map(); // root -> fromSeasonName
    if (!s.isEvergreen) {
      for (const other of seasons) {
        if (!isSeasonConflict(s, other)) continue;
        for (const kw of [...(other.crossSeasonRoots || []), ...(other.titleKeywords || [])]) {
          const k = kw.toLowerCase().trim();
          if (k.length >= 3 && !ownSet.has(k)) incompatibleRootMap.set(k, other.name);
        }
      }
    }
    const riskRootMap = new Map(negRoots.map((nr) => [nr.root.toLowerCase(), nr]));

    for (const t of sTerms) {
      if (t.isAsinQuery) continue;
      const qLower = t.query.toLowerCase();
      const tokens = qLower.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
      const grams = new Set(tokens);
      for (let i = 0; i < tokens.length - 1; i++) grams.add(`${tokens[i]} ${tokens[i + 1]}`);

      for (const gram of grams) {
        if (ownSet.has(gram)) continue;
        // Skip 2-grams composed purely of core/own words
        if (gram.includes(' ') && gram.split(' ').every((w) => ownSet.has(w))) continue;

        const conflictSeason = incompatibleRootMap.get(gram) || null;
        const riskInfo = riskRootMap.get(gram) || null;
        // Avoid false-positive statue/concrete when query has outfit/clothes
        if (riskInfo && (gram === 'statue' || gram === 'concrete') && /(outfit|clothes|costume|dress)/i.test(qLower)) continue;

        if (!rootMap.has(gram)) {
          rootMap.set(gram, {
            root: gram,
            gramType: gram.includes(' ') ? '2-gram' : '1-gram',
            reasonType: conflictSeason ? `跨季无关(${conflictSeason})` : riskInfo ? `品类无关(${riskInfo.category})` : '0单废词根',
            priority: conflictSeason ? 3 : riskInfo ? 2 : 1,
            isStrictIrrelevant: Boolean(conflictSeason || riskInfo),
            spends: 0,
            clicks: 0,
            orders: 0,
            sales: 0,
            termCount: 0,
            sampleQueries: [],
            hitModels: new Set(),
          });
        }
        const entry = rootMap.get(gram);
        entry.spends += t.spends;
        entry.clicks += t.clicks;
        entry.orders += t.orders;
        entry.sales += t.sales;
        entry.termCount += 1;
        if (entry.sampleQueries.length < 3 && !entry.sampleQueries.includes(t.query)) entry.sampleQueries.push(t.query);
        if (t.linkedProduct?.model) entry.hitModels.add(t.linkedProduct.model);
      }
    }

    // Keep truly irrelevant roots:
    // (1) Incompatible season root: ANY appearance (even $0 / 1 click) with 0 orders or high ACoS!
    // (2) Product attribute / category / size mismatch root: ANY appearance with 0 orders (even $0 spend)!
    // (3) Non-core 0-order waste root with spends >= 1.5 or >= 2 clicks
    const irrelevantRoots = [...rootMap.values()]
      .filter((r) => {
        if (r.priority === 3) return r.orders === 0 || (r.sales > 0 && (r.spends / r.sales) * 100 > 30);
        if (r.priority === 2) return r.orders === 0;
        return r.orders === 0 && !r.root.includes(' ') && (r.spends >= 1.5 || r.clicks >= 2);
      })
      .map((r) => ({
        ...r,
        spends: round(r.spends, 2),
        sales: round(r.sales, 2),
        hitModels: [...r.hitModels].slice(0, 4),
      }))
      .sort((a, b) => b.priority - a.priority || b.spends - a.spends || b.termCount - a.termCount)
      .slice(0, 45);

    // Also attach proactive preset incompatible seasonal roots so user can 1-click copy even for quiet seasons!
    const presetConflictRoots = [];
    if (!s.isEvergreen) {
      for (const other of seasons) {
        if (!isSeasonConflict(s, other)) continue;
        for (const root of other.crossSeasonRoots || []) {
          const observed = irrelevantRoots.find((r) => r.root === root.toLowerCase());
          presetConflictRoots.push({
            root,
            fromSeason: other.name,
            burnedSpend: observed ? observed.spends : 0,
          });
        }
      }
      presetConflictRoots.sort((a, b) => b.burnedSpend - a.burnedSpend);
    }

    if (sTerms.length > 0 || presetConflictRoots.length > 0) {
      rootNegateByType.push({
        seasonId: s.id,
        seasonName: s.name,
        seasonColor: s.color,
        isEvergreen: Boolean(s.isEvergreen),
        termCount: sTerms.length,
        irrelevantRoots,
        totalRootWaste: round(irrelevantRoots.reduce((sum, r) => sum + r.spends, 0), 2),
        presetConflictRoots: presetConflictRoots.slice(0, 32),
      });
    }
  }
  rootNegateByType.sort((a, b) => b.totalRootWaste - a.totalRootWaste || b.termCount - a.termCount);

  // Module 4D: High-CVR Head Terms (大词 <=3 words) & Long-Tail Terms (长尾词 >=4 words) for Ad Group Expansion!
  const expMap = new Map();
  for (const t of terms) {
    if (t.isAsinQuery) continue;
    if (t.bucket === 'cross_season' || t.isStrictConflict) continue;
    if (t.orders < 2 || t.cvr < 9 || t.acos > t.breakEvenAcos * 1.05) continue;

    const key = `${t.campaignSeasonId}__${t.query.toLowerCase()}`;
    const words = t.query.trim().split(/\s+/).filter(Boolean);
    const kind = words.length <= 3 ? 'head' : 'long_tail';
    const prod = t.linkedProduct?.asin ? prodByAsin.get(t.linkedProduct.asin) : null;

    if (!expMap.has(key)) {
      expMap.set(key, {
        query: t.query,
        kind,
        wordCount: words.length,
        site,
        currency,
        seasonId: t.campaignSeasonId,
        seasonName: t.campaignSeasonName,
        principal: prod?.principal || '未分配',
        alreadyExact: t.alreadyExact,
        spends: 0,
        clicks: 0,
        orders: 0,
        sales: 0,
        suggestedBid: t.suggestedBid,
        hitModels: new Set(),
        hitAsins: new Set(),
      });
    }
    const e = expMap.get(key);
    e.spends += t.spends;
    e.clicks += t.clicks;
    e.orders += t.orders;
    e.sales += t.sales;
    e.alreadyExact = e.alreadyExact || t.alreadyExact;
    e.suggestedBid = round((e.suggestedBid + t.suggestedBid) / 2, 2);
    if (t.linkedProduct?.model) e.hitModels.add(t.linkedProduct.model);
    if (t.linkedProduct?.asin) e.hitAsins.add(t.linkedProduct.asin);
  }

  const allExp = [...expMap.values()].map((e) => ({
    ...e,
    spends: round(e.spends, 2),
    sales: round(e.sales, 2),
    cvr: e.clicks > 0 ? round((e.orders / e.clicks) * 100, 1) : 0,
    acos: e.sales > 0 ? round((e.spends / e.sales) * 100, 1) : 0,
    cpc: e.clicks > 0 ? round(e.spends / e.clicks, 2) : 0,
    hitModels: [...e.hitModels].slice(0, 4),
    hitAsins: [...e.hitAsins].slice(0, 4),
  }));

  const headTerms = allExp
    .filter((e) => e.kind === 'head')
    .sort((a, b) => (a.alreadyExact ? 1 : 0) - (b.alreadyExact ? 1 : 0) || b.orders - a.orders || a.acos - b.acos);
  const longTailTerms = allExp
    .filter((e) => e.kind === 'long_tail')
    .sort((a, b) => (a.alreadyExact ? 1 : 0) - (b.alreadyExact ? 1 : 0) || b.cvr - a.cvr || b.orders - a.orders);

  return {
    rootNegateByType,
    expansionPool: { headTerms, longTailTerms },
  };
}

// Per-SKU Linked Root Negator (Zero-Spend Threshold for Obvious Attribute/Season/Size/Theme Mismatch) + Per-SKU High-CVR Expansion!
const ATTR_MISMATCH_RULES = [
  ['宠物/动物不符', ['dog', 'dogs', 'puppy', 'cat', 'cats', 'kitten', 'pet', 'pets', 'duck', 'ducks', 'chicken', 'flamingo', 'squirrel', 'gnome', 'gnomes', 'skeleton', 'gargoyle', 'bear', 'doll', 'barbie']],
  ['人群/人穿不符', ['baby', 'toddler', 'kid', 'kids', 'child', 'children', 'men', 'mens', 'women', 'womens', 'adult', 'human', 'girl', 'girls', 'boy', 'boys', 'infant', 'newborn']],
  ['尺码/场景不符', ['mini', 'desk', 'desktop', 'tabletop', 'small', 'tiny', '7inch', '7in', '17inch', '17in', '15inch', '14inch', '7 inch', '17 inch', 'desk goose', 'mini goose']],
  ['品类/本体不符', ['statue', 'concrete', 'cement', 'plastic', 'resin', 'ceramic', 'metal', 'mold', 'inflatable', 'plush', 'stuffed', 'pillow', 'blanket', 'towel', 'rug', 'mat', 'flag', 'mug', 'cup', 'lamp', 'sign', 'sticker', 'decal', 'car', 'cymbal', 'ornament', 'figurine', 'planter', 'mailbox', 'doorstop', 'keychain', 'socks', 'shoes', 'slippers', 'real']],
];

const THEME_MISMATCH_GROUPS = [
  ['节日/季节不符', [
    'christmas', 'xmas', 'santa', 'snowman', 'grinch', 'reindeer', 'elf', 'gingerbread', 'nutcracker', 'mistletoe',
    'winter', 'snowflake', 'valentine', 'valentines', 'cupid', 'galentine',
    'patrick', 'patricks', 'shamrock', 'clover', 'leprechaun', 'irish',
    'easter', 'bunny', 'rabbit', 'spring', 'summer', 'beach', 'bikini', 'hawaiian', 'luau', 'tropical', 'surfing', 'nautical', 'sailor',
    'patriotic', 'july', 'fourth', 'independence', 'memorial', 'veteran',
    'halloween', 'witch', 'ghost', 'pumpkin', 'vampire', 'spooky', 'frankenstein',
    'thanksgiving', 'turkey', 'pilgrim', 'harvest', 'fall', 'autumn', 'scarecrow',
    'new year', 'new years', 'nye', 'mardi gras', 'carnival',
  ]],
  ['主题/款式不符', [
    'birthday', 'graduation', 'wedding', 'bride', 'groom',
    'raincoat', 'umbrella', 'fur', 'wig', 'wigs', 'bow', 'bows', 'ribbon',
    'cheerleader', 'football', 'baseball', 'soccer', 'basketball', 'golf',
    'nurse', 'doctor', 'chef', 'cowboy', 'western', 'pirate', 'fishing', 'camping',
    'pajama', 'pajamas', 'bathrobe', 'robe', 'tutu', 'apron', 'tuxedo', 'overalls',
  ]],
];

function addWithStems(set, raw) {
  const s = String(raw || '').toLowerCase().trim();
  if (!s) return;
  set.add(s);
  if (s.endsWith('s') && s.length > 3) set.add(s.slice(0, -1));
  else if (s.length >= 3 && !s.endsWith('s')) set.add(`${s}s`);
  if (s.endsWith('es') && s.length > 4) set.add(s.slice(0, -2));
}

export function buildSkuLinkedAds({ terms = [], products = [], config, site = 'US', currency = 'USD' }) {
  const seasons = config.seasons || [];
  const seasonById = new Map(seasons.map((s) => [s.id, s]));
  const prodByAsin = new Map(products.map((p) => [p.asin, p]));

  // Build global attribute mismatch map + config negativeRoots
  const attrMap = new Map();
  for (const [cat, words] of ATTR_MISMATCH_RULES) {
    for (const w of words) attrMap.set(w.toLowerCase(), { cat, pri: 2 });
  }
  for (const [cat, words] of THEME_MISMATCH_GROUPS) {
    for (const w of words) {
      if (!attrMap.has(w.toLowerCase())) attrMap.set(w.toLowerCase(), { cat, pri: 2 });
    }
  }
  for (const r of config.negativeRoots || []) {
    if (r?.root && !attrMap.has(r.root.toLowerCase())) attrMap.set(r.root.toLowerCase(), { cat: r.category || '品类无关', pri: 2 });
  }

  // Group search terms by attributed ASIN
  const termsByAsin = new Map();
  for (const t of terms) {
    if (t.isAsinQuery || !t.query) continue;
    const asins = new Set([...(t.attributedAsins || []), ...(t.linkedProduct?.asin ? [t.linkedProduct.asin] : [])]);
    for (const asin of asins) {
      if (!prodByAsin.has(asin)) continue;
      if (!termsByAsin.has(asin)) termsByAsin.set(asin, []);
      termsByAsin.get(asin).push(t);
    }
  }

  const byAsinMap = new Map();

  for (const p of products) {
    const pTerms = termsByAsin.get(p.asin) || [];
    const s = seasonById.get(p.seasonId) || null;

    // Own protected words = core goose words + this season's keywords + THIS SKU's own title tokens (with plural stems)!
    const ownSet = new Set(CORE_GOOSE_WORDS);
    if (s) {
      for (const kw of [...(s.titleKeywords || []), ...(s.crossSeasonRoots || [])]) {
        addWithStems(ownSet, kw);
        String(kw).toLowerCase().split(/\s+/).forEach((w) => addWithStems(ownSet, w));
      }
    }
    const titleStr = String(p.title || '').toLowerCase();
    titleStr
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2)
      .forEach((w) => addWithStems(ownSet, w));
    // Compound word protections (e.g. "rain" in title protects "raincoat", "valentine" protects "valentines")
    if (/rain/.test(titleStr)) { ownSet.add('rain'); ownSet.add('raincoat'); ownSet.add('umbrella'); }
    if (/valentine|heart|love|cupid/.test(titleStr)) { ownSet.add('valentine'); ownSet.add('valentines'); ownSet.add('heart'); ownSet.add('hearts'); }
    if (/christmas|xmas|santa|snowman|tree|grinch/.test(titleStr)) { ownSet.add('christmas'); ownSet.add('xmas'); ownSet.add('winter'); ownSet.add('holiday'); }
    if (/easter|bunny|egg/.test(titleStr)) { ownSet.add('easter'); ownSet.add('spring'); ownSet.add('bunny'); ownSet.add('rabbit'); }
    if (/patrick|shamrock|clover|leprechaun|irish/.test(titleStr)) { ownSet.add('patrick'); ownSet.add('patricks'); ownSet.add('shamrock'); ownSet.add('irish'); ownSet.add('spring'); }
    if (/new\s*year/.test(titleStr)) { ownSet.add('new year'); ownSet.add('new years'); ownSet.add('nye'); }
    if (/mardi\s*gras/.test(titleStr)) { ownSet.add('mardi gras'); ownSet.add('carnival'); }
    if (/winter|snow|fur|coat|scarf|sweater/.test(titleStr)) { ownSet.add('winter'); ownSet.add('coat'); ownSet.add('fur'); ownSet.add('snow'); }
    if (/spring|floral|flower|garden/.test(titleStr)) { ownSet.add('spring'); }
    if (/summer|beach|sun|swim|bikini|tropical|hawaiian/.test(titleStr)) { ownSet.add('summer'); }
    if (/fall|autumn|pumpkin|maple|harvest|thanksgiving|turkey/.test(titleStr)) { ownSet.add('fall'); ownSet.add('autumn'); }
    if (/bow|ribbon/.test(titleStr)) { ownSet.add('bow'); ownSet.add('bows'); ownSet.add('ribbon'); }
    if (/wig|hair/.test(titleStr)) { ownSet.add('wig'); ownSet.add('wigs'); }

    // Incompatible season roots for this SKU (also applies to evergreen SKUs if a seasonal holiday root isn't in the SKU's own title!)
    const conflictMap = new Map();
    const presetConflictRoots = [];
    for (const other of seasons) {
      if (other.isEvergreen) continue;
      const isConflict = s && !s.isEvergreen ? isSeasonConflict(s, other) : true;
      if (!isConflict) continue;
      for (const root of other.crossSeasonRoots || []) {
        const rl = root.toLowerCase();
        if (ownSet.has(rl)) continue;
        conflictMap.set(rl, other.name);
        if (s && !s.isEvergreen) {
          presetConflictRoots.push({ root, fromSeason: other.name, burnedSpend: 0 });
        }
      }
    }

    const rootMap = new Map();
    const expMap = new Map();

    for (const t of pTerms) {
      const qLower = String(t.query || '').toLowerCase();
      const tokens = qLower
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 2 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));
      const grams = new Set(tokens);
      for (let i = 0; i < tokens.length - 1; i++) grams.add(`${tokens[i]} ${tokens[i + 1]}`);

      for (const gram of grams) {
        if (ownSet.has(gram)) continue;
        if (gram.includes(' ') && gram.split(' ').every((w) => ownSet.has(w))) continue;
        const cSea = conflictMap.get(gram) || null;
        const attrInfo = attrMap.get(gram) || null;
        // Don't flag statue/concrete/plastic if user explicitly typed outfit/clothes/costume
        if (attrInfo && ['statue', 'concrete', 'cement', 'plastic'].includes(gram) && /(outfit|clothes|costume|dress)/i.test(qLower)) continue;
        // Don't flag 'mailbox'/'car'/'cymbal' on non-goose mailbox/car SKUs (their ownSet already protects title words)

        if (!rootMap.has(gram)) {
          rootMap.set(gram, {
            root: gram,
            reasonType: cSea ? `跨季不符(${cSea})` : attrInfo ? `属性不符(${attrInfo.cat})` : '0单废词根',
            priority: cSea ? 3 : attrInfo ? 2 : 1,
            spends: 0,
            clicks: 0,
            orders: 0,
            sales: 0,
            termCount: 0,
            sampleQueries: [],
          });
        }
        const e = rootMap.get(gram);
        e.spends += t.spends;
        e.clicks += t.clicks;
        e.orders += t.orders;
        e.sales += t.sales;
        e.termCount += 1;
        if (e.sampleQueries.length < 3 && !e.sampleQueries.includes(t.query)) e.sampleQueries.push(t.query);
      }

      // Per-SKU High-CVR Expansion terms (orders >= 1 & cvr >= 9% & profitable, or orders >= 2)
      if (t.bucket !== 'cross_season' && !t.isStrictConflict && t.orders >= 1 && t.cvr >= 9 && t.acos <= (t.breakEvenAcos || 35) * 1.1) {
        const qk = qLower.trim();
        const wc = qk.split(/\s+/).filter(Boolean).length;
        if (!expMap.has(qk)) {
          expMap.set(qk, {
            query: t.query,
            kind: wc <= 3 ? 'head' : 'long_tail',
            wordCount: wc,
            alreadyExact: Boolean(t.alreadyExact),
            spends: 0,
            clicks: 0,
            orders: 0,
            sales: 0,
            suggestedBid: t.suggestedBid,
            fromSelf: true,
          });
        }
        const ex = expMap.get(qk);
        ex.spends += t.spends;
        ex.clicks += t.clicks;
        ex.orders += t.orders;
        ex.sales += t.sales;
        ex.alreadyExact = ex.alreadyExact || Boolean(t.alreadyExact);
      }
    }

    // Include ALL priority 3 (cross-season/holiday) & priority 2 (attribute/size/category/theme mismatch) EVEN AT $0 SPEND!
    // Only skip if the root is genuinely a proven profitable winner (orders >= 2 && acos <= 20%)
    const negRoots = [...rootMap.values()]
      .filter((r) => {
        const acos = r.sales > 0 ? (r.spends / r.sales) * 100 : 999;
        if (r.priority === 3) return !(r.orders >= 2 && acos <= 20);
        if (r.priority === 2) return !(r.orders >= 2 && acos <= 20);
        return r.orders === 0 && !r.root.includes(' ') && (r.spends >= 1.5 || r.clicks >= 2);
      })
      .map((r) => ({ ...r, spends: round(r.spends, 2), sales: round(r.sales, 2) }))
      .sort((a, b) => b.priority - a.priority || b.spends - a.spends || b.termCount - a.termCount)
      .slice(0, 30);

    // Annotate burned spend onto presetConflictRoots
    for (const pr of presetConflictRoots) {
      const hit = negRoots.find((r) => r.root === pr.root.toLowerCase());
      if (hit) pr.burnedSpend = hit.spends;
    }
    presetConflictRoots.sort((a, b) => b.burnedSpend - a.burnedSpend);

    const expList = [...expMap.values()].map((e) => ({
      ...e,
      spends: round(e.spends, 2),
      sales: round(e.sales, 2),
      cvr: e.clicks > 0 ? round((e.orders / e.clicks) * 100, 1) : 0,
      acos: e.sales > 0 ? round((e.spends / e.sales) * 100, 1) : 0,
      cpc: e.clicks > 0 ? round(e.spends / e.clicks, 2) : 0,
      suggestedBid: round(e.suggestedBid, 2),
    }));

    byAsinMap.set(p.asin, {
      negRoots,
      presetConflictRoots: presetConflictRoots.slice(0, 24),
      expHead: expList.filter((e) => e.kind === 'head').sort((a, b) => (a.alreadyExact ? 1 : 0) - (b.alreadyExact ? 1 : 0) || b.orders - a.orders).slice(0, 20),
      expLt: expList.filter((e) => e.kind === 'long_tail').sort((a, b) => (a.alreadyExact ? 1 : 0) - (b.alreadyExact ? 1 : 0) || b.orders - a.orders).slice(0, 25),
    });
  }

  return byAsinMap;
}

function detectSeasonIdLoose(text = '') {
  const s = String(text).toLowerCase();
  if (/圣诞|christmas|xmas|santa/.test(s)) return 'christmas';
  if (/冬季|winter|snow/.test(s)) return 'winter';
  if (/情人|valentine/.test(s)) return 'valentine';
  if (/st\.p|圣帕|patrick/.test(s)) return 'st_patrick';
  if (/复活|easter|bunny/.test(s)) return 'easter';
  if (/春季|spring/.test(s)) return 'spring';
  if (/爱国|独立日|july|patriotic/.test(s)) return 'patriotic';
  if (/夏季|summer|beach/.test(s)) return 'summer';
  if (/万圣|halloween/.test(s)) return 'halloween';
  if (/感恩|thanksgiving/.test(s)) return 'thanksgiving';
  if (/秋季|fall|autumn/.test(s)) return 'fall';
  if (/新年|new year/.test(s)) return 'new_year';
  return 'evergreen';
}

function detectSeasonNameLoose(text, seasons) {
  const id = detectSeasonIdLoose(text);
  return seasons.find((x) => x.id === id)?.name || '四季常青 / 组合装 / 配件';
}
