    let DATA = null;
    const IMG_MAP = {};

    function sGet(k, def) { try { const v = window.localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
    function sSet(k, v) { try { window.localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

    const STAGES = [['not_started', '未开始'], ['shooting', '出图中'], ['images_done', '主图OK'], ['aplus_done', 'A+/视频OK'], ['seo_done', '埋词OK'], ['ready', '✅ 可开售']];
    const TASK_CATS = ['广告调优', '提价控速', '主图Listing', '货件跟进', '新品上架', '常规复盘'];
    const PO_STAGES = [
      ['ordered', '📝 已下单', 'tag-n'],
      ['scheduling', '📅 排单中', 'tag-in'],
      ['producing', '🏭 生产中', 'tag-wn'],
      ['packing', '📦 质检/包装', 'tag-wn'],
      ['ready_ship', '🚚 待发货', 'tag-ac'],
      ['shipped_cn', '🛣️ 已发国内仓', 'tag-ac'],
      ['arrived', '✅ 已到货', 'tag-ok'],
      ['closed', '🏁 已结单', 'tag-n'],
    ];

    const S = {
      site: 'US', shop: 'all', owner: 'all', tab: 'today',
      ops: sGet('goose_v4_ops', { tasks: [], lp: {}, shipTd: {}, done: {}, poTrack: {}, adSnaps: [] }),
      // Live linkage with standalone 采购物流跟进看板 (goose-procurement-board)
      pb: { status: null, trackByKey: {}, cfgOpen: false, syncing: false },
      // Daily (Fronted + Visual Multi-SKU Picker!)
      dSub: 'todo', dCat: '广告调优', dPickKeys: [], dPickSea: 'all', dPickQ: '', dPickOpen: false,
      revKey: '', revSea: 'all', revQ: '', revOnlyLogged: false,
      // Ads v5.7 (Action Desk · Exact Negation · Structure Audit · Word Cloud Workbench · 7/14/30d · Owner Filter)
      adView: 'desk', // desk | exact_neg | structure | cloud | product | asin | roots | expand | campaigns | track
      adDeskTab: 'bleed', // bleed | stock | scale
      adShop: 'all', // all | Giga | InGozen
      adSkuSea: 'all', adSkuGridAll: false,
      adSku: '', adSkuQ: '', // upfront SKU selector across all 10 Ads views
      adShowPaused: false, adShowNegged: false,
      adBulkPick: {},
      adStructSea: 'all', adStructOnlyGap: true, adStructPick: {},
      wcMode: 'queries', wcMetric: 'ord', wcSea: 'all', wcOnlyProfit: false, wcOnlyNew: false, wcQ: '', wcSel: '', wcPick: {},
      enTab: 'data', enMetric: 'clicks', enMinVal: 20, enMaxCvr: 4, enSea: 'spring', enCat: 'all', enScope: 'season_only', enQ: '', enShowNegged: false, enPick: {}, enCustomWords: sGet('goose_en_custom_v1', {}),
      asinTab: 'defend', // defend | attack
      adSea: 'all', adOnlyAbn: true, adSort: 'abn', adQ: '', selAsin: '', aTTab: 'neg',
      skuAdTab: 'campaigns', // campaigns | neg_roots | expand | terms
      skuRootPicked: {}, skuExpBorrow: true, skuExpOnlyNew: false,
      adWin: 'd7', adFil: 'inefficient',
      selRootSea: '', rootPicked: {},
      expKind: 'head', expOnlyNew: true, expSea: 'all',
      // Pacing (Season tabs + Model # Asc + 50-day matrix + YT/NZ Freight Logistics Tracker!)
      pSea: 'all', pMode: 'matrix', // matrix | shipments | freight
      pFil: 'all', pShowClear: false, pShowZero: false, pSort: 'num', velMode: 'weighted', pQ: '', pExp: {},
      frCarrier: 'all', frShop: 'all', frSku: '', frSkuQ: '', frChOpen: false, frFil: 'all', frChan: 'all', frQ: '', frPasteOpen: false, frPasteText: '', frPasteCarrier: 'AUTO', frSyncing: false, frYtSyncing: false, frYtCfgOpen: false, frPodOpen: {}, frExpandAll: false, frEditId: '', frGuideOpen: false,
      // Listing (Giga + InGozen, No-image = Future New, Zero Halloween/Fall!)
      lShop: 'all', lScope: 'need_img', // need_img | no_img_all | future_all
      lSea: 'all', lShowReady: false, lQ: '',
      // Profit & Profit Anomaly (7/14/30d · 100-pt Calibrated Rapid Grading)
      prScope: 'future', prWin: 'd14', prGrd: 'all', prSort: 'score', prQ: '', prShowZero: false,
      anWin: 'd7', anScope: 'focus', anType: 'all', anQ: '', anTab: 'all', tProfWin: 'd7',
      fbmAn: { win: 'd14', store: 'all', owner: 'all', mode: 'all', status: 'all', sort: 'margin_asc', q: '', adMode: 'real', shipMode: 'hist', shipAdjRmb: 0, usPerKg: 90, usRegRmb: 18, caPerKg: 105, caRegRmb: 20, packRmb: 2, usdRate: 6.7, cadRate: 4.8, targetMarginPct: 15, deductMfnLog: false, expKey: '' },
      // FBM Last-Mile Logistics Anomaly Tracker & Gentle Email Templates
      fbm: { data: null, loading: false, syncing: false, scope: 'needs_action', site: 'ALL', shop: 'all', scenario: 'all', handle: 'all', q: '', exp: {}, mailKey: '', mailTpl: '', tplGuideOpen: false },
      // Single-SKU Decision Cockpit (Unified lookup: Profit + Stock/PO + Ads + Review Log)
      skuDesk: { selKey: '', tab: 'overview', sea: 'all', fil: 'all', sort: 'vel', shop: 'all', q: '', logCat: '广告调优' },
      // New Product Pricing Calculator (Numeric Model Order, Multi-Suffix Takes Highest/_ZUHE Cost, FBA + FBM!)
      prc: { code: '', sku: '', siteSynced: '', scope: 'all', sort: 'num_asc', q: '', fulfill: 'fba', mode: 'sea', fxRmb: 6.7, seaPerKg: 18, airPerKg: 55, fbmPerKg: 90, fbmRegRmb: 18, fbmPackRmb: 1.5, fbmShipRmb: 30, price: 19.99, cgRmb: 0, weightG: 140, logVal: 0, fbaVal: 4.5, commPct: 15, tacosPct: 12, retPct: 3, couponPct: 0 },
      // Full-Chain Inventory & Procurement Ledger + Pure Logistics Tracking Sub-view
      inv: { view: 'ledger', sea: 'all', scope: 'active', sort: 'num', q: '', showEnded: false, poCode: '', poFilter: 'all', logStage: 'all', logSort: 'date_asc', logSea: 'all', logSup: 'all', logQ: '', logHideTail: true, logShowOver90: false },
      // Promo-to-Peak Demand Forecast, Stock Audit, Dual-Site Allocation, Profit Projection & 7d/14d New-Product Reaction Restock (v5.8)
      fc: {
        mode: 'full', // full | early
        scen: 'base', sea: 'all', act: 'all', sort: 'gp_uncap', scope: 'future', q: '', uncensored: true,
        earlyWin: 'auto', // auto | d7 | d14
        earlyScope: 'new14', // new14 | active30 | future_all
        earlySea: 'all', earlyTier: 'all', earlyShip: 'all', earlySort: 'add_desc', earlyQ: '',
        earlyBenchOpen: false, earlySimOpen: false,
        sim: { seasonId: 'spring', winDays: 7, vol: 12, sess: 85, ctr: 1.6, preM: 38, nat: 20, tacos: 24, curSupply: 150, price: 19.99 }
      },
      // Annual Goal Progress (车翠婷 2026 / 2027)
      goals: {
        year: 2026,
        metric: 'sales', // sales | profit | cum_sales | cum_profit
        data: null,
        loading: false,
        syncing: false,
        scanning: false,
        cfgOpen: false,
        targetEditOpen: false,
        modelRefOpen: true,
        linkSeasonFc: true, // real-time seasonal supply x sales cycle forecast (max 4 months)
        fcScen: 'base', // cons | base | opt
        fcIncludeIg: true, // include unassigned IG new pre-listing purchases
        fcShowBeyond: false, // show seasons beyond 4-month horizon
        fcDraftByYear: {}, // { '2027': { seasonId: { addQty, sellThroughPct, avgPriceRmb, marginPct } } }
        expYm: '', // expanded FBM breakdown month
        editYm: '', // month being manually edited
        uploadYm: '', // optional forced month when clicking per-month upload
        importPreview: null, // { title, records, fileReports, warnings }
      },
      // Drawer
      dKey: null, sCost: 0, sSea: 0, sAir: 0
    };

    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
    function extractModelKey(str) {
      const m = String(str || '').toUpperCase().match(/(?:^|[^A-Z0-9])((?:HM|IG)\d{4,6})(?:$|[^0-9])/);
      return m ? m[1] : '';
    }
    function jsq(s) { return esc(String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")); }
    const moneyFormat = new Intl.NumberFormat('en-US', {minimumFractionDigits:2,maximumFractionDigits:2});
    function fM(v, sym) { const n = Number(v || 0); return (n < 0 ? '-' : '') + (sym || '$') + moneyFormat.format(Math.abs(n)); }
    function fM0(v, sym) { const n = Number(v || 0); return (n < 0 ? '-' : '') + (sym || '$') + Math.round(Math.abs(n)).toLocaleString('en-US'); }
    function fP(v) { return (v == null || Number(v) >= 999) ? '0单' : Number(v).toFixed(1) + '%'; }
    function todayStr() { return (DATA && DATA.baseDate) ? DATA.baseDate : new Date().toISOString().slice(0, 10); }
    function addDaysMD(offset) {
      const base = new Date(todayStr() + 'T00:00:00Z');
      const d = new Date(base.getTime() + offset * 86400000);
      return String(d.getUTCMonth() + 1).padStart(2, '0') + '/' + String(d.getUTCDate()).padStart(2, '0');
    }
    function addDaysYMD(offset) {
      const base = new Date(todayStr() + 'T00:00:00Z');
      const d = new Date(base.getTime() + offset * 86400000);
      return d.toISOString().slice(0, 10);
    }
    function diffDaysYMD(targetYmd) {
      if (!targetYmd || targetYmd.length < 10) return null;
      const a = new Date(todayStr() + 'T00:00:00Z').getTime();
      const b = new Date(targetYmd.slice(0, 10) + 'T00:00:00Z').getTime();
      if (isNaN(a) || isNaN(b)) return null;
      return Math.round((b - a) / 86400000);
    }
    function imgSrc(a) { return IMG_MAP[a] || ''; }
    function skuImgSrc(asin, picUrl) { return (asin && IMG_MAP[asin]) || picUrl || ''; }
    function imgT(a, sz, noAmzImg) {
      const u = imgSrc(a); sz = sz || 42;
      if (noAmzImg) return '<div class="thp" style="width:' + sz + 'px;height:' + sz + 'px">无主图</div>';
      return u ? '<img src="' + u + '" class="th" style="width:' + sz + 'px;height:' + sz + 'px" loading="lazy" decoding="async" alt=""/>'
        : '<div class="thp" style="width:' + sz + 'px;height:' + sz + 'px">无图</div>';
    }
    function skuImgT(asin, picUrl, sz, fallbackTxt, cap) {
      const u = skuImgSrc(asin, picUrl); sz = sz || 40;
      if (!u) return '<div class="thp" style="width:' + sz + 'px;height:' + sz + 'px">' + esc(fallbackTxt || '无图') + '</div>';
      const clickAttr = cap ? (' onclick="event.stopPropagation();openLbUrl(\'' + jsq(u) + '\',\'' + jsq(cap) + '\')" style="width:' + sz + 'px;height:' + sz + 'px;cursor:zoom-in"') : (' style="width:' + sz + 'px;height:' + sz + 'px"');
      return '<img src="' + esc(u) + '" class="th"' + clickAttr + ' loading="lazy" decoding="async" alt=""/>';
    }
    const opsSaver = createOpsSaver(S, toast);
    function saveOps(message, delay) { opsSaver.save(message, delay); }

    function isDone(k) { return Boolean(S.ops.done && S.ops.done[k]); }
    function toggleDone(k, lbl) {
      if (!S.ops.done) S.ops.done = {};
      if (S.ops.done[k]) { delete S.ops.done[k]; saveOps('已恢复'); }
      else { S.ops.done[k] = todayStr(); saveOps('✓ 已处理：' + (lbl || '')); }
      render();
    }
    function toast(m) { const e = document.getElementById('toast'); e.textContent = m; e.classList.add('show'); clearTimeout(window._t); window._t = setTimeout(function () { e.classList.remove('show'); }, 2200); }
    function copyTxt(t, l) {
      if (!t) { toast('列表为空'); return; }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { toast('已复制：' + l); }).catch(function () { fbCopy(t, l); });
      else fbCopy(t, l);
    }
    function fbCopy(t, l) { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); toast('已复制：' + l); } catch (e) { toast('复制失败'); } document.body.removeChild(a); }
    function dlCsv(fn, hd, rows) {
      function ec(v) { const s = String(v == null ? '' : v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
      const c = '\uFEFF' + [hd.map(ec).join(',')].concat(rows.map(function (r) { return r.map(ec).join(','); })).join('\r\n');
      const b = new Blob([c], { type: 'text/csv;charset=utf-8;' }); const u = URL.createObjectURL(b);
      const a = document.createElement('a'); a.href = u; a.download = fn; document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(u);
      toast('已导出 ' + fn);
    }
    function openLbUrl(u, cap) {
      if (!u) return;
      document.getElementById('lbImg').src = u;
      document.getElementById('lbCap').textContent = cap || '';
      document.getElementById('lb').classList.add('open');
    }
    function openLb(a) {
      const u = imgSrc(a); if (!u) return;
      const p = findP('US:' + a) || findP('CA:' + a);
      openLbUrl(u, p ? (p.msku + ' · ' + p.seasonName) : a);
    }

    // Core Business Rules (Per User Spec!)
    // Rule 1: 聚焦「未来窗口期(2~7月节日/季节) + 四季常青产品」；两个月内结束且库存<30的清货款不推送
    function isEndingLowStock(p) {
      // 仅过滤「非未来窗口期、距旺季结束≤60天 且 (可售+在途)<30件」的真清货尾款（如圣诞尾货）
      // 未来窗口期(如情人节刚起量/大批在途) 或 有在途补货(avail+inb>=30) 绝不误杀！
      if (p.isEvergreen) return false;
      if (p.fw && p.fw.f27) return false;
      return p.daysToPeakEnd <= 60 && ((p.avail || 0) + (p.inb || 0)) < 30;
    }
    function isFocusCatalog(p) {
      return Boolean(p.fw.f27 || p.isEvergreen);
    }
    // 实时扣减领星历史实收 FBM 运费后的订单毛利 / 毛利率（纯FBA款保持领星原值不变）
    function getAdjOrderProfit(p, wk) {
      const w = p && p.w && p.w[wk];
      if (!w) return { op: 0, om: 0, rawOp: 0, rawOm: 0, fbmShipDeduct: 0, unitFbmRmb: 0, shipSrcLabel: '', hasFbm: false, mfnV: 0, pureFbm: false };
      const rawOp = Number(w.op || 0);
      const rawOm = Number(w.om || 0);
      const fbm = w.fbm;
      if (!fbm || !(fbm.mfnV > 0)) {
        return { op: rawOp, om: rawOm, rawOp: rawOp, rawOm: rawOm, fbmShipDeduct: 0, unitFbmRmb: 0, shipSrcLabel: '', hasFbm: false, mfnV: 0, pureFbm: false };
      }
      const fcfg = (typeof S !== 'undefined' && S && S.fbmAn) ? S.fbmAn : {};
      const isCa = p.site === 'CA';
      const perKg = Number(isCa ? fcfg.caPerKg : fcfg.usPerKg) || (isCa ? 105 : 90);
      const regRmb = Number(isCa ? fcfg.caRegRmb : fcfg.usRegRmb) || (isCa ? 20 : 18);
      const packRmb = Number(fcfg.packRmb != null ? fcfg.packRmb : 2);
      const shipAdjRmb = Number(fcfg.shipAdjRmb || 0);
      const fx = Number(isCa ? fcfg.cadRate : fcfg.usdRate) || (isCa ? 4.8 : 6.7);
      const weightG = Number(p.weightG || 140);
      const formulaRmb = Math.round(((weightG / 1000) * perKg + regRmb + packRmb) * 100) / 100;
      const histSum = (typeof DATA !== 'undefined' && DATA && DATA.fbmHistSummary) ? DATA.fbmHistSummary : null;
      const siteHistFloor = Number(isCa ? (histSum && histSum.CA ? histSum.CA.unitRmb : 32.17) : (histSum && histSum.US ? histSum.US.unitRmb : 37.16)) || (isCa ? 32.17 : 37.16);
      const useHist = fcfg.shipMode !== 'formula';
      let baseShipRmb = formulaRmb;
      let shipSrcLabel = '毛重公式';
      if (useHist) {
        if (Number(p.fbmHistUnitRmb || 0) > 0) {
          baseShipRmb = Number(p.fbmHistUnitRmb);
          shipSrcLabel = (p.fbmHistSrc === 'model' ? '领星同款' : '领星实收') + '(' + (p.fbmHistQty || 0) + '单)';
        } else if (formulaRmb >= siteHistFloor) {
          baseShipRmb = formulaRmb;
          shipSrcLabel = '重货公式';
        } else {
          baseShipRmb = siteHistFloor;
          shipSrcLabel = '领星站均兜底';
        }
      }
      const unitFbmRmb = Math.max(0, Math.round((baseShipRmb + shipAdjRmb) * 100) / 100);
      const unitFbmCur = Math.round((unitFbmRmb / fx) * 100) / 100;
      const grossShipCur = Math.round((unitFbmCur * fbm.mfnV) * 100) / 100;
      const shipDeductCur = fcfg.deductMfnLog ? Math.max(0, Math.round((grossShipCur - (fbm.mfnLog || 0)) * 100) / 100) : grossShipCur;
      const adjOp = Math.round((rawOp - shipDeductCur) * 100) / 100;
      const revDenom = Number(fbm.totNet || 0) > 0 ? Number(fbm.totNet) : (Number(w.amt || 0) + Number(fbm.mfnShipRev || 0));
      const adjOm = revDenom > 0 ? Math.round((adjOp / revDenom) * 1000) / 10 : rawOm;
      return {
        op: adjOp, om: adjOm, rawOp: rawOp, rawOm: rawOm,
        fbmShipDeduct: shipDeductCur, unitFbmRmb: unitFbmRmb, shipSrcLabel: shipSrcLabel,
        hasFbm: true, mfnV: fbm.mfnV, pureFbm: Boolean(fbm.pure)
      };
    }

    // 7/14/30天订单利润异常检测（Giga + InGozen 双店铺 · 自动扣减领星真实FBM运费）
    function detectProfitAnomaly(p, wk) {
      const w = p.w[wk];
      if (!w) return null;
      const adj = getAdjOrderProfit(p, wk);
      if (w.vol <= 0 && adj.op >= 0) return null;
      const adj7 = wk === 'd7' ? adj : getAdjOrderProfit(p, 'd7');
      const adj14 = wk === 'd14' ? adj : getAdjOrderProfit(p, 'd14');
      const adj30 = wk === 'd30' ? adj : getAdjOrderProfit(p, 'd30');
      const reasons = [];
      let sev = 0, type = '', tag = '', advice = '';
      const fbmNote = adj.hasFbm ? ('（含' + adj.mfnV + '单FBM · 已扣运费 ' + fM(adj.fbmShipDeduct, p.sym) + '）') : '';
      if (adj.op < 0 || adj.om < 0) {
        sev = 3; type = 'loss'; tag = '🔴 订单亏损';
        reasons.push('近' + wk.slice(1) + '天实算毛利 ' + fM(adj.op, p.sym) + ' (' + adj.om + '%)' + fbmNote);
        advice = adj.hasFbm && adj.rawOp >= 0
          ? '扣领星真实FBM运费后由盈转亏（原' + fM(adj.rawOp, p.sym) + '），建议提价、压降-FBM广告或加速转FBA！'
          : w.tacos >= 25 ? '广告占比过高 (TACoS ' + w.tacos + '%)，立刻降竞价/否废词止血！' : '实售毛利转负，核查退货率、售价或折扣叠加！';
      } else if (wk === 'd7' && p.w.d7.vol >= 2 && p.w.d30.vol >= 5 && (adj30.om - adj7.om) >= 10) {
        sev = 2; type = 'drop'; tag = '📉 毛利骤降';
        const dp = Math.round((adj30.om - adj7.om) * 10) / 10;
        reasons.push('7d实算毛利 ' + adj7.om + '% 较30d (' + adj30.om + '%) 骤降 ' + dp + '%' + fbmNote);
        advice = '近期毛利断崖下跌，优先排查近7天广告花费飙升、FBM占比上升或退货异常。';
      } else if (w.vol >= 2 && adj.om < 15) {
        sev = 2; type = 'low_margin'; tag = '🟠 低毛利(<15%)';
        reasons.push('近' + wk.slice(1) + '天实算毛利率仅 ' + adj.om + '% (' + w.vol + '件)' + fbmNote);
        advice = adj.hasFbm && adj.rawOm >= 15
          ? '扣领星真实FBM运费后毛利率由 ' + adj.rawOm + '% 降至 ' + adj.om + '%，点「✈️ FBM利润细化」核对广告红线或提价。'
          : w.tacos >= 20 ? '广告吃掉利润 (TACoS ' + w.tacos + '%)，收紧高ACoS词或微提售价。' : '毛利偏薄，建议优化主图提转化或小幅提价。';
      } else if (w.vol >= 2 && w.tacos >= 28 && adj.om < 22) {
        sev = 1; type = 'high_tacos'; tag = '🟡 广告侵蚀';
        reasons.push('TACoS 高达 ' + w.tacos + '%，压低实算毛利至 ' + adj.om + '%' + fbmNote);
        advice = '广告费用占比偏高，点「查广告」收紧出血广告组。';
      }
      if (!sev) return null;
      return {
        p: p, wk: wk, w: w, adj: adj, adj7: adj7, adj14: adj14, adj30: adj30,
        sev: sev, type: type, tag: tag, reasons: reasons, advice: advice,
        drop7v30: Math.round((adj7.om - adj30.om) * 10) / 10
      };
    }

    // Rule 4: 抢做主图的新品 = 没亚马逊主图(双店铺) OR (未来2~6/7个月窗口期 且 初次发货) — 绝不混入万圣/秋/圣诞老品！
    function isNeedImageSprint(p) {
      if (!p.hasMainImg) return true;
      return Boolean(p.fw.f27 && p.firstShip);
    }
    function isFutureWindowNew(p) {
      return Boolean(!p.hasMainImg || p.fw.f27);
    }

    function getLP(p) { const k = p.store + '_' + p.site + '_' + p.asin; return S.ops.lp[k] || p.lp; }
    function lpDone(lp) { return (lp.mainImgOk ? 1 : 0) + (lp.galleryOk ? 1 : 0) + (lp.aplusOk ? 1 : 0) + (lp.videoOk ? 1 : 0) + (lp.seoOk ? 1 : 0); }

    // All SKUs share the same 50 calendar labels, but never share stock values.
    let pacingDate, pacingLabels;
    function calcPacing(p) {
      const baseDate = todayStr();
      if (pacingDate !== baseDate) {
        pacingLabels = Array.from({length:50}, (_, i) => addDaysMD(i+1));
        pacingDate = baseDate;
      }
      const vel = S.velMode === 'd7' ? p.w.d7.vel : S.velMode === 'd14' ? p.w.d14.vel : S.velMode === 'd30' ? p.w.d30.vel : p.vel;
      const ships = (p.pc.ships || []).map(function (sh) {
        const td = S.ops.shipTd[sh.id] || sh.td || 30;
        const dEta = Math.max(1, sh.dEta + (td - (sh.td || 30)));
        return Object.assign({}, sh, { td: td, dEta: dEta, etaMD: addDaysMD(dEta) });
      }).sort(function (a, b) { return a.dEta - b.dEta; });
      const inBy = {}; let totIn = 0;
      ships.forEach(function (sh) { totIn += sh.qty; const d = Math.max(1, Math.min(50, sh.dEta)); inBy[d] = (inBy[d] || 0) + sh.qty; });
      const tl = []; let st = p.avail, fOut = null;
      for (let day = 1; day <= 50; day++) {
        const inc = inBy[day] || 0;
        st = st + inc - vel;
        if (vel > 0 && st <= 0 && fOut === null) fOut = day;
        tl.push({ day: day, md: pacingLabels[day-1], stock: Math.max(0, Math.round(st)), inc: inc });
      }
      const nSh = ships[0] || null, etaD = nSh ? nSh.dEta : null, etaQ = nSh ? nSh.qty : 0, etaMD = nSh ? nSh.etaMD : '';
      const gap = Boolean(p.avail > 0 && vel > 0 && fOut !== null && etaD !== null && fOut < etaD);
      const safeV = gap && etaD > 0 ? Math.round((p.avail / etaD) * 100) / 100 : null;
      const slow = gap && vel > 0 ? Math.max(0, Math.min(95, Math.round((1 - safeV / vel) * 100))) : 0;
      let pst = 'healthy', plbl = '50天安全';
      if (p.avail <= 0 && totIn > 0) { pst = 'shipped_zero_stock'; plbl = '在途未入仓'; }
      else if (p.avail <= 0 && vel > 0) { pst = 'stockout_now'; plbl = '已断货'; }
      else if (gap) { pst = 'gap_pacing'; plbl = addDaysMD(fOut) + ' 断档'; }
      else if (fOut !== null) { pst = 'no_inbound_risk'; plbl = addDaysMD(fOut) + ' 售罄'; }
      return { vel: vel, ships: ships, tl: tl, fOut: fOut, fOutMD: fOut ? addDaysMD(fOut) : '', etaD: etaD, etaQ: etaQ, etaMD: etaMD, gap: gap, safeV: safeV, slow: slow, pst: pst, plbl: plbl };
    }

    function getData() {
      if (!DATA) return null;
      const fx = DATA.fx || 0.73;
      const okO = function (o) { return S.owner === 'all' || o === S.owner; };
      let base;
      if (S.site === 'US') base = DATA.us;
      else if (S.site === 'CA') base = DATA.ca;
      else {
        const us = DATA.us, ca = DATA.ca;
        const rMap = {};
        [us.ads.roots, ca.ads.roots].forEach(function (src, idx) {
          const m = idx === 1 ? fx : 1;
          src.forEach(function (rt) {
            if (!rMap[rt.seasonId]) rMap[rt.seasonId] = { seasonId: rt.seasonId, seasonName: rt.seasonName, seasonColor: rt.seasonColor, isEvergreen: rt.isEvergreen, totalRootWaste: 0, rm: {}, pm: {} };
            const e = rMap[rt.seasonId]; e.totalRootWaste += rt.totalRootWaste * m;
            rt.irrelevantRoots.forEach(function (r) { if (!e.rm[r.root]) e.rm[r.root] = Object.assign({}, r, { spends: 0, clicks: 0, orders: 0, termCount: 0 }); const x = e.rm[r.root]; x.spends += r.spends * m; x.clicks += r.clicks; x.orders += r.orders; x.termCount += r.termCount; });
            rt.presetConflictRoots.forEach(function (p) { if (!e.pm[p.root]) e.pm[p.root] = Object.assign({}, p, { burnedSpend: 0 }); e.pm[p.root].burnedSpend += p.burnedSpend * m; });
          });
        });
        const cMap = {};
        [us.costByLetter || [], ca.costByLetter || []].forEach(function (arr, idx) {
          const m = idx === 1 ? fx : 1;
          arr.forEach(function (g) {
            if (!cMap[g.code]) cMap[g.code] = { code: g.code, count: 0, maxPur: 0, maxPurMsku: '', maxLog: 0, maxLogMsku: '', maxFba: 0, maxFbaMsku: '', maxTotalCost: 0, maxTotalMsku: '', minPrice: 9999, maxPrice: 0, priceSum: 0, priceCnt: 0, items: [] };
            const e = cMap[g.code];
            e.count += g.count;
            const pur = Math.round(g.maxPur * m * 100) / 100;
            const log = Math.round(g.maxLog * m * 100) / 100;
            const fba = Math.round(g.maxFba * m * 100) / 100;
            const tot = Math.round(g.maxTotalCost * m * 100) / 100;
            if (pur > e.maxPur) { e.maxPur = pur; e.maxPurMsku = g.maxPurMsku + (idx === 1 ? ' (CA折USD)' : ''); }
            if (log > e.maxLog) { e.maxLog = log; e.maxLogMsku = g.maxLogMsku + (idx === 1 ? ' (CA折USD)' : ''); }
            if (fba > e.maxFba) { e.maxFba = fba; e.maxFbaMsku = g.maxFbaMsku + (idx === 1 ? ' (CA折USD)' : ''); }
            if (tot > e.maxTotalCost) { e.maxTotalCost = tot; e.maxTotalMsku = g.maxTotalMsku; }
            if (g.minPrice > 0) e.minPrice = Math.min(e.minPrice, Math.round(g.minPrice * m * 100) / 100);
            if (g.maxPrice > 0) e.maxPrice = Math.max(e.maxPrice, Math.round(g.maxPrice * m * 100) / 100);
            if (g.avgPrice > 0) { e.priceSum += g.avgPrice * m * g.count; e.priceCnt += g.count; }
            (g.items || []).forEach(function (it) {
              e.items.push({ msku: it.msku + (idx === 1 ? ' [CA]' : ''), asin: it.asin, seasonName: it.seasonName, pur: Math.round(it.pur * m * 100) / 100, log: Math.round(it.log * m * 100) / 100, fba: Math.round(it.fba * m * 100) / 100, price: Math.round(it.price * m * 100) / 100, om30: it.om30 });
            });
          });
        });
        const mergedCostByLetter = Object.keys(cMap).map(function (k) {
          const e = cMap[k];
          return { code: e.code, count: e.count, maxPur: e.maxPur, maxPurMsku: e.maxPurMsku, maxLog: e.maxLog, maxLogMsku: e.maxLogMsku, maxFba: e.maxFba, maxFbaMsku: e.maxFbaMsku, maxTotalCost: e.maxTotalCost, maxTotalMsku: e.maxTotalMsku, minPrice: e.minPrice < 9999 ? e.minPrice : 0, maxPrice: e.maxPrice, avgPrice: e.priceCnt > 0 ? Math.round(e.priceSum / e.priceCnt * 100) / 100 : 0, items: e.items.sort(function (a, b) { return (b.pur + b.log) - (a.pur + a.log); }).slice(0, 25) };
        }).sort(function (a, b) { return b.count - a.count || b.maxPur - a.maxPur; });
        const mergeWc = function (aList, bList) {
          const map = {};
          [aList || [], bList || []].forEach(function (arr, idx) {
            const m = idx === 1 ? fx : 1;
            arr.forEach(function (it) {
              const k = String(it.q || '').toLowerCase();
              if (!map[k]) map[k] = { q: it.q, ord: 0, dirOrd: 0, indOrd: 0, sales: 0, spn: 0, cl: 0, sids: [], sName: it.sName || '', models: [], alreadyExact: false, termCnt: 0, sampleQ: [] };
              const e = map[k];
              e.ord += (it.ord || 0); e.dirOrd += (it.dirOrd || 0); e.indOrd += (it.indOrd || 0);
              e.sales += (it.sales || 0) * m; e.spn += (it.spn || 0) * m; e.cl += (it.cl || 0);
              e.termCnt += (it.termCnt || 1);
              if (it.alreadyExact) e.alreadyExact = true;
              (it.sids || []).forEach(function (s) { if (e.sids.indexOf(s) === -1) e.sids.push(s); });
              (it.models || []).forEach(function (md) { if (e.models.length < 6 && e.models.indexOf(md) === -1) e.models.push(md); });
              (it.sampleQ || []).forEach(function (sq) { if (e.sampleQ.length < 4 && e.sampleQ.indexOf(sq) === -1) e.sampleQ.push(sq); });
            });
          });
          return Object.keys(map).map(function (k) {
            const e = map[k];
            const acos = e.sales > 0 ? Math.round((e.spn / e.sales) * 1000) / 10 : 0;
            const cvr = e.cl > 0 ? Math.round((e.ord / e.cl) * 1000) / 10 : 0;
            const cpc = e.cl > 0 ? Math.round((e.spn / e.cl) * 100) / 100 : 0;
            const haloPct = e.ord > 0 ? Math.round((e.indOrd / e.ord) * 100) : 0;
            const up = e.ord > 0 && e.sales > 0 ? (e.sales / e.ord) : 18;
            const sugBid = e.cl > 0 ? Math.round(Math.max(0.2, Math.min(Math.max(2.2, cpc * 1.4), 0.28 * up * (e.ord / e.cl))) * 100) / 100 : cpc;
            return { q: e.q, ord: e.ord, dirOrd: e.dirOrd, indOrd: e.indOrd, haloPct: haloPct, sales: Math.round(e.sales * 100) / 100, spn: Math.round(e.spn * 100) / 100, cl: e.cl, acos: acos, cvr: cvr, cpc: cpc, sugBid: sugBid, sids: e.sids, sName: e.sName, models: e.models, alreadyExact: e.alreadyExact, termCnt: e.termCnt, sampleQ: e.sampleQ };
          }).sort(function (a, b) { return b.ord - a.ord || b.sales - a.sales; }).slice(0, 90);
        };
        const mergeStructAudit = function (uSa, cSa) {
          const u = uSa || {}; const c = cSa || {};
          const mMap = {};
          let totSp = 0;
          (u.mix || []).forEach(function (m) { mMap[m.id] = Object.assign({}, m); totSp += (m.spend || 0); });
          (c.mix || []).forEach(function (m) {
            const spUsd = (m.spend || 0) * fx; const saUsd = (m.sales || 0) * fx;
            totSp += spUsd;
            if (!mMap[m.id]) mMap[m.id] = Object.assign({}, m, { spend: spUsd, sales: saUsd });
            else {
              mMap[m.id].spend += spUsd; mMap[m.id].sales += saUsd;
              mMap[m.id].orders += (m.orders || 0); mMap[m.id].count += (m.count || 0); mMap[m.id].enabled += (m.enabled || 0);
            }
          });
          const mix = Object.keys(mMap).map(function (k) {
            const x = mMap[k];
            return Object.assign({}, x, {
              spend: Math.round(x.spend * 100) / 100,
              sales: Math.round(x.sales * 100) / 100,
              pct: totSp > 0 ? Math.round((x.spend / totSp) * 1000) / 10 : 0,
              acos: x.sales > 0 ? Math.round((x.spend / x.sales) * 1000) / 10 : 0,
            });
          });
          return {
            totalSpend30: Math.round(totSp * 100) / 100,
            totalOverBudgetActive: (u.totalOverBudgetActive || 0) + (c.totalOverBudgetActive || 0),
            totalOverBudgetSpend30: Math.round(((u.totalOverBudgetSpend30 || 0) + (c.totalOverBudgetSpend30 || 0) * fx) * 100) / 100,
            broadAutoPct: u.broadAutoPct || c.broadAutoPct || 0,
            mix: mix,
            alerts: (u.alerts || []).length ? u.alerts : (c.alerts || []),
            overBudgetWinners: (u.overBudgetWinners || []).concat(c.overBudgetWinners || []).sort(function (a, b) { return (a.stockWarn ? 1 : 0) - (b.stockWarn ? 1 : 0) || b.oobHrs - a.oobHrs || b.d7Ord - a.d7Ord; }),
            skuGaps: (u.skuGaps || []).concat(c.skuGaps || []).sort(function (a, b) { return b.ord30 - a.ord30; }),
            sbGroups: (u.sbGroups || []).length ? u.sbGroups : (c.sbGroups || []),
            sdPlaybook: {
              hasSd: Boolean((u.sdPlaybook && u.sdPlaybook.hasSd) || (c.sdPlaybook && c.sdPlaybook.hasSd)),
              enabledSdCount: ((u.sdPlaybook && u.sdPlaybook.enabledSdCount) || 0) + ((c.sdPlaybook && c.sdPlaybook.enabledSdCount) || 0),
              pastBuyerOrders30: ((u.sdPlaybook && u.sdPlaybook.pastBuyerOrders30) || 0) + ((c.sdPlaybook && c.sdPlaybook.pastBuyerOrders30) || 0),
              promoteTargets: ((u.sdPlaybook && u.sdPlaybook.promoteTargets) || []).slice(0, 5),
            },
            ownTrafficHeroes: (u.ownTrafficHeroes || []).slice(0, 5),
          };
        };
        base = {
          shop: { alias: '美加合并 (Giga+InGozen)', country: 'ALL', currency: 'USD' }, sym: '$', dr: us.dr, seasons: us.seasons,
          products: us.products.concat(ca.products),
          shipments: us.shipments.concat(ca.shipments).sort(function (a, b) { return a.dEta - b.dEta; }),
          historyShipments: (us.historyShipments || []).concat(ca.historyShipments || []).sort(function (a, b) { return (b.cr || '').localeCompare(a.cr || ''); }),
          costByLetter: mergedCostByLetter,
          ads: {
            campaigns: us.ads.campaigns.concat(ca.ads.campaigns).sort(function (a, b) { return b.w.d30.spends - a.w.d30.spends; }),
            byAsin: us.ads.byAsin.concat(ca.ads.byAsin).sort(function (a, b) { return b.spend - a.spend; }),
            roots: Object.keys(rMap).map(function (k) {
              const e = rMap[k];
              return { seasonId: e.seasonId, seasonName: e.seasonName, seasonColor: e.seasonColor, isEvergreen: e.isEvergreen, totalRootWaste: Math.round(e.totalRootWaste * 100) / 100, irrelevantRoots: Object.keys(e.rm).map(function (rk) { const x = e.rm[rk]; return Object.assign({}, x, { spends: Math.round(x.spends * 100) / 100 }); }).sort(function (a, b) { return b.priority - a.priority || b.spends - a.spends; }), presetConflictRoots: Object.keys(e.pm).map(function (pk) { const x = e.pm[pk]; return Object.assign({}, x, { burnedSpend: Math.round(x.burnedSpend * 100) / 100 }); }).sort(function (a, b) { return b.burnedSpend - a.burnedSpend; }) };
            }).sort(function (a, b) { return b.totalRootWaste - a.totalRootWaste; }),
            exp: { head: us.ads.exp.head.concat(ca.ads.exp.head), lt: us.ads.exp.lt.concat(ca.ads.exp.lt) },
            actionTerms: (us.ads.actionTerms || []).concat(ca.ads.actionTerms || []),
            asinTerms: (us.ads.asinTerms || []).concat(ca.ads.asinTerms || []),
            convTerms: (us.ads.convTerms || []).concat((ca.ads.convTerms || []).map(function (t) { return Object.assign({}, t, { sales: Math.round((t.sales || 0) * fx * 100) / 100, spn: Math.round((t.spn || 0) * fx * 100) / 100 }); })),
            exactNegPool: (us.ads.exactNegPool || []).concat(ca.ads.exactNegPool || []),
            seasonNegPresets: us.ads.seasonNegPresets || ca.ads.seasonNegPresets || {},
            wordCloud: { queries: mergeWc(us.ads.wordCloud && us.ads.wordCloud.queries, ca.ads.wordCloud && ca.ads.wordCloud.queries), roots: mergeWc(us.ads.wordCloud && us.ads.wordCloud.roots, ca.ads.wordCloud && ca.ads.wordCloud.roots) },
            stockBrake: (us.ads.stockBrake || []).concat(ca.ads.stockBrake || []).sort(function (a, b) { return b.d7Sp - a.d7Sp; }),
            structureAudit: mergeStructAudit(us.ads.structureAudit, ca.ads.structureAudit),
            alreadyNegHiddenCnt: (us.ads.alreadyNegHiddenCnt || 0) + (ca.ads.alreadyNegHiddenCnt || 0),
            termsByWin: (function () {
              const mergeWin = function (wk) {
                const uT = (us.ads.termsByWin && us.ads.termsByWin[wk]) || (wk === 'd30' ? us.ads : { actionTerms: [], asinTerms: [], convTerms: [], exactNegPool: [], wordCloud: { queries: [], roots: [] }, alreadyNegHiddenCnt: 0 });
                const cT = (ca.ads.termsByWin && ca.ads.termsByWin[wk]) || (wk === 'd30' ? ca.ads : { actionTerms: [], asinTerms: [], convTerms: [], exactNegPool: [], wordCloud: { queries: [], roots: [] }, alreadyNegHiddenCnt: 0 });
                return {
                  actionTerms: (uT.actionTerms || []).concat(cT.actionTerms || []),
                  asinTerms: (uT.asinTerms || []).concat(cT.asinTerms || []),
                  convTerms: (uT.convTerms || []).concat((cT.convTerms || []).map(function (t) { return Object.assign({}, t, { sales: Math.round((t.sales || 0) * fx * 100) / 100, spn: Math.round((t.spn || 0) * fx * 100) / 100 }); })),
                  exactNegPool: (uT.exactNegPool || []).concat(cT.exactNegPool || []),
                  wordCloud: { queries: mergeWc(uT.wordCloud && uT.wordCloud.queries, cT.wordCloud && cT.wordCloud.queries), roots: mergeWc(uT.wordCloud && uT.wordCloud.roots, cT.wordCloud && cT.wordCloud.roots) },
                  alreadyNegHiddenCnt: (uT.alreadyNegHiddenCnt || 0) + (cT.alreadyNegHiddenCnt || 0),
                };
              };
              return { d7: mergeWin('d7'), d14: mergeWin('d14'), d30: mergeWin('d30') };
            })()
          }
        };
      }
      const rawSa = base.ads.structureAudit || null;
      const filteredSa = rawSa ? Object.assign({}, rawSa, {
        overBudgetWinners: (rawSa.overBudgetWinners || []).filter(function (x) { return okO(x.owner); }),
        skuGaps: (rawSa.skuGaps || []).filter(function (x) { return okO(x.owner); }),
      }) : null;
      const filtConvTerms = (base.ads.convTerms || []).filter(function (t) { return okO(t.owner); });
      const finalWordCloud = (S.owner === 'all' && base.ads.wordCloud)
        ? base.ads.wordCloud
        : buildWcFromConvTerms(filtConvTerms);
      const filterTermWin = function (tp) {
        const src = tp || { actionTerms: [], asinTerms: [], convTerms: [], exactNegPool: [], wordCloud: { queries: [], roots: [] }, alreadyNegHiddenCnt: 0 };
        const cList = (src.convTerms || []).filter(function (t) { return okO(t.owner); });
        return {
          actionTerms: (src.actionTerms || []).filter(function (t) { return okO(t.owner); }),
          asinTerms: (src.asinTerms || []).filter(function (t) { return okO(t.owner) && okShop(t.store); }),
          convTerms: cList,
          exactNegPool: (src.exactNegPool || []).filter(function (t) { return okO(t.owner) && okShop(t.store); }),
          wordCloud: (S.owner === 'all' && S.shop === 'all' && src.wordCloud) ? src.wordCloud : buildWcFromConvTerms(cList),
          alreadyNegHiddenCnt: src.alreadyNegHiddenCnt || 0,
        };
      };
      const okShop = function (st) {
        if (S.shop === 'all') return true;
        const norm = String(st || 'Giga').toLowerCase().indexOf('ingozen') !== -1 || String(st || '').toUpperCase() === 'IG' ? 'InGozen' : 'Giga';
        return norm === S.shop;
      };
      // Build owner lookup by ASIN / model for strict SKU-level owner filtering in shared shipments
      const ownerByAsin = {};
      const ownerByModel = {};
      (base.products || []).forEach(function (p) {
        if (p.principal) {
          if (p.asin) ownerByAsin[p.asin] = p.principal;
          const mk = extractModelKey(p.model || p.msku);
          if (mk && !ownerByModel[mk]) ownerByModel[mk] = p.principal;
        }
      });
      ((DATA && DATA.inventoryLedger) || []).forEach(function (x) {
        if (x.principal) {
          const mk = extractModelKey(x.code || x.msku || x.pickSku);
          if (mk && !ownerByModel[mk]) ownerByModel[mk] = x.principal;
          if (x.asin && !ownerByAsin[x.asin]) ownerByAsin[x.asin] = x.principal;
        }
      });
      const resolveSkuOwner = function (k) {
        if (k.owner && k.owner !== '未分配') return k.owner;
        if (k.asin && ownerByAsin[k.asin]) return ownerByAsin[k.asin];
        const mk = extractModelKey(k.model || k.msku || k.sku || '');
        if (mk && ownerByModel[mk]) return ownerByModel[mk];
        const mUp = String(k.msku || '').toUpperCase();
        if (mUp.indexOf('CCT_') === 0 || mUp.indexOf('CCT-') === 0) return '车翠婷';
        if (mUp.indexOf('GKY_') === 0 || mUp.indexOf('GKY-') === 0) return '郭可盈';
        return k.owner || '';
      };

      const rawTbw = base.ads.termsByWin || {};
      const termsByWin = {
        d7: filterTermWin(rawTbw.d7 || base.ads),
        d14: filterTermWin(rawTbw.d14 || base.ads),
        d30: filterTermWin(rawTbw.d30 || base.ads),
      };

      const filtProducts = base.products.filter(function (p) { return okO(p.principal) && okShop(p.store); });
      const filtShipments = (base.shipments || []).filter(function (sh) {
        if (!okShop(sh.store)) return false;
        if (S.owner === 'all') return true;
        return resolveSkuOwner(sh) === S.owner;
      });
      const filtHistoryShipments = (base.historyShipments || []).reduce(function (acc, sh) {
        if (!okShop(sh.store)) return acc;
        if (S.owner === 'all') { acc.push(sh); return acc; }
        const keptSkus = (sh.skus || []).filter(function (k) { return resolveSkuOwner(k) === S.owner; });
        if (!keptSkus.length) return acc;
        const totQ = keptSkus.reduce(function (s, k) { return s + Number(k.qty || 0); }, 0);
        const totR = keptSkus.reduce(function (s, k) { return s + Number(k.rc || 0); }, 0);
        acc.push(Object.assign({}, sh, { skus: keptSkus, totalQty: totQ, totalRecv: totR }));
        return acc;
      }, []);

      // Chronological upcoming holiday/season ordering relative to today (evergreen always last)
      const sortedSeasons = sortSeasonsUpcoming(base.seasons || []);

      return {
        shop: base.shop, sym: base.sym, dr: base.dr, seasons: sortedSeasons,
        products: filtProducts,
        shipments: filtShipments,
        historyShipments: filtHistoryShipments,
        costByLetter: base.costByLetter || [],
        ads: {
          campaigns: base.ads.campaigns.filter(function (c) { return okO(c.owner) && okShop(c.store); }),
          byAsin: base.ads.byAsin.filter(function (a) { return okO(a.owner) && okShop(a.store); }),
          roots: base.ads.roots,
          exp: { head: base.ads.exp.head.filter(function (t) { return okO(t.principal); }), lt: base.ads.exp.lt.filter(function (t) { return okO(t.principal); }) },
          actionTerms: (base.ads.actionTerms || []).filter(function (t) { return okO(t.owner) && okShop(t.store); }),
          asinTerms: (base.ads.asinTerms || []).filter(function (t) { return okO(t.owner) && okShop(t.store); }),
          convTerms: filtConvTerms.filter(function (t) { return okShop(t.store); }),
          exactNegPool: (base.ads.exactNegPool || []).filter(function (t) { return okO(t.owner) && okShop(t.store); }),
          seasonNegPresets: base.ads.seasonNegPresets || {},
          wordCloud: finalWordCloud,
          stockBrake: (base.ads.stockBrake || []).filter(function (x) { return okO(x.owner) && okShop(x.store); }),
          structureAudit: filteredSa,
          alreadyNegHiddenCnt: base.ads.alreadyNegHiddenCnt || 0,
          termsByWin: termsByWin
        }
      };
    }

    function buildWcFromConvTerms(list) {
      const WC_GEN = { porch: 1, goose: 1, geese: 1, outfit: 1, outfits: 1, clothes: 1, costume: 1, costumes: 1, clothing: 1, for: 1, the: 1, and: 1, with: 1, inch: 1, inches: 1, '23': 1, '23in': 1, large: 1, cement: 1, concrete: 1, statue: 1, lawn: 1, yard: 1, outdoor: 1, decor: 1, decoration: 1, decorations: 1, accessory: 1, accessories: 1, set: 1, sets: 1, day: 1, gift: 1, gifts: 1, funny: 1, cute: 1, dress: 1, dresses: 1, hat: 1 };
      const qm = {}, rm = {};
      (list || []).forEach(function (t) {
        const ql = String(t.q || '').toLowerCase().trim();
        if (!ql) return;
        if (!qm[ql]) qm[ql] = { q: t.q, ord: 0, dirOrd: 0, indOrd: 0, sales: 0, spn: 0, cl: 0, sids: [], sName: t.sName || '', models: [], asins: [], alreadyExact: false, termCnt: 0, sampleQ: [] };
        const qe = qm[ql];
        qe.ord += (t.ord || 0); qe.dirOrd += (t.dirOrd || 0); qe.indOrd += (t.indOrd || 0);
        qe.sales += (t.sales || 0); qe.spn += (t.spn || 0); qe.cl += (t.cl || 0); qe.termCnt += 1;
        if (t.alreadyExact) qe.alreadyExact = true;
        if (t.sid && qe.sids.indexOf(t.sid) === -1) qe.sids.push(t.sid);
        if (t.model && qe.models.length < 8 && qe.models.indexOf(t.model) === -1) qe.models.push(t.model);
        if (t.asin && qe.asins.length < 8 && qe.asins.indexOf(t.asin) === -1) qe.asins.push(t.asin);
        const toks = ql.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(function (w) { return w.length >= 2 && !WC_GEN[w]; });
        const seen = {};
        toks.forEach(function (rt) {
          if (seen[rt]) return;
          seen[rt] = 1;
          if (!rm[rt]) rm[rt] = { q: rt, ord: 0, dirOrd: 0, indOrd: 0, sales: 0, spn: 0, cl: 0, sids: [], sName: t.sName || '', models: [], asins: [], alreadyExact: false, termCnt: 0, sampleQ: [] };
          const re = rm[rt];
          re.ord += (t.ord || 0); re.dirOrd += (t.dirOrd || 0); re.indOrd += (t.indOrd || 0);
          re.sales += (t.sales || 0); re.spn += (t.spn || 0); re.cl += (t.cl || 0); re.termCnt += 1;
          if (t.sid && re.sids.indexOf(t.sid) === -1) re.sids.push(t.sid);
          if (t.model && re.models.length < 8 && re.models.indexOf(t.model) === -1) re.models.push(t.model);
          if (t.asin && re.asins.length < 8 && re.asins.indexOf(t.asin) === -1) re.asins.push(t.asin);
          if (re.sampleQ.length < 4 && re.sampleQ.indexOf(t.q) === -1) re.sampleQ.push(t.q);
        });
      });
      const fin = function (mp, lim) {
        return Object.keys(mp).map(function (k) {
          const e = mp[k];
          const acos = e.sales > 0 ? Math.round((e.spn / e.sales) * 1000) / 10 : 0;
          const cvr = e.cl > 0 ? Math.round((e.ord / e.cl) * 1000) / 10 : 0;
          const cpc = e.cl > 0 ? Math.round((e.spn / e.cl) * 100) / 100 : 0;
          const haloPct = e.ord > 0 ? Math.round((e.indOrd / e.ord) * 100) : 0;
          const up = e.ord > 0 && e.sales > 0 ? (e.sales / e.ord) : 18;
          const sugBid = e.cl > 0 ? Math.round(Math.max(0.2, Math.min(Math.max(2.2, cpc * 1.4), 0.28 * up * (e.ord / e.cl))) * 100) / 100 : cpc;
          return { q: e.q, ord: e.ord, dirOrd: e.dirOrd, indOrd: e.indOrd, haloPct: haloPct, sales: Math.round(e.sales * 100) / 100, spn: Math.round(e.spn * 100) / 100, cl: e.cl, acos: acos, cvr: cvr, cpc: cpc, sugBid: sugBid, sids: e.sids, sName: e.sName, models: e.models, asins: e.asins, alreadyExact: e.alreadyExact, termCnt: e.termCnt, sampleQ: e.sampleQ };
        }).sort(function (a, b) { return b.ord - a.ord || b.sales - a.sales; }).slice(0, lim);
      };
      return { queries: fin(qm, 90), roots: fin(rm, 65) };
    }

    // Group SKU-level shipment rows into unique FBA shipments with exact dEta (respecting real YT/NZ EDD & shipTd override!)
    function groupShipmentsById(shipments) {
      const mp = {};
      (shipments || []).forEach(function (sh) {
        const id = sh.id;
        if (!id) return;
        if (!mp[id]) {
          const customTd = S.ops.shipTd && S.ops.shipTd[id] ? Number(S.ops.shipTd[id]) : null;
          const baseTd = sh.td || 30;
          const effTd = customTd || baseTd;
          const dEta = customTd ? (sh.dEta + (effTd - baseTd)) : sh.dEta;
          const etaDate = (!customTd && sh.etaDate) ? sh.etaDate : addDaysYMD(dEta);
          const etaSource = customTd ? 'override' : (sh.etaSource || 'default_30d');
          const isDelivered = Boolean(sh.isDeliveredByCarrier);
          const isWorking = String(sh.st || '').toUpperCase() === 'WORKING';
          const crDaysAgo = sh.cr ? Math.round((Date.now() - Date.parse(sh.cr + 'T00:00:00Z')) / 86400000) : 99;
          const isRecent15 = sh.isRecentShip15d !== undefined ? Boolean(sh.isRecentShip15d) : (crDaysAgo <= 15);
          const isTodayEta = !isRecent15 && (customTd ? (!isWorking && !isDelivered && dEta === 0) : Boolean(sh.isTodayEta));
          const isOverdue = !isRecent15 && (customTd ? (!isWorking && !isDelivered && dEta < 0) : Boolean(sh.isOverdue));
          const isArriving3 = !isRecent15 && (customTd ? (!isWorking && !isDelivered && dEta <= 3) : Boolean(sh.isArriving3));
          mp[id] = {
            id: id, store: sh.store, name: sh.name, site: sh.site,
            carrier: sh.carrier || (/^YT/i.test(sh.name || '') ? 'YT' : (/^NZ/i.test(sh.name || '') ? 'NZ' : 'OTHER')),
            destWh: sh.destWh || '', st: sh.st, mode: sh.mode, cr: sh.cr,
            td: effTd, dEta: dEta, etaDate: etaDate, etaMD: etaDate ? etaDate.slice(5) : addDaysMD(dEta),
            etaSource: etaSource,
            isTodayEta: isTodayEta, isOverdue: isOverdue, isArriving3: isArriving3, isRecentShip15d: isRecent15, isDeliveredByCarrier: isDelivered,
            hasFreightTrack: Boolean(sh.hasFreightTrack),
            waybillNo: sh.waybillNo || '', fService: sh.fService || '', cabinetNo: sh.cabinetNo || '', destCity: sh.destCity || '', fStatus: sh.fStatus || '',
            latestTrack: sh.latestTrack || '', latestTrackTime: sh.latestTrackTime || '',
            orderDate: sh.orderDate || '', sailDate: sh.sailDate || '', portEta: sh.portEta || '', railEta: sh.railEta || '', edd: sh.edd || '',
            appointmentTime: sh.appointmentTime || '', pods: Array.isArray(sh.pods) ? sh.pods : [], fUpdatedAt: sh.fUpdatedAt || '',
            totalQty: 0, skus: [],
          };
        }
        const e = mp[id];
        e.totalQty += Number(sh.qty || 0);
        e.skus.push({ msku: sh.msku, model: sh.model || sh.msku, qty: Number(sh.qty || 0), asin: sh.asin || '' });
      });
      return Object.keys(mp).map(function (k) { return mp[k]; }).sort(function (a, b) {
        // Put Today (isTodayEta) first, then Confirmed Overdue (isOverdue), then D+1, D+2...
        // Shipments created within 15 days NEVER pin to top even if they have an early appointment!
        const rank = function (x) {
          if (x.isRecentShip15d && !x.isDeliveredByCarrier) return 100 + Math.max(0, x.dEta);
          if (x.isTodayEta) return -2000;
          if (x.isOverdue) return -1000 + x.dEta;
          if (x.isDeliveredByCarrier) return 500;
          if (String(x.st || '').toUpperCase() === 'WORKING') return 600;
          return x.dEta;
        };
        return rank(a) - rank(b) || a.id.localeCompare(b.id);
      });
    }

    // Chronological upcoming holiday/season ordering relative to today (evergreen always last)
    const SEASON_CAL_MD = {
      new_year: [1, 1],
      winter: [1, 15],
      valentine: [2, 14],
      st_patrick: [3, 17],
      easter: [4, 5],
      spring: [4, 15],
      patriotic: [7, 4],
      summer: [7, 15],
      back_to_school: [8, 15],
      fall: [9, 22],
      halloween: [10, 31],
      thanksgiving: [11, 26],
      christmas: [12, 25],
    };
    function seasonUpcomingRank(id) {
      if (!id || id === 'evergreen') return 9999;
      const md = SEASON_CAL_MD[id];
      if (!md) return 9000;
      const now = new Date();
      const y = now.getFullYear();
      const todayMs = Date.UTC(y, now.getMonth(), now.getDate());
      let targetMs = Date.UTC(y, md[0] - 1, md[1]);
      // Treat holidays within last 3 days as still current; otherwise wrap to next year
      if (targetMs < todayMs - 3 * 86400000) targetMs = Date.UTC(y + 1, md[0] - 1, md[1]);
      return Math.round((targetMs - todayMs) / 86400000);
    }
    function sortSeasonsUpcoming(list, getId) {
      const fn = getId || function (x) { return x && x.id; };
      return (list || []).slice().sort(function (a, b) {
        const ra = seasonUpcomingRank(fn(a));
        const rb = seasonUpcomingRank(fn(b));
        return ra - rb || String(fn(a) || '').localeCompare(String(fn(b) || ''));
      });
    }

    // Click-to-expand product thumbnails for shipment SKU lists (preserves scroll position)
    function toggleShipSkuExpand(key) {
      if (!S.expShipSkus) S.expShipSkus = {};
      S.expShipSkus[key] = !S.expShipSkus[key];
      const wy = window.scrollY;
      const scrollers = Array.prototype.slice.call(document.querySelectorAll('.tw')).map(function (el) { return el.scrollTop; });
      render();
      window.scrollTo(0, wy);
      Array.prototype.slice.call(document.querySelectorAll('.tw')).forEach(function (el, idx) {
        if (scrollers[idx] != null) el.scrollTop = scrollers[idx];
      });
    }
    function openSkuDeskByAsin(asin, model) {
      const d = getData();
      if (d && Array.isArray(d.products)) {
        const mKey = extractModelKey(model || '');
        const hit = d.products.find(function (p) { return asin && p.asin === asin; })
          || (mKey ? d.products.find(function (p) { return extractModelKey(p.model || p.msku) === mKey; }) : null);
        if (hit) {
          S.skuDesk.selKey = hit.store + ':' + hit.site + ':' + hit.asin;
          S.skuDesk.tab = 'stock';
          goTab('sku_desk');
          return;
        }
      }
      if (model) { S.skuDesk.q = model; goTab('sku_desk'); }
    }
    function renderShipSkuExpand(sh, ctxPrefix) {
      const skus = Array.isArray(sh.skus) ? sh.skus : [];
      if (!skus.length) return '<span class="sub">—</span>';
      const expKey = (ctxPrefix || 'sh') + '_' + sh.id;
      const isOpen = Boolean(S.expShipSkus && S.expShipSkus[expKey]);
      const miniThumbs = skus.slice(0, 3).map(function (k) {
        return imgT(k.asin, 22);
      }).join('');
      const previewTxt = skus.slice(0, 3).map(function (k) {
        return (k.model || k.msku) + '×' + (k.qty || 0);
      }).join(' · ') + (skus.length > 3 ? (' 等' + skus.length + '款') : '');
      let html = '<button type="button" class="sku-exp-btn" onclick="event.stopPropagation();toggleShipSkuExpand(\'' + jsq(expKey) + '\')" title="点击展开/收起产品略缩图">'
        + '<span class="sku-mini-stack">' + miniThumbs + '</span>'
        + '<span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(previewTxt) + '</span>'
        + '<span style="font-size:10px;color:var(--ink3);flex-shrink:0">' + (isOpen ? '▴' : '▾ 图') + '</span>'
        + '</button>';
      if (isOpen) {
        html += '<div class="sku-thumb-grid">'
          + skus.map(function (k) {
            const qtyTxt = k.rc != null && sh.isHistory ? ('收 ' + k.rc + ' / 发 ' + (k.qty || 0)) : ('×' + (k.qty || 0) + ' 件');
            return '<div class="sku-thumb-card" onclick="event.stopPropagation();openSkuDeskByAsin(\'' + jsq(k.asin || '') + '\',\'' + jsq(k.model || k.msku || '') + '\')" title="点击在单品决策台查看 ' + esc(k.model || k.msku) + '">'
              + imgT(k.asin, 38)
              + '<div style="min-width:0;flex:1"><div class="st-m">' + esc(k.model || k.msku) + '</div><div class="st-q tnum">' + esc(qtyTxt) + '</div></div>'
              + '</div>';
          }).join('')
          + '</div>';
      }
      return html;
    }

    // Detect shipments Lingxing marked as arrived/received within the last 24h before viewing
    function getRecent24hReceipts(d) {
      const now = Date.now();
      const list = Array.isArray(d && d.historyShipments) ? d.historyShipments : [];
      const out = [];
      list.forEach(function (sh) {
        const recMs = Number(sh.receivingAtMs || 0);
        const modMs = Number(sh.gmtModifiedMs || 0);
        const recHrs = recMs > 0 ? (now - recMs) / 3600000 : 9999;
        const modHrs = modMs > 0 ? (now - modMs) / 3600000 : 9999;
        const isArr24 = recMs > 0 && recHrs >= -1 && recHrs <= 24;
        const isRecvUpd24 = !isArr24 && sh.st === 'RECEIVING' && modMs > 0 && modHrs >= -1 && modHrs <= 24 && (recHrs <= 72 || Number(sh.totalRecv || 0) > 0);
        if (isArr24 || isRecvUpd24) {
          out.push(Object.assign({}, sh, {
            isArrived24h: isArr24,
            isRecvUpdated24h: isRecvUpd24,
            recHoursAgo: recMs > 0 ? Math.max(0, Math.round(recHrs * 10) / 10) : null,
            modHoursAgo: modMs > 0 ? Math.max(0, Math.round(modHrs * 10) / 10) : null,
          }));
        }
      });
      out.sort(function (a, b) {
        return (b.isArrived24h ? 1 : 0) - (a.isArrived24h ? 1 : 0)
          || (b.receivingAtMs || b.gmtModifiedMs || 0) - (a.receivingAtMs || a.gmtModifiedMs || 0);
      });
      return out;
    }

    function computeSignals(d) {
      const pRows = d.products.map(function (p) { return { p: p, pc: calcPacing(p), lp: getLP(p) }; });
      // Today Pacing: strictly 窗口期 + 四季常青产品, AND currently in stock (avail > 0) with real velocity (>= 0.3/day)!
      const paceUrg = pRows.filter(function (x) {
        if (!isFocusCatalog(x.p)) return false;
        if (x.p.avail <= 0 || x.pc.vel < 0.3) return false;
        return x.pc.gap || (x.pc.pst === 'no_inbound_risk' && x.pc.fOut <= 35);
      }).sort(function (a, b) { return (b.pc.gap ? 1 : 0) - (a.pc.gap ? 1 : 0) || (a.pc.fOut || 99) - (b.pc.fOut || 99) || a.p.mNum - b.p.mNum; });

      // Profit Anomalies across 7d / 14d / 30d (focused on 窗口期 + 四季产品)
      const profAbn = { d7: [], d14: [], d30: [] };
      ['d7', 'd14', 'd30'].forEach(function (wk) {
        d.products.forEach(function (p) {
          if (!isFocusCatalog(p)) return;
          const a = detectProfitAnomaly(p, wk);
          if (a) profAbn[wk].push(a);
        });
        profAbn[wk].sort(function (a, b) { return b.sev - a.sev || a.adj.om - b.adj.om || b.w.vol - a.w.vol; });
      });

      // Image Sprint: No Amazon main image (Giga+InGozen) OR (future 2-6/7m window & first-shipped)
      const imgSprint = pRows.filter(function (x) {
        return isNeedImageSprint(x.p) && x.lp.stage !== 'ready';
      }).sort(function (a, b) {
        const score = function (x) { return (!x.p.hasMainImg && x.p.inb > 0) ? 4 : (x.p.fw.f27 && x.p.firstShip) ? 3 : !x.p.hasMainImg ? 2 : 1; };
        return score(b) - score(a) || a.p.mNum - b.p.mNum;
      });

      const adBad = d.ads.campaigns.filter(function (c) { return c.dg.d7.status === 'inefficient'; }).sort(function (a, b) { return b.w.d7.spends - a.w.d7.spends; });
      const adCap = d.ads.campaigns.filter(function (c) { return c.dg.d7.status === 'budget_capped'; }).sort(function (a, b) { return b.w.d7.orders - a.w.d7.orders; });
      const abnAsins = d.ads.byAsin.filter(function (a) { return a.acos > a.be || (a.abnCamps || 0) > 0; });
      const futureNew = pRows.filter(function (x) { return x.p.store === 'Giga' && x.p.fw.f27; });
      const sGrade = futureNew.filter(function (x) { return x.p.grade.code === 'S'; });
      const openTasks = S.ops.tasks.filter(function (t) {
        if (S.site !== 'ALL' && t.site !== S.site && !(t.items && t.items.some(function (it) { return it.site === S.site; }))) return false;
        if (S.owner !== 'all' && t.owner && t.owner !== S.owner && !(t.items && t.items.some(function (it) { return it.owner === S.owner; }))) return false;
        return t.status !== 'done';
      });
      const wasteRoots = d.ads.roots.filter(function (r) { return r.irrelevantRoots.length > 0; });
      return { pRows: pRows, paceUrg: paceUrg, profAbn: profAbn, imgSprint: imgSprint, adBad: adBad, adCap: adCap, abnAsins: abnAsins, futureNew: futureNew, sGrade: sGrade, openTasks: openTasks, wasteRoots: wasteRoots };
    }

    function mLine(p) {
      return (p.store === 'InGozen' ? 'InGozen · ' : '') + (S.site === 'ALL' ? (p.site + ' · ') : '') + p.principal + ' · ' + p.seasonName;
    }

    function getFbmNeedActionCount() {
      if (S.fbm && S.fbm.data && S.fbm.data.counts) return Number(S.fbm.data.counts.needsAction || 0);
      if (DATA && DATA.fbmAnomalySummary && DATA.fbmAnomalySummary.counts) return Number(DATA.fbmAnomalySummary.counts.needsAction || 0);
      return 0;
    }

    function hasSalesOrInbound(p) {
      return Boolean((p.w && p.w.d30 && p.w.d30.vol > 0) || p.vel > 0 || p.inb > 0 || p.avail > 0);
    }
