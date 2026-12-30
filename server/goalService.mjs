import { writeStore } from './safeJson.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from './env.mjs';
import {
  parseWorkbookBuffer,
  parseWorkbookFile,
  extractPerformanceRecords,
  detectYearMonth,
} from './xlsxReader.mjs';

const DATA_DIR = path.join(ROOT_DIR, 'data');
const GOALS_FILE = path.join(DATA_DIR, 'cct-goals.json');
const FBM_HIST_FILE = path.join(DATA_DIR, 'fbm-hist-freight.json');
const DATA_CACHE_FILE = path.join(DATA_DIR, 'cache.json');

const CA_SIDS = new Set(['5846', '7205']);
const SHOP_NAMES = {
  '5845': 'Giga-US',
  '5846': 'Giga-CA',
  '7204': 'InGozen-US',
  '7205': 'InGozen-CA',
};

function round(v, d = 2) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  const f = 10 ** d;
  return Math.round((n + Number.EPSILON) * f) / f;
}

export const DEFAULT_GOALS_STATE = {
  version: 1,
  owner: '车翠婷',
  category: '鹅服',
  config: {
    localDir: 'E:\\资料\\业绩',
    usdRate: 6.7,
    cadRate: 4.8,
    fbmMode: 'lingxing_hist', // 'lingxing_hist' | 'by_weight' | 'fixed'
    fbmModeHistMigrated: true,
    fbmUsPerKg: 90,
    fbmUsRegRmb: 18,
    fbmCaPerKg: 105,
    fbmCaRegRmb: 20,
    defaultWeightG: 140,
    fbmFixedUsRmb: 37.16,
    fbmFixedCaRmb: 32.17,
    deductExistingMfnLog: false, // false = conservative full FBM freight deduction; true = subtract |mfn_logistics_costs| (~¥3/unit)
    commissionLagMonths: 2,
  },
  years: {
    '2026': {
      year: 2026,
      label: '2026年度目标',
      effectiveStartDate: '2026-03-22',
      salesTargetWan: 300,
      profitTargetWan: 50,
      note: '运营：车翠婷 · 负责品类：鹅服 · 销售挑战目标300万 · 毛利额目标50万（2026-03-22入职起算，1-2月及3.22前不计入）',
      monthlyTargets: {
        '1': { salesWan: 0, profitWan: 0, seasonNote: '入职前（3.22入职·不计入）' },
        '2': { salesWan: 0, profitWan: 0, seasonNote: '入职前（3.22入职·不计入）' },
        '3': { salesWan: 0, profitWan: 0, seasonNote: '3.22入职起算（3.22–3.31计入累计）' },
        '4': { salesWan: 10, profitWan: 1.67, seasonNote: '复活节/春款' },
        '5': { salesWan: 20, profitWan: 3.33, seasonNote: '夏款/毕业季' },
        '6': { salesWan: 20, profitWan: 3.33, seasonNote: '独立日/夏款' },
        '7': { salesWan: 20, profitWan: 3.33, seasonNote: '返校季/夏款（重点月）', highlight: true },
        '8': { salesWan: 35, profitWan: 5.83, seasonNote: '秋款/橄榄球起量' },
        '9': { salesWan: 45, profitWan: 7.5, seasonNote: '秋款/万圣节高峰（重点月）', highlight: true },
        '10': { salesWan: 40, profitWan: 6.67, seasonNote: '万圣节/感恩节' },
        '11': { salesWan: 55, profitWan: 9.17, seasonNote: '感恩节/黑五/圣诞（重点月）', highlight: true },
        '12': { salesWan: 55, profitWan: 9.17, seasonNote: '圣诞节/冬款/情人节起量（重点月）', highlight: true },
      },
    },
    '2027': {
      year: 2027,
      label: '2027年度目标',
      salesTargetWan: 500,
      profitTargetWan: 110,
      note: '来自《车翠婷2027年目标拆分表》· 挑战500万销售额 / 110万毛利额（目标毛利率22.0% · 预估需41,459件）',
      monthlyTargets: {
        '1': { salesWan: 40, profitWan: 8.8, sharePct: 8, estUnits: 3317, seasonNote: '春季：情人节、圣帕特里克节、复活节、春款' },
        '2': { salesWan: 40, profitWan: 8.8, sharePct: 8, estUnits: 3317, seasonNote: '春季：圣帕特里克节、复活节、春款' },
        '3': { salesWan: 50, profitWan: 11.0, sharePct: 10, estUnits: 4146, seasonNote: '春季：复活节、春款高峰', highlight: true },
        '4': { salesWan: 40, profitWan: 8.8, sharePct: 8, estUnits: 3317, seasonNote: '春季尾声/夏款起量' },
        '5': { salesWan: 40, profitWan: 8.8, sharePct: 8, estUnits: 3317, seasonNote: '夏季：美国国庆、开学季、夏款' },
        '6': { salesWan: 35, profitWan: 7.7, sharePct: 7, estUnits: 2902, seasonNote: '夏季：独立日高峰、夏款' },
        '7': { salesWan: 30, profitWan: 6.6, sharePct: 6, estUnits: 2488, seasonNote: '夏季：开学季、夏款' },
        '8': { salesWan: 40, profitWan: 8.8, sharePct: 8, estUnits: 3317, seasonNote: '秋季：秋款、万圣节、橄榄球' },
        '9': { salesWan: 50, profitWan: 11.0, sharePct: 10, estUnits: 4146, seasonNote: '秋季：秋款/万圣节高峰', highlight: true },
        '10': { salesWan: 45, profitWan: 9.9, sharePct: 9, estUnits: 3731, seasonNote: '秋季：万圣节/感恩节' },
        '11': { salesWan: 50, profitWan: 11.0, sharePct: 10, estUnits: 4146, seasonNote: '冬季：冬款、圣诞节高峰', highlight: true },
        '12': { salesWan: 40, profitWan: 8.8, sharePct: 8, estUnits: 3317, seasonNote: '冬季：冬款、圣诞节、情人节起量' },
      },
      modelRef: {
        avgPriceRmb: 120.6,
        totalEstUnits: 41459,
        targetMarginPct: 22.0,
        sGrade: { needCount: 10.3, avgUnits: 1800, avgSalesWan: 21.71, marginPct: 25, avgProfitWan: 5.43, needProfitWan: 55.65 },
        aGrade: { needCount: 25.0, avgUnits: 1200, avgSalesWan: 14.47, marginPct: 15, avgProfitWan: 2.17, needProfitWan: 54.35 },
        evergreenNote: '四季产品独立赛道2款（均款18.1万/1262件，加权毛利率15.6%，覆盖B/清仓波动）；预计需有效产品36款（S级10-11款 + A级25款）。',
      },
    },
  },
  // Settled months from real Excel / manual confirmation: { '2026-03': { salesRmb, grossProfitRmb, ... } }
  settlements: {},
  // Cached Lingxing monthly order profit snapshots: { '2026-10': { ... } }
  lingxingCache: {},
  // Per-month manual FBM shipping overrides: { '2026-11': { fbmShipRmb, note, updatedAt } }
  fbmOverrides: {},
  // Saved seasonal supply x sales cycle forecast plans per year: { '2027': { scen, includeUnassignedIg, overrides, updatedAt } }
  seasonPlans: {},
};

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

export function loadGoalsStore() {
  try {
    if (fs.existsSync(GOALS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(GOALS_FILE, 'utf-8'));
      const mergedYears = {
        ...structuredClone(DEFAULT_GOALS_STATE.years),
        ...(parsed.years || {}),
      };
      // Ensure 2026 onboarding cutoff (2026-03-22) is applied even on existing saved stores
      if (mergedYears['2026'] && !mergedYears['2026'].effectiveStartDate) {
        mergedYears['2026'].effectiveStartDate = '2026-03-22';
        mergedYears['2026'].note = DEFAULT_GOALS_STATE.years['2026'].note;
        const mt = mergedYears['2026'].monthlyTargets || {};
        if (mt['1'] && mt['1'].seasonNote === '无月度指标') mt['1'].seasonNote = '入职前（3.22入职·不计入）';
        if (mt['2'] && mt['2'].seasonNote === '无月度指标') mt['2'].seasonNote = '入职前（3.22入职·不计入）';
        if (mt['3'] && mt['3'].seasonNote && mt['3'].seasonNote.startsWith('无月度指标')) mt['3'].seasonNote = '3.22入职起算（3.22–3.31计入累计）';
      }
      const mergedCfg = {
        ...DEFAULT_GOALS_STATE.config,
        ...(parsed.config || {}),
      };
      // One-time auto-upgrade from legacy weight-formula default to Lingxing real historical FBM charges
      if (!parsed.config?.fbmModeHistMigrated) {
        if (!parsed.config?.fbmMode || parsed.config.fbmMode === 'by_weight') {
          mergedCfg.fbmMode = 'lingxing_hist';
        }
        if (!parsed.config?.fbmFixedUsRmb || Number(parsed.config.fbmFixedUsRmb) === 30.6) {
          mergedCfg.fbmFixedUsRmb = 37.16;
        }
        if (!parsed.config?.fbmFixedCaRmb || Number(parsed.config.fbmFixedCaRmb) === 34.7) {
          mergedCfg.fbmFixedCaRmb = 32.17;
        }
        mergedCfg.fbmModeHistMigrated = true;
      }
      return {
        ...structuredClone(DEFAULT_GOALS_STATE),
        ...parsed,
        config: mergedCfg,
        years: mergedYears,
        settlements: parsed.settlements || {},
        lingxingCache: parsed.lingxingCache || {},
        fbmOverrides: parsed.fbmOverrides || {},
        seasonPlans: parsed.seasonPlans || {},
      };
    }
  } catch (err) {
    console.warn('[goalService] Failed to read cct-goals.json, using defaults:', err.message);
  }
  return structuredClone(DEFAULT_GOALS_STATE);
}

export function saveGoalsStore(store) {
  ensureDir();
  writeStore(GOALS_FILE, store);
}

const DEFAULT_FBM_HIST = {
  fetchedAtMs: 0,
  months: [],
  bySiteAsin: {},
  bySiteSku: {},
  bySiteModel: {},
  siteAvg: { US: { unitRmb: 37.16, qty: 0 }, CA: { unitRmb: 32.17, qty: 0 } },
};

let _fbmHistMem = { mtimeMs: -1, data: DEFAULT_FBM_HIST };

export function loadFbmHistFreight() {
  try {
    if (fs.existsSync(FBM_HIST_FILE)) {
      const st = fs.statSync(FBM_HIST_FILE);
      if (st.mtimeMs === _fbmHistMem.mtimeMs && _fbmHistMem.data) {
        return _fbmHistMem.data;
      }
      const parsed = JSON.parse(fs.readFileSync(FBM_HIST_FILE, 'utf-8'));
      if (parsed && typeof parsed === 'object') {
        _fbmHistMem = { mtimeMs: st.mtimeMs, data: { ...DEFAULT_FBM_HIST, ...parsed } };
        return _fbmHistMem.data;
      }
    }
    // Bootstrap from data/cache.json once if sidecar hasn't been written yet
    if (fs.existsSync(DATA_CACHE_FILE)) {
      const st = fs.statSync(DATA_CACHE_FILE);
      if (st.mtimeMs === _fbmHistMem.mtimeMs && _fbmHistMem.data) {
        return _fbmHistMem.data;
      }
      const raw = JSON.parse(fs.readFileSync(DATA_CACHE_FILE, 'utf-8'));
      const h = raw?.fbmHistFreightCache;
      if (h && typeof h === 'object' && h.bySiteAsin && Object.keys(h.bySiteAsin).length > 0) {
        const merged = { ...DEFAULT_FBM_HIST, ...h };
        try {
          ensureDir();
          fs.writeFileSync(FBM_HIST_FILE, JSON.stringify(merged, null, 2), 'utf-8');
          const stNew = fs.statSync(FBM_HIST_FILE);
          _fbmHistMem = { mtimeMs: stNew.mtimeMs, data: merged };
        } catch {
          _fbmHistMem = { mtimeMs: st.mtimeMs, data: merged };
        }
        return merged;
      }
    }
  } catch (err) {
    console.warn('[goalService] Failed to read fbm-hist-freight.json:', err.message);
  }
  return DEFAULT_FBM_HIST;
}

function buildWeightLookup(dataService) {
  const bySku = new Map();
  const byModel = new Map();
  const list = dataService?.cache?.localProductsCache?.list || [];
  for (const item of list) {
    let wt = Number(item.cg_product_gross_weight || 0);
    const unit = String(item.cg_product_gross_weight_unit || 'g').toLowerCase();
    if (unit === 'kg') wt *= 1000;
    if (!(wt > 0)) continue;
    const sku = String(item.sku || '').trim().toUpperCase();
    const model = String(item.model || '').trim().toUpperCase();
    if (sku) bySku.set(sku, wt);
    if (model) {
      const prev = byModel.get(model) || 0;
      if (wt > prev) byModel.set(model, wt);
    }
  }
  return { bySku, byModel };
}

function lookupSkuWeightG(localSku, model, weightMap, defaultWeightG = 140) {
  const s = String(localSku || '').trim().toUpperCase();
  if (s && weightMap.bySku.has(s)) return weightMap.bySku.get(s);
  const m = String(model || '').trim().toUpperCase();
  if (m && weightMap.byModel.has(m)) return weightMap.byModel.get(m);
  // Try stripping suffix from localSku like HM100116_ZUHE -> HM100116
  const base = s.split('_')[0];
  if (base && weightMap.byModel.has(base)) return weightMap.byModel.get(base);
  return Number(defaultWeightG) || 140;
}

function resolveUnitFbmRmb(it, cfg, fbmHist) {
  const site = it.site === 'CA' ? 'CA' : 'US';
  const isCA = site === 'CA';
  const kg = Math.max(0.05, (Number(it.weightG) || Number(cfg.defaultWeightG) || 140) / 1000);
  const perKg = isCA ? Number(cfg.fbmCaPerKg || 105) : Number(cfg.fbmUsPerKg || 90);
  const reg = isCA ? Number(cfg.fbmCaRegRmb || 20) : Number(cfg.fbmUsRegRmb || 18);
  const formulaRmb = round(kg * perKg + reg, 2);

  if (cfg.fbmMode === 'fixed') {
    const fixedVal = isCA ? Number(cfg.fbmFixedCaRmb || 32.17) : Number(cfg.fbmFixedUsRmb || 37.16);
    return { unitRmb: round(fixedVal, 2), rateSrc: '固定单均', isHistReal: false };
  }
  if (cfg.fbmMode === 'by_weight') {
    return { unitRmb: formulaRmb, rateSrc: '毛重公式', isHistReal: false };
  }

  // Default: 'lingxing_hist' — exact per-SKU historical Lingxing charges, fallback to max(weight formula, site historical avg)
  const hist = fbmHist || DEFAULT_FBM_HIST;
  const asin = String(it.asin || '').trim();
  const lsku = String(it.localSku || '').trim().toUpperCase();
  const mod = String(it.model || '').trim().toUpperCase();
  const hitAsin = asin ? hist.bySiteAsin?.[`${site}:${asin}`] : null;
  if (hitAsin && Number(hitAsin.unitRmb) > 0) {
    return { unitRmb: round(hitAsin.unitRmb, 2), rateSrc: `领星实收(${hitAsin.qty}单)`, isHistReal: true };
  }
  const hitSku = lsku ? hist.bySiteSku?.[`${site}:${lsku}`] : null;
  if (hitSku && Number(hitSku.unitRmb) > 0) {
    return { unitRmb: round(hitSku.unitRmb, 2), rateSrc: `领星实收(${hitSku.qty}单)`, isHistReal: true };
  }
  const hitMod = mod ? hist.bySiteModel?.[`${site}:${mod}`] : null;
  if (hitMod && Number(hitMod.unitRmb) > 0) {
    return { unitRmb: round(hitMod.unitRmb, 2), rateSrc: `领星同款(${hitMod.qty}单)`, isHistReal: true };
  }
  const siteFloor = Number(hist.siteAvg?.[site]?.unitRmb || (isCA ? 32.17 : 37.16));
  if (formulaRmb >= siteFloor) {
    return { unitRmb: formulaRmb, rateSrc: '重货公式', isHistReal: false };
  }
  return { unitRmb: round(siteFloor, 2), rateSrc: '领星站均兜底', isHistReal: false };
}

function isMonthBeforeStart(year, month, effectiveStartDate = '') {
  if (!effectiveStartDate || !/^\d{4}-\d{2}-\d{2}$/.test(effectiveStartDate)) return false;
  const lastDay = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
  const monthEnd = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return monthEnd < effectiveStartDate;
}

function getMonthDateRange(year, month, effectiveStartDate = '') {
  const y = Number(year);
  const m = Number(month);
  let startDate = `${y}-${String(m).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const now = new Date();
  const curY = now.getUTCFullYear();
  const curM = now.getUTCMonth() + 1;
  const curD = now.getUTCDate();
  let endDay = lastDay;
  let isPartial = false;
  if (y === curY && m === curM) {
    // Use yesterday/today for current month (Lingxing real-time partition can lag today)
    endDay = Math.max(1, curD);
    isPartial = endDay < lastDay;
  }
  const endDate = `${y}-${String(m).padStart(2, '0')}-${String(endDay).padStart(2, '0')}`;
  if (effectiveStartDate && /^\d{4}-\d{2}-\d{2}$/.test(effectiveStartDate) && effectiveStartDate > startDate && effectiveStartDate <= endDate) {
    startDate = effectiveStartDate;
    isPartial = true;
  }
  return { startDate, endDate, isPartial, endDay, lastDay };
}

/**
 * Fetch one month's Lingxing Order Profit (CNY) for 车翠婷 (all US+CA shops)
 * and compute exact SKU-level FBM shipping cost.
 */
export async function fetchLingxingMonthProfit(dataService, year, month, cfg, effectiveStartDate = '') {
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  const { startDate, endDate, isPartial, endDay, lastDay } = getMonthDateRange(year, month, effectiveStartDate);
  const client = dataService.client;
  if (!client || !client.isConfigured()) {
    throw new Error('领星 MCP Key 未配置，无法拉取订单利润');
  }

  const queryPages = async (sDate, eDate) => {
    const all = [];
    let offset = 0;
    const length = 200;
    let total = 0;
    for (let page = 0; page < 12; page++) {
      const res = await client.action('query_order_profit_list', {
        start_date: sDate,
        end_date: eDate,
        currency_type: 'CNY',
        summary_field: 'asin',
        turn_on_summary: '0',
        sort_type: 'desc',
        length: String(length),
        offset: String(offset),
        source_service: 'mcp',
        external_service_mark: 1,
        search_type: 0,
        service_type: 1,
      });
      total = Number(res?.total || 0);
      const list = Array.isArray(res?.list) ? res.list : [];
      all.push(...list);
      if (all.length >= total || list.length === 0) break;
      offset += list.length;
    }
    return all;
  };

  let allRows = [];
  let actualEndDate = endDate;
  try {
    allRows = await queryPages(startDate, endDate);
  } catch (err) {
    // Fallback: if today's real-time partition errors on Lingxing, step back 1 day
    const prev = new Date(new Date(`${endDate}T00:00:00Z`).getTime() - 86400000).toISOString().slice(0, 10);
    if (prev >= startDate) {
      actualEndDate = prev;
      allRows = await queryPages(startDate, prev);
    } else {
      throw err;
    }
  }

  const weightMap = buildWeightLookup(dataService);
  const ownerName = '车翠婷';

  const cctRows = allRows.filter((r) => {
    const pn = Array.isArray(r.principal_names)
      ? r.principal_names.join(',')
      : String(r.principal_names || r.principal_name || '');
    if (pn.includes(ownerName)) return true;
    const skus = (r.price_list || []).map((x) => String(x.seller_sku || '')).join(',');
    return /\bCCT/i.test(skus);
  });

  let salesRmb = 0;
  let afnSalesRmb = 0;
  let mfnSalesRmb = 0;
  let buyerShipRevRmb = 0;
  let netAmountRmb = 0;
  let rawGrossProfitRmb = 0;
  let adSpendRmb = 0;
  let volume = 0;
  let afnVolume = 0;
  let mfnVolume = 0;
  let mfnUsVolume = 0;
  let mfnCaVolume = 0;
  let mfnLogisticsAlreadyRmb = 0; // Lingxing's tiny default head freight (~¥3/unit, negative in Lingxing)

  const byShop = {};
  const fbmItems = [];

  for (const r of cctRows) {
    const sid = String((r.sids && r.sids[0]) || '');
    const countryObj = Array.isArray(r.seller_store_countries) ? r.seller_store_countries[0] : null;
    const isCA =
      CA_SIDS.has(sid) ||
      String(countryObj?.country || '').includes('加拿大') ||
      String(countryObj?.name || '').toUpperCase().includes('-CA');
    const site = isCA ? 'CA' : 'US';
    const shopName = countryObj?.name || SHOP_NAMES[sid] || `SID-${sid || 'UNK'}`;

    const amt = Number(r.amount || 0);
    const afnAmt = Number(r.afn_amount || 0);
    const mfnAmt = Number(r.mfn_amount || 0);
    const shipRev = Number(r.mfn_shipping_cost || 0) + Number(r.afn_shipping_cost || 0);
    const netAmt = Number(r.net_amount || 0);
    const gp = Number(r.gross_profit || 0);
    const sp = Math.abs(Number(r.spend || 0));
    const vol = Number(r.volume || 0);
    const afnV = Number(r.afn_volume || 0);
    const mfnV = Number(r.mfn_volume || 0);
    const mfnLog = Math.abs(Number(r.mfn_logistics_costs || 0));

    salesRmb += amt;
    afnSalesRmb += afnAmt;
    mfnSalesRmb += mfnAmt;
    buyerShipRevRmb += shipRev;
    netAmountRmb += netAmt;
    rawGrossProfitRmb += gp;
    adSpendRmb += sp;
    volume += vol;
    afnVolume += afnV;
    mfnVolume += mfnV;
    mfnLogisticsAlreadyRmb += mfnLog;
    if (isCA) mfnCaVolume += mfnV;
    else mfnUsVolume += mfnV;

    if (!byShop[shopName]) {
      byShop[shopName] = { shop: shopName, site, salesRmb: 0, rawGpRmb: 0, afnVol: 0, mfnVol: 0 };
    }
    byShop[shopName].salesRmb += amt;
    byShop[shopName].rawGpRmb += gp;
    byShop[shopName].afnVol += afnV;
    byShop[shopName].mfnVol += mfnV;

    if (mfnV > 0) {
      const localSku = r.local_infos?.[0]?.local_sku || r.price_list?.[0]?.local_sku || '';
      const model = (Array.isArray(r.model) ? r.model[0] : r.model) || r.price_list?.[0]?.model || '';
      const asin = r.asins?.[0]?.asin || r.asin_list?.[0] || '';
      const localName = r.local_infos?.[0]?.local_name || '';
      const weightG = lookupSkuWeightG(localSku, model, weightMap, cfg.defaultWeightG);
      fbmItems.push({
        asin,
        localSku: localSku || model || asin,
        model: model || localSku || asin,
        name: localName.slice(0, 48),
        site,
        shop: shopName,
        mfnVol: mfnV,
        afnVol: afnV,
        weightG: round(weightG, 0),
        mfnAmountRmb: round(mfnAmt, 2),
        mfnShipRevRmb: round(Number(r.mfn_shipping_cost || 0), 2),
        mfnLogAlreadyRmb: round(mfnLog, 2),
        rawGpRmb: round(gp, 2),
      });
    }
  }

  fbmItems.sort((a, b) => b.mfnVol - a.mfnVol);

  return {
    ym,
    startDate,
    endDate: actualEndDate,
    isPartial,
    coveredDays: endDay,
    monthDays: lastDay,
    fetchedAt: new Date().toISOString(),
    skuCount: cctRows.length,
    salesRmb: round(salesRmb, 2),
    afnSalesRmb: round(afnSalesRmb, 2),
    mfnSalesRmb: round(mfnSalesRmb, 2),
    buyerShipRevRmb: round(buyerShipRevRmb, 2),
    netAmountRmb: round(netAmountRmb, 2),
    rawGrossProfitRmb: round(rawGrossProfitRmb, 2),
    adSpendRmb: round(adSpendRmb, 2),
    volume,
    afnVolume,
    mfnVolume,
    mfnUsVolume,
    mfnCaVolume,
    mfnLogisticsAlreadyRmb: round(mfnLogisticsAlreadyRmb, 2),
    byShop: Object.values(byShop).map((s) => ({
      ...s,
      salesRmb: round(s.salesRmb, 2),
      rawGpRmb: round(s.rawGpRmb, 2),
    })),
    fbmItems,
  };
}

function evaluateFbmForMonth(lx, cfg, fbmOverride, fbmHist) {
  if (!lx) {
    return {
      estFbmShipRmb: 0,
      effectiveFbmShipRmb: fbmOverride ? Number(fbmOverride.fbmShipRmb || 0) : 0,
      isManualOverride: Boolean(fbmOverride),
      overrideNote: fbmOverride?.note || '',
      fbmItemsCalc: [],
      avgUnitFbmRmb: 0,
      histMatchedCount: 0,
    };
  }
  let histMatchedCount = 0;
  const fbmItemsCalc = (lx.fbmItems || []).map((it) => {
    const resolved = resolveUnitFbmRmb(it, cfg, fbmHist);
    const unitRmb = resolved.unitRmb;
    if (resolved.isHistReal) histMatchedCount += 1;
    const grossShip = round(it.mfnVol * unitRmb, 2);
    const offset = cfg.deductExistingMfnLog ? Number(it.mfnLogAlreadyRmb || 0) : 0;
    const netDeduct = round(Math.max(0, grossShip - offset), 2);
    return {
      ...it,
      unitFbmRmb: unitRmb,
      fbmRateSrc: resolved.rateSrc,
      isHistReal: resolved.isHistReal,
      estFbmShipRmb: grossShip,
      netDeductRmb: netDeduct,
    };
  });

  const grossEst = round(fbmItemsCalc.reduce((s, x) => s + x.estFbmShipRmb, 0), 2);
  const netEst = round(fbmItemsCalc.reduce((s, x) => s + x.netDeductRmb, 0), 2);
  const hasOverride = fbmOverride && fbmOverride.fbmShipRmb !== null && fbmOverride.fbmShipRmb !== undefined && fbmOverride.fbmShipRmb !== '';
  const effectiveFbmShipRmb = hasOverride ? round(Number(fbmOverride.fbmShipRmb), 2) : netEst;
  const avgUnitFbmRmb = lx.mfnVolume > 0 ? round(effectiveFbmShipRmb / lx.mfnVolume, 2) : 0;

  return {
    grossEstFbmShipRmb: grossEst,
    estFbmShipRmb: netEst,
    effectiveFbmShipRmb,
    isManualOverride: hasOverride,
    overrideNote: hasOverride ? (fbmOverride.note || '') : '',
    fbmItemsCalc,
    avgUnitFbmRmb,
    histMatchedCount,
  };
}

export function buildYearSummary(yearInput = 2026) {
  const store = loadGoalsStore();
  const fbmHist = loadFbmHistFreight();
  const year = String(yearInput || 2026);
  const yearCfg = store.years[year] || {
    year: Number(year),
    label: `${year}年度目标`,
    salesTargetWan: 300,
    profitTargetWan: 50,
    note: '',
    monthlyTargets: Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [String(i + 1), { salesWan: 0, profitWan: 0, seasonNote: '' }])
    ),
  };

  const effectiveStartDate = String(yearCfg.effectiveStartDate || '');
  const now = new Date();
  const curYear = now.getUTCFullYear();
  const curMonth = now.getUTCMonth() + 1;
  const curDay = now.getUTCDate();
  const cfg = store.config;

  const months = [];
  let sumTargetSalesWan = 0;
  let sumTargetProfitWan = 0;
  let sumActualSalesRmb = 0;
  let sumActualProfitRmb = 0;
  let settledSalesRmb = 0;
  let settledProfitRmb = 0;
  let estSalesRmb = 0;
  let estProfitRmb = 0;
  let estRawProfitRmb = 0;
  let totalFbmDeductRmb = 0;
  let totalFbmVolume = 0;
  let totalVolume = 0;
  let totalCommissionRmb = 0;
  let settledMonthsCount = 0;
  let estMonthsCount = 0;
  let ytdTargetSalesWan = 0;
  let ytdTargetProfitWan = 0;

  for (let m = 1; m <= 12; m++) {
    const ym = `${year}-${String(m).padStart(2, '0')}`;
    const mt = yearCfg.monthlyTargets?.[String(m)] || { salesWan: 0, profitWan: 0, seasonNote: '' };
    const preOnboard = isMonthBeforeStart(year, m, effectiveStartDate);
    const tSalesWan = preOnboard ? 0 : Number(mt.salesWan || 0);
    const tProfitWan = preOnboard ? 0 : Number(mt.profitWan || 0);
    sumTargetSalesWan += tSalesWan;
    sumTargetProfitWan += tProfitWan;

    const isPastOrCurrent = !preOnboard && (Number(year) < curYear || (Number(year) === curYear && m <= curMonth));
    const isCurrentMonth = !preOnboard && Number(year) === curYear && m === curMonth;
    const monthsAgo = (curYear - Number(year)) * 12 + (curMonth - m);
    const expectedSettled = !preOnboard && monthsAgo >= Number(cfg.commissionLagMonths || 2);

    if (!preOnboard) {
      if (Number(year) < curYear || (Number(year) === curYear && m < curMonth)) {
        ytdTargetSalesWan += tSalesWan;
        ytdTargetProfitWan += tProfitWan;
      } else if (isCurrentMonth) {
        const daysInMonth = new Date(Date.UTC(Number(year), m, 0)).getUTCDate();
        const frac = Math.min(1, curDay / daysInMonth);
        ytdTargetSalesWan += tSalesWan * frac;
        ytdTargetProfitWan += tProfitWan * frac;
      }
    }

    const settlement = preOnboard ? null : (store.settlements?.[ym] || null);
    const lxRaw = preOnboard ? null : (store.lingxingCache?.[ym] || null);
    const expectedRange = getMonthDateRange(year, m, effectiveStartDate);
    const lxStaleRange = Boolean(lxRaw && expectedRange.startDate && lxRaw.startDate && lxRaw.startDate < expectedRange.startDate);
    const lx = lxRaw;
    const fbmOverride = preOnboard ? null : (store.fbmOverrides?.[ym] || null);
    const fbmCalc = evaluateFbmForMonth(lx, cfg, fbmOverride, fbmHist);

    let source = preOnboard ? 'pre_onboard' : 'empty'; // 'pre_onboard' | 'excel' | 'lingxing_est' | 'empty'
    let salesRmb = 0;
    let rawProfitRmb = 0;
    let fbmDeductRmb = 0;
    let finalProfitRmb = 0;
    let vol = 0;
    let mfnVol = 0;
    let commissionRmb = 0;

    if (!preOnboard && settlement) {
      source = 'excel';
      salesRmb = Number(settlement.salesRmb || 0);
      finalProfitRmb = Number(settlement.grossProfitRmb || 0);
      rawProfitRmb = lx ? Number(lx.rawGrossProfitRmb || 0) : finalProfitRmb;
      fbmDeductRmb = Number(settlement.fbmShipRmb || 0);
      vol = Number(settlement.volume || lx?.volume || 0);
      mfnVol = Number(lx?.mfnVolume || 0);
      commissionRmb = Number(settlement.commissionRmb || 0);

      settledMonthsCount++;
      settledSalesRmb += salesRmb;
      settledProfitRmb += finalProfitRmb;
      totalCommissionRmb += commissionRmb;
    } else if (!preOnboard && lx) {
      source = 'lingxing_est';
      salesRmb = Number(lx.salesRmb || 0);
      rawProfitRmb = Number(lx.rawGrossProfitRmb || 0);
      fbmDeductRmb = fbmCalc.effectiveFbmShipRmb;
      finalProfitRmb = round(rawProfitRmb - fbmDeductRmb, 2);
      vol = Number(lx.volume || 0);
      mfnVol = Number(lx.mfnVolume || 0);

      estMonthsCount++;
      estSalesRmb += salesRmb;
      estProfitRmb += finalProfitRmb;
      estRawProfitRmb += rawProfitRmb;
      totalFbmDeductRmb += fbmDeductRmb;
      totalFbmVolume += mfnVol;
    }

    sumActualSalesRmb += salesRmb;
    sumActualProfitRmb += finalProfitRmb;
    totalVolume += vol;

    const salesWan = round(salesRmb / 10000, 2);
    const finalProfitWan = round(finalProfitRmb / 10000, 2);
    const rawProfitWan = round(rawProfitRmb / 10000, 2);
    const fbmDeductWan = round(fbmDeductRmb / 10000, 2);
    const marginPct = salesRmb > 0 ? round((finalProfitRmb / salesRmb) * 100, 1) : 0;
    const salesAchPct = tSalesWan > 0 ? round((salesWan / tSalesWan) * 100, 1) : null;
    const profitAchPct = tProfitWan > 0 ? round((finalProfitWan / tProfitWan) * 100, 1) : null;

    // If BOTH Excel settlement & Lingxing estimate exist, compute delta for accuracy calibration!
    let lxCompare = null;
    if (settlement && lx) {
      const lxNetProfitRmb = round(lx.rawGrossProfitRmb - fbmCalc.effectiveFbmShipRmb, 2);
      lxCompare = {
        lxSalesWan: round(lx.salesRmb / 10000, 2),
        lxNetProfitWan: round(lxNetProfitRmb / 10000, 2),
        salesDiffWan: round((salesRmb - lx.salesRmb) / 10000, 2),
        profitDiffWan: round((finalProfitRmb - lxNetProfitRmb) / 10000, 2),
      };
    }

    months.push({
      month: m,
      ym,
      label: `${m}月`,
      preOnboard,
      rangeHint: expectedRange.startDate !== `${year}-${String(m).padStart(2, '0')}-01` ? `${expectedRange.startDate.slice(5)}起` : '',
      isPastOrCurrent,
      isCurrentMonth,
      expectedSettled,
      highlight: Boolean(mt.highlight),
      seasonNote: mt.seasonNote || '',
      estUnitsTarget: Number(mt.estUnits || 0),
      targetSalesWan: tSalesWan,
      targetProfitWan: tProfitWan,
      cumTargetSalesWan: round(sumTargetSalesWan, 2),
      cumTargetProfitWan: round(sumTargetProfitWan, 2),
      cumActualSalesWan: round(sumActualSalesRmb / 10000, 2),
      cumActualProfitWan: round(sumActualProfitRmb / 10000, 2),
      source,
      salesRmb: round(salesRmb, 2),
      salesWan,
      rawProfitRmb: round(rawProfitRmb, 2),
      rawProfitWan,
      fbmDeductRmb: round(fbmDeductRmb, 2),
      fbmDeductWan,
      finalProfitRmb: round(finalProfitRmb, 2),
      finalProfitWan,
      marginPct,
      salesAchPct,
      profitAchPct,
      volume: vol,
      afnVolume: Number(lx?.afnVolume || 0),
      mfnVolume: mfnVol,
      mfnUsVolume: Number(lx?.mfnUsVolume || 0),
      mfnCaVolume: Number(lx?.mfnCaVolume || 0),
      mfnLogisticsAlreadyRmb: Number(lx?.mfnLogisticsAlreadyRmb || 0),
      buyerShipRevRmb: Number(lx?.buyerShipRevRmb || 0),
      commissionRmb: round(commissionRmb, 2),
      settlementMeta: settlement
        ? {
            fileName: settlement.fileName || '',
            sheetNames: settlement.sheets || [],
            importedAt: settlement.importedAt || '',
            note: settlement.note || '',
            mode: settlement.mode || 'excel',
          }
        : null,
      lingxingMeta: lx
        ? {
            fetchedAt: lx.fetchedAt,
            startDate: lx.startDate,
            endDate: lx.endDate,
            isPartial: lx.isPartial,
            staleRange: lxStaleRange,
            coveredDays: lx.coveredDays,
            monthDays: lx.monthDays,
            skuCount: lx.skuCount,
            byShop: lx.byShop || [],
          }
        : null,
      fbmDetail: {
        isManualOverride: fbmCalc.isManualOverride,
        overrideNote: fbmCalc.overrideNote,
        estFbmShipRmb: fbmCalc.estFbmShipRmb,
        avgUnitFbmRmb: fbmCalc.avgUnitFbmRmb,
        histMatchedCount: fbmCalc.histMatchedCount || 0,
        items: fbmCalc.fbmItemsCalc,
      },
      lxCompare,
    });
  }

  const salesTargetWan = Number(yearCfg.salesTargetWan || sumTargetSalesWan || 0);
  const profitTargetWan = Number(yearCfg.profitTargetWan || sumTargetProfitWan || 0);
  const totalSalesWan = round(sumActualSalesRmb / 10000, 2);
  const totalProfitWan = round(sumActualProfitRmb / 10000, 2);
  const salesPct = salesTargetWan > 0 ? round((totalSalesWan / salesTargetWan) * 100, 1) : 0;
  const profitPct = profitTargetWan > 0 ? round((totalProfitWan / profitTargetWan) * 100, 1) : 0;
  const salesGapWan = round(Math.max(0, salesTargetWan - totalSalesWan), 2);
  const profitGapWan = round(Math.max(0, profitTargetWan - totalProfitWan), 2);
  const overallMarginPct = sumActualSalesRmb > 0 ? round((sumActualProfitRmb / sumActualSalesRmb) * 100, 1) : 0;
  const targetMarginPct = salesTargetWan > 0 ? round((profitTargetWan / salesTargetWan) * 100, 1) : 0;

  // Remaining months count (including current partial month fraction)
  let remainingMonths = 0;
  if (Number(year) > curYear) remainingMonths = 12;
  else if (Number(year) === curYear) {
    const daysInCur = new Date(Date.UTC(curYear, curMonth, 0)).getUTCDate();
    const curRem = Math.max(0, (daysInCur - curDay) / daysInCur);
    remainingMonths = round((12 - curMonth) + curRem, 1);
  }

  const timeProgressPct =
    salesTargetWan > 0 ? round((ytdTargetSalesWan / salesTargetWan) * 100, 1) : 0;

  return {
    ok: true,
    owner: store.owner,
    category: store.category,
    year: Number(year),
    availableYears: Object.keys(store.years).map(Number).sort(),
    yearMeta: {
      label: yearCfg.label,
      note: yearCfg.note,
      effectiveStartDate,
      salesTargetWan,
      profitTargetWan,
      targetMarginPct,
      modelRef: yearCfg.modelRef || null,
    },
    config: store.config,
    fbmHistSummary: {
      months: fbmHist.months || [],
      US: fbmHist.siteAvg?.US || { unitRmb: 37.16, qty: 0 },
      CA: fbmHist.siteAvg?.CA || { unitRmb: 32.17, qty: 0 },
    },
    seasonPlan: store.seasonPlans?.[year] || null,
    kpis: {
      totalSalesWan,
      totalProfitWan,
      salesTargetWan,
      profitTargetWan,
      salesPct,
      profitPct,
      salesGapWan,
      profitGapWan,
      overallMarginPct,
      targetMarginPct,
      settledSalesWan: round(settledSalesRmb / 10000, 2),
      settledProfitWan: round(settledProfitRmb / 10000, 2),
      estSalesWan: round(estSalesRmb / 10000, 2),
      estProfitWan: round(estProfitRmb / 10000, 2),
      estRawProfitWan: round(estRawProfitRmb / 10000, 2),
      totalFbmDeductWan: round(totalFbmDeductRmb / 10000, 2),
      totalFbmDeductRmb: round(totalFbmDeductRmb, 2),
      totalFbmVolume,
      totalVolume,
      totalCommissionRmb: round(totalCommissionRmb, 2),
      settledMonthsCount,
      estMonthsCount,
      ytdTargetSalesWan: round(ytdTargetSalesWan, 2),
      ytdTargetProfitWan: round(ytdTargetProfitWan, 2),
      timeProgressPct,
      salesPaceDiffPct: round(salesPct - timeProgressPct, 1),
      remainingMonths,
      needPerMonthSalesWan: remainingMonths > 0 ? round(salesGapWan / remainingMonths, 2) : salesGapWan,
      needPerMonthProfitWan: remainingMonths > 0 ? round(profitGapWan / remainingMonths, 2) : profitGapWan,
    },
    months,
  };
}

/**
 * Sync Lingxing monthly order profit for a year.
 * mode: 'unsettled' (default: only past/current months without Excel settlement) | 'all_ytd' | specific months array
 */
export async function syncLingxingForYear(dataService, { year = 2026, months = null, onlyUnsettled = true } = {}) {
  const store = loadGoalsStore();
  const y = Number(year);
  const yearCfg = store.years?.[String(y)] || {};
  const effectiveStartDate = String(yearCfg.effectiveStartDate || '');
  const now = new Date();
  const curY = now.getUTCFullYear();
  const curM = now.getUTCMonth() + 1;

  // Clean up any stale pre-onboarding Lingxing caches (e.g. 2026-01, 2026-02)
  for (let m = 1; m <= 12; m++) {
    if (isMonthBeforeStart(y, m, effectiveStartDate)) {
      const preYm = `${y}-${String(m).padStart(2, '0')}`;
      delete store.lingxingCache[preYm];
    }
  }

  let targetMonths = [];
  if (Array.isArray(months) && months.length) {
    targetMonths = months.map(Number).filter((m) => m >= 1 && m <= 12 && !isMonthBeforeStart(y, m, effectiveStartDate));
  } else {
    const maxM = y < curY ? 12 : y === curY ? curM : 0;
    for (let m = 1; m <= maxM; m++) {
      if (isMonthBeforeStart(y, m, effectiveStartDate)) continue;
      const ym = `${y}-${String(m).padStart(2, '0')}`;
      if (onlyUnsettled && store.settlements?.[ym]) continue;
      targetMonths.push(m);
    }
  }

  const synced = [];
  const errors = [];

  for (const m of targetMonths) {
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    try {
      const snap = await fetchLingxingMonthProfit(dataService, y, m, store.config, effectiveStartDate);
      store.lingxingCache[ym] = snap;
      synced.push({ ym, startDate: snap.startDate, endDate: snap.endDate, salesWan: round(snap.salesRmb / 10000, 2), rawGpWan: round(snap.rawGrossProfitRmb / 10000, 2), mfnVol: snap.mfnVolume });
    } catch (err) {
      errors.push({ ym, error: err.message || String(err) });
    }
  }

  saveGoalsStore(store);
  return {
    ok: errors.length === 0 || synced.length > 0,
    synced,
    errors,
    summary: buildYearSummary(y),
  };
}

export function previewUploadedExcel({ base64, fileName, fallbackYear = 2026, forceYm = '' }) {
  const store = loadGoalsStore();
  const buf = Buffer.from(String(base64 || ''), 'base64');
  if (!buf.length) throw new Error('上传文件内容为空');

  const sheets = parseWorkbookBuffer(buf, fileName);
  const parsed = extractPerformanceRecords(sheets, {
    fileName,
    ownerName: store.owner || '车翠婷',
    fallbackYear: Number(fallbackYear) || 2026,
    usdRate: store.config.usdRate,
    cadRate: store.config.cadRate,
  });

  if (forceYm && /^\d{4}-\d{2}$/.test(forceYm) && parsed.records.length === 1) {
    parsed.records[0].ym = forceYm;
  } else if (forceYm && /^\d{4}-\d{2}$/.test(forceYm) && !parsed.records.length) {
    // Re-try with forced ym embedded in virtual filename
    const retry = extractPerformanceRecords(sheets, {
      fileName: `${forceYm}_${fileName}`,
      ownerName: store.owner || '车翠婷',
      fallbackYear: Number(forceYm.slice(0, 4)),
      usdRate: store.config.usdRate,
      cadRate: store.config.cadRate,
    });
    if (retry.records.length) {
      return { ok: true, fileName, ...retry, sheetNames: sheets.map((s) => s.name) };
    }
  }

  return {
    ok: true,
    fileName,
    sheetNames: sheets.map((s) => s.name),
    ...parsed,
  };
}

export function scanLocalPerformanceDir({ dirPath = '', fallbackYear = 2026 } = {}) {
  const store = loadGoalsStore();
  const targetDir = String(dirPath || store.config.localDir || '').trim();
  if (!targetDir) throw new Error('请先设置本地业绩文件夹路径（例如 E:\\资料\\业绩）');
  if (!fs.existsSync(targetDir)) {
    throw new Error(`找不到目录「${targetDir}」：请确认 GooseOps 运行在您的本地电脑上且路径正确`);
  }
  const stat = fs.statSync(targetDir);
  if (!stat.isDirectory()) {
    throw new Error(`「${targetDir}」不是文件夹`);
  }

  // Collect .xlsx / .csv / .tsv / .xls files (root + 1 level subfolder), ignoring Excel ~$ temp files
  const candidates = [];
  const collect = (dir, depth = 0) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('~$') || entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory() && depth < 1) {
        collect(full, depth + 1);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (['.xlsx', '.csv', '.tsv', '.xls'].includes(ext)) {
          candidates.push(full);
        }
      }
    }
  };
  collect(targetDir, 0);
  candidates.sort();

  const fileReports = [];
  const mergedByYm = new Map();
  const warnings = [];

  for (const fp of candidates) {
    const fileName = path.basename(fp);
    const ext = path.extname(fileName).toLowerCase();
    // Skip target planning sheets if accidentally inside same folder
    if (/目标拆分|目标表/.test(fileName)) {
      fileReports.push({ fileName, status: 'skipped', reason: '目标规划表（非实发业绩表）' });
      continue;
    }
    if (ext === '.xls') {
      const msg = `旧版 .xls 格式暂不支持直读，请用 Excel/WPS 另存为 .xlsx：${fileName}`;
      warnings.push(msg);
      fileReports.push({ fileName, status: 'unsupported_xls', reason: msg });
      continue;
    }
    try {
      const sheets = parseWorkbookFile(fp);
      const parsed = extractPerformanceRecords(sheets, {
        fileName,
        ownerName: store.owner || '车翠婷',
        fallbackYear: Number(fallbackYear) || 2026,
        usdRate: store.config.usdRate,
        cadRate: store.config.cadRate,
      });
      if (!parsed.records.length) {
        fileReports.push({
          fileName,
          status: 'unmatched',
          reason: parsed.warnings[0] || '未识别到月份与销售额/毛利额列',
          detectedFileYm: parsed.detectedFileYm,
        });
        continue;
      }
      for (const rec of parsed.records) {
        const prev = mergedByYm.get(rec.ym);
        if (!prev) {
          mergedByYm.set(rec.ym, { ...rec, sourceFiles: [fileName] });
        } else {
          // If another file covers the exact same month (e.g. two shops in separate files), sum or keep latest?
          // Check if filenames indicate separate shops (Giga / InGozen / US / CA)
          const isSplitShop = /(giga|ingozen|ig|us|ca|美国|加拿大)/i.test(fileName) || /(giga|ingozen|ig|us|ca|美国|加拿大)/i.test(prev.fileName);
          if (isSplitShop) {
            prev.salesRmb = round(prev.salesRmb + rec.salesRmb, 2);
            prev.grossProfitRmb = round(prev.grossProfitRmb + rec.grossProfitRmb, 2);
            prev.commissionRmb = round(prev.commissionRmb + rec.commissionRmb, 2);
            prev.fbmShipRmb = round(prev.fbmShipRmb + rec.fbmShipRmb, 2);
            prev.volume += rec.volume;
            prev.salesWan = round(prev.salesRmb / 10000, 4);
            prev.grossProfitWan = round(prev.grossProfitRmb / 10000, 4);
            prev.sourceFiles.push(fileName);
            prev.fileName = prev.sourceFiles.join(' + ');
          } else {
            // Later filename overrides (e.g. 修正版 / v2)
            mergedByYm.set(rec.ym, { ...rec, sourceFiles: [fileName] });
          }
        }
      }
      fileReports.push({
        fileName,
        status: 'matched',
        months: parsed.records.map((r) => r.ym),
        recordsCount: parsed.records.length,
      });
    } catch (err) {
      warnings.push(`${fileName}: ${err.message}`);
      fileReports.push({ fileName, status: 'error', reason: err.message });
    }
  }

  // Save configured dirPath if changed
  if (targetDir && targetDir !== store.config.localDir) {
    store.config.localDir = targetDir;
    saveGoalsStore(store);
  }

  const records = Array.from(mergedByYm.values()).sort((a, b) => a.ym.localeCompare(b.ym));
  return {
    ok: true,
    dirPath: targetDir,
    totalFiles: candidates.length,
    records,
    fileReports,
    warnings,
  };
}

export function commitSettlementRecords(records = [], yearForReturn = 2026) {
  const store = loadGoalsStore();
  let savedCount = 0;
  const nowIso = new Date().toISOString();

  for (const r of records) {
    const ym = String(r.ym || '').trim();
    if (!/^\d{4}-\d{2}$/.test(ym)) continue;
    const salesRmb =
      r.salesRmb !== undefined && r.salesRmb !== null && r.salesRmb !== ''
        ? Number(r.salesRmb)
        : Number(r.salesWan || 0) * 10000;
    const grossProfitRmb =
      r.grossProfitRmb !== undefined && r.grossProfitRmb !== null && r.grossProfitRmb !== ''
        ? Number(r.grossProfitRmb)
        : Number(r.grossProfitWan || 0) * 10000;

    store.settlements[ym] = {
      ym,
      salesRmb: round(salesRmb, 2),
      grossProfitRmb: round(grossProfitRmb, 2),
      commissionRmb: round(Number(r.commissionRmb || 0), 2),
      fbmShipRmb: round(Number(r.fbmShipRmb || 0), 2),
      volume: Math.round(Number(r.volume || 0)),
      fileName: String(r.fileName || '手工录入'),
      sheets: Array.isArray(r.sheets) ? r.sheets : [],
      note: String(r.note || ''),
      mode: r.mode || (r.fileName && r.fileName !== '手工录入' ? 'excel' : 'manual'),
      importedAt: nowIso,
    };
    savedCount++;
  }

  saveGoalsStore(store);
  return {
    ok: true,
    savedCount,
    summary: buildYearSummary(yearForReturn),
  };
}

export function updateSingleMonth({ ym, action = 'save_settlement', salesWan, grossProfitWan, salesRmb, grossProfitRmb, commissionRmb, fbmShipRmb, volume, note, year }) {
  const store = loadGoalsStore();
  const key = String(ym || '').trim();
  if (!/^\d{4}-\d{2}$/.test(key)) throw new Error('无效的月份格式（需要 YYYY-MM）');
  const y = Number(year || key.slice(0, 4));

  if (action === 'clear_settlement') {
    delete store.settlements[key];
  } else if (action === 'set_fbm_override') {
    if (fbmShipRmb === '' || fbmShipRmb === null || fbmShipRmb === undefined) {
      delete store.fbmOverrides[key];
    } else {
      store.fbmOverrides[key] = {
        fbmShipRmb: round(Number(fbmShipRmb), 2),
        note: String(note || '手动实付FBM运费'),
        updatedAt: new Date().toISOString(),
      };
    }
  } else if (action === 'clear_fbm_override') {
    delete store.fbmOverrides[key];
  } else {
    const sRmb = salesRmb !== undefined && salesRmb !== '' ? Number(salesRmb) : Number(salesWan || 0) * 10000;
    const pRmb = grossProfitRmb !== undefined && grossProfitRmb !== '' ? Number(grossProfitRmb) : Number(grossProfitWan || 0) * 10000;
    const prev = store.settlements[key] || {};
    store.settlements[key] = {
      ...prev,
      ym: key,
      salesRmb: round(sRmb, 2),
      grossProfitRmb: round(pRmb, 2),
      commissionRmb: round(Number(commissionRmb ?? prev.commissionRmb ?? 0), 2),
      fbmShipRmb: round(Number(fbmShipRmb ?? prev.fbmShipRmb ?? 0), 2),
      volume: Math.round(Number(volume ?? prev.volume ?? 0)),
      fileName: prev.fileName || '手工录入/核对',
      note: String(note ?? prev.note ?? ''),
      mode: prev.mode === 'excel' ? 'excel' : 'manual',
      importedAt: new Date().toISOString(),
    };
  }

  saveGoalsStore(store);
  return { ok: true, summary: buildYearSummary(y) };
}

export function updateGoalsConfig(body = {}) {
  const store = loadGoalsStore();
  if (body.config && typeof body.config === 'object') {
    const c = body.config;
    if (c.localDir !== undefined) store.config.localDir = String(c.localDir).trim();
    if (c.usdRate !== undefined && Number(c.usdRate) > 0) store.config.usdRate = Number(c.usdRate);
    if (c.cadRate !== undefined && Number(c.cadRate) > 0) store.config.cadRate = Number(c.cadRate);
    if (c.fbmMode === 'lingxing_hist' || c.fbmMode === 'by_weight' || c.fbmMode === 'fixed') {
      store.config.fbmMode = c.fbmMode;
      store.config.fbmModeHistMigrated = true;
    }
    if (c.fbmUsPerKg !== undefined && Number(c.fbmUsPerKg) >= 0) store.config.fbmUsPerKg = Number(c.fbmUsPerKg);
    if (c.fbmUsRegRmb !== undefined && Number(c.fbmUsRegRmb) >= 0) store.config.fbmUsRegRmb = Number(c.fbmUsRegRmb);
    if (c.fbmCaPerKg !== undefined && Number(c.fbmCaPerKg) >= 0) store.config.fbmCaPerKg = Number(c.fbmCaPerKg);
    if (c.fbmCaRegRmb !== undefined && Number(c.fbmCaRegRmb) >= 0) store.config.fbmCaRegRmb = Number(c.fbmCaRegRmb);
    if (c.defaultWeightG !== undefined && Number(c.defaultWeightG) > 0) store.config.defaultWeightG = Number(c.defaultWeightG);
    if (c.fbmFixedUsRmb !== undefined && Number(c.fbmFixedUsRmb) >= 0) store.config.fbmFixedUsRmb = Number(c.fbmFixedUsRmb);
    if (c.fbmFixedCaRmb !== undefined && Number(c.fbmFixedCaRmb) >= 0) store.config.fbmFixedCaRmb = Number(c.fbmFixedCaRmb);
    if (c.deductExistingMfnLog !== undefined) store.config.deductExistingMfnLog = Boolean(c.deductExistingMfnLog);
    if (c.commissionLagMonths !== undefined && Number(c.commissionLagMonths) >= 0) {
      store.config.commissionLagMonths = Math.min(6, Math.max(0, Math.round(Number(c.commissionLagMonths))));
    }
  }
  if (body.yearTargets && body.year) {
    const yKey = String(body.year);
    if (store.years[yKey]) {
      if (body.yearTargets.salesTargetWan !== undefined) {
        store.years[yKey].salesTargetWan = round(Number(body.yearTargets.salesTargetWan), 2);
      }
      if (body.yearTargets.profitTargetWan !== undefined) {
        store.years[yKey].profitTargetWan = round(Number(body.yearTargets.profitTargetWan), 2);
      }
      if (body.yearTargets.monthlyTargets && typeof body.yearTargets.monthlyTargets === 'object') {
        for (const [m, vals] of Object.entries(body.yearTargets.monthlyTargets)) {
          if (!store.years[yKey].monthlyTargets[m]) store.years[yKey].monthlyTargets[m] = {};
          if (vals.salesWan !== undefined) store.years[yKey].monthlyTargets[m].salesWan = round(Number(vals.salesWan), 2);
          if (vals.profitWan !== undefined) store.years[yKey].monthlyTargets[m].profitWan = round(Number(vals.profitWan), 2);
          if (vals.seasonNote !== undefined) store.years[yKey].monthlyTargets[m].seasonNote = String(vals.seasonNote);
        }
      }
    }
  }
  if (body.seasonPlan && body.year) {
    const yKey = String(body.year);
    if (!store.seasonPlans) store.seasonPlans = {};
    store.seasonPlans[yKey] = {
      ...(store.seasonPlans[yKey] || {}),
      ...body.seasonPlan,
      updatedAt: new Date().toISOString(),
    };
  }
  saveGoalsStore(store);
  return { ok: true, summary: buildYearSummary(body.year || 2026) };
}
