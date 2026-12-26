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
export function indexShipmentsByAsin({ rawShipments = [], sid, shipmentOverrides = {}, freightTracks = {}, today = new Date() }) {
  const byAsin = new Map();
  const flatShipments = [];

  const ACTIVE_SHIPMENT_STATUSES = new Set(['IN_TRANSIT', 'SHIPPED', 'WORKING']);
  const todayStr = today.toISOString().slice(0, 10);
  const maxYmd = (a, b) => (!a ? b : (!b ? a : (a >= b ? a : b)));

  for (const sh of rawShipments) {
    if (!sh || String(sh.sid) !== String(sid)) continue;
    const statusUpper = String(sh.shipment_status || '').toUpperCase();
    if (String(sh.is_closed) === '1' || !ACTIVE_SHIPMENT_STATUSES.has(statusUpper)) continue;

    const shipmentId = String(sh.shipment_id || sh.id || '').trim().toUpperCase();
    const localStaName = String(sh.local_sta_name || sh.shipment_name || shipmentId);
    const createDate = String(sh.gmt_create || sh.create_time || '').slice(0, 10) || todayStr;
    const override = shipmentOverrides[shipmentId] || null;
    const freight = freightTracks[shipmentId] || null;

    const carrier = /^YT/i.test(localStaName)
      ? 'YT'
      : (/^NZ/i.test(localStaName) ? 'NZ' : (freight?.carrier || 'OTHER'));

    const fStatusStr = String(freight?.status || '').trim();
    const fLatestStr = String(freight?.latestTrack || '').trim();
    const isWorking = statusUpper === 'WORKING';
    const daysSinceCreate = -diffDaysUtc(createDate, today);
    const isRecentShip15d = daysSinceCreate <= 15;
    const isDeliveredByCarrier = Boolean(
      freight?.isDeliveredByCarrier
      || (/(?:货物已签收|已签收|已交仓|派送完成|已送达)/.test(`${fStatusStr} ${fLatestStr}`.replace(/(?:待交仓|待签收|待派送|预计)/g, '')))
    );

    // Auto-heal corrupted/shifted EDDs (e.g. NZ 下单时间 misparsed as EDD <= createDate + 10d!)
    const rawFreightEdd = (freight?.edd && /^\d{4}-\d{2}-\d{2}$/.test(freight.edd)) ? freight.edd : '';
    const minPlausibleEdd = maxYmd(
      addDaysUtc(createDate, 10),
      (freight?.orderDate && /^\d{4}-\d{2}-\d{2}$/.test(freight.orderDate)) ? addDaysUtc(freight.orderDate, 5) : ''
    );
    const validFreightEdd = (rawFreightEdd && (isDeliveredByCarrier || rawFreightEdd > minPlausibleEdd)) ? rawFreightEdd : '';

    const isEarlyStage = Boolean(freight) && !validFreightEdd && !isDeliveredByCarrier
      && /(?:转运到件|收货|入库|报关|装柜|已开船|预计开船|到港延误)/.test(fStatusStr);
    const isMidTransit = Boolean(freight) && !validFreightEdd && !isDeliveredByCarrier
      && /(?:已到港|到达待转运|已卸船|清关|已提柜|已拆柜|已转火车|计划发车|到港异常|转运中)/.test(fStatusStr);

    const transitDays = override?.transitDays || 30; // Default 30 days arrival per user spec
    const defaultEtaDate = addDaysUtc(createDate, transitDays);

    let etaDate = defaultEtaDate;
    let etaSource = override ? 'override' : 'default_30d';

    if (validFreightEdd) {
      etaDate = validFreightEdd;
      etaSource = 'freight_edd';
    } else if (override?.transitDays) {
      etaDate = defaultEtaDate;
      etaSource = 'override';
    } else if (freight?.railEta && /^\d{4}-\d{2}-\d{2}$/.test(freight.railEta)) {
      // Still on train / heading to overseas warehouse: FBA delivery is at least railEta + 5 days
      etaDate = maxYmd(defaultEtaDate, addDaysUtc(freight.railEta, 5));
      etaSource = 'rail_est';
    } else if (freight?.portEta && /^\d{4}-\d{2}-\d{2}$/.test(freight.portEta) && (isEarlyStage || freight.portEta >= todayStr)) {
      // Ship hasn't reached port (or port ETA is still ahead/recent): FBA delivery is at least portEta + 10 days
      etaDate = maxYmd(defaultEtaDate, addDaysUtc(freight.portEta, 10));
      etaSource = 'port_est';
    } else if (isEarlyStage) {
      etaDate = maxYmd(defaultEtaDate, addDaysUtc(todayStr, 20));
      etaSource = 'stage_est';
    } else if (isMidTransit) {
      // Arrived at port / devanned awaiting appointment: never falsely show as overdue past cr+30d
      const minDays = /已拆柜|已提柜/.test(fStatusStr) ? 4 : 8;
      etaDate = maxYmd(defaultEtaDate, addDaysUtc(todayStr, minDays));
      etaSource = 'stage_est';
    }

    const rawDaysUntil = diffDaysUtc(etaDate, today);
    // Shipments created within 15 days NEVER pin to top or false-alert red as overdue!
    const isConfirmedOverdue = !isRecentShip15d && etaSource === 'freight_edd' && rawDaysUntil < 0 && !isDeliveredByCarrier;
    const isOverdue = isConfirmedOverdue;
    const isTodayEta = !isRecentShip15d && !isWorking && !isEarlyStage && !isDeliveredByCarrier && rawDaysUntil === 0;
    const isArriving3 = !isRecentShip15d
      && !isWorking
      && !isEarlyStage
      && !isDeliveredByCarrier
      && (
        isConfirmedOverdue
        || (rawDaysUntil >= 0 && rawDaysUntil <= 3 && (etaSource === 'freight_edd' || (!freight && statusUpper === 'IN_TRANSIT')))
      );
    const daysUntilEta = rawDaysUntil;
    const destWh = String(freight?.destWh || sh.destination_fulfillment_center_id || '').trim().toUpperCase();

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
        localStaName,
        carrier,
        destWh,
        status: String(sh.shipment_status || 'IN_TRANSIT'),
        mode: String(sh.sta_transportation_mode || freight?.service || '海运'),
        createDate,
        transitDays,
        customTransit: Boolean(override),
        etaDate,
        etaSource,
        daysUntilEta,
        isTodayEta,
        isOverdue,
        isArriving3,
        isRecentShip15d,
        isDeliveredByCarrier,
        hasFreightTrack: Boolean(freight),
        waybillNo: freight?.waybillNo || '',
        fService: freight?.service || '',
        cabinetNo: freight?.cabinetNo || '',
        destCity: freight?.destCity || '',
        fStatus: fStatusStr,
        latestTrack: fLatestStr,
        latestTrackTime: freight?.latestTrackTime || '',
        orderDate: freight?.orderDate || '',
        sailDate: freight?.sailDate || '',
        portEta: freight?.portEta || '',
        railEta: freight?.railEta || '',
        edd: validFreightEdd,
        appointmentTime: validFreightEdd ? (freight?.appointmentTime || '') : '',
        pods: Array.isArray(freight?.pods) ? freight.pods : [],
        fUpdatedAt: freight?.updatedAt || '',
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
    if (sh.daysUntilEta > 50) continue;
    const d = Math.max(1, sh.daysUntilEta);
    incomingByDay.set(d, (incomingByDay.get(d) || 0) + sh.qtyInTransit);
  }

  const timeline50d = [];
  let stock = num(availableStock);
  let firstStockoutDay = null;
  let stockoutDaysCount = 0;

  for (let day = 1; day <= 50; day++) {
    const incoming = incomingByDay.get(day) || 0;
    const balance = round(stock + incoming - vel, 8);
    stock = Math.max(0, balance);
    if (stock <= 0) {
      if (firstStockoutDay === null) firstStockoutDay = day;
      stockoutDaysCount += 1;
    }
    const dateStr = new Date(today.getTime() + day * 86400000).toISOString().slice(5, 10); // MM-DD
    timeline50d.push({
      day,
      date: dateStr,
      stock: round(Math.max(0, stock), 1),
      rawStock: round(balance, 1),
      lostDemand: Math.max(0, -balance),
      incoming,
    });
  }

  const arrivals = [...shipments].sort((a, b) => a.daysUntilEta - b.daysUntilEta);
  const nextShipment = arrivals[0] || null;
  const nextArrivalDay = nextShipment ? nextShipment.daysUntilEta : null;
  const nextArrivalQty = nextShipment ? nextShipment.qtyInTransit : 0;
  // Limit velocity at each outstanding arrival, including the first beyond the horizon.
  let supply = Math.max(0, num(availableStock)), limit = Infinity, gapArrival = null;
  for (const sh of arrivals) {
    const day = Math.max(1, sh.daysUntilEta);
    if (firstStockoutDay !== null && day > firstStockoutDay) {
      gapArrival ??= day;
      limit = Math.min(limit, supply / day);
    }
    supply += sh.qtyInTransit;
    if (day > 50) break;
  }
  const hasGapBeforeArrival = availableStock > 0 && vel > 0 && gapArrival !== null;
  const safeTargetVel = hasGapBeforeArrival ? Math.floor(limit * 100) / 100 : null;
  const slowdownPct = hasGapBeforeArrival ? Math.max(0, Math.round((1 - safeTargetVel / vel) * 100)) : 0;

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
    pacingAdvice = `预计第 ${firstStockoutDay} 天售罄，后续补货预计第 ${gapArrival} 天到仓。按各批次供给建议控速至 ${safeTargetVel} 件/天（降速 ${slowdownPct}%）。`;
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
    const opAdSpend = hasOp
      ? (Math.abs(num(op.spend)) || (Math.abs(num(op.ads_sp_cost)) + Math.abs(num(op.ads_sd_cost)) + Math.abs(num(op.shared_cost_of_advertising))))
      : 0;
    const adBack = opAdSpend > 0 ? opAdSpend : spend;
    const preAdProfit = hasOp ? round(orderProfit + adBack, 2) : 0;
    const opAmt = hasOp ? (num(op.amount) || amt) : amt;
    const opVol = hasOp ? (num(op.volume) || vol) : vol;
    const preAdMargin = (hasOp && opAmt > 0) ? round((preAdProfit / opAmt) * 100, 1) : 0;
    const unitPreAd = (hasOp && opVol > 0) ? round(preAdProfit / opVol, 2) : 0;
    const avgCost = hasOp ? round(Math.abs(num(op.avg_purchase_costs)), 2) : 0;
    const avgLog = hasOp ? round(Math.abs(num(op.avg_logistics_costs)), 2) : 0;
    const dailyVel = round(vol / days, 2);
    const price = vol > 0 ? round(amt / vol, 2) : (num(pf?.avg_landed_price) || num(pf?.avg_custom_price) || fallbackPrice);
    return {
      days, vol, amt, sessions, spend, clicks, impressions, ctr,
      adOrders, natOrders, natRate, cvr, tacos,
      orderProfit, orderMargin, preAdProfit, preAdMargin, unitPreAd, hasOp, avgCost, avgLog, dailyVel, price,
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

    // Calibrated 7/14/30d Rapid New-Product Grade (100-pt Pre-Ad Headroom Scorecard + Season-Aware TRAP Gate)
    const activeMargin = d30.hasOp ? d30.orderMargin : (d14.hasOp ? d14.orderMargin : p.metrics.grossMargin);
    const marginTrend7vs30 = d7.hasOp && d30.hasOp ? round(d7.orderMargin - d30.orderMargin, 1) : 0;
    const velTrend7vs30 = d30.dailyVel > 0 ? round(((d7.dailyVel - d30.dailyVel) / d30.dailyVel) * 100, 0) : 0;
    const grade = computeNewProductGrade({
      d7,
      d14,
      d30,
      site,
      priceFallback: p.metrics.price,
      supply: p.supply,
      orderMargin: activeMargin,
      velTrend7vs30,
      shippedNoStock,
      ageDays: p.ageDays,
      monthsToPeak: futureWindow?.monthsToPeak ?? 0,
      isEvergreen: Boolean(p.isEvergreen),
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
      orderProfit: 0, orderMargin: 0, preAdProfit: 0, preAdMargin: 0, unitPreAd: 0,
      hasOp: false, avgCost: 0, avgLog: 0, dailyVel: 0, price: 0,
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
        preAdM: 0, unitPre: 0, promoPhase: false, promoTag: '',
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
 * Calibrated 7 / 14 / 30d Rapid New-Product Grading Engine (v4.9)
 *  - 5 Dimensions (100 pts):
 *      Velocity (25) + CVR (25) + Ad CTR (15) + Organic/TACoS (20) + Pre-Ad Profit Headroom (15)
 *  - Dimension 5 uses exact Pre-Ad Margin & Unit Pre-Ad Profit (= OrderProfit + AdSpend, accounting for real cost + freight + FBA fee!)
 *  - Season-Aware TRAP Gate:
 *      * Structural Thin-Margin TRAP (any season): Pre-Ad Margin < 22% AND Unit Pre-Ad < $3.5 (even with 0 ads, no margin headroom)
 *      * In-Season Ad-Addiction TRAP (monthsToPeak <= 2.5 or evergreen): natural < 30% & TACoS > 25% & OM < 12%, OR low TACoS <= 18% yet OM < 10%
 *      * Promo-Window Tolerance (monthsToPeak > 2.5 && < 9.5): healthy Pre-Ad Margin SKUs pushing ads early are NOT penalized as TRAP; tagged as Promo Push!
 */
export function computeNewProductGrade({
  d7, d14, d30, site = 'US', priceFallback = 0, supply = null,
  orderMargin = 0, velTrend7vs30 = 0, shippedNoStock = false, ageDays = 30,
  monthsToPeak = 0, isEvergreen = false,
}) {
  if (shippedNoStock && (d14?.vol || 0) === 0 && (d30?.vol || 0) === 0) {
    return {
      code: 'PREP', label: '在途筹备', tone: 'teal',
      score: null, bd: null, seedAlert: '', seedText: '', gate30: 'PREP',
      preAdM: 0, unitPre: 0, promoPhase: false, promoTag: '',
      advice: '货件在途未入仓，抓紧推进主图/附图/A+/埋词，抢占节前100天窗口。',
    };
  }

  const isCA = site === 'CA';
  const CAD_TO_USD = 4.8 / 6.7;
  const sym = isCA ? 'CA$' : '$';

  // Use d14 as primary rapid-grading window; fallback to d30 (scaled) if d14 had stockout / 0 vol
  const use30Fallback = (d14?.vol || 0) === 0 && (d30?.vol || 0) > 0;
  const src = use30Fallback ? d30 : d14;
  const vol14Eq = use30Fallback ? round((d30.vol || 0) * (14 / 30), 1) : (d14?.vol || 0);
  const cvr14 = src?.cvr || 0;
  const ctr14 = src?.ctr || (d30?.ctr || 0);
  const nat14 = src?.natRate || 0;
  const tacos14 = src?.tacos || 0;
  const rawPrice = (src?.price > 0 ? src.price : (d30?.price > 0 ? d30.price : priceFallback)) || 0;

  // Exact Pre-Ad Margin (%) & Unit Pre-Ad Profit (accounting for purchase cost + logistics + FBA fee!)
  const opSrc = d30?.hasOp ? d30 : (d14?.hasOp ? d14 : (d7?.hasOp ? d7 : null));
  let hasPreAd = Boolean(opSrc);
  let preAdM = opSrc ? opSrc.preAdMargin : 0;
  let unitPreLocal = opSrc ? opSrc.unitPreAd : 0;
  if (!hasPreAd && rawPrice > 0) {
    const estCost = num(supply?.purchaseCost) + num(supply?.seaFreight) + num(supply?.estFbaFee || (isCA ? 6.2 : 4.2));
    if (estCost > 0) {
      unitPreLocal = round(rawPrice * 0.85 - estCost, 2);
      preAdM = round((unitPreLocal / rawPrice) * 100, 1);
      hasPreAd = true;
    }
  }
  const unitPreUsd = isCA ? round(unitPreLocal * CAD_TO_USD, 2) : round(unitPreLocal, 2);

  // Season phase: Promo Push Window = seasonal product with 2.5 to 9.5 months until holiday peak
  const isPromoWindow = !isEvergreen && monthsToPeak > 2.5 && monthsToPeak < 9.5;

  // Sales volume affects confidence, never the sign of actual profit.
  if (hasPreAd && (unitPreLocal <= 0 || preAdM <= 0)) {
    return {
      code: 'TRAP', label: '暂停追单·广告前无盈利', tone: 'trap',
      score: null, bd: null, seedAlert: '', seedText: '', gate30: 'TRAP',
      preAdM, unitPre: unitPreLocal, promoPhase: isPromoWindow, promoTag: '',
      advice: `${opSrc ? '报表' : '估算'}广告前单件利润 ${sym}${unitPreLocal}，暂停追单，先核对售价、运费与成本。`,
    };
  }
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

  // Dimension 5 (15 pts): Pre-Ad Profit Headroom (Replaces raw selling price!)
  const sProf = (preAdM >= 40 || unitPreUsd >= 7.0) ? 15
    : (preAdM >= 32 || unitPreUsd >= 5.5) ? 10
      : (preAdM >= 24 || unitPreUsd >= 4.0) ? 5 : 0;

  // Insufficient sample (< 3 units in 14d AND < 6 units in 30d)
  if ((d14?.vol || 0) < 3 && (d30?.vol || 0) < 6) {
    const burned = (d14?.spend || 0) >= 20 || (d30?.spend || 0) >= 40;
    if (burned && cvr14 < 4) {
      return {
        code: 'C', label: '⚠️ C级·冷启失血', tone: 'danger',
        score: Math.min(20, sProf + (ctr14 >= 1.1 ? 5 : 0)),
        bd: { vel: 0, cvr: 0, ctr: ctr14 >= 1.1 ? 5 : 0, org: 0, prc: sProf },
        seedAlert, seedText, gate30: 'FAIL', preAdM, unitPre: unitPreLocal, promoPhase: isPromoWindow, promoTag: '',
        advice: `近30天仅销${d30?.vol || 0}件但已烧广${sym}${round(d30?.spend || d14?.spend || 0, 0)}，CTR ${ctr14}%/CVR ${cvr14}%，立刻换主图或停广止损，严禁补货！`,
      };
    }
    return {
      code: 'B', label: '🌱 B级·冷启测款', tone: 'info',
      score: Math.max(10, sProf + 5),
      bd: { vel: 0, cvr: 0, ctr: 0, org: 0, prc: sProf },
      seedAlert, seedText, gate30: 'NEW', preAdM, unitPre: unitPreLocal, promoPhase: isPromoWindow, promoTag: '',
      advice: `销量样本偏小(14天${d14?.vol || 0}件)，广告前裸毛利${preAdM}%(${sym}${unitPreLocal}/件)，先跑精准词测7天CTR/CVR，暂不补货。`,
    };
  }

  // 5-Dimension 100-Point Scorecard
  const vCut = isCA ? [18, 10, 5] : [45, 25, 12];
  const sVel = vol14Eq >= vCut[0] ? 25 : vol14Eq >= vCut[1] ? 18 : vol14Eq >= vCut[2] ? 10 : 0;
  const sCvr = cvr14 >= 9.5 ? 25 : cvr14 >= 7.5 ? 18 : cvr14 >= 5.0 ? 10 : 0;
  const sCtr = ctr14 >= 2.0 ? 15 : ctr14 >= 1.5 ? 10 : ctr14 >= 1.1 ? 5 : 0;
  let sOrg = (nat14 >= 40 && tacos14 <= 25) ? 20
    : (nat14 >= 25 || (tacos14 > 0 && tacos14 <= 22)) ? 14
      : (tacos14 <= 35 && vol14Eq >= (isCA ? 4 : 10)) ? 7 : 0;
  if (tacos14 > 50) sOrg = Math.max(0, sOrg - 5);

  const score = sVel + sCvr + sCtr + sOrg + sProf;
  const bd = { vel: sVel, cvr: sCvr, ctr: sCtr, org: sOrg, prc: sProf };

  // Season-Aware Day-30 TRAP Gate
  const vol30 = d30?.vol || 0;
  const nat30 = d30?.natRate || 0;
  const tacos30 = d30?.tacos || 0;
  const om30 = d30?.hasOp ? d30.orderMargin : orderMargin;
  const trapVolCut = isCA ? 15 : 30;
  const hasReal30Sample = vol30 >= trapVolCut;

  // Type 1 TRAP (Structural Thin Margin — ALWAYS fatal regardless of season timing!)
  const structuralThin = hasReal30Sample && hasPreAd && preAdM < 22 && unitPreUsd < 3.5;

  // Type 2 TRAP (In-Season / Peak Ad-Addiction or Low-Ad Low-Margin — ONLY when <= 2.5m to peak or evergreen!)
  const inSeasonFailure = hasReal30Sample && !isPromoWindow && (
    (nat30 < 30 && tacos30 > 25 && (!d30?.hasOp || om30 < 12))
    || (d30?.hasOp && om30 < 10 && tacos30 <= 18)
  );

  // Promo-Phase Healthy Tag: early launch (>2.5m before peak), pushing ads so OM < 12%, BUT Pre-Ad Margin is healthy!
  const isHealthyPromoPush = isPromoWindow && hasPreAd && preAdM >= 24 && d30?.hasOp && om30 < 12 && tacos30 >= 18;
  const promoTag = isHealthyPromoPush ? `📣推广打词期(裸毛${preAdM}%)` : '';

  if (structuralThin) {
    return {
      code: 'TRAP',
      label: '🚨 伪爆款·结构薄利',
      tone: 'trap',
      score,
      bd,
      seedAlert,
      seedText,
      gate30: 'TRAP',
      preAdM,
      unitPre: unitPreLocal,
      promoPhase: isPromoWindow,
      promoTag: '',
      advice: `剔除广告费后裸毛利率仍仅${preAdM}%（单件${sym}${unitPreLocal}）！不是推广期烧广告的问题，而是售价/采购/FBA结构本身无盈利空间，必须立刻提价或降本，严禁大补货！`,
    };
  }

  if (inSeasonFailure) {
    const reason = (tacos30 <= 18 && om30 < 10)
      ? `临近/已处旺季且TACoS仅${tacos30}%，订单毛利率仍仅${om30}%（裸毛${preAdM}%），盈利底子太薄`
      : `距旺季已≤2.5个月，30天销${vol30}件但自然单仍仅${nat30}%、TACoS达${tacos30}%、毛利${om30}%，广告撬不动自然流`;
    return {
      code: 'TRAP',
      label: '🚨 伪爆款·旺季失灵',
      tone: 'trap',
      score,
      bd,
      seedAlert,
      seedText,
      gate30: 'TRAP',
      preAdM,
      unitPre: unitPreLocal,
      promoPhase: false,
      promoTag: '',
      advice: `${reason}！严禁按S级大补货，立刻否词降ACoS或提价保利！`,
    };
  }

  // Tier assignment from calibrated 100-point score
  if (score >= 75) {
    const pass30 = hasReal30Sample && nat30 >= 40 && tacos30 <= 22;
    const caHint = !isCA ? ' + CA站同步配比35%–40%备货' : '';
    return {
      code: 'S',
      label: pass30 ? '🏆 S级·真爆款返单' : '🏆 S级·14天潜力爆款',
      tone: 'success',
      score,
      bd,
      seedAlert,
      seedText,
      gate30: pass30 ? 'PASS' : 'WATCH',
      preAdM,
      unitPre: unitPreLocal,
      promoPhase: isPromoWindow,
      promoTag,
      advice: pass30
        ? `评分${score}分(裸毛${preAdM}%·${sym}${unitPreLocal}/件)且通过30天自然流复核(自然单${nat30}%·TACoS${tacos30}%)！立刻锁定旺季大单防断货${caHint}。`
        : `14天评分${score}分(量${vol14Eq}·CVR${cvr14}%·裸毛${preAdM}%)！立即下首批返单${caHint}，进入节前2.5个月再验收自然单≥40%锁尾单。`,
    };
  }

  if (score >= 55) {
    const caHint = !isCA ? '，CA站按35%跟进' : '';
    const promoNote = isHealthyPromoPush
      ? `距旺季尚有${monthsToPeak}个月，当前低净利(${om30}%)系主动投广(TACoS ${tacos30}%)所致，广告前裸毛利达${preAdM}%(${sym}${unitPreLocal}/件)底子健康！继续稳CVR推排名，距旺季2.5个月内再验收自然单`
      : (sCtr < 10 ? `主图CTR(${ctr14}%)偏弱优先优化首图`
        : sOrg < 14 ? `自然单(${nat14}%)/TACoS(${tacos14}%)待优化，先词根否词提自然位`
          : `转化(${cvr14}%)与裸毛利(${preAdM}%)健康，小步快跑补货150–300件${caHint}`);
    return {
      code: 'A',
      label: isHealthyPromoPush ? '📣 A级·推广爬坡中' : '⚡ A级·主力放大',
      tone: 'warning',
      score,
      bd,
      seedAlert,
      seedText,
      gate30: isHealthyPromoPush ? 'PROMO' : (hasReal30Sample && nat30 >= 35 ? 'PASS' : 'WATCH'),
      preAdM,
      unitPre: unitPreLocal,
      promoPhase: isPromoWindow,
      promoTag,
      advice: `14天评分${score}分。${promoNote}。`,
    };
  }

  if (score >= 35) {
    const promoNote = isHealthyPromoPush
      ? `距旺季${monthsToPeak}个月且裸毛利健康(${preAdM}%)，属推广爬坡期，暂控预算优化CTR(${ctr14}%)/自然位，暂不盲目大补`
      : `14天评分${score}分(CVR${cvr14}%·CTR${ctr14}%·裸毛${preAdM}%)，暂不补货！观察至第30天或优化主图/精准词后再定级`;
    return {
      code: 'B',
      label: isHealthyPromoPush ? '📣 B级·推广观察' : '🌱 B级·观察测款',
      tone: 'info',
      score,
      bd,
      seedAlert,
      seedText,
      gate30: isHealthyPromoPush ? 'PROMO' : 'WATCH',
      preAdM,
      unitPre: unitPreLocal,
      promoPhase: isPromoWindow,
      promoTag,
      advice: `${promoNote}。`,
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
    preAdM,
    unitPre: unitPreLocal,
    promoPhase: isPromoWindow,
    promoTag: '',
    advice: `14天评分仅${score}分(量${vol14Eq}·CVR${cvr14}%·CTR${ctr14}%·裸毛${preAdM}%)，严禁补货！关大词广告只留精准长尾保本清首单。`,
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
    const directOrders = num(r.direct_orders);
    const indirectOrders = num(r.indirect_orders);
    const clicks = num(r.clicks);
    const impressions = num(r.impressions);
    const acos = sales > 0 ? round((spends / sales) * 100, 1) : (spends > 0 ? 999 : 0);
    const cvr = clicks > 0 ? round((orders / clicks) * 100, 1) : num(r.cvr);
    const ctr = impressions > 0 ? round((clicks / impressions) * 100, 2) : num(r.ctr);
    const cpc = clicks > 0 ? round(spends / clicks, 2) : num(r.cpc);
    return { spends, sales, orders, directOrders, indirectOrders, clicks, impressions, acos, cvr, ctr, cpc };
  };

  const normTib = (raw) => {
    const v = num(raw, -1);
    if (v < 0) return null;
    if (v <= 1) return Math.round(v * 100);
    return Math.min(100, Math.round(v));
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
        // Resolve linked products (via adProductRows or HM/IG model code in campaign name)
        let linked = [...(campProducts.get(cid)?.values() || [])];
        if (!linked.length) {
          const codes = name.toUpperCase().match(/(?:HM|IG)\d+/g) || [];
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
        const beAcos = primaryProd?.metrics?.breakEvenAcos || config.adRules.defaultBreakEvenAcos;
        const dEnd = primaryProd?.seasonTiming?.daysToPeakEnd ?? 120;
        const isEvg = Boolean(primaryProd?.isEvergreen);
        const stage = (!isEvg && dEnd > 75 && dEnd <= 250) ? 'promo' : (!isEvg && dEnd <= 45) ? 'harvest' : 'ramp';
        const targetAcos = stage === 'promo'
          ? round(Math.min(48, Math.max(beAcos * 1.12, 34)), 1)
          : stage === 'harvest'
            ? round(Math.max(15, beAcos * 0.68), 1)
            : round(Math.max(18, beAcos * 0.88), 1);

        const rawSd = String(r.start_date || r.creation_date || '').slice(0, 10);
        const startDate = /^\d{4}-\d{2}-\d{2}$/.test(rawSd) ? rawSd : '';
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
          startDate,
          dailyBudget: round(num(r.daily_budget || r.budget), 2),
          isOutOfBudget: String(r.serving_status || '').includes('OUT_OF_BUDGET'),
          topShare: round(num(r.top_of_search_impression_share), 2),
          placementTop: Math.round(num(r.placement_top)),
          timeInBudgetPct: normTib(r.campaign_budget_suggestion_percent_time_in_budget),
          avgOobTime: round(num(r.avg_over_budget_time), 1),
          sugBudget: round(num(r.suggestion_budget), 2),
          principal,
          seasonId: primaryProd?.seasonId || detectSeasonIdLoose(`${name} ${port}`),
          seasonName: primaryProd?.seasonName || detectSeasonNameLoose(`${name} ${port}`, config.seasons),
          breakEvenAcos: beAcos,
          stage,
          targetAcos,
          unitPrice: primaryProd?.metrics?.price || 18,
          linkedAsins: linked.slice(0, 6).map((p) => ({ asin: p.asin, model: p.model, msku: p.msku })),
          w: {
            d7: { spends: 0, sales: 0, orders: 0, directOrders: 0, indirectOrders: 0, clicks: 0, impressions: 0, acos: 0, cvr: 0, ctr: 0, cpc: 0 },
            d14: { spends: 0, sales: 0, orders: 0, directOrders: 0, indirectOrders: 0, clicks: 0, impressions: 0, acos: 0, cvr: 0, ctr: 0, cpc: 0 },
            d30: { spends: 0, sales: 0, orders: 0, directOrders: 0, indirectOrders: 0, clicks: 0, impressions: 0, acos: 0, cvr: 0, ctr: 0, cpc: 0 },
          },
        });
      }
      const entry = merged.get(cid);
      const sdCand = String(r.start_date || r.creation_date || '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(sdCand) && (!entry.startDate || sdCand < entry.startDate)) {
        entry.startDate = sdCand;
      }
      entry.w[winKey] = parseCampRow(r);
      if (winKey === 'd7') {
        entry.state = String(r.state || entry.state);
        entry.isOutOfBudget = String(r.serving_status || '').includes('OUT_OF_BUDGET');
        if (num(r.daily_budget || r.budget) > 0) entry.dailyBudget = round(num(r.daily_budget || r.budget), 2);
        if (num(r.top_of_search_impression_share) > 0) entry.topShare = round(num(r.top_of_search_impression_share), 2);
        if (num(r.placement_top) > 0) entry.placementTop = Math.round(num(r.placement_top));
        const tib7 = normTib(r.campaign_budget_suggestion_percent_time_in_budget);
        if (tib7 !== null) entry.timeInBudgetPct = tib7;
        if (num(r.avg_over_budget_time) > 0) entry.avgOobTime = round(num(r.avg_over_budget_time), 1);
        if (num(r.suggestion_budget) > 0) entry.sugBudget = round(num(r.suggestion_budget), 2);
      }
    }
  };

  ingest(camp30, 'd30');
  ingest(camp14, 'd14');
  ingest(camp7, 'd7');

  const computeSugBid = (m, targetAcos, fallbackPrice) => {
    const cpc = m.cpc || 0;
    if (m.orders > 0 && m.clicks > 0) {
      const up = m.sales > 0 ? (m.sales / m.orders) : (fallbackPrice || 18);
      const formula = (targetAcos / 100) * up * (m.orders / m.clicks);
      const lo = Math.max(0.18, (cpc || 0.4) * 0.55);
      const hi = Math.max(2.2, (cpc || 0.4) * 1.4);
      const sug = round(Math.max(lo, Math.min(hi, formula)), 2);
      const deltaPct = cpc > 0 ? Math.round(((sug - cpc) / cpc) * 100) : 0;
      return { sugBid: sug, bidPct: deltaPct };
    }
    if (cpc > 0 && m.spends >= 6) {
      const sug = round(Math.max(0.18, cpc * 0.72), 2);
      return { sugBid: sug, bidPct: -28 };
    }
    return { sugBid: cpc, bidPct: 0 };
  };

  const diagnoseWindow = (m, c) => {
    const tAcos = c.targetAcos || c.breakEvenAcos;
    const isBudgetTight = Boolean(c.isOutOfBudget || c.avgOobTime >= 1.5 || (c.timeInBudgetPct !== null && c.timeInBudgetPct < 85));
    const { sugBid, bidPct } = computeSugBid(m, tAcos, c.unitPrice);
    const sugBud = c.sugBudget > c.dailyBudget ? round(Math.min(c.dailyBudget * 1.6, Math.max(c.dailyBudget * 1.25, c.sugBudget)), 0) : round(c.dailyBudget * 1.3, 0);
    const haloPct = m.orders > 0 ? Math.round((m.indirectOrders / m.orders) * 100) : 0;

    if (c.state !== 'enabled') return { status: 'paused', tag: '已暂停', tone: 'neutral', sugBid: 0, bidPct: 0, sugBud: c.dailyBudget, advice: '活动已暂停。' };
    if (m.spends === 0) return { status: 'idle', tag: '无消耗', tone: 'neutral', sugBid: 0, bidPct: 0, sugBud: c.dailyBudget, advice: '当前周期无花费。' };
    if (m.orders === 0 && (m.spends >= 10 || m.clicks >= 14)) {
      return {
        status: 'inefficient', tag: '🛑 0单烧钱', tone: 'danger', sugBid, bidPct, sugBud: c.dailyBudget,
        advice: `花费 ${sym}${m.spends}（${m.clicks}点）0单，建议竞价 ${sym}${m.cpc} → ${sym}${sugBid} (${bidPct}%) 或暂停并清理搜索词！`,
      };
    }
    if (m.orders > 0 && m.acos > tAcos * 1.25 && m.spends >= 12) {
      const haloNote = haloPct >= 35 ? `（含${haloPct}%连带单，勿直接关停）` : '';
      return {
        status: 'inefficient', tag: c.stage === 'promo' ? '✂️ 推广期偏高' : '🛑 超目标线低效', tone: c.stage === 'promo' ? 'warning' : 'danger',
        sugBid, bidPct, sugBud: c.dailyBudget,
        advice: `ACoS ${m.acos}% 超目标 ${tAcos}%（CVR ${m.cvr}%）${haloNote}，公式建议竞价 ${sym}${m.cpc} → ${sym}${sugBid} (${bidPct}%)。`,
      };
    }
    if (isBudgetTight && m.orders >= 2 && m.acos <= tAcos * 1.05) {
      const oobTxt = c.avgOobTime >= 1 ? `日均断预算${c.avgOobTime}h` : (c.timeInBudgetPct !== null && c.timeInBudgetPct < 85 ? `预算在线率仅${c.timeInBudgetPct}%` : '触发超预算');
      return {
        status: 'budget_capped', tag: '⚡ 盈利超预算', tone: 'success', sugBid, bidPct, sugBud,
        advice: `ACoS ${m.acos}% ≤ 目标${tAcos}%，${oobTxt}！建议日预算 ${sym}${c.dailyBudget} → ${sym}${sugBud}。`,
      };
    }
    if (m.orders >= 2 && m.acos <= tAcos * 0.85 && m.cvr >= 8) {
      const tosNote = c.topShare > 0 && c.topShare < 5 ? `首页顶部份额仅${c.topShare}%，可加顶部溢价+15%` : `可小幅提价至 ${sym}${sugBid} 抢量`;
      return {
        status: 'winner', tag: '🚀 高效放量', tone: 'success', sugBid, bidPct, sugBud,
        advice: `盈利强劲（ACoS ${m.acos}%·CVR ${m.cvr}%），${tosNote}。`,
      };
    }
    if (m.acos > tAcos && m.spends >= 8) {
      return {
        status: 'watch_high', tag: '✂️ 略超线·控价', tone: 'warning', sugBid, bidPct, sugBud: c.dailyBudget,
        advice: `ACoS ${m.acos}% 略高于目标 ${tAcos}%，建议竞价 ${sym}${m.cpc} → ${sym}${sugBid} (${bidPct}%)。`,
      };
    }
    return { status: 'healthy', tag: '✅ 健康运行', tone: 'neutral', sugBid, bidPct, sugBud: c.dailyBudget, advice: `ACoS ${m.acos}% 优于目标线 ${tAcos}%，保持运行。` };
  };

  const campaigns = [...merged.values()].map((c) => {
    const diag = {
      d7: diagnoseWindow(c.w.d7, c),
      d14: diagnoseWindow(c.w.d14, c),
      d30: diagnoseWindow(c.w.d30, c),
    };
    const acosDelta7vs30 = (c.w.d7.orders > 0 && c.w.d30.orders > 0)
      ? round(c.w.d7.acos - c.w.d30.acos, 1)
      : 0;
    const totOrd30 = c.w.d30.orders || 0;
    const haloPct = totOrd30 > 0 ? Math.round((c.w.d30.indirectOrders / totOrd30) * 100) : 0;
    return { ...c, diag, acosDelta7vs30, haloPct };
  }).sort((a, b) => (a.state === 'enabled' ? 0 : 1) - (b.state === 'enabled' ? 0 : 1) || b.w.d7.spends - a.w.d7.spends || b.w.d30.spends - a.w.d30.spends);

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
