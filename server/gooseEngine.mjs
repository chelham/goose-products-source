// Core analytical engine for Seasonal Porch Goose Outfits:
// 1. Product profiling (Profit x CVR x Seasonal Window x Reorder Decision)
// 2. Ad Search Term triage (Negate / Harvest / Cross-Season Route / N-gram Roots)

const STOP_WORDS = new Set([
  'for', 'the', 'and', 'with', 'a', 'an', 'of', 'in', 'on', 'to', 'by', 'is', 'at', 'or', 'as', 'from', 'set',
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

function parseMonthDay(mmdd, refDate) {
  const [m, d] = String(mmdd).split('-').map(Number);
  return new Date(Date.UTC(refDate.getUTCFullYear(), (m || 1) - 1, d || 1));
}

/**
 * Compute seasonal window status relative to today (UTC date).
 * Handles cross-year windows like Winter (11-01 to 02-15).
 */
export function computeSeasonWindow(season, today = new Date(), customPeakEnd = null) {
  if (!season || season.isEvergreen) {
    return {
      phase: 'evergreen',
      phaseLabel: '常青可售',
      daysToStart: 0,
      daysToPeakEnd: 999,
      peakEndDate: null,
      inSeason: true,
    };
  }

  const todayUtc = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const MS_DAY = 86400000;

  if (customPeakEnd) {
    const end = new Date(`${customPeakEnd}T00:00:00Z`);
    const daysToPeakEnd = Math.round((end - todayUtc) / MS_DAY);
    return buildWindowState(daysToPeakEnd, 0, end.toISOString().slice(0, 10));
  }

  const [sm, sd] = season.startMonthDay.split('-').map(Number);
  const [em, ed] = season.peakEndMonthDay.split('-').map(Number);
  const y = todayUtc.getUTCFullYear();

  // Build candidate cycles: previous year, current year, next year
  const candidates = [-1, 0, 1].map((dy) => {
    const startYear = y + dy;
    const endYear = em < sm || (em === sm && ed < sd) ? startYear + 1 : startYear;
    const start = new Date(Date.UTC(startYear, sm - 1, sd));
    const end = new Date(Date.UTC(endYear, em - 1, ed));
    return { start, end };
  });

  // 1) Currently inside window?
  const active = candidates.find((c) => todayUtc >= c.start && todayUtc <= c.end);
  if (active) {
    const daysToPeakEnd = Math.round((active.end - todayUtc) / MS_DAY);
    return buildWindowState(daysToPeakEnd, 0, active.end.toISOString().slice(0, 10));
  }

  // 2) Recently ended within 25 days (post-holiday clearance)?
  const justEnded = candidates.find((c) => todayUtc > c.end && (todayUtc - c.end) / MS_DAY <= 25);
  if (justEnded) {
    const daysSinceEnd = Math.round((todayUtc - justEnded.end) / MS_DAY);
    return {
      phase: 'post_season',
      phaseLabel: `节后清仓 (+${daysSinceEnd}天)`,
      daysToStart: -daysSinceEnd,
      daysToPeakEnd: -daysSinceEnd,
      peakEndDate: justEnded.end.toISOString().slice(0, 10),
      inSeason: false,
    };
  }

  // 3) Next upcoming window
  const upcoming = candidates.find((c) => c.start > todayUtc) || candidates[2];
  const daysToStart = Math.round((upcoming.start - todayUtc) / MS_DAY);
  const daysToPeakEnd = Math.round((upcoming.end - todayUtc) / MS_DAY);
  let phase = 'off_season';
  let phaseLabel = `距开季 ${daysToStart}天`;
  if (daysToStart <= 45) {
    phase = 'prep';
    phaseLabel = `备货爬坡 (${daysToStart}天开季)`;
  } else if (daysToStart <= 80) {
    phase = 'early_prep';
    phaseLabel = `提前规划 (${daysToStart}天开季)`;
  }
  return {
    phase,
    phaseLabel,
    daysToStart,
    daysToPeakEnd,
    peakEndDate: upcoming.end.toISOString().slice(0, 10),
    inSeason: false,
  };
}

function buildWindowState(daysToPeakEnd, daysToStart, peakEndDate) {
  let phase = 'active_peak';
  let phaseLabel = `旺季售卖 (剩${daysToPeakEnd}天)`;
  if (daysToPeakEnd <= 10) {
    phase = 'final_sprint';
    phaseLabel = `尾声清货 (剩${daysToPeakEnd}天)`;
  } else if (daysToPeakEnd <= 25) {
    phase = 'cutoff_zone';
    phaseLabel = `冲刺截单区 (剩${daysToPeakEnd}天)`;
  }
  return {
    phase,
    phaseLabel,
    daysToStart,
    daysToPeakEnd,
    peakEndDate,
    inSeason: true,
  };
}

export function classifyProductSeason(item, seasons, override) {
  if (override?.seasonId) {
    const found = seasons.find((s) => s.id === override.seasonId);
    if (found) return found;
  }
  const catList = Array.isArray(item.categories) ? item.categories : [];
  // 1) ANY explicit Lingxing category wins immediately — including 鹅服\四季鹅服, 鹅服\组合装鹅服, 鹅服\鹅服配件!
  //    Never override manual ERP classification (e.g. hoodie/bathrobe/3-set combo) with fuzzy English title words.
  for (const cat of catList) {
    const found = seasons.find((s) => (s.lingxingCategories || []).includes(cat));
    if (found) return found;
  }
  // 2) Fallback ONLY for items without an explicit Lingxing goose category (e.g. InGozen listings / 庭院\其他)
  const text = `${item.item_name || ''} ${catList.join(' ')}`.toLowerCase();
  const hasWord = (kw) => {
    const k = String(kw || '').toLowerCase().trim();
    if (!k) return false;
    const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(text);
  };
  // Check specific holidays FIRST, then broad seasons, then evergreen
  const fallbackOrder = [
    'halloween', 'thanksgiving', 'christmas',
    'valentine', 'st_patrick', 'easter', 'patriotic', 'back_to_school', 'new_year',
    'winter', 'fall', 'spring', 'summer',
  ];
  for (const sid of fallbackOrder) {
    const s = seasons.find((x) => x.id === sid);
    if (s && (s.titleKeywords || []).some(hasWord)) {
      return s;
    }
  }
  return seasons.find((s) => s.id === 'evergreen') || seasons[seasons.length - 1];
}

export function isGooseProduct(item) {
  const cats = Array.isArray(item.categories) ? item.categories : [];
  if (cats.some((c) => String(c).includes('鹅服'))) return true;
  const title = String(item.item_name || '').toLowerCase();
  return title.includes('goose') && (title.includes('outfit') || title.includes('costume') || title.includes('clothes') || title.includes('dress') || title.includes('porch') || title.includes('lawn'));
}

export function detectGooseSize(title = '') {
  const t = String(title).toLowerCase();
  if (/23[\s"-]*inch|23"|23\s*in\b|large\s*porch|cement\s*goose|concrete\s*goose/i.test(t)) return '23" 标准大鹅';
  if (/17[\s"-]*inch|17"/i.test(t)) return '17" 中号鹅';
  if (/7[\s"-]*inch|7"|desk\s*goose|mini\s*goose/i.test(t)) return '7" 桌面小鹅';
  return '23" 默认/未标';
}

export function extractPrimaryMsku(item) {
  const raw = String(item.msku_sid_str || '');
  if (!raw) return '';
  const mskus = raw
    .split('$!$')
    .map((seg) => seg.split('$|$')[0]?.trim())
    .filter(Boolean);
  // Prefer primary FBA MSKU over amzn.gr.* return/grade or -FBM MSKUs
  const clean = mskus.find((m) => !m.startsWith('amzn.gr.') && !/-FBM$/i.test(m))
    || mskus.find((m) => !m.startsWith('amzn.gr.'))
    || mskus[0]
    || '';
  return clean;
}

export function extractModelCodes(item) {
  const codes = new Set();
  const primaryMsku = extractPrimaryMsku(item);
  const primaryBase = primaryMsku.toUpperCase().match(/HM\d+/)?.[0];
  if (primaryBase) codes.add(primaryBase);

  const mskuStr = String(item.msku_sid_str || '');
  const matches = mskuStr.match(/HM\d+[A-Z0-9_-]*/gi) || [];
  for (const m of matches) {
    const base = m.toUpperCase().match(/^HM\d+/)?.[0];
    if (base) codes.add(base);
    codes.add(m.toUpperCase());
  }
  if (Array.isArray(item.model)) {
    for (const m of item.model) {
      if (m) codes.add(String(m).toUpperCase());
    }
  }
  return [...codes];
}

/**
 * Merge product performance + FBA restock + MSKU profit into actionable Goose Product rows.
 */
export function analyzeProducts({ perfList = [], fbaList = [], orderProfitList = [], profitList = [], config, today = new Date(), site = 'US', currency = 'USD' }) {
  const rules = config.restockRules;
  const seasons = config.seasons;
  const amazonHost = site === 'CA' ? 'www.amazon.ca' : 'www.amazon.com';

  // Index Lingxing Order Profit Report (统计 -> 订单利润) by ASIN!
  const orderProfitByAsin = new Map();
  for (const row of orderProfitList) {
    const asin = (Array.isArray(row.asin_list) && row.asin_list[0])
      || (Array.isArray(row.asins) && row.asins[0]?.asin)
      || row.asin || '';
    if (!asin) continue;
    const vol = num(row.volume);
    const fbaFeeTotal = Math.abs(num(row.fba_fulfillment_fee || row.fulfillment_fee));
    orderProfitByAsin.set(asin, {
      volume: vol,
      amount: num(row.amount),
      grossProfit: num(row.gross_profit),
      grossMargin: round(num(row.gross_margin) * 100, 2),
      netGrossMargin: round(num(row.net_gross_margin) * 100, 2),
      avgGrossProfit: num(row.avg_gross_profit),
      avgPurchaseCost: Math.abs(num(row.avg_purchase_costs)),
      avgLogisticsCost: Math.abs(num(row.avg_logistics_costs)),
      avgFbaFee: vol > 0 ? round(fbaFeeTotal / vol, 2) : 0,
      roi: round(num(row.roi) * 100, 1),
      spend: Math.abs(num(row.spend)),
      returnRate: round(num(row.return_rate) * 100, 2),
    });
  }

  // Index FBA by ASIN
  const fbaByAsin = new Map();
  for (const row of fbaList) {
    const rels = row?.basicInfo?.relationListing || [];
    const asins = new Set(rels.map((r) => r.asin).filter(Boolean));
    if (row?.displayInfo?.asin) asins.add(row.displayInfo.asin);
    for (const asin of asins) {
      const existing = fbaByAsin.get(asin);
      const validQty = num(row?.amazonQuantityInfo?.amazonQuantityValid) + num(row?.stockQuantityInfo?.overseaStock);
      const shippingQty = num(row?.amazonQuantityInfo?.amazonQuantityShipping) + num(row?.amazonQuantityInfo?.amazonQuantityShippingPlan);
      const localQty = num(row?.scmQuantityInfo?.scQuantityLocalValid) + num(row?.scmQuantityInfo?.scQuantityPurchaseShipping);
      const fbaDays = num(row?.suggestInfo?.fbaAvailableSaleDays, -1);
      const totalDays = num(row?.suggestInfo?.availableSaleDaysFbaAndShipping, -1);
      const lxSuggestPurchase = num(row?.suggestInfo?.quantitySugPurchase);
      const lxSuggestSend = num(row?.suggestInfo?.quantitySugLocalToFba);
      const salesAvg7 = num(row?.salesInfo?.salesAvg7);
      const salesAvg14 = num(row?.salesInfo?.salesAvg14);
      const salesAvg30 = num(row?.salesInfo?.salesAvg30);

      if (!existing || validQty > existing.validQty) {
        fbaByAsin.set(asin, {
          validQty,
          shippingQty,
          localQty,
          fbaDays,
          totalDays,
          lxSuggestPurchase,
          lxSuggestSend,
          outStockDate: row?.suggestInfo?.outStockDatePurchase || '',
          salesAvg7,
          salesAvg14,
          salesAvg30,
        });
      }
    }
  }

  // Index Profit Report by localSku / msku / itemName / parentAsin (fallback)
  const profitByModel = new Map();
  const profitByParent = new Map();
  for (const p of profitList) {
    const model = String(p.localSku || '').toUpperCase().match(/HM\d+/)?.[0];
    const rec = {
      cgUnitPrice: num(p.cgUnitPrice),
      cgTransportUnitCosts: num(p.cgTransportUnitCosts),
      grossProfit: num(p.grossProfit),
      grossRate: num(p.grossRate) * 100,
      roi: num(p.roi) * 100,
      refundsRate: num(p.refundsRate) * 100,
      totalSalesAmount: num(p.totalSalesAmount),
      totalSalesQuantity: num(p.totalSalesQuantity),
      totalAdsCost: Math.abs(num(p.totalAdsCost)),
      fbaDeliveryFee: Math.abs(num(p.totalFbaDeliveryFee || p.fbaDeliveryFee)),
      platformFee: Math.abs(num(p.platformFee)),
      msku: p.msku || '',
      localSku: p.localSku || '',
    };
    if (model) {
      const prev = profitByModel.get(model);
      if (!prev || rec.totalSalesQuantity > prev.totalSalesQuantity) {
        profitByModel.set(model, rec);
      }
    }
    if (p.parentAsin) {
      const prev = profitByParent.get(p.parentAsin);
      if (!prev || rec.totalSalesQuantity > prev.totalSalesQuantity) {
        profitByParent.set(p.parentAsin, rec);
      }
    }
  }

  const todayMs = today.getTime();
  const products = [];

  for (const item of perfList) {
    const asin = item.asin || item.relation_key || '';
    if (!asin) continue;
    const override = config.skuOverrides?.[asin] || {};
    const gooseFlag = isGooseProduct(item);
    const season = classifyProductSeason(item, seasons, override);
    const window = computeSeasonWindow(season, today, override.customPeakEnd);
    const fba = fbaByAsin.get(asin);
    const opRec = orderProfitByAsin.get(asin) || null;
    const primaryMsku = extractPrimaryMsku(item);
    const modelCodes = extractModelCodes(item);
    const mskuBaseModel = primaryMsku.toUpperCase().match(/HM\d+/)?.[0] || '';
    const primaryModel = mskuBaseModel || modelCodes[0] || (Array.isArray(item.model) && item.model[0]) || '';
    const parentAsin = Array.isArray(item.parent_asins) && item.parent_asins[0]?.parent_asin ? item.parent_asins[0].parent_asin : '';
    const profitRec = profitByModel.get(primaryModel.toUpperCase()) || profitByParent.get(parentAsin) || null;

    const volume = num(item.volume);
    const amount = num(item.amount);
    const sessions = num(item.sessions_total);
    const spend = num(item.spend);
    const adSales = num(item.ad_sales_amount);
    const adOrders = num(item.ad_order_quantity);
    const price = num(item.avg_custom_price) || (volume > 0 ? amount / volume : 0);

    // Percentages (convert 0..1 ratios to 0..100%)
    const cvr = round(num(item.cvr) * 100, 2);
    const natureCvr = round(num(item.nature_cvr) * 100, 2);
    const adCvr = round(num(item.ad_cvr) * 100, 2);
    const acos = round(num(item.acos) * 100, 2);
    const tacos = round(num(item.tacos || item.acoas) * 100, 2);
    const returnRate = opRec?.returnRate || round(num(item.return_rate || item.return_goods_rate) * 100, 2);

    // Unit costs & Sea vs Air freight — prefer REAL Lingxing Order-Profit avg_purchase_costs & avg_logistics_costs!
    const fxScale = site === 'CA' ? 1.36 : 1;
    const unitPurchaseCost = num(
      override.unitPurchaseCost,
      opRec?.avgPurchaseCost > 0
        ? round(opRec.avgPurchaseCost, 2)
        : (profitRec?.cgUnitPrice ? round(profitRec.cgUnitPrice * fxScale, 2) : round(Math.max(1.8 * fxScale, price * 0.16), 2))
    );
    const unitSeaFreight = num(
      override.seaCost,
      opRec?.avgLogisticsCost > 0
        ? round(opRec.avgLogisticsCost, 2)
        : (profitRec?.cgTransportUnitCosts ? round(profitRec.cgTransportUnitCosts * fxScale, 2) : round(0.55 * fxScale, 2))
    );
    const unitAirFreight = num(override.airCost, round(unitSeaFreight + rules.airExtraCostPerUnit * fxScale, 2));

    // Order-Profit Report (统计 -> 订单利润) is the PRIMARY source of truth for margin & profit!
    const estFbaFee = opRec?.avgFbaFee > 0 ? opRec.avgFbaFee : (site === 'CA' ? 6.2 : 4.2);
    const adCostPerUnit = volume > 0 ? spend / volume : 0;
    const fallbackUnitNet = price > 0 ? (price * 0.85 - estFbaFee - unitPurchaseCost - unitSeaFreight - adCostPerUnit) : 0;
    const fallbackMargin = price > 0 ? round((fallbackUnitNet / price) * 100, 1) : 0;

    const settledMargin = round(num(item.gross_margin) * 100, 2);
    const predictMargin = round(num(item.predict_gross_margin) * 100, 2);
    const hasOrderProfit = Boolean(opRec && (opRec.volume > 0 || opRec.grossProfit !== 0));
    const grossProfit = hasOrderProfit ? round(opRec.grossProfit, 2) : num(item.gross_profit);
    const effectiveMargin = hasOrderProfit
      ? opRec.grossMargin
      : (volume > 0 ? fallbackMargin : (predictMargin || 0));
    const estNetMargin = effectiveMargin;
    const marginDistorted = !hasOrderProfit;
    const unitNetProfit = hasOrderProfit && opRec.avgGrossProfit !== 0
      ? round(opRec.avgGrossProfit, 2)
      : (volume > 0 ? round(grossProfit / volume, 2) : round(fallbackUnitNet, 2));

    // Pre-ad margin = effectiveMargin + tacos (approx Break-even ACoS!)
    const breakEvenAcos = round(Math.max(12, Math.min(68, effectiveMargin + tacos > 0 ? effectiveMargin + tacos : config.adRules.defaultBreakEvenAcos)), 1);

    // Velocity & trend
    const avg7 = num(item.volume_avg_7d) || fba?.salesAvg7 || 0;
    const avg14 = num(item.volume_avg_14d) || fba?.salesAvg14 || 0;
    const avg30 = num(item.volume_avg_30d) || fba?.salesAvg30 || (volume / 30);
    // Weighted daily velocity emphasizing recent 7d/14d for seasonal shifts
    const dailyVelocity = round(avg7 > 0 ? (avg7 * 0.5 + avg14 * 0.35 + avg30 * 0.15) : (avg14 > 0 ? avg14 : avg30), 2);
    const velocityTrend = avg30 > 0 ? round(((avg7 - avg30) / avg30) * 100, 1) : 0;

    // Inventory
    const availableStock = num(item.total_quantity) || fba?.validQty || 0;
    const inboundStock = num(item.total_inbound) || fba?.shippingQty || 0;
    const localStock = num(item.local_quantity) || fba?.localQty || 0;
    const totalPipelineStock = availableStock + inboundStock;

    const dosFba = dailyVelocity > 0 ? round(availableStock / dailyVelocity, 1) : (availableStock > 0 ? 999 : 0);
    const dosWithInbound = dailyVelocity > 0 ? round(totalPipelineStock / dailyVelocity, 1) : (totalPipelineStock > 0 ? 999 : 0);

    // New product detection
    const createTimeStr = item.product_create_time ? String(item.product_create_time).slice(0, 10) : '';
    const ageDays = createTimeStr ? Math.max(0, Math.round((todayMs - new Date(`${createTimeStr}T00:00:00Z`).getTime()) / 86400000)) : 999;
    const isNew = ageDays <= rules.newProductDays || (num(item.reviews_count) <= 15 && ageDays <= 90);

    const airExtraPerUnit = Math.max(0, unitAirFreight - unitSeaFreight);
    const airNetMargin = price > 0 ? round(effectiveMargin - (airExtraPerUnit / price) * 100, 1) : effectiveMargin;

    // Lead times
    const prodDays = num(override.productionDays, rules.productionDays);
    const seaLeadDays = prodDays + rules.seaShippingDays;
    const airLeadDays = prodDays + rules.airShippingDays;

    // Quadrant & Action Recommendation
    const highCvr = cvr >= rules.goodCvrThreshold;
    const highMargin = effectiveMargin >= rules.goodMarginThreshold;

    let quadrant = 'watch';
    let quadrantLabel = '观察/低量';
    if (volume < 5 && sessions < 80 && isNew) {
      quadrant = 'new_launch';
      quadrantLabel = '刚上新·待测款';
    } else if (highCvr && highMargin) {
      quadrant = 'star';
      quadrantLabel = '爆款优质';
    } else if (highCvr && !highMargin) {
      quadrant = 'optimize_ad';
      quadrantLabel = '高转低利';
    } else if (!highCvr && highMargin) {
      quadrant = 'fix_listing';
      quadrantLabel = '高利低转';
    } else {
      quadrant = 'sunset';
      quadrantLabel = '双低警戒';
    }

    // Reorder calculation with Seasonal Cap!
    let restockAction = 'hold';
    let restockLabel = '暂稳观察';
    let restockReason = '';
    let recommendedQty = 0;
    let shippingMode = 'none';

    const targetHorizonDays = season.isEvergreen
      ? rules.evergreenTargetDays
      : Math.max(0, window.daysToPeakEnd);

    if (!season.isEvergreen && (window.phase === 'post_season' || window.daysToPeakEnd <= 8)) {
      if (availableStock > dailyVelocity * Math.max(3, window.daysToPeakEnd)) {
        restockAction = 'clearance';
        restockLabel = '立即清仓';
        restockReason = `距${season.name}结束仅剩 ${Math.max(0, window.daysToPeakEnd)} 天，现有可售 ${availableStock} 件预计过节后滞销，建议开 Coupon/降价止损。`;
      } else {
        restockAction = 'cutoff_stop';
        restockLabel = '已过截单·禁补';
        restockReason = `已临近或超过${season.name}售卖尾声，禁止返单，自然售罄即可。`;
      }
    } else if (quadrant === 'sunset' && !isNew) {
      restockAction = 'clearance';
      restockLabel = '止损清仓';
      restockReason = `转化率 (${cvr}%) 与毛利率 (${effectiveMargin}%) 双低，建议停低效广告并清库存，不建议返单。`;
    } else if (quadrant === 'fix_listing' && volume >= 10) {
      restockAction = 'fix_first';
      restockLabel = '先优转化再补';
      restockReason = `毛利尚可 (${effectiveMargin}%) 但转化偏低 (${cvr}%)，先排查主图/尺寸描述/广告废词再决定是否返单。`;
    } else if (quadrant === 'optimize_ad' && tacos > 20) {
      restockAction = 'optimize_ad_first';
      restockLabel = '先压广告再补';
      restockReason = `转化不错 (${cvr}%) 说明款不错，但 TACoS 偏高 (${tacos}%) 吞噬利润，先否词降耗后再评估返单。`;
    } else if (dailyVelocity > 0 || (window.phase === 'prep' && availableStock < 100)) {
      // Calculate demand capped by seasonal remaining window!
      const effectiveDaily = dailyVelocity > 0 ? dailyVelocity : 3;
      const demandDays = season.isEvergreen
        ? (seaLeadDays + rules.evergreenTargetDays)
        : Math.min(window.daysToPeakEnd, seaLeadDays + 35);
      const cappedDemand = Math.ceil(effectiveDaily * demandDays);
      const rawShortfall = Math.max(0, cappedDemand - totalPipelineStock);

      if (season.isEvergreen) {
        if (dosWithInbound < seaLeadDays + rules.safetyBufferDays && rawShortfall > 0) {
          restockAction = dosFba < airLeadDays + 5 ? 'reorder_air' : 'reorder_sea';
          shippingMode = dosFba < airLeadDays + 5 ? 'air' : 'sea';
          restockLabel = shippingMode === 'air' ? '急补(空海混发)' : '海运返单';
          recommendedQty = Math.max(20, Math.ceil(rawShortfall / 10) * 10);
          restockReason = `常青款表现稳健，含在途仅够卖 ${dosWithInbound} 天（低于海运周期 ${seaLeadDays} 天），建议返单 ${recommendedQty} 件。`;
        } else {
          restockAction = 'healthy';
          restockLabel = '库存健康';
          restockReason = `含在途可售 ${dosWithInbound} 天，库存充足，持续关注广告效率。`;
        }
      } else {
        // Seasonal product! Check whether sea or air can even arrive before peak end!
        const usableSeaDays = window.daysToPeakEnd - seaLeadDays;
        const usableAirDays = window.daysToPeakEnd - airLeadDays;

        if (dosWithInbound >= window.daysToPeakEnd) {
          if (dosFba > window.daysToPeakEnd * 1.4 && availableStock > 30 && window.inSeason) {
            restockAction = 'clearance';
            restockLabel = '库存偏多·促清';
            restockReason = `当前库存可售 ${dosFba} 天，超出${season.name}剩余 ${window.daysToPeakEnd} 天窗口，建议适度提流或促销防节后积压。`;
          } else {
            restockAction = 'healthy';
            restockLabel = '够卖到过节';
            restockReason = `含在途可售 ${dosWithInbound} 天，已覆盖${season.name}剩余 ${window.daysToPeakEnd} 天窗口，无需再返单。`;
          }
        } else if (usableSeaDays >= 10) {
          // Sea freight can arrive in time!
          restockAction = 'reorder_sea';
          shippingMode = 'sea';
          restockLabel = '海运返单';
          const cappedSeaNeed = Math.max(0, Math.ceil(effectiveDaily * window.daysToPeakEnd) - totalPipelineStock);
          recommendedQty = Math.max(20, Math.ceil(cappedSeaNeed / 10) * 10);
          restockReason = `距${season.name}结束还有 ${window.daysToPeakEnd} 天，海运(${seaLeadDays}天)来得及，按剩余旺季封顶建议返单 ${recommendedQty} 件。`;
        } else if (usableAirDays >= 5) {
          // Too late for sea, check air freight profitability!
          const airWindowDemand = Math.ceil(effectiveDaily * window.daysToPeakEnd);
          const airGap = Math.max(0, airWindowDemand - totalPipelineStock);
          if (airNetMargin >= rules.minSafeAirMargin && airGap >= 15) {
            restockAction = 'reorder_air';
            shippingMode = 'air';
            restockLabel = '仅限空运急补';
            recommendedQty = Math.max(20, Math.ceil(airGap / 10) * 10);
            restockReason = `海运(${seaLeadDays}天)已赶不上${season.name}(剩${window.daysToPeakEnd}天)！改走空运(${airLeadDays}天)后预估净利率仍有 ${airNetMargin}%，可急补 ${recommendedQty} 件（按剩窗封顶）。`;
          } else {
            restockAction = 'cutoff_stop';
            restockLabel = '空运不划算·禁补';
            restockReason = `海运已超截单线，改空运后净利率跌至 ${airNetMargin}%（低于安全线 ${rules.minSafeAirMargin}%），建议小幅提价控速至自然售罄。`;
          }
        } else {
          restockAction = 'cutoff_stop';
          restockLabel = '已过空运截单';
          restockReason = `距${season.name}结束仅剩 ${window.daysToPeakEnd} 天，连空运(${airLeadDays}天)都来不及入仓，切勿返单！建议调高售价保利润。`;
        }
      }
    }

    products.push({
      asin,
      site,
      currency,
      parentAsin,
      msku: primaryMsku,
      model: primaryModel,
      modelCodes,
      title: item.item_name || asin,
      image: item.small_image_url || '',
      amazonUrl: `https://${amazonHost}/dp/${asin}`,
      lingxingCategory: (Array.isArray(item.categories) && item.categories[0]) || '未分类',
      isGoose: gooseFlag,
      gooseSize: detectGooseSize(item.item_name),
      isNew,
      ageDays,
      createDate: createTimeStr,
      principal: (Array.isArray(item.principal_names) && item.principal_names[0]) || '',
      developer: (Array.isArray(item.developer_names) && item.developer_names[0]) || '',
      seasonId: season.id,
      seasonName: season.name,
      seasonColor: season.color,
      isEvergreen: Boolean(season.isEvergreen),
      window,
      metrics: {
        price: round(price, 2),
        volume,
        amount: round(amount, 2),
        sessions,
        cvr,
        natureCvr,
        adCvr,
        spend: round(spend, 2),
        adSales: round(adSales, 2),
        adOrders,
        acos,
        tacos,
        breakEvenAcos,
        grossProfit: round(grossProfit, 2),
        grossMargin: round(effectiveMargin, 2),
        settledMargin,
        estNetMargin,
        marginDistorted,
        predictMargin,
        unitNetProfit,
        returnRate,
        avgStar: num(item.avg_star),
        reviewsCount: num(item.reviews_count),
        avg7: round(avg7, 1),
        avg14: round(avg14, 1),
        avg30: round(avg30, 1),
        dailyVelocity,
        velocityTrend,
      },
      inventory: {
        available: availableStock,
        inbound: inboundStock,
        local: localStock,
        totalPipeline: totalPipelineStock,
        dosFba,
        dosWithInbound,
        outStockDate: fba?.outStockDate || '',
        lxSuggestPurchase: fba?.lxSuggestPurchase || 0,
      },
      supply: {
        unitPurchaseCost: round(unitPurchaseCost, 2),
        unitSeaFreight: round(unitSeaFreight, 2),
        unitAirFreight: round(unitAirFreight, 2),
        airNetMargin,
        prodDays,
        seaLeadDays,
        airLeadDays,
        override,
      },
      diagnosis: {
        quadrant,
        quadrantLabel,
        restockAction,
        restockLabel,
        restockReason,
        recommendedQty,
        shippingMode,
      },
    });
  }

  return products;
}

/**
 * Check if a search query season is completely irrelevant / mutually exclusive with a product's season.
 * E.g. Spring goose outfit getting "winter", "christmas", "halloween", "thanksgiving" terms -> TRUE!
 */
export function isSeasonConflict(productSeason, querySeason) {
  if (!productSeason || !querySeason) return false;
  if (productSeason.isEvergreen || querySeason.isEvergreen) return false;
  if (productSeason.id === querySeason.id) return false;
  const compat = productSeason.compatibleSeasons || [];
  if (compat.includes(querySeason.id)) return false;
  return true;
}

/**
 * Analyze Search Terms + Ad Product Report + Ad Group Report:
 * 1) Exact ASIN attribution via ad_group_id (from ad_campaign_product_report) + HM model fallback
 * 2) Per-ASIN -> Per-Ad-Group performance table & at-a-glance optimization recommendations (byAsin)
 * 3) Per-Product-Type (Season) ASIN Collection unified negate/harvest + cross-season irrelevant-term blocking (byProductType)
 * 4) Full Search Terms list & N-gram word roots
 */
export function analyzeSearchTerms({ rawRows = [], adProductRows = [], adGroupRows = [], campaigns = [], products = [], config, site = 'US', currency = 'USD' }) {
  const rules = config.adRules;
  const seasons = config.seasons;
  const negRoots = config.negativeRoots || [];
  const decisions = config.keywordDecisions || {};
  const currSym = currency === 'CAD' ? 'CA$' : '$';

  // Live campaign & ad-group state maps (Lingxing search_term_report often returns stale campaign_state='enabled' for paused campaigns!)
  const liveCampStateById = new Map();
  for (const c of campaigns || []) {
    const cid = String(c?.campaign_id || c?.campaignId || c?.id || '');
    const st = String(c?.state || '').toLowerCase();
    if (cid && st) liveCampStateById.set(cid, st);
  }
  const liveAgStateById = new Map();
  for (const ag of adGroupRows || []) {
    const agid = String(ag?.ad_group_id || ag?.adGroupId || '');
    const st = String(ag?.state || '').toLowerCase();
    if (agid && st) liveAgStateById.set(agid, st);
  }

  // Quick lookups
  const productByAsin = new Map();
  const productByModel = new Map();
  for (const p of products) {
    productByAsin.set(p.asin, p);
    for (const code of p.modelCodes || []) {
      if (!productByModel.has(code)) productByModel.set(code, p);
    }
    if (p.model && !productByModel.has(p.model.toUpperCase())) {
      productByModel.set(p.model.toUpperCase(), p);
    }
  }

  // Map ad_group_id -> primary ASINs & campaign_id -> ASINs from ad_campaign_product_report!
  const adGroupAsins = new Map(); // adGroupId -> [{ asin, spends, product }]
  const campaignAsins = new Map(); // campaignId -> Set<asin>
  const cleanAdProducts = [];

  for (const r of adProductRows) {
    if (!r || !r.asin) continue;
    const asin = String(r.asin).trim();
    const adGroupId = String(r.ad_group_id || '');
    const campaignId = String(r.campaign_id || '');
    const spends = round(num(r.spends), 2);
    const prod = productByAsin.get(asin) || null;
    // Focus on goose products (or products present in product list)
    if (prod && !prod.isGoose) continue;

    cleanAdProducts.push(r);
    if (adGroupId) {
      if (!adGroupAsins.has(adGroupId)) adGroupAsins.set(adGroupId, []);
      adGroupAsins.get(adGroupId).push({ asin, spends, product: prod });
    }
    if (campaignId) {
      if (!campaignAsins.has(campaignId)) campaignAsins.set(campaignId, new Set());
      campaignAsins.get(campaignId).add(asin);
    }
  }
  // Sort each ad group's ASIN list by highest spend so primary ASIN is index 0
  for (const arr of adGroupAsins.values()) {
    arr.sort((a, b) => b.spends - a.spends);
  }

  // Track which queries already have an enabled exact match keyword in any campaign,
  // AND aggregate rows sharing the same (campaignId, adGroupId, queryLower) across multiple targets/auto match types!
  const exactTargetedQueries = new Set();
  const aggByTermKey = new Map();
  for (const r of rawRows) {
    if (!r || !r.query || String(r.query).trim() === '' || (r.spends_percent === '100%' && !r.campaign_id)) continue;
    if (r.target_match_type === 'exact' && r.target_state === 'enabled') {
      exactTargetedQueries.add(String(r.query).toLowerCase().trim());
    }
    if (Array.isArray(r.targeting_mark)) {
      for (const tm of r.targeting_mark) {
        if (tm?.match_type === 'exact' && tm?.state === 'enabled' && tm?.keyword_text) {
          exactTargetedQueries.add(String(tm.keyword_text).toLowerCase().trim());
        }
      }
    }
    const qLower = String(r.query).trim().toLowerCase();
    const cid = String(r.campaign_id || '');
    const agid = String(r.ad_group_id || '');
    const aggKey = `${cid}|${agid}|${qLower}`;
    const rSpends = num(r.spends);
    const rNeg = Number(r.st_negative) === 1 || Number(r.kw_negative) === 1
      || (Array.isArray(r.st_negatives) && r.st_negatives.length > 0)
      || (Array.isArray(r.kw_negatives) && r.kw_negatives.length > 0);
    if (!aggByTermKey.has(aggKey)) {
      aggByTermKey.set(aggKey, {
        ...r,
        impressions: num(r.impressions),
        clicks: num(r.clicks),
        spends: rSpends,
        sales: num(r.sales),
        orders: num(r.orders),
        direct_orders: num(r.direct_orders),
        indirect_orders: num(r.indirect_orders),
        direct_sales: num(r.direct_sales),
        indirect_sales: num(r.indirect_sales),
        _maxRowSpend: rSpends,
        _mergedNeg: rNeg,
        _mergedCount: 1,
      });
    } else {
      const acc = aggByTermKey.get(aggKey);
      acc.impressions += num(r.impressions);
      acc.clicks += num(r.clicks);
      acc.spends += rSpends;
      acc.sales += num(r.sales);
      acc.orders += num(r.orders);
      acc.direct_orders += num(r.direct_orders);
      acc.indirect_orders += num(r.indirect_orders);
      acc.direct_sales += num(r.direct_sales);
      acc.indirect_sales += num(r.indirect_sales);
      acc._mergedNeg = acc._mergedNeg || rNeg;
      acc._mergedCount += 1;
      if (rSpends > acc._maxRowSpend) {
        acc._maxRowSpend = rSpends;
        acc.bid = r.bid;
        acc.target_text = r.target_text;
        acc.keyword_text = r.keyword_text;
        acc.targeting_text = r.targeting_text;
        acc.target_match_type = r.target_match_type;
        acc.target_match_type_zh = r.target_match_type_zh;
        acc.exp_type_text = r.exp_type_text;
        acc.target_state = r.target_state;
      }
    }
  }
  const cleanRows = [...aggByTermKey.values()];

  const terms = [];
  const ngramMap = new Map();
  const termsByAdGroup = new Map(); // adGroupId -> terms[]
  const termsByAsin = new Map(); // asin -> terms[]

  for (const r of cleanRows) {
    const query = String(r.query).trim();
    const queryLower = query.toLowerCase();
    const campaignId = String(r.campaign_id || '');
    const adGroupId = String(r.ad_group_id || '');
    const campaignName = String(r.campaign_name || '');
    const adGroupName = String(r.ad_group_name || '');
    const portfolioName = String(r.portfolio_name || '');

    const impressions = num(r.impressions);
    const clicks = num(r.clicks);
    const spends = round(num(r.spends), 2);
    const sales = round(num(r.sales), 2);
    const orders = num(r.orders);
    const cpc = clicks > 0 ? round(spends / clicks, 2) : num(r.cpc);
    const ctr = impressions > 0 ? round((clicks / impressions) * 100, 2) : num(r.ctr);
    const cvr = clicks > 0 ? round((orders / clicks) * 100, 2) : num(r.cvr);
    const acos = sales > 0 ? round((spends / sales) * 100, 1) : (spends > 0 ? 999 : 0);

    // 1) Exact ASIN attribution: Ad Group Product Report -> Campaign Product Report -> HM model regex
    let linkedProduct = null;
    let attributedAsins = [];
    const agEntries = adGroupAsins.get(adGroupId);
    if (agEntries && agEntries.length > 0) {
      attributedAsins = agEntries.map((x) => x.asin);
      linkedProduct = agEntries.find((x) => x.product)?.product || productByAsin.get(agEntries[0].asin) || null;
    }
    if (!linkedProduct) {
      const campModelMatch = `${campaignName} ${adGroupName}`.toUpperCase().match(/HM\d+/);
      if (campModelMatch) {
        linkedProduct = productByModel.get(campModelMatch[0]) || null;
        if (linkedProduct) attributedAsins = [linkedProduct.asin];
      }
    }
    if (!linkedProduct && campaignAsins.has(campaignId)) {
      const cAsins = [...campaignAsins.get(campaignId)];
      attributedAsins = cAsins;
      linkedProduct = cAsins.map((a) => productByAsin.get(a)).find(Boolean) || null;
    }

    // Skip non-goose product search terms!
    if (linkedProduct && !linkedProduct.isGoose) continue;
    if (!linkedProduct && /车载鼓钹|鼓钹|cymbal|air vent/i.test(`${portfolioName} ${campaignName} ${query}`)) continue;

    const breakEvenAcos = linkedProduct ? linkedProduct.metrics.breakEvenAcos : rules.defaultBreakEvenAcos;

    // Detect campaign/product season
    let campaignSeason = linkedProduct
      ? seasons.find((s) => s.id === linkedProduct.seasonId)
      : detectSeasonFromText(`${campaignName} ${adGroupName} ${portfolioName}`, seasons);

    // Detect query season (from English search term keywords)
    const querySeason = detectSeasonFromQuery(queryLower, seasons);

    // Detect matched goose negative roots
    const matchedNegRoots = negRoots.filter((nr) => {
      const root = String(nr.root || '').toLowerCase().trim();
      if (!root) return false;
      if ((root === 'statue' || root === 'concrete') && /(outfit|clothes|costume|dress|hat|sweater)/i.test(queryLower)) {
        return false;
      }
      const re = new RegExp(`\\b${escapeRegExp(root)}\\b`, 'i');
      return re.test(queryLower);
    });

    const isAsinQuery = Boolean(r.is_asin) || /^b0[a-z0-9]{8}$/i.test(query);
    const alreadyExact = exactTargetedQueries.has(queryLower);
    const directOrders = num(r.direct_orders);
    const indirectOrders = num(r.indirect_orders);
    const directSales = round(num(r.direct_sales), 2);
    const haloPct = orders > 0 ? round((indirectOrders / orders) * 100, 0) : 0;
    const directAcos = directSales > 0 ? round((spends / directSales) * 100, 1) : num(r.direct_acos);
    const alreadyNeg = Boolean(
      r._mergedNeg ||
      Number(r.st_negative) === 1 ||
      Number(r.kw_negative) === 1 ||
      (Array.isArray(r.st_negatives) && r.st_negatives.length > 0) ||
      (Array.isArray(r.kw_negatives) && r.kw_negatives.length > 0)
    );
    const liveCampState = liveCampStateById.get(campaignId) || String(r.campaign_state || '').toLowerCase();
    const liveAgState = liveAgStateById.get(adGroupId) || String(r.ad_group_state || '').toLowerCase();
    const effectiveCampState = (liveCampState && liveCampState !== 'enabled')
      ? liveCampState
      : (liveAgState && liveAgState !== 'enabled')
        ? liveAgState
        : (liveCampState || 'enabled');
    const isHaloHero = Boolean(indirectOrders >= 2 && haloPct >= 35);

    // Stage-aware Target ACoS: Promo launches (>2.5m before peak) get relaxed target; Harvest/Ending gets tight target
    const dEnd = linkedProduct?.seasonTiming?.daysToPeakEnd ?? 120;
    const isEvg = Boolean(linkedProduct?.isEvergreen);
    const adStage = (!isEvg && dEnd > 75 && dEnd <= 250) ? 'promo' : (!isEvg && dEnd <= 45) ? 'harvest' : 'ramp';
    const targetAcos = adStage === 'promo'
      ? round(Math.min(48, Math.max(breakEvenAcos * 1.12, 34)), 1)
      : adStage === 'harvest'
        ? round(Math.max(15, breakEvenAcos * 0.68), 1)
        : round(Math.max(18, breakEvenAcos * 0.88), 1);

    // Exact Formula Suggested Bid: TargetACoS * UnitPrice * CVR (clamped safely around CPC)
    const unitPrice = orders > 0 && sales > 0 ? (sales / orders) : (linkedProduct?.metrics?.price || 18);
    let suggestedBid;
    if (orders > 0 && clicks > 0) {
      const formulaBid = (targetAcos / 100) * unitPrice * (orders / clicks);
      const lo = Math.max(0.18, (cpc || 0.4) * 0.55);
      const hi = Math.max(2.2, (cpc || 0.4) * 1.45);
      suggestedBid = round(Math.max(lo, Math.min(hi, formulaBid)), 2);
    } else if (cpc > 0) {
      suggestedBid = round(Math.max(0.18, cpc * 0.72), 2);
    } else {
      suggestedBid = round(Math.max(0.25, num(r.bid) || 0.45), 2);
    }

    // Decision logic
    let bucket = 'watch';
    let actionLabel = '持续观察';
    let priority = 10;
    let reasons = [];
    let routeTargetSeason = null;

    // Strict Cross-season completely irrelevant mismatch check!
    const isStrictConflict = isSeasonConflict(campaignSeason, querySeason);
    const isCrossSeason = Boolean(
      querySeason &&
      !querySeason.isEvergreen &&
      campaignSeason &&
      !campaignSeason.isEvergreen &&
      querySeason.id !== campaignSeason.id
    );
    // Is this query a core relevant keyword for this exact product's season (e.g. "porch goose christmas outfit" for Christmas)?
    const isCoreRelevantTerm = Boolean(
      !isAsinQuery &&
      matchedNegRoots.length === 0 &&
      !isStrictConflict &&
      !isCrossSeason &&
      ((querySeason && campaignSeason && querySeason.id === campaignSeason.id) ||
        /^porch\s+goose(\s+(outfit|outfits|clothes|costume))?(\s+23\s*inch(es)?)?$/i.test(queryLower))
    );

    if (isStrictConflict && (orders === 0 || acos > targetAcos * 0.95)) {
      bucket = 'cross_season';
      actionLabel = `跨季无关词：立即否词 (属${querySeason.name})`;
      routeTargetSeason = querySeason;
      priority = 115 + Math.min(spends * 2, 150);
      reasons.push(`完全不相关季节词：【${campaignSeason.name}】款式跑出了【${querySeason.name}】搜索词，花费 ${currSym}${spends}（${orders}单），建议立即精准/词组否定，并可迁移投放至${querySeason.name}产品线。`);
    } else if (isCrossSeason && (orders === 0 || acos > targetAcos)) {
      bucket = 'cross_season';
      actionLabel = `串词：原组否词 + 推给${querySeason.name}`;
      routeTargetSeason = querySeason;
      priority = 95 + Math.min(spends, 100);
      reasons.push(`搜索词偏向【${querySeason.name}】，但跑进了【${campaignSeason.name}】广告活动，建议在当前组否定并推给对应节日款。`);
    } else if (
      (orders === 0 && (clicks >= rules.negateMinClicks || spends >= rules.negateMinSpend)) ||
      (orders === 0 && matchedNegRoots.length > 0 && spends >= 2) ||
      (orders > 0 && spends >= rules.negateHighAcosMinSpend && acos > targetAcos * rules.negateAcosMultiplier)
    ) {
      bucket = 'negate';
      priority = 80 + Math.min(spends * 2, 200);
      if (orders === 0 && matchedNegRoots.length > 0) {
        actionLabel = isAsinQuery ? '否定商品(ASIN)' : '词组/精准否定';
        reasons.push(`命中鹅服高危废词【${matchedNegRoots.map((x) => x.root).join(', ')}】，花费 ${currSym}${spends} 且 0 单`);
      } else if (orders === 0) {
        actionLabel = isAsinQuery ? '否定商品(ASIN)' : (isCoreRelevantTerm ? `核心词0单·降价至${currSym}${suggestedBid}` : '精准否定');
        reasons.push(isCoreRelevantTerm
          ? `大词/本季词 0 转化（${clicks}点击、${currSym}${spends}），先降竞价至 ${currSym}${suggestedBid} 或排查主图/价格，勿轻易词组否大词`
          : `0 转化止血：点击 ${clicks} 次、花费 ${currSym}${spends} 无出单`);
      } else if (isHaloHero) {
        bucket = 'watch';
        actionLabel = `✨连带引流${haloPct}%·降价至${currSym}${suggestedBid}`;
        reasons.push(`虽直接ACoS偏高，但带来 ${indirectOrders}/${orders} 单跨款连带出单(${haloPct}%)！慎否，建议微降竞价至 ${currSym}${suggestedBid}`);
      } else {
        actionLabel = isCoreRelevantTerm ? `核心词超标·降价至${currSym}${suggestedBid}` : `降价至${currSym}${suggestedBid}或否词`;
        reasons.push(isCoreRelevantTerm
          ? `本品核心词 ACoS ${acos}% 超目标线 ${targetAcos}%（花费 ${currSym}${spends}、${orders}单），建议调竞价至 ${currSym}${suggestedBid} 而非直接否定`
          : `ACoS ${acos}% 远超目标线 ${targetAcos}%（花费 ${currSym}${spends} 仅 ${orders} 单），建议降价至 ${currSym}${suggestedBid} 或精准否定`);
      }
    } else if (
      orders >= rules.harvestMinOrders &&
      cvr >= rules.harvestMinCvr &&
      acos <= targetAcos * rules.harvestMaxAcosRatio
    ) {
      bucket = 'harvest';
      priority = 70 + orders * 5;
      actionLabel = alreadyExact ? `已在精准·可提价至${currSym}${suggestedBid}` : (isAsinQuery ? '加入精准商品定位' : `提词开精准(${currSym}${suggestedBid})`);
      reasons.push(`高转化盈利词：${orders} 单（连带${indirectOrders}单）、CVR ${cvr}%、ACoS ${acos}%（低于目标线 ${targetAcos}%）`);
      if (!alreadyExact) {
        reasons.push(`尚未开启精准匹配，公式建议初始竞价 ${currSym}${suggestedBid}`);
      }
    } else if (matchedNegRoots.length > 0 && orders === 0) {
      bucket = 'watch';
      actionLabel = '废词预警(待确认)';
      priority = 40 + spends;
      reasons.push(`命中高危词根【${matchedNegRoots.map((x) => x.root).join(', ')}】，当前花费 ${currSym}${spends}`);
    }

    const rowKey = `${campaignId}_${adGroupId}_${queryLower}`;
    const savedDecision = decisions[rowKey] || null;

    const termObj = {
      key: rowKey,
      site,
      currency,
      query,
      isAsinQuery,
      isCoreRelevantTerm,
      campaignId,
      campaignName,
      adGroupId,
      adGroupName,
      adGroupState: liveAgState || 'enabled',
      targetText: String(r.target_text || r.keyword_text || r.targeting_text || ''),
      portfolioName,
      matchType: r.target_match_type_zh || r.target_match_type || r.exp_type_text || '',
      campaignState: effectiveCampState,
      alreadyNeg,
      bid: num(r.bid),
      suggestedBid,
      targetAcos,
      adStage,
      impressions,
      clicks,
      ctr,
      spends,
      cpc,
      orders,
      directOrders,
      indirectOrders,
      haloPct,
      isHaloHero,
      directAcos,
      sales,
      cvr,
      acos,
      breakEvenAcos,
      alreadyExact,
      isStrictConflict,
      linkedProduct: linkedProduct
        ? {
            asin: linkedProduct.asin,
            model: linkedProduct.model,
            msku: linkedProduct.msku,
            seasonName: linkedProduct.seasonName,
            seasonId: linkedProduct.seasonId,
            grossMargin: linkedProduct.metrics.grossMargin,
            image: linkedProduct.image,
          }
        : null,
      attributedAsins,
      campaignSeasonId: campaignSeason?.id || 'unclassified',
      campaignSeasonName: campaignSeason?.name || '未识别',
      querySeasonId: querySeason?.id || '',
      querySeasonName: querySeason?.name || '',
      routeTargetSeason: routeTargetSeason ? { id: routeTargetSeason.id, name: routeTargetSeason.name } : null,
      matchedNegRoots: matchedNegRoots.map((x) => ({ root: x.root, category: x.category, reason: x.reason })),
      bucket,
      actionLabel,
      reasons,
      priority,
      decision: savedDecision,
    };

    terms.push(termObj);

    if (adGroupId) {
      if (!termsByAdGroup.has(adGroupId)) termsByAdGroup.set(adGroupId, []);
      termsByAdGroup.get(adGroupId).push(termObj);
    }
    const targetAsinList = attributedAsins.length ? attributedAsins : (linkedProduct ? [linkedProduct.asin] : []);
    for (const a of targetAsinList) {
      if (!termsByAsin.has(a)) termsByAsin.set(a, []);
      termsByAsin.get(a).push(termObj);
    }

    // N-gram aggregation
    if (!isAsinQuery) {
      const tokens = queryLower
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
      const uniqueNgrams = new Set(tokens);
      for (let i = 0; i < tokens.length - 1; i++) {
        uniqueNgrams.add(`${tokens[i]} ${tokens[i + 1]}`);
      }
      for (const gram of uniqueNgrams) {
        let entry = ngramMap.get(gram);
        if (!entry) {
          const riskInfo = negRoots.find((nr) => nr.root.toLowerCase() === gram);
          entry = {
            gram,
            gramType: gram.includes(' ') ? '2-gram' : '1-gram',
            termCount: 0,
            impressions: 0,
            clicks: 0,
            spends: 0,
            orders: 0,
            sales: 0,
            sampleQueries: [],
            riskInfo: riskInfo || null,
          };
          ngramMap.set(gram, entry);
        }
        entry.termCount += 1;
        entry.impressions += impressions;
        entry.clicks += clicks;
        entry.spends += spends;
        entry.orders += orders;
        entry.sales += sales;
        if (entry.sampleQueries.length < 4 && !entry.sampleQueries.includes(query)) {
          entry.sampleQueries.push(query);
        }
      }
    }
  }

  // =========================================================================
  // PART 1: Build Per-ASIN -> Per-Ad-Group Diagnostics (ads.byAsin)
  // =========================================================================
  const asinGroupsMap = new Map(); // asin -> Map<adGroupKey, groupObj>

  for (const r of cleanAdProducts) {
    const asin = String(r.asin).trim();
    const prod = productByAsin.get(asin);
    const breakEvenAcos = prod ? prod.metrics.breakEvenAcos : rules.defaultBreakEvenAcos;
    const adGroupId = String(r.ad_group_id || r.ad_id || '');
    const campaignId = String(r.campaign_id || '');
    const gKey = `${campaignId}_${adGroupId}`;

    const impressions = num(r.impressions);
    const clicks = num(r.clicks);
    const spends = round(num(r.spends), 2);
    const sales = round(num(r.sales), 2);
    const orders = num(r.orders);
    const directOrders = num(r.direct_orders);
    const indirectOrders = num(r.indirect_orders);
    const cpc = clicks > 0 ? round(spends / clicks, 2) : num(r.cpc);
    const ctr = impressions > 0 ? round((clicks / impressions) * 100, 2) : num(r.ctr);
    const cvr = clicks > 0 ? round((orders / clicks) * 100, 2) : num(r.cvr);
    const acos = sales > 0 ? round((spends / sales) * 100, 1) : (spends > 0 ? 999 : 0);
    const roas = spends > 0 ? round(sales / spends, 2) : 0;
    const servingStatus = String(r.serving_status || '');
    const isOutOfBudget = servingStatus.includes('OUT_OF_BUDGET');
    const state = String(r.ad_group_state || r.state || r.campaign_state || 'enabled');

    // Terms linked to this exact ad group
    const agTerms = termsByAdGroup.get(adGroupId) || [];
    const wasteTerms = agTerms.filter((t) => t.bucket === 'negate' || t.bucket === 'cross_season');
    const crossTerms = agTerms.filter((t) => t.bucket === 'cross_season');
    const harvestTerms = agTerms.filter((t) => t.bucket === 'harvest');

    // Diagnose this Ad Group clearly!
    const diag = diagnoseAdGroup({
      spends, clicks, impressions, orders, sales, acos, cvr, ctr, cpc,
      breakEvenAcos, isOutOfBudget, state,
      wasteCount: wasteTerms.length,
      crossCount: crossTerms.length,
      harvestCount: harvestTerms.length,
      wasteSpend: round(wasteTerms.reduce((s, t) => s + t.spends, 0), 2),
      currSym,
    });

    if (!asinGroupsMap.has(asin)) asinGroupsMap.set(asin, new Map());
    const grpMap = asinGroupsMap.get(asin);
    const existing = grpMap.get(gKey);
    if (!existing || spends > existing.spends) {
      grpMap.set(gKey, {
        campaignId,
        campaignName: String(r.campaign_name || ''),
        adGroupId,
        adGroupName: String(r.ad_group_name || r.campaign_name || ''),
        portfolioName: String(r.portfolio_name || ''),
        sponsoredType: String(r.sponsored_type || 'sp').toUpperCase(),
        targetingType: r.targeting_type === 'auto' ? '自动' : '手动',
        expTypeInfo: String(r.exp_type_info || (r.targeting_type === 'auto' ? '自动投放' : '手动投放')),
        state,
        campaignState: String(r.campaign_state || ''),
        servingStatus,
        isOutOfBudget,
        impressions,
        clicks,
        ctr,
        spends,
        cpc,
        orders,
        directOrders,
        indirectOrders,
        sales,
        cvr,
        acos,
        roas,
        termCount: agTerms.length,
        wasteTermCount: wasteTerms.length,
        crossSeasonTermCount: crossTerms.length,
        harvestTermCount: harvestTerms.length,
        ...diag,
      });
    }
  }

  // Also link SB / unmatched ad groups from adGroupRows if campaign name contains HM\d+
  for (const g of adGroupRows) {
    if (!g || !g.ad_group_id || String(g.ad_group_id) === '0') continue;
    const spType = String(g.sponsored_type || '').toUpperCase();
    if (spType !== 'SB') continue; // SP/SD already covered precisely by adProductRows
    const campName = String(g.campaign_name || g.name || '');
    const matchCodes = campName.toUpperCase().match(/HM\d+/g) || [];
    const spends = round(num(g.spends), 2);
    if (spends <= 0 || !matchCodes.length) continue;

    for (const code of [...new Set(matchCodes)]) {
      const prod = productByModel.get(code);
      if (!prod || !prod.isGoose) continue;
      const asin = prod.asin;
      const gKey = `SB_${g.campaign_id}_${g.ad_group_id}`;
      if (!asinGroupsMap.has(asin)) asinGroupsMap.set(asin, new Map());
      if (asinGroupsMap.get(asin).has(gKey)) continue;

      const clicks = num(g.clicks);
      const impressions = num(g.impressions);
      const orders = num(g.orders);
      const sales = round(num(g.sales), 2);
      const cpc = clicks > 0 ? round(spends / clicks, 2) : num(g.cpc);
      const ctr = impressions > 0 ? round((clicks / impressions) * 100, 2) : num(g.ctr);
      const cvr = clicks > 0 ? round((orders / clicks) * 100, 2) : num(g.cvr);
      const acos = sales > 0 ? round((spends / sales) * 100, 1) : (spends > 0 ? 999 : 0);
      const isOutOfBudget = String(g.serving_status || '').includes('OUT_OF_BUDGET');
      const diag = diagnoseAdGroup({
        spends, clicks, impressions, orders, sales, acos, cvr, ctr, cpc,
        breakEvenAcos: prod.metrics.breakEvenAcos, isOutOfBudget, state: String(g.state || 'enabled'),
        wasteCount: 0, crossCount: 0, harvestCount: 0, wasteSpend: 0, currSym,
      });
      asinGroupsMap.get(asin).set(gKey, {
        campaignId: String(g.campaign_id || ''),
        campaignName: campName,
        adGroupId: String(g.ad_group_id || ''),
        adGroupName: String(g.name || campName),
        portfolioName: String(g.portfolio_name || ''),
        sponsoredType: 'SB',
        targetingType: '品牌',
        expTypeInfo: String(g.exp_type_info || '品牌推广'),
        state: String(g.state || 'enabled'),
        campaignState: String(g.campaign_state || 'enabled'),
        servingStatus: String(g.serving_status || ''),
        isOutOfBudget,
        impressions, clicks, ctr, spends, cpc, orders,
        directOrders: num(g.direct_orders), indirectOrders: num(g.indirect_orders),
        sales, cvr, acos, roas: spends > 0 ? round(sales / spends, 2) : 0,
        termCount: 0, wasteTermCount: 0, crossSeasonTermCount: 0, harvestTermCount: 0,
        ...diag,
      });
    }
  }

  // Assemble byAsin array
  const byAsin = [];
  const allAdAsins = new Set([...asinGroupsMap.keys(), ...termsByAsin.keys()]);
  for (const asin of allAdAsins) {
    const prod = productByAsin.get(asin);
    if (prod && !prod.isGoose) continue;

    const groups = [...(asinGroupsMap.get(asin)?.values() || [])]
      .sort((a, b) => b.spends - a.spends || b.impressions - a.impressions);
    const asinTerms = (termsByAsin.get(asin) || []).sort((a, b) => b.priority - a.priority || b.spends - a.spends);
    const negateTerms = asinTerms.filter((t) => t.bucket === 'cross_season' || t.bucket === 'negate');
    const crossSeasonTerms = asinTerms.filter((t) => t.bucket === 'cross_season');
    const harvestTerms = asinTerms.filter((t) => t.bucket === 'harvest');

    const totalSpend = round(groups.reduce((s, g) => s + g.spends, 0) || prod?.metrics.spend || 0, 2);
    const totalSales = round(groups.reduce((s, g) => s + g.sales, 0) || prod?.metrics.adSales || 0, 2);
    const totalOrders = groups.reduce((s, g) => s + g.orders, 0) || prod?.metrics.adOrders || 0;
    const totalClicks = groups.reduce((s, g) => s + g.clicks, 0);
    const totalImpressions = groups.reduce((s, g) => s + g.impressions, 0);
    const acos = totalSales > 0 ? round((totalSpend / totalSales) * 100, 1) : (totalSpend > 0 ? 999 : 0);
    const cvr = totalClicks > 0 ? round((totalOrders / totalClicks) * 100, 2) : (prod?.metrics.adCvr || 0);
    const ctr = totalImpressions > 0 ? round((totalClicks / totalImpressions) * 100, 2) : 0;
    const cpc = totalClicks > 0 ? round(totalSpend / totalClicks, 2) : 0;
    const breakEvenAcos = prod ? prod.metrics.breakEvenAcos : rules.defaultBreakEvenAcos;

    if (totalSpend === 0 && groups.length === 0 && asinTerms.length === 0) continue;

    const outOfBudgetGroups = groups.filter((g) => g.isOutOfBudget && g.acos > 0 && g.acos <= breakEvenAcos * 1.05);
    const bleedingGroups = groups.filter((g) => g.actionTone === 'danger');
    const warningGroups = groups.filter((g) => g.actionTone === 'warning');
    const wasteSpend = round(negateTerms.reduce((s, t) => s + t.spends, 0), 2);

    // Build crystal-clear ASIN-level status, headline & prioritized recommendations
    const recommendations = [];
    if (crossSeasonTerms.length > 0) {
      const sample = crossSeasonTerms.slice(0, 3).map((t) => `「${t.query}」`).join('、');
      recommendations.push({
        tone: 'danger',
        tag: '跨季无关词止血',
        text: `发现 ${crossSeasonTerms.length} 个跨季节无关搜索词（如 ${sample}），累计白花 ${currSym}${round(crossSeasonTerms.reduce((s, t) => s + t.spends, 0), 2)}，建议立即全组否定。`,
      });
    }
    if (bleedingGroups.length > 0) {
      const topB = bleedingGroups[0];
      recommendations.push({
        tone: 'danger',
        tag: '高耗低效广告组',
        text: `${bleedingGroups.length} 个广告组严重超标/零单（首推处理「${topB.adGroupName}」，花费 ${currSym}${topB.spends}、${topB.orders}单、ACoS ${topB.acos >= 999 ? '无单' : topB.acos + '%'}），${topB.actionAdvice}`,
      });
    }
    if (outOfBudgetGroups.length > 0) {
      const topO = outOfBudgetGroups[0];
      recommendations.push({
        tone: 'success',
        tag: '盈利组预算受限',
        text: `${outOfBudgetGroups.length} 个盈利广告组已超出预算（如「${topO.adGroupName}」ACoS ${topO.acos}% < 盈亏线 ${breakEvenAcos}%），建议立即上调日预算 25%~30% 抢旺季单量。`,
      });
    }
    if (harvestTerms.length > 0) {
      const newExact = harvestTerms.filter((t) => !t.alreadyExact);
      recommendations.push({
        tone: 'info',
        tag: '可提精准好词',
        text: `跑出 ${harvestTerms.length} 个高转化盈利词（其中 ${newExact.length} 个尚未建精准投放），建议加到手动精准组放量。`,
      });
    }
    if (warningGroups.length > 0 && recommendations.length < 3) {
      recommendations.push({
        tone: 'warning',
        tag: '控耗微调',
        text: `${warningGroups.length} 个广告组 ACoS 略超盈亏线或转化偏低，建议下调竞价 10%~15% 并排查搜索词。`,
      });
    }
    if (recommendations.length === 0) {
      recommendations.push({
        tone: 'success',
        tag: '整体健康',
        text: `各广告组 ACoS 均在盈亏线 (${breakEvenAcos}%) 附近或以内，保持当前出价与预算节奏即可。`,
      });
    }

    let status = 'healthy';
    let statusLabel = '表现健康';
    if (crossSeasonTerms.length > 0 || bleedingGroups.length > 0 || (totalSpend >= 15 && (acos > breakEvenAcos * 1.3 || totalOrders === 0))) {
      status = 'bleeding';
      statusLabel = '急需止血';
    } else if (outOfBudgetGroups.length > 0) {
      status = 'budget_capped';
      statusLabel = '预算受限·可加量';
    } else if (warningGroups.length > 0 || (totalSpend >= 10 && acos > breakEvenAcos)) {
      status = 'optimize';
      statusLabel = '需否词/降价';
    } else if (harvestTerms.length > 0 || (totalOrders >= 3 && acos <= breakEvenAcos * 0.85)) {
      status = 'scale';
      statusLabel = '高效可扩量';
    }

    byAsin.push({
      asin,
      site,
      currency,
      model: prod?.model || '',
      msku: prod?.msku || '',
      title: prod?.title || groups[0]?.campaignName || asin,
      image: prod?.image || '',
      amazonUrl: prod?.amazonUrl || `https://${site === 'CA' ? 'www.amazon.ca' : 'www.amazon.com'}/dp/${asin}`,
      seasonId: prod?.seasonId || 'evergreen',
      seasonName: prod?.seasonName || '未分类',
      seasonColor: prod?.seasonColor || '#0F766E',
      isNew: Boolean(prod?.isNew),
      price: prod?.metrics.price || 0,
      grossMargin: prod?.metrics.grossMargin || 0,
      breakEvenAcos,
      availableStock: prod?.inventory.available || 0,
      totalSpend,
      totalSales,
      totalOrders,
      totalClicks,
      totalImpressions,
      acos,
      cvr,
      ctr,
      cpc,
      adGroupCount: groups.length,
      outOfBudgetCount: outOfBudgetGroups.length,
      bleedingGroupCount: bleedingGroups.length,
      negateCount: negateTerms.length,
      crossSeasonCount: crossSeasonTerms.length,
      harvestCount: harvestTerms.length,
      wasteSpend,
      status,
      statusLabel,
      headline: recommendations[0]?.text || '',
      recommendations,
      adGroups: groups,
      negateTerms: negateTerms.slice(0, 60),
      harvestTerms: harvestTerms.slice(0, 40),
    });
  }

  byAsin.sort((a, b) => {
    const score = (x) => (x.status === 'bleeding' ? 3 : x.status === 'budget_capped' ? 2 : x.status === 'optimize' ? 1 : 0);
    return b.totalSpend - a.totalSpend || score(b) - score(a);
  });

  // =========================================================================
  // PART 2: Build Product-Type (Season) ASIN Collections (ads.byProductType)
  // Unified Negate (Cross-Season Irrelevant Terms + Waste) & Unified Harvest!
  // =========================================================================
  const gooseProducts = products.filter((p) => p.isGoose);
  const byProductType = [];

  for (const season of seasons) {
    const seasonProds = gooseProducts.filter((p) => p.seasonId === season.id);
    const seasonAsinSet = new Set(seasonProds.map((p) => p.asin));
    const seasonTerms = terms.filter((t) =>
      t.campaignSeasonId === season.id || (t.linkedProduct && seasonAsinSet.has(t.linkedProduct.asin))
    );
    const seasonAsinAds = byAsin.filter((x) => x.seasonId === season.id);

    if (seasonProds.length === 0 && seasonTerms.length === 0) continue;

    // Aggregate observed cross-season irrelevant terms across all ASINs of this product type
    const crossMap = new Map();
    const negMap = new Map();
    const harvMap = new Map();

    for (const t of seasonTerms) {
      const qk = t.query.toLowerCase();
      const modelLabel = t.linkedProduct?.model || t.linkedProduct?.asin || t.campaignName.slice(0, 18);

      // Check cross-season completely irrelevant terms!
      const qSeason = t.querySeasonId ? seasons.find((s) => s.id === t.querySeasonId) : null;
      const strictConflict = isSeasonConflict(season, qSeason);
      if ((strictConflict || t.bucket === 'cross_season') && (t.orders === 0 || t.acos > t.breakEvenAcos * 0.9)) {
        if (!crossMap.has(qk)) {
          crossMap.set(qk, {
            query: t.query,
            isAsinQuery: t.isAsinQuery,
            querySeasonId: t.querySeasonId || '',
            querySeasonName: t.querySeasonName || '非本季词',
            isStrictConflict: strictConflict,
            spends: 0, clicks: 0, orders: 0, sales: 0,
            hitModels: new Set(), hitCampaigns: new Set(),
            matchTypeSuggest: t.isAsinQuery ? '否定商品' : (strictConflict ? '词组否定' : '精准否定'),
            reason: `【${season.name}】跑出完全不相关的【${t.querySeasonName || '跨季'}】词`,
          });
        }
        const c = crossMap.get(qk);
        c.spends += t.spends;
        c.clicks += t.clicks;
        c.orders += t.orders;
        c.sales += t.sales;
        c.hitModels.add(modelLabel);
        if (t.campaignName) c.hitCampaigns.add(t.campaignName);
      }

      // Unified Negate Pool (includes cross-season + 0-order waste + high-ACoS + risk roots)
      if (t.bucket === 'cross_season' || t.bucket === 'negate' || (strictConflict && t.orders === 0)) {
        if (!negMap.has(qk)) {
          const cat = (strictConflict || t.bucket === 'cross_season')
            ? `跨季无关(${t.querySeasonName || '非本季'})`
            : t.matchedNegRoots.length > 0
              ? `高危废词(${t.matchedNegRoots[0].category})`
              : t.isCoreRelevantTerm
                ? (t.orders === 0 ? '核心词0单(先降价)' : '核心词高ACoS(降竞价)')
                : t.orders === 0 ? '0单高耗词' : '高ACoS词';
          negMap.set(qk, {
            query: t.query,
            isAsinQuery: t.isAsinQuery,
            isCoreRelevantTerm: Boolean(t.isCoreRelevantTerm),
            category: cat,
            isCrossSeason: Boolean(strictConflict || t.bucket === 'cross_season'),
            querySeasonName: t.querySeasonName || '',
            spends: 0, clicks: 0, orders: 0, sales: 0,
            hitModels: new Set(), hitCampaigns: new Set(),
            matchTypeSuggest: t.isAsinQuery
              ? '否定商品'
              : (strictConflict || t.matchedNegRoots.length > 0)
                ? '词组否定'
                : t.isCoreRelevantTerm ? '降竞价/勿盲否' : '精准否定',
            reason: t.reasons[0] || cat,
          });
        }
        const n = negMap.get(qk);
        n.spends += t.spends;
        n.clicks += t.clicks;
        n.orders += t.orders;
        n.sales += t.sales;
        n.hitModels.add(modelLabel);
        if (t.campaignName) n.hitCampaigns.add(t.campaignName);
      }

      // Unified Harvest Pool (proven winning keywords validated across ASINs of this product type)
      if (t.bucket === 'harvest' || (t.orders >= 2 && t.cvr >= 10 && t.acos <= t.breakEvenAcos && !strictConflict)) {
        if (!harvMap.has(qk)) {
          harvMap.set(qk, {
            query: t.query,
            isAsinQuery: t.isAsinQuery,
            spends: 0, clicks: 0, orders: 0, sales: 0,
            hitModels: new Set(),
            alreadyExact: t.alreadyExact,
            suggestedBidSum: 0, count: 0,
          });
        }
        const h = harvMap.get(qk);
        h.spends += t.spends;
        h.clicks += t.clicks;
        h.orders += t.orders;
        h.sales += t.sales;
        h.hitModels.add(modelLabel);
        h.alreadyExact = h.alreadyExact || t.alreadyExact;
        h.suggestedBidSum += t.suggestedBid;
        h.count += 1;
      }
    }

    // Build Proactive Off-Season Irrelevant Negative Roots for this Product Type!
    // E.g. for Spring: winter, snow, snowman, christmas, santa, halloween, witch, pumpkin, thanksgiving, turkey, valentine, patriotic...
    const proactiveRoots = [];
    if (!season.isEvergreen) {
      for (const other of seasons) {
        if (!isSeasonConflict(season, other)) continue;
        for (const root of other.crossSeasonRoots || []) {
          // Check how much this root already burned in this product type's search terms!
          const re = new RegExp(`\\b${escapeRegExp(root)}\\b`, 'i');
          const burnedTerms = seasonTerms.filter((t) => !t.isAsinQuery && re.test(t.query));
          const burnedSpend = round(burnedTerms.reduce((s, t) => s + t.spends, 0), 2);
          const burnedOrders = burnedTerms.reduce((s, t) => s + t.orders, 0);
          proactiveRoots.push({
            root,
            fromSeasonId: other.id,
            fromSeasonName: other.name,
            burnedSpend,
            burnedClicks: burnedTerms.reduce((s, t) => s + t.clicks, 0),
            burnedOrders,
            hitTermCount: burnedTerms.length,
          });
        }
      }
      // Sort roots that ALREADY burned money to the very top!
      proactiveRoots.sort((a, b) => b.burnedSpend - a.burnedSpend || b.hitTermCount - a.hitTermCount);
    }

    const crossSeasonNegates = [...crossMap.values()]
      .map((x) => ({
        ...x,
        spends: round(x.spends, 2),
        sales: round(x.sales, 2),
        acos: x.sales > 0 ? round((x.spends / x.sales) * 100, 1) : (x.spends > 0 ? 999 : 0),
        hitModels: [...x.hitModels],
        hitCampaigns: [...x.hitCampaigns],
      }))
      .sort((a, b) => b.spends - a.spends);

    const unifiedNegatePool = [...negMap.values()]
      .map((x) => ({
        ...x,
        spends: round(x.spends, 2),
        sales: round(x.sales, 2),
        acos: x.sales > 0 ? round((x.spends / x.sales) * 100, 1) : (x.spends > 0 ? 999 : 0),
        hitModels: [...x.hitModels],
        hitCampaigns: [...x.hitCampaigns],
      }))
      .sort((a, b) => (b.isCrossSeason ? 1 : 0) - (a.isCrossSeason ? 1 : 0) || b.spends - a.spends);

    const unifiedHarvestPool = [...harvMap.values()]
      .map((x) => ({
        query: x.query,
        isAsinQuery: x.isAsinQuery,
        spends: round(x.spends, 2),
        clicks: x.clicks,
        orders: x.orders,
        sales: round(x.sales, 2),
        cvr: x.clicks > 0 ? round((x.orders / x.clicks) * 100, 1) : 0,
        acos: x.sales > 0 ? round((x.spends / x.sales) * 100, 1) : 0,
        suggestedBid: round(x.suggestedBidSum / Math.max(1, x.count), 2),
        alreadyExact: x.alreadyExact,
        hitModels: [...x.hitModels],
      }))
      .sort((a, b) => b.orders - a.orders || a.acos - b.acos);

    const totalSpend = round(seasonAsinAds.reduce((s, x) => s + x.totalSpend, 0) || seasonTerms.reduce((s, t) => s + t.spends, 0), 2);
    const totalSales = round(seasonAsinAds.reduce((s, x) => s + x.totalSales, 0) || seasonTerms.reduce((s, t) => s + t.sales, 0), 2);
    const totalOrders = seasonAsinAds.reduce((s, x) => s + x.totalOrders, 0) || seasonTerms.reduce((s, t) => s + t.orders, 0);
    const avgBreakEven = seasonProds.length
      ? round(seasonProds.reduce((s, p) => s + p.metrics.breakEvenAcos, 0) / seasonProds.length, 1)
      : rules.defaultBreakEvenAcos;

    byProductType.push({
      seasonId: season.id,
      seasonName: season.name,
      seasonColor: season.color,
      isEvergreen: Boolean(season.isEvergreen),
      asinCount: seasonProds.length,
      activeAdAsinCount: seasonAsinAds.length,
      asins: seasonProds.slice(0, 40).map((p) => ({
        asin: p.asin,
        model: p.model,
        image: p.image,
        isNew: p.isNew,
        spend: p.metrics.spend,
        volume: p.metrics.volume,
        acos: p.metrics.acos,
      })),
      totalSpend,
      totalSales,
      totalOrders,
      acos: totalSales > 0 ? round((totalSpend / totalSales) * 100, 1) : (totalSpend > 0 ? 999 : 0),
      avgBreakEvenAcos: avgBreakEven,
      crossSeasonWasteSpend: round(crossSeasonNegates.reduce((s, x) => s + x.spends, 0), 2),
      totalNegateWasteSpend: round(unifiedNegatePool.reduce((s, x) => s + x.spends, 0), 2),
      crossSeasonNegates,
      proactiveRoots,
      unifiedNegatePool: unifiedNegatePool.slice(0, 80),
      unifiedHarvestPool: unifiedHarvestPool.slice(0, 60),
    });
  }

  byProductType.sort((a, b) => b.totalSpend - a.totalSpend || b.asinCount - a.asinCount);

  // Finalize N-gram roots
  const ngrams = [...ngramMap.values()]
    .filter((g) => g.termCount >= 2 || g.riskInfo || (g.orders === 0 && g.spends >= 5))
    .map((g) => {
      const cvr = g.clicks > 0 ? round((g.orders / g.clicks) * 100, 2) : 0;
      const acos = g.sales > 0 ? round((g.spends / g.sales) * 100, 1) : (g.spends > 0 ? 999 : 0);
      const isWaste = (g.orders === 0 && g.spends >= rules.negateMinSpend) || (g.riskInfo && g.orders === 0 && g.spends >= 2) || (g.orders > 0 && acos > rules.defaultBreakEvenAcos * 1.4 && g.spends >= 20);
      const isGold = g.orders >= 3 && cvr >= rules.harvestMinCvr && acos <= rules.defaultBreakEvenAcos;
      return {
        ...g,
        spends: round(g.spends, 2),
        sales: round(g.sales, 2),
        cvr,
        acos,
        tag: isWaste ? 'waste' : isGold ? 'gold' : 'neutral',
      };
    })
    .sort((a, b) => {
      if (a.tag === 'waste' && b.tag !== 'waste') return -1;
      if (b.tag === 'waste' && a.tag !== 'waste') return 1;
      return b.spends - a.spends;
    })
    .slice(0, 150);

  terms.sort((a, b) => b.priority - a.priority || b.spends - a.spends);

  const summary = {
    totalTerms: terms.length,
    totalSpend: round(terms.reduce((s, t) => s + t.spends, 0), 2),
    totalSales: round(terms.reduce((s, t) => s + t.sales, 0), 2),
    totalOrders: terms.reduce((s, t) => s + t.orders, 0),
    negateCount: terms.filter((t) => t.bucket === 'negate' && t.decision?.status !== 'done').length,
    negateWastedSpend: round(terms.filter((t) => (t.bucket === 'negate' || t.bucket === 'cross_season') && t.decision?.status !== 'done').reduce((s, t) => s + t.spends, 0), 2),
    harvestCount: terms.filter((t) => t.bucket === 'harvest' && t.decision?.status !== 'done').length,
    crossSeasonCount: terms.filter((t) => t.bucket === 'cross_season' && t.decision?.status !== 'done').length,
    wasteRootCount: ngrams.filter((g) => g.tag === 'waste').length,
    asinCount: byAsin.length,
    adGroupCount: byAsin.reduce((s, a) => s + a.adGroupCount, 0),
    outOfBudgetGroupCount: byAsin.reduce((s, a) => s + a.outOfBudgetCount, 0),
    bleedingGroupCount: byAsin.reduce((s, a) => s + a.bleedingGroupCount, 0),
  };

  return { terms, ngrams, byAsin, byProductType, summary };
}

function diagnoseAdGroup({
  spends, clicks, impressions, orders, sales, acos, cvr, ctr, cpc,
  breakEvenAcos, isOutOfBudget, state, wasteCount, crossCount, harvestCount, wasteSpend, currSym,
}) {
  if (state === 'paused') {
    return {
      actionTag: '已暂停',
      actionTone: 'neutral',
      actionAdvice: spends > 0 ? `广告组已暂停（历史花费 ${currSym}${spends}），无需操作。` : '已暂停，无消耗。',
    };
  }
  if (crossCount > 0) {
    return {
      actionTag: '🛑 否跨季无关词',
      actionTone: 'danger',
      actionAdvice: `含 ${crossCount} 个跨季无关词（废耗 ${currSym}${wasteSpend}），立即在本组精准/词组否定${acos > breakEvenAcos ? '并降竞价 15%' : ''}。`,
    };
  }
  if (orders === 0 && (spends >= 10 || clicks >= 14)) {
    return {
      actionTag: '🛑 0单止血·降价/暂停',
      actionTone: 'danger',
      actionAdvice: `花费 ${currSym}${spends}（${clicks}次点击）零出单！建议立即降竞价 30% 或暂停，先否掉 ${wasteCount || '全部'} 无效搜索词。`,
    };
  }
  if (orders > 0 && acos > breakEvenAcos * 1.35 && spends >= 12) {
    return {
      actionTag: '🛑 超盈亏线·止血',
      actionTone: 'danger',
      actionAdvice: `ACoS ${acos}% 远超盈亏线 ${breakEvenAcos}%（CPC ${currSym}${cpc}、CVR ${cvr}%），建议降竞价 20%~25%${wasteCount > 0 ? `并否掉 ${wasteCount} 个高耗词` : ''}。`,
    };
  }
  if (isOutOfBudget && orders >= 2 && acos <= breakEvenAcos * 1.05) {
    return {
      actionTag: '⚡ 预算不足·建议加量',
      actionTone: 'success',
      actionAdvice: `盈利表现优异（${orders}单、ACoS ${acos}% <= 盈亏线 ${breakEvenAcos}%）但已超出日预算！建议立即加预算 30%。`,
    };
  }
  if (orders >= 2 && acos <= breakEvenAcos * 0.85 && cvr >= 8) {
    return {
      actionTag: '🚀 高效放量',
      actionTone: 'success',
      actionAdvice: `盈利能力强（ACoS ${acos}%、CVR ${cvr}%），可提价 10% 抢首页坑位${harvestCount > 0 ? `，并提炼 ${harvestCount} 个好词打精准` : ''}。`,
    };
  }
  if (acos > breakEvenAcos && spends >= 6) {
    return {
      actionTag: '✂️ 否词/微降竞价',
      actionTone: 'warning',
      actionAdvice: `ACoS ${acos}% 略高于盈亏线 ${breakEvenAcos}%，建议小幅降价 10%~15%${wasteCount > 0 ? `并清理 ${wasteCount} 个废词` : ''}。`,
    };
  }
  if (impressions >= 2000 && ctr < 0.35 && clicks < 10) {
    return {
      actionTag: '⚠️ 低点击·查主图/相关性',
      actionTone: 'warning',
      actionAdvice: `曝光 ${impressions} 但 CTR 仅 ${ctr}%，检查投放词相关性或优化主图吸睛度。`,
    };
  }
  if (spends < 6 && orders === 0) {
    return {
      actionTag: '👀 测款起量中',
      actionTone: 'info',
      actionAdvice: `样本量尚小（花费 ${currSym}${spends}、${clicks}点击），继续观察至 10+ 点击再判定。`,
    };
  }
  return {
    actionTag: '✅ 表现稳健',
    actionTone: 'neutral',
    actionAdvice: `ACoS ${acos}%、CVR ${cvr}% 在健康区间，保持当前出价持续监控。`,
  };
}

function detectSeasonFromText(text, seasons) {
  const lower = String(text || '').toLowerCase();
  const zhMap = [
    ['圣诞', 'christmas'], ['万圣', 'halloween'], ['情人', 'valentine'],
    ['复活', 'easter'], ['圣帕', 'st_patrick'], ['st.p', 'st_patrick'], ['绿帽', 'st_patrick'],
    ['感恩', 'thanksgiving'], ['爱国', 'patriotic'], ['独立日', 'patriotic'],
    ['开学', 'back_to_school'], ['春季', 'spring'], ['夏季', 'summer'],
    ['秋季', 'fall'], ['冬季', 'winter'], ['新年', 'new_year'],
    ['四季', 'evergreen'], ['浴袍', 'evergreen'], ['卫衣', 'evergreen'], ['雨衣', 'evergreen'],
  ];
  for (const [zh, id] of zhMap) {
    if (lower.includes(zh)) {
      return seasons.find((s) => s.id === id) || null;
    }
  }
  return detectSeasonFromQuery(lower, seasons);
}

function detectSeasonFromQuery(queryLower, seasons) {
  for (const s of seasons) {
    if (s.isEvergreen) continue;
    if ((s.titleKeywords || []).some((kw) => {
      const k = kw.toLowerCase();
      if (k.length <= 4) {
        return new RegExp(`\\b${escapeRegExp(k)}\\b`, 'i').test(queryLower);
      }
      return queryLower.includes(k);
    })) {
      return s;
    }
  }
  return null;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
