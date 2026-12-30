    // ==================== 5B. PROMO-TO-PEAK FORECAST · STOCK AUDIT · DUAL-SITE ALLOCATION · PROFIT PROJECTION (v5.2) ====================
    const FC_SEASON_META = {
      valentine:    { name: '情人节',     mmdd: '02-08', isLong: false, baseCa: 0.24 },
      st_patrick:   { name: '圣帕特里克', mmdd: '03-11', isLong: false, baseCa: 0.24 },
      easter:       { name: '复活节',     mmdd: '03-22', isLong: false, baseCa: 0.25 },
      spring:       { name: '春季',       mmdd: '05-20', isLong: true,  baseCa: 0.30 },
      patriotic:    { name: '独立日',     mmdd: '06-28', isLong: false, baseCa: 0.10 },
      summer:       { name: '夏季',       mmdd: '08-15', isLong: true,  baseCa: 0.28 },
      halloween:    { name: '万圣节',     mmdd: '10-25', isLong: false, baseCa: 0.20 },
      fall:         { name: '秋季',       mmdd: '11-12', isLong: true,  baseCa: 0.30 },
      thanksgiving: { name: '感恩节',     mmdd: '11-20', isLong: false, baseCa: 0.25 },
      christmas:    { name: '圣诞节',     mmdd: '12-18', isLong: true,  baseCa: 0.30 },
      winter:       { name: '冬季',       mmdd: '01-15', isLong: true,  baseCa: 0.30 },
      new_year:     { name: '新年',       mmdd: '12-26', isLong: false, baseCa: 0.28 }
    };
    const FC_FUTURE_IDS = { valentine: 1, st_patrick: 1, easter: 1, spring: 1, patriotic: 1, summer: 1 };
    // 2026 historical actual multipliers (includes ~25-30d pre-peak stockout truncation on S/A items)
    const FC_TIER_MULT_HIST = {
      promo: {
        S:    { promo: 1.20, ramp: 2.30, peakShort: 4.00, peakLong: 3.00, tacos: 0.10 },
        A:    { promo: 1.05, ramp: 1.65, peakShort: 2.30, peakLong: 1.90, tacos: 0.16 },
        TRAP: { promo: 1.00, ramp: 1.35, peakShort: 1.75, peakLong: 1.50, tacos: 0.24 },
        B:    { promo: 0.95, ramp: 1.20, peakShort: 1.40, peakLong: 1.25, tacos: 0.20 },
        C:    { promo: 0.80, ramp: 0.75, peakShort: 0.70, peakLong: 0.70, tacos: 0.30 },
        PREP: { promo: 1.00, ramp: 1.50, peakShort: 2.00, peakLong: 1.70, tacos: 0.18 }
      },
      ramp: {
        S:    { promo: 1.00, ramp: 1.35, peakShort: 2.35, peakLong: 1.90, tacos: 0.10 },
        A:    { promo: 1.00, ramp: 1.15, peakShort: 1.60, peakLong: 1.40, tacos: 0.16 },
        TRAP: { promo: 1.00, ramp: 1.05, peakShort: 1.30, peakLong: 1.20, tacos: 0.24 },
        B:    { promo: 1.00, ramp: 0.95, peakShort: 1.10, peakLong: 1.00, tacos: 0.20 },
        C:    { promo: 1.00, ramp: 0.75, peakShort: 0.65, peakLong: 0.65, tacos: 0.30 },
        PREP: { promo: 1.00, ramp: 1.10, peakShort: 1.50, peakLong: 1.30, tacos: 0.18 }
      }
    };
    // Uncensored full-stock multipliers (restores ~22-38% lost final-month peak demand on S-tier & ~15% on A-tier; B/TRAP/C unchanged!)
    const FC_TIER_MULT_UNCENSORED = {
      promo: {
        S:    { promo: 1.25, ramp: 2.65, peakShort: 5.20, peakLong: 3.90, tacos: 0.10 },
        A:    { promo: 1.08, ramp: 1.80, peakShort: 2.65, peakLong: 2.20, tacos: 0.16 },
        TRAP: { promo: 1.00, ramp: 1.35, peakShort: 1.75, peakLong: 1.50, tacos: 0.24 },
        B:    { promo: 0.95, ramp: 1.20, peakShort: 1.40, peakLong: 1.25, tacos: 0.20 },
        C:    { promo: 0.80, ramp: 0.75, peakShort: 0.70, peakLong: 0.70, tacos: 0.30 },
        PREP: { promo: 1.00, ramp: 1.50, peakShort: 2.00, peakLong: 1.70, tacos: 0.18 }
      },
      ramp: {
        S:    { promo: 1.00, ramp: 1.55, peakShort: 3.10, peakLong: 2.50, tacos: 0.10 },
        A:    { promo: 1.00, ramp: 1.25, peakShort: 1.85, peakLong: 1.60, tacos: 0.16 },
        TRAP: { promo: 1.00, ramp: 1.05, peakShort: 1.30, peakLong: 1.20, tacos: 0.24 },
        B:    { promo: 1.00, ramp: 0.95, peakShort: 1.10, peakLong: 1.00, tacos: 0.20 },
        C:    { promo: 1.00, ramp: 0.75, peakShort: 0.65, peakLong: 0.65, tacos: 0.30 },
        PREP: { promo: 1.00, ramp: 1.10, peakShort: 1.50, peakLong: 1.30, tacos: 0.18 }
      }
    };
    function fcNextCutoffDays(mmdd, baseDateStr) {
      const ref = new Date((baseDateStr || todayStr()) + 'T00:00:00Z');
      const y = ref.getUTCFullYear();
      const parts = mmdd.split('-');
      const m = Number(parts[0]) - 1, d = Number(parts[1]);
      let dt = new Date(Date.UTC(y, m, d));
      if (dt < ref) dt = new Date(Date.UTC(y + 1, m, d));
      const days = Math.max(0, Math.round((dt - ref) / 86400000));
      return { days: days, cutoffDate: dt.toISOString().slice(0, 10) };
    }
    function buildForecastModel() {
      const USD_RMB = 6.7, CAD_RMB = 4.8, CAD_USD = CAD_RMB / USD_RMB;
      const scenFactor = S.fc.scen === 'cons' ? 0.75 : S.fc.scen === 'opt' ? 1.30 : 1.00;
      const multTable = S.fc.uncensored !== false ? FC_TIER_MULT_UNCENSORED : FC_TIER_MULT_HIST;
      const baseDate = (DATA && DATA.baseDate) || todayStr();
      const usProds = (DATA && DATA.us && DATA.us.products) || [];
      const caProds = (DATA && DATA.ca && DATA.ca.products) || [];
      const ledger = (DATA && DATA.inventoryLedger) || [];

      const ledByAsin = {}, ledByCode = {};
      ledger.forEach(function (r) {
        if (r.asin) ledByAsin[r.asin] = r;
        if (r.code) ledByCode[r.code] = r;
      });
      const caByKey = {}, caByStoreModel = {};
      caProds.forEach(function (p) {
        caByKey[p.store + ':' + p.asin] = p;
        const smk = p.store + ':' + p.model;
        if (!caByStoreModel[smk] || (p.w.d30.vol || 0) > (caByStoreModel[smk].w.d30.vol || 0)) caByStoreModel[smk] = p;
      });

      const usedLed = {};
      const sortedUs = usProds.filter(function (p) {
        if (S.owner !== 'all' && p.principal !== S.owner) return false;
        if (S.fc.scope === 'future' && !(p.fw && p.fw.f27)) return false;
        return Boolean(FC_SEASON_META[p.seasonId]);
      }).sort(function (a, b) {
        return (b.w.d30.vol || 0) - (a.w.d30.vol || 0) || ((b.avail || 0) + (b.inb || 0)) - ((a.avail || 0) + (a.inb || 0));
      });

      const rows = [];
      sortedUs.forEach(function (p) {
        const meta = FC_SEASON_META[p.seasonId];
        if (!meta) return;
        const ca = caByKey[p.store + ':' + p.asin] || (!usedLed[p.model] ? caByStoreModel[p.store + ':' + p.model] : null)
          || { w: { d7: { vol: 0 }, d14: { vol: 0 }, d30: { vol: 0, op: 0 } }, avail: 0, inb: 0, price: 0, vel: 0, grade: { unitPre: 0 } };
        const us30 = p.w.d30.vol || 0, us14 = p.w.d14.vol || 0, us7 = p.w.d7.vol || 0;
        const ca30 = ca.w.d30.vol || 0, ca14 = ca.w.d14.vol || 0, ca7 = ca.w.d7.vol || 0;

        let led = ledByAsin[p.asin] || (!usedLed[p.model] ? ledByCode[p.model] : null);
        if (led && usedLed[led.code]) led = null;

        const purQty = led ? (led.purQty || 0) : 0;
        const localTot = led ? (led.localTotal || 0) : 0;
        const waitQty = led ? (led.waitQty || 0) : 0;
        const usAvail = p.avail || 0, usInb = p.inb || 0;
        const caAvail = ca.avail || 0, caInb = ca.inb || 0;
        const remSupply = usAvail + usInb + caAvail + caInb + localTot + waitQty;

        // Skip dead historical zero-sales zero-supply variants, keep ALL active / in-stock / in-transit / purchased items!
        if (us30 + ca30 === 0 && remSupply === 0) return;
        if (led) usedLed[led.code] = true;

        const cutInfo = fcNextCutoffDays(meta.mmdd, baseDate);
        const dLeft = cutInfo.days;
        if (dLeft <= 3 || dLeft > 260) return;

        const peakD = Math.min(dLeft, meta.isLong ? 50 : 30);
        const rampD = Math.min(Math.max(0, dLeft - peakD), meta.isLong ? 54 : 35);
        const promoD = Math.max(0, dLeft - peakD - rampD);

        const tier = (p.grade && p.grade.code) || 'PREP';
        const unshipped = localTot + waitQty;

        // Empirical Bayes US/CA site allocation (falls back cleanly to seasonal prior when low-vol)
        const tot30 = us30 + ca30;
        const rawCaShare = tot30 > 0 ? (ca30 / tot30) : meta.baseCa;
        const wBayes = Math.min(0.75, tot30 / 120);
        const caShare = Math.max(0.15, Math.min(0.42, wBayes * rawCaShare + (1 - wBayes) * meta.baseCa));
        const usShare = 1 - caShare;
        const idealUsRem = Math.round(remSupply * usShare);
        const idealCaRem = remSupply - idealUsRem;
        const needU = Math.max(0, idealUsRem - (usAvail + usInb));
        const needC = Math.max(0, idealCaRem - (caAvail + caInb));
        const sendUs = (needU + needC) > 0 ? Math.round(unshipped * (needU / (needU + needC))) : Math.round(unshipped * usShare);
        const sendCa = unshipped - sendUs;

        // Low-volume / newly launched / in-transit prep SKUs (<5 units in 30d): show supply & US/CA split without distorting demand/profit KPIs
        if (tot30 < 5) {
          const isStarted = tot30 > 0;
          const actLabel = isStarted ? '🌱 刚起售测款' : '📦 筹备/在途';
          const actHint = isStarted
            ? ('近30天双站仅' + tot30 + '单，起量≥5单后自动推演全季缺口；未发池(' + unshipped + ')先按 US ' + Math.round(usShare * 100) + '% / CA ' + Math.round(caShare * 100) + '% 首批拆发')
            : ('美加在库/途 ' + (usAvail + usInb + caAvail + caInb) + ' 件，国内/工厂待发 ' + unshipped + ' 件；起量≥5单后自动推演全季需求');
          rows.push({
            p: p, ca: ca, store: p.store, msku: p.msku, model: p.model, mNum: p.mNum, asin: p.asin, picUrl: '', cnName: '',
            principal: p.principal, seasonId: p.seasonId, seaName: meta.name, dLeft: dLeft, cutoffDate: cutInfo.cutoffDate,
            tier: tier, score: p.grade ? p.grade.score : null, preAdM: p.grade ? (p.grade.preAdM || 0) : 0,
            totDaily: Math.round((tot30 / 30) * 10) / 10, us30: us30, ca30: ca30,
            purQty: purQty, remSupply: remSupply, unshipped: unshipped, localTot: localTot, waitQty: waitQty,
            usOnWay: usAvail + usInb, caOnWay: caAvail + caInb,
            promoD: promoD, rampD: rampD, peakD: peakD,
            predPromo: 0, predRamp: 0, predPeak: 0, predRemDemand: 0,
            gap: 0, overstock: 0, isPrep: true, isPreListing: false,
            usPct: Math.round(usShare * 100), caPct: Math.round(caShare * 100), sendUs: sendUs, sendCa: sendCa,
            expTacos: 18, unitNetUsd: 0,
            realized30Usd: Math.round((p.w.d30.op || 0) + (ca.w.d30.op || 0) * CAD_USD),
            gpCurUsd: 0, gpUncapUsd: 0, riskUsd: 0,
            actType: 'prep', actLabel: actLabel, actCls: 'tag-in', actHint: actHint
          });
          return;
        }

        // Stockout-resistant daily velocity per site
        const usDaily = usAvail <= 5
          ? Math.max(us14 / 14, us30 / 30, (p.vel || 0) * 0.85)
          : Math.max(us14 / 14, (us7 / 7) * 0.55 + (us14 / 14) * 0.45, us30 / 30);
        const caDaily = caAvail <= 5
          ? Math.max(ca14 / 14, ca30 / 30, (ca.vel || 0) * 0.85)
          : Math.max(ca14 / 14, (ca7 / 7) * 0.55 + (ca14 / 14) * 0.45, ca30 / 30);
        const totDaily = usDaily + caDaily;

        const phaseKey = dLeft > 70 ? 'promo' : 'ramp';
        const m = multTable[phaseKey][tier] || multTable[phaseKey].B;
        const peakMult = meta.isLong ? m.peakLong : m.peakShort;

        const predPromo = Math.round(totDaily * promoD * m.promo * scenFactor);
        const predRamp = Math.round(totDaily * rampD * m.ramp * scenFactor);
        const predPeak = Math.round(totDaily * peakD * peakMult * scenFactor);
        const predRemDemand = predPromo + predRamp + predPeak;

        const gap = predRemDemand - remSupply; // >0 shortage, <0 overstock
        const sellableRem = Math.min(predRemDemand, remSupply);
        const overstock = Math.max(0, remSupply - predRemDemand);

        const priceUs = (p.w.d30.prc || p.w.d14.prc || p.price || 17);
        const unitPreUs = (p.grade && p.grade.unitPre > 0) ? p.grade.unitPre : Math.max(2, priceUs * 0.35);
        const estNetUs = unitPreUs - priceUs * m.tacos;
        const estNetCaUsd = (ca.grade && ca.grade.unitPre > 0)
          ? (ca.grade.unitPre - (ca.price || priceUs * 1.4) * m.tacos) * CAD_USD
          : estNetUs * 0.95;
        const unitNetUsd = Math.round((estNetUs * usShare + estNetCaUsd * caShare) * 100) / 100;
        const cgUsd = (led && led.cgPriceRmb > 0 ? led.cgPriceRmb : 20) / USD_RMB;

        const realized30Usd = Math.round((p.w.d30.op || 0) + (ca.w.d30.op || 0) * CAD_USD);
        const gpCurUsd = Math.round(sellableRem * unitNetUsd);
        const gpUncapUsd = Math.round((unitNetUsd < 0 ? sellableRem : predRemDemand) * unitNetUsd);
        const riskUsd = Math.round(overstock * cgUsd);

        let actType = 'ok', actLabel = '✅ 备货健康', actCls = 'tag-ok', actHint = '按配比平稳发货，稳住转化即可';
        if (unitNetUsd < 0 || (tier === 'TRAP' && p.grade && p.grade.preAdM < 22)) {
          actType = 'reprice'; actLabel = '🚨 先提价再定'; actCls = 'tag-trap';
          actHint = '广告前裸毛仅' + (p.grade.preAdM || 0) + '%，按现价预计单件亏$' + Math.abs(unitNetUsd).toFixed(1) + '！先提价$2-$3，严禁追单';
        } else if (gap > Math.max(60, remSupply * 0.15)) {
          actType = 'reorder'; actLabel = dLeft >= 55 ? '🔴 立刻海运追单' : '🔴 缺口·快船/空派'; actCls = 'tag-dg';
          const sugAdd = Math.round(gap * 0.65 / 50) * 50 || Math.round(gap * 0.65);
          actHint = '缺口+' + gap + '件！建议首批追单' + sugAdd + '件（补足可多赚$' + Math.max(0, gpUncapUsd - gpCurUsd) + '）';
        } else if (overstock > Math.max(120, predRemDemand * 0.25)) {
          actType = 'over'; actLabel = '⚠️ 超备停补'; actCls = 'tag-wn';
          actHint = '预计溢余' + overstock + '件(货值$' + riskUsd + ')！严禁再补单，核查未开裁PO减量或加速出货';
        }

        rows.push({
          p: p, ca: ca, store: p.store, msku: p.msku, model: p.model, mNum: p.mNum, asin: p.asin, picUrl: '', cnName: '',
          principal: p.principal, seasonId: p.seasonId, seaName: meta.name, dLeft: dLeft, cutoffDate: cutInfo.cutoffDate,
          tier: tier, score: p.grade ? p.grade.score : 0, preAdM: p.grade ? (p.grade.preAdM || 0) : 0,
          totDaily: Math.round(totDaily * 10) / 10, us30: us30, ca30: ca30,
          purQty: purQty, remSupply: remSupply, unshipped: unshipped, localTot: localTot, waitQty: waitQty,
          usOnWay: usAvail + usInb, caOnWay: caAvail + caInb,
          promoD: promoD, rampD: rampD, peakD: peakD,
          predPromo: predPromo, predRamp: predRamp, predPeak: predPeak, predRemDemand: predRemDemand,
          gap: gap, overstock: overstock, isPrep: false, isPreListing: false,
          usPct: Math.round(usShare * 100), caPct: Math.round(caShare * 100), sendUs: sendUs, sendCa: sendCa,
          expTacos: Math.round(m.tacos * 100), unitNetUsd: unitNetUsd,
          realized30Usd: realized30Usd, gpCurUsd: gpCurUsd, gpUncapUsd: gpUncapUsd, riskUsd: riskUsd,
          actType: actType, actLabel: actLabel, actCls: actCls, actHint: actHint
        });
      });

      // Append already-purchased future-window SKUs that do not have an Amazon US listing yet (e.g. HM100148, IG100004-IG100008)
      ledger.forEach(function (r) {
        if (usedLed[r.code]) return;
        const meta = FC_SEASON_META[r.seasonId];
        if (!meta) return;
        if (S.fc.scope === 'future' && !FC_FUTURE_IDS[r.seasonId]) return;
        if (S.owner !== 'all' && r.principal !== S.owner) return;
        const uAvail = (r.us && r.us.avail) || 0, uInb = (r.us && r.us.inb) || 0;
        const cAvail = (r.ca && r.ca.avail) || 0, cInb = (r.ca && r.ca.inb) || 0;
        const localTot = r.localTotal || 0, waitQty = r.waitQty || 0;
        const remSupply = uAvail + uInb + cAvail + cInb + localTot + waitQty;
        if (remSupply <= 0) return;

        const cutInfo = fcNextCutoffDays(meta.mmdd, baseDate);
        const dLeft = cutInfo.days;
        if (dLeft <= 3 || dLeft > 260) return;

        const caShare = meta.baseCa;
        const usShare = 1 - caShare;
        const unshipped = localTot + waitQty;
        const sendUs = Math.round(unshipped * usShare);
        const sendCa = unshipped - sendUs;
        const store = /^IG/i.test(r.code) ? 'InGozen' : (r.store || 'Giga');

        rows.push({
          p: null, ca: null, store: store, msku: r.pickSku || r.code, model: r.code, mNum: r.sortNum || 999999,
          asin: r.asin || '', picUrl: r.picUrl || '', cnName: r.cnName || '',
          principal: r.principal || '未分配', seasonId: r.seasonId, seaName: meta.name, dLeft: dLeft, cutoffDate: cutInfo.cutoffDate,
          tier: 'PREP', score: null, preAdM: 0,
          totDaily: 0, us30: 0, ca30: 0,
          purQty: r.purQty || 0, remSupply: remSupply, unshipped: unshipped, localTot: localTot, waitQty: waitQty,
          usOnWay: uAvail + uInb, caOnWay: cAvail + cInb,
          promoD: 0, rampD: 0, peakD: 0,
          predPromo: 0, predRamp: 0, predPeak: 0, predRemDemand: 0,
          gap: 0, overstock: 0, isPrep: true, isPreListing: true,
          usPct: Math.round(usShare * 100), caPct: Math.round(caShare * 100), sendUs: sendUs, sendCa: sendCa,
          expTacos: 18, unitNetUsd: 0, realized30Usd: 0, gpCurUsd: 0, gpUncapUsd: 0, riskUsd: 0,
          actType: 'prep', actLabel: '📝 已采未建Listing', actCls: 'tag-n',
          actHint: '已采购 ' + (r.purQty || 0) + ' 件（工厂待到 ' + waitQty + ' · 国内仓 ' + localTot + '），建好Listing后首批按 US ' + Math.round(usShare * 100) + '% / CA ' + Math.round(caShare * 100) + '% 拆发'
        });
      });

      return { rows: rows, USD_RMB: USD_RMB, scenFactor: scenFactor };
    }

    function exportForecastCsv() {
      const m = buildForecastModel();
      const rows = m.rows.filter(function (r) {
        if (S.fc.sea !== 'all' && r.seasonId !== S.fc.sea) return false;
        if (S.fc.act !== 'all' && r.actType !== S.fc.act) return false;
        const q = S.fc.q.trim().toLowerCase();
        if (q && (r.msku + ' ' + r.model + ' ' + r.seaName + ' ' + r.principal + ' ' + r.store + ' ' + (r.cnName || '')).toLowerCase().indexOf(q) === -1) return false;
        return true;
      });
      const headers = ['店铺', 'MSKU', '编号', '负责人', '季节', '截单日', '剩余天数', '定级', '14d评分', '广告前裸毛(%)', '当前双站日销', '推广期预测', '爬坡期预测', '爆发期预测', '剩余总需求', '已采购总计', '当前剩余供给', '缺口(+)/溢余(-)', '推荐US占比(%)', '推荐CA占比(%)', '未发池总数(国内+待到)', '未发池发US件数', '未发池发CA件数', '预计单件净利($)', '现已下单预计毛利($)', '补足缺口满销毛利($)', '超备货值风险($)', '行动指令'];
      const escCsv = function (v) { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? ('"' + s.replace(/"/g, '""') + '"') : s; };
      const lines = [headers.join(',')].concat(rows.map(function (r) {
        return [r.store, r.msku, r.model, r.principal, r.seaName, r.cutoffDate, r.dLeft, r.tier, r.score == null ? '' : r.score, r.preAdM, r.totDaily, r.predPromo, r.predRamp, r.predPeak, r.predRemDemand, r.purQty, r.remSupply, r.gap, r.usPct, r.caPct, r.unshipped, r.sendUs, r.sendCa, r.unitNetUsd, r.gpCurUsd, r.gpUncapUsd, r.riskUsd, r.actLabel + '：' + r.actHint].map(escCsv).join(',');
      }));
      const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'goose-forecast-' + (S.fc.uncensored !== false ? 'uncensored-' : 'hist-') + S.fc.scen + '-' + todayStr() + '.csv';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      toast('✅ 已导出 ' + rows.length + ' 款美加拆仓与追单预测清单 CSV');
    }

    // ==================== 5B. NEW PRODUCT 7d/14d EARLY REACTION RESTOCK ADVISOR (v5.8) ====================
    // Grounded in 2026 Fall/Winter 51-SKU real US lifecycle medians aligned to ad/sales start week (W1=7d, W1-W2=14d)
    const FC_HIST_BENCH_2026 = {
      d7: [
        { tier: 'S',    cls: 'tag-ok',   lbl: '🔥 S级爆款胚',   vol: '23单 (3.3/天)', cvr: '13.1%', ctr: '2.03%', nat: '34%', tacos: '12%', prc: '$20.7', full: '1,250~2,300件', ref: 'HM100041 / HM100035' },
        { tier: 'A',    cls: 'tag-wn',   lbl: '⭐ A级潜力主力', vol: '5单 (0.7/天)',  cvr: '4.3%',  ctr: '1.96%', nat: '0%',  tacos: '40%', prc: '$20.0', full: '460~750件',     ref: 'HM100040 / HM100051' },
        { tier: 'TRAP', cls: 'tag-trap', lbl: '⚠️ 伪爆款预警',  vol: '9单 (1.3/天)',  cvr: '4.4%',  ctr: '0.42%', nat: '0%',  tacos: '高烧', prc: '$18.5', full: '毛利仅7%·禁追单', ref: 'HM100037 / HM100060' },
        { tier: 'B',    cls: 'tag-ac',   lbl: '🟡 B级常规观察', vol: '4单 (0.6/天)',  cvr: '4.9%',  ctr: '0.86%', nat: '5%',  tacos: '35%', prc: '$18.0', full: '180~260件',     ref: '小单试销控险' },
        { tier: 'C',    cls: 'tag-dg',   lbl: '🔴 C级弱反应',   vol: '≤4单',          cvr: '<5%',   ctr: '<0.8%', nat: '0%',  tacos: '>45%', prc: '$15.0', full: '<100件·止损',   ref: '不补单·清库' }
      ],
      d14: [
        { tier: 'S',    cls: 'tag-ok',   lbl: '🔥 S级爆款胚',   vol: '61单 (4.4/天)', cvr: '11.5%', ctr: '2.49%', nat: '56%', tacos: '17%', prc: '$20.7', full: '1,250~2,300件', ref: 'HM100041 / HM100035' },
        { tier: 'A',    cls: 'tag-wn',   lbl: '⭐ A级潜力主力', vol: '26单 (1.9/天)', cvr: '8.2%',  ctr: '1.69%', nat: '16%', tacos: '27%', prc: '$20.0', full: '460~750件',     ref: 'HM100040 / HM100051' },
        { tier: 'TRAP', cls: 'tag-trap', lbl: '⚠️ 伪爆款预警',  vol: '20单 (1.4/天)', cvr: '4.5%',  ctr: '1.04%', nat: '6%',  tacos: '46%', prc: '$18.5', full: '毛利仅7%·禁追单', ref: 'HM100037 / HM100060' },
        { tier: 'B',    cls: 'tag-ac',   lbl: '🟡 B级常规观察', vol: '13单 (0.9/天)', cvr: '4.8%',  ctr: '1.06%', nat: '14%', tacos: '37%', prc: '$18.0', full: '180~260件',     ref: '小单试销控险' },
        { tier: 'C',    cls: 'tag-dg',   lbl: '🔴 C级弱反应',   vol: '≤8单',          cvr: '<6.5%', ctr: '<1.2%', nat: '<8%', tacos: '>42%', prc: '$15.0', full: '<100件·止损',   ref: '不补单·清库' }
      ]
    };

    function evaluateEarlyReaction(inp) {
      const meta = FC_SEASON_META[inp.seasonId] || FC_SEASON_META.spring;
      const winDays = inp.winDays === 7 ? 7 : 14;
      const dLeft = Math.max(1, Number(inp.dLeft || 90));
      const scenFactor = Number(inp.scenFactor || 1);
      const unc = inp.uncensored !== false;
      const multTable = unc ? FC_TIER_MULT_UNCENSORED : FC_TIER_MULT_HIST;

      // 1. Season arrival lead-time demand factor (off-season launches have much lower baseline search volume!)
      let earlyFactor = 0.90, phaseLabel = '爬坡前夕(提前2~3月)';
      if (dLeft >= 130) { earlyFactor = 0.55; phaseLabel = '超早淡季(提前4.5月+)'; }
      else if (dLeft >= 90) { earlyFactor = 0.72; phaseLabel = '早期预热(提前3~4.5月)'; }
      else if (dLeft >= 60) { earlyFactor = 0.90; phaseLabel = '爬坡前夕(提前2~3月)'; }
      else { earlyFactor = 1.15; phaseLabel = '临近旺季(<60天)'; }

      const usVol = Math.max(0, Number(inp.usVol || 0));
      const caVol = Math.max(0, Number(inp.caVol || 0));
      const winVol = usVol + caVol;
      const sess = Math.max(0, Number(inp.sess || 0));
      const impr = Math.max(0, Number(inp.impr || 0));
      const ctr = Math.max(0, Number(inp.ctr || 0));
      const nat = Math.max(0, Math.min(100, Number(inp.nat || 0)));
      const tacos = Math.max(0, Number(inp.tacos || 0));
      const price = Math.max(0, Number(inp.price || 19.99));
      const usAvail = Math.max(0, Number(inp.usAvail != null ? inp.usAvail : 50));
      const curSupply = Math.max(0, Number(inp.curSupply || 0));

      // Effective pre-ad margin (fallback to cost estimate when profit report hasn't settled on brand-new SKU)
      let effPreM = Number(inp.preM || 0);
      let isEstMargin = false;
      if (effPreM === 0 && price > 5) {
        const c = Number(inp.cost || 3.5), s = Number(inp.sea || 0.6), f = Number(inp.fba || 4.5);
        effPreM = Math.round(((price * 0.85 - c - s - f) / price) * 1000) / 10;
        isEstMargin = true;
      }

      // Small-sample Bayesian shrinkage on CVR (prevents 2/3 sessions = 66.7% fake explosion)
      const rawCvr = Number(inp.rawCvr || 0);
      let effCvr = rawCvr;
      if (sess > 0) effCvr = Math.round((((usVol + 8 * 0.08) / (sess + 8)) * 100) * 10) / 10;
      else if (usVol < 5) effCvr = Math.min(rawCvr || 8, 11);

      const isLowSample = winVol < 3 && sess < 25 && impr < 2000;
      const isThinStock = usAvail <= 8 && usVol >= 3 && effCvr >= 11;

      // 2. 5-Dimension Early Reaction Score (0-100, calibrated to 2026 W1 / W1-W2 medians x earlyFactor)
      const sVolBench = winDays === 7 ? Math.max(8, Math.round(20 * earlyFactor)) : Math.max(18, Math.round(52 * earlyFactor));
      const aVolBench = winDays === 7 ? Math.max(3, Math.round(7 * earlyFactor)) : Math.max(8, Math.round(22 * earlyFactor));
      const adjVol = (usVol + caVol * 0.5) * (isThinStock ? 1.25 : 1.0);

      let volPts = 0;
      if (adjVol >= sVolBench) volPts = 28 + Math.min(4, ((adjVol / Math.max(1, sVolBench)) - 1) * 4);
      else if (adjVol >= aVolBench) volPts = 16 + 12 * ((adjVol - aVolBench) / Math.max(1, sVolBench - aVolBench));
      else volPts = 16 * (adjVol / Math.max(1, aVolBench));

      let cvrPts = 0;
      if (effCvr >= 15) cvrPts = 24;
      else if (effCvr >= 11.5) cvrPts = 20;
      else if (effCvr >= 8) cvrPts = 15;
      else if (effCvr >= 5) cvrPts = 9;
      else cvrPts = Math.max(0, (effCvr / 5) * 9);

      let ctrPts = 8;
      if (impr >= 200 || ctr > 0) {
        if (ctr >= 2.0) ctrPts = 16;
        else if (ctr >= 1.4) ctrPts = 13;
        else if (ctr >= 1.0) ctrPts = 9;
        else if (ctr >= 0.6) ctrPts = 5;
        else ctrPts = 1;
      }

      let mgnPts = 0;
      if (effPreM >= 40) mgnPts = 18;
      else if (effPreM >= 32) mgnPts = 15;
      else if (effPreM >= 25) mgnPts = 11;
      else if (effPreM >= 20) mgnPts = 6;
      else mgnPts = 0;

      let natPts = 5;
      if (winDays === 7) natPts = nat >= 25 ? 10 : nat >= 10 ? 7 : 5;
      else natPts = nat >= 40 ? 10 : nat >= 20 ? 8 : nat >= 10 ? 5 : 2;

      const score = isLowSample ? null : Math.min(100, Math.round(volPts + cvrPts + ctrPts + mgnPts + natPts));

      // 3. Tier & 2026 Historical Benchmark Match
      let earlyTier = 'B', tierLabel = '🟡 B级常规观察', tierCls = 'tag-ac', benchSku = '对标2026 B级常规款(小单控险)';
      const trapVolGate = winDays === 7 ? 8 : 16;
      const isThinMarginTrap = effPreM < 21;
      const isWeakTrafficTrap = winDays === 14 && impr >= 3000 && ctr > 0 && ctr < 0.85 && nat < 18;
      const isHighTacosTrap = winDays === 14 && tacos > 42 && nat < 15;

      if (isLowSample) {
        earlyTier = 'WAIT'; tierLabel = '🌱 数据积累中'; tierCls = 'tag-in';
        benchSku = '样本不足(需≥3单或≥25访客)';
      } else if (winVol >= trapVolGate && (isThinMarginTrap || isWeakTrafficTrap || isHighTacosTrap)) {
        earlyTier = 'TRAP'; tierLabel = '⚠️ 伪爆款/薄利'; tierCls = 'tag-trap';
        benchSku = '警示对标2026 HM100037/HM100060';
      } else if (score >= 74 && effPreM >= 25 && effCvr >= 9.5) {
        earlyTier = 'S'; tierLabel = '🔥 S级爆款胚'; tierCls = 'tag-ok';
        benchSku = meta.isLong ? '对标2026 S级 HM100041/HM100049' : '对标2026 S级 HM100035';
      } else if (score >= 56 && effPreM >= 22) {
        earlyTier = 'A'; tierLabel = '⭐ A级潜力主力'; tierCls = 'tag-wn';
        benchSku = '对标2026 A级 HM100040/HM100051';
      } else if (score >= 40) {
        earlyTier = 'B'; tierLabel = '🟡 B级常规观察'; tierCls = 'tag-ac';
        benchSku = '对标2026 B级常规款';
      } else {
        earlyTier = 'C'; tierLabel = '🔴 C级弱反应'; tierCls = 'tag-dg';
        benchSku = '对标2026 C级低效款(严禁追单)';
      }

      // 4. Blended Full-Season Recommended Qty (Historical 2026 Prior + 3-Stage Velocity Extrapolation)
      const histFullMap = meta.isLong
        ? { S: unc ? 2200 : 1750, A: unc ? 750 : 620, TRAP: 320, B: 240, C: 80, WAIT: 200 }
        : { S: unc ? 1550 : 1200, A: unc ? 560 : 460, TRAP: 260, B: 180, C: 60, WAIT: 150 };
      const fullSpan = meta.isLong ? 160 : 105;
      // Back-loaded seasonal curve: power 0.72 captures heavier demand in final 45 days
      const timeCapture = Math.max(0.28, Math.min(1.05, Math.pow(Math.min(dLeft, fullSpan) / fullSpan, 0.72)));
      const histRem = Math.round(histFullMap[earlyTier] * timeCapture * scenFactor);

      const peakD = Math.min(dLeft, meta.isLong ? 50 : 30);
      const rampD = Math.min(Math.max(0, dLeft - peakD), meta.isLong ? 54 : 35);
      const promoD = Math.max(0, dLeft - peakD - rampD);
      const mTier = multTable[dLeft > 70 ? 'promo' : 'ramp'][earlyTier === 'WAIT' ? 'B' : earlyTier] || multTable.promo.B;
      const peakMult = meta.isLong ? mTier.peakLong : mTier.peakShort;
      const winDaily = (winVol / winDays) * (isThinStock ? 1.25 : 1.0);
      const rawVelRem = Math.round(winDaily * (promoD * mTier.promo + rampD * mTier.ramp + peakD * peakMult) * scenFactor);
      const velRem = Math.max(Math.round(histRem * 0.40), Math.min(Math.round(histRem * 2.15), rawVelRem));

      const wHist = winDays === 7 ? 0.60 : 0.35;
      const wVel = 1 - wHist;
      const sugTotalQty = earlyTier === 'WAIT'
        ? Math.max(50, Math.round(histRem / 50) * 50)
        : Math.max(50, Math.round((histRem * wHist + velRem * wVel) / 50) * 50);

      // 5. Window Batch Lock Ratio & Supply-Chain Lead-Time Gate (Sea ~50-55d vs Air ~20-25d)
      let batchPct = 0;
      if (earlyTier === 'S') batchPct = winDays === 7 ? 0.55 : 0.85;
      else if (earlyTier === 'A') batchPct = winDays === 7 ? 0.50 : 0.75;
      else if (earlyTier === 'B') batchPct = winDays === 7 ? 0.45 : 0.60;

      const batchTargetQty = batchPct > 0 ? Math.max(50, Math.round((sugTotalQty * batchPct) / 50) * 50) : 0;
      const rawAdd = Math.max(0, batchTargetQty - curSupply);
      const seaWinLeft = dLeft - 55;
      const lastSeaDate = addDaysYMD(Math.max(0, seaWinLeft));

      let sugAddQty = 0, shipCode = 'wait', shipLabel = '', shipCls = 'tag-n', shipHint = '';
      if (earlyTier === 'WAIT') {
        shipCode = 'wait'; shipCls = 'tag-in'; shipLabel = '⏳ 跑满数据再定';
        shipHint = '起广样本偏小(' + winVol + '单/' + sess + '访客)，当前已有供给 ' + curSupply + ' 件，跑满7天且≥3单/25访客后再触发备货';
      } else if (earlyTier === 'TRAP') {
        shipCode = 'block'; shipCls = 'tag-trap'; shipLabel = '🚫 拦截追单·先提价/换图';
        shipHint = isThinMarginTrap
          ? ('裸毛仅 ' + effPreM + '% 过薄！严禁按单量盲目追单，先提价 $2~$3 保利后再看转化')
          : ('CTR(' + ctr + '%)或自然单(' + nat + '%)偏弱靠广告硬拉，先优化主图降TACoS再定追单');
      } else if (earlyTier === 'C') {
        shipCode = 'block'; shipCls = 'tag-dg'; shipLabel = '🛑 停止补单·控预算';
        shipHint = '起广 ' + winDays + ' 天反应偏弱(' + score + '分)，消化现有 ' + curSupply + ' 件供给，严禁新增采购';
      } else if (rawAdd <= 30) {
        shipCode = 'enough'; shipCls = 'tag-ok'; shipLabel = '✅ 现供覆盖' + Math.round(batchPct * 100) + '%目标';
        shipHint = '现供 ' + curSupply + ' 件 ≥ 阶段锁仓目标 ' + batchTargetQty + ' 件' + (winDays === 7 ? '；等满14天数据坐实再决定第二批' : '；按美加配比平稳发运即可');
      } else if (dLeft >= 60) {
        sugAddQty = Math.max(50, Math.round(rawAdd / 50) * 50);
        shipCode = 'sea'; shipCls = 'tag-dg'; shipLabel = '🚢 海运建议下单 +' + sugAddQty;
        shipHint = '距截单 ' + dLeft + ' 天，海运安全窗剩 ' + seaWinLeft + ' 天(最晚 ' + lastSeaDate.slice(5) + ' 前下单)；'
          + (winDays === 7 ? '7天先锁 ' + Math.round(batchPct * 100) + '% 首批，留45%等14天复核' : '14天反应坐实，锁足 ' + Math.round(batchPct * 100) + '% 主力备货');
      } else if (dLeft >= 35) {
        if (earlyTier === 'S' || (earlyTier === 'A' && effPreM >= 32)) {
          const capAir = Math.min(rawAdd, Math.round(sugTotalQty * 0.35));
          sugAddQty = Math.max(50, Math.round(capAir / 50) * 50);
          shipCode = 'air'; shipCls = 'tag-wn'; shipLabel = '✈️ 海运超时·仅空派 +' + sugAddQty;
          shipHint = '距截单仅 ' + dLeft + ' 天，海运(45-50天)已赶不上！仅因高裸毛(' + effPreM + '%)建议小批美森限时达/空派补洞，务必先核空派净利';
        } else {
          shipCode = 'late'; shipCls = 'tag-n'; shipLabel = '⏰ 海运超时·停下新单';
          shipHint = '距截单仅 ' + dLeft + ' 天，海运赶不上且毛利难覆盖空派，全力卖完现有 ' + curSupply + ' 件';
        }
      } else {
        shipCode = 'late'; shipCls = 'tag-n'; shipLabel = '🛑 <35天严禁新单';
        shipHint = '距截单仅 ' + dLeft + ' 天，任何补单均来不及起量，清空现有 ' + curSupply + ' 件库存';
      }

      // 6. US / CA Split for recommended new order
      const rawCaShare = winVol >= 8 ? (caVol / winVol) : meta.baseCa;
      const wB = Math.min(0.65, winVol / 100);
      const caShare = Math.max(0.15, Math.min(0.40, wB * rawCaShare + (1 - wB) * meta.baseCa));
      const usShare = 1 - caShare;
      const addUs = sugAddQty > 0 ? Math.round((sugAddQty * usShare) / 10) * 10 : 0;
      const addCa = Math.max(0, sugAddQty - addUs);

      return {
        winDays: winDays, dLeft: dLeft, earlyFactor: earlyFactor, phaseLabel: phaseLabel,
        usVol: usVol, caVol: caVol, winVol: winVol, sess: sess, impr: impr,
        ctr: ctr, rawCvr: rawCvr, effCvr: effCvr, nat: nat, tacos: tacos,
        effPreM: effPreM, isEstMargin: isEstMargin, isLowSample: isLowSample, isThinStock: isThinStock,
        sVolBench: sVolBench, aVolBench: aVolBench,
        score: score, bd: { vol: Math.round(volPts), cvr: Math.round(cvrPts), ctr: Math.round(ctrPts), mgn: Math.round(mgnPts), nat: Math.round(natPts) },
        earlyTier: earlyTier, tierLabel: tierLabel, tierCls: tierCls, benchSku: benchSku,
        histRem: histRem, velRem: velRem, sugTotalQty: sugTotalQty, batchPct: Math.round(batchPct * 100),
        batchTargetQty: batchTargetQty, curSupply: curSupply, sugAddQty: sugAddQty,
        seaWinLeft: seaWinLeft, lastSeaDate: lastSeaDate,
        shipCode: shipCode, shipLabel: shipLabel, shipCls: shipCls, shipHint: shipHint,
        usPct: Math.round(usShare * 100), caPct: Math.round(caShare * 100), addUs: addUs, addCa: addCa
      };
    }

    function buildNewProductReactionModel() {
      const scenFactor = S.fc.scen === 'cons' ? 0.75 : S.fc.scen === 'opt' ? 1.30 : 1.00;
      const unc = S.fc.uncensored !== false;
      const baseDate = (DATA && DATA.baseDate) || todayStr();
      const usProds = (DATA && DATA.us && DATA.us.products) || [];
      const caProds = (DATA && DATA.ca && DATA.ca.products) || [];
      const ledger = (DATA && DATA.inventoryLedger) || [];

      const ledByAsin = {}, ledByCode = {};
      ledger.forEach(function (r) {
        if (r.asin) ledByAsin[r.asin] = r;
        if (r.code) ledByCode[r.code] = r;
      });
      const caByKey = {}, caByStoreModel = {};
      caProds.forEach(function (p) {
        caByKey[p.store + ':' + p.asin] = p;
        const smk = p.store + ':' + p.model;
        if (!caByStoreModel[smk] || (p.w.d30.vol || 0) > (caByStoreModel[smk].w.d30.vol || 0)) caByStoreModel[smk] = p;
      });

      const usedLed = {};
      const sortedUs = usProds.filter(function (p) {
        if (S.owner !== 'all' && p.principal !== S.owner) return false;
        if (!FC_SEASON_META[p.seasonId]) return false;
        const st = p.launchStage || 'prep';
        if (st === 'prep') return false;
        const isFuture = Boolean((p.fw && p.fw.f27) || FC_FUTURE_IDS[p.seasonId]);
        if (!isFuture && p.store !== 'InGozen') return false;
        if (S.fc.earlyScope === 'new14') return st === 'd7' || st === 'd14';
        if (S.fc.earlyScope === 'active30') return st === 'd7' || st === 'd14' || st === 'd30';
        return true;
      }).sort(function (a, b) {
        return (b.w.d14.vol || 0) - (a.w.d14.vol || 0) || (b.w.d14.impr || 0) - (a.w.d14.impr || 0);
      });

      const rows = [];
      sortedUs.forEach(function (p) {
        const meta = FC_SEASON_META[p.seasonId];
        if (!meta) return;
        const cutInfo = fcNextCutoffDays(meta.mmdd, baseDate);
        const dLeft = cutInfo.days;
        if (dLeft <= 3 || dLeft > 265) return;

        const ca = caByKey[p.store + ':' + p.asin] || (!usedLed[p.model] ? caByStoreModel[p.store + ':' + p.model] : null)
          || { w: { d7: { vol: 0 }, d14: { vol: 0 }, d30: { vol: 0 } }, avail: 0, inb: 0 };
        let led = ledByAsin[p.asin] || (!usedLed[p.model] ? ledByCode[p.model] : null);
        if (led && usedLed[led.code]) led = null;
        if (led) usedLed[led.code] = true;

        const purQty = led ? (led.purQty || 0) : 0;
        const localTot = led ? (led.localTotal || 0) : 0;
        const waitQty = led ? (led.waitQty || 0) : 0;
        const usAvail = p.avail || 0, usInb = p.inb || 0;
        const caAvail = ca.avail || 0, caInb = ca.inb || 0;
        const remSupply = usAvail + usInb + caAvail + caInb + localTot + waitQty;

        const st = p.launchStage || 'd14';
        const winDays = S.fc.earlyWin === 'd7' ? 7 : S.fc.earlyWin === 'd14' ? 14 : (st === 'd7' ? 7 : 14);
        const wKey = winDays === 7 ? 'd7' : 'd14';
        const uw = (p.w && p.w[wKey]) || {};
        const cw = (ca.w && ca.w[wKey]) || {};
        const preM = uw.preM || (p.w && p.w.d14 && p.w.d14.preM) || (p.w && p.w.d30 && p.w.d30.preM) || (p.grade && p.grade.preAdM) || 0;
        const prc = uw.prc || (p.w && p.w.d30 && p.w.d30.prc) || p.price || 19.99;

        const ev = evaluateEarlyReaction({
          winDays: winDays,
          usVol: uw.vol || 0, caVol: cw.vol || 0,
          sess: uw.sess || 0, impr: uw.impr || 0,
          ctr: uw.ctr || 0, rawCvr: uw.cvr || 0,
          nat: uw.nat || 0, tacos: uw.tacos || 0,
          preM: preM, price: prc,
          cost: p.unitPur || p.cost || 3.5, sea: p.unitLog || p.sea || 0.6, fba: p.unitFba || 4.5,
          usAvail: usAvail, curSupply: remSupply,
          seasonId: p.seasonId, dLeft: dLeft, cutoffDate: cutInfo.cutoffDate,
          scenFactor: scenFactor, uncensored: unc, isInGozen: p.store === 'InGozen'
        });

        const stageBadge = st === 'd7' ? '🌱 7天首测' : st === 'd14' ? '⚡ 14天定级' : st === 'd30' ? '🚀 15-30天爬坡' : '📊 稳定期';
        const stageCls = st === 'd7' ? 'tag-in' : st === 'd14' ? 'tag-ac' : st === 'd30' ? 'tag-wn' : 'tag-n';
        const activeMeta = (p.adStartDate ? ('起广 ' + p.adStartDate.slice(5)) : '曝光启量')
          + (st === 'd7' ? (' · 近7d占' + (p.imprR7 || 0) + '%') : st === 'd14' ? (' · 近14d占' + (p.imprR14 || 0) + '%') : (' · 已广~' + (p.adDaysActive || 20) + '天'));

        rows.push({
          p: p, store: p.store, msku: p.msku, model: p.model, mNum: p.mNum, asin: p.asin,
          principal: p.principal, seasonId: p.seasonId, seaName: meta.name,
          dLeft: dLeft, cutoffDate: cutInfo.cutoffDate,
          launchStage: st, stageBadge: stageBadge, stageCls: stageCls, activeMeta: activeMeta,
          usAvail: usAvail, usInb: usInb, caOnWay: caAvail + caInb, localTot: localTot, waitQty: waitQty, purQty: purQty,
          d7Vol: (p.w.d7.vol || 0) + (ca.w.d7.vol || 0), d14Vol: (p.w.d14.vol || 0) + (ca.w.d14.vol || 0),
          ev: ev
        });
      });

      return { rows: rows };
    }

    function exportEarlyReactionCsv() {
      const m = buildNewProductReactionModel();
      const q = S.fc.earlyQ.trim().toLowerCase();
      const rows = m.rows.filter(function (r) {
        if (S.fc.earlySea !== 'all' && r.seasonId !== S.fc.earlySea) return false;
        if (S.fc.earlyTier !== 'all' && r.ev.earlyTier !== S.fc.earlyTier) return false;
        if (S.fc.earlyShip !== 'all' && r.ev.shipCode !== S.fc.earlyShip) return false;
        if (q && (r.msku + ' ' + r.model + ' ' + r.seaName + ' ' + r.principal + ' ' + r.store).toLowerCase().indexOf(q) === -1) return false;
        return true;
      });
      const headers = ['店铺', 'MSKU', '负责人', '季节', '截单日', '距截单(天)', '季节阶段', '起广阶段', '评估窗口(天)', '窗口双站单量', 'US访客', '校准CVR(%)', 'CTR(%)', '自然单(%)', '裸毛(%)', '早筛分', '反应定级', '2026历史对标', '建议全季备货', '阶段锁仓目标', '当前总供给', '本次建议下单', '补US', '补CA', '物流与交期建议', '行动明细'];
      const escCsv = function (v) { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? ('"' + s.replace(/"/g, '""') + '"') : s; };
      const lines = [headers.join(',')].concat(rows.map(function (r) {
        const e = r.ev;
        return [r.store, r.msku, r.principal, r.seaName, r.cutoffDate, r.dLeft, e.phaseLabel, r.stageBadge + '(' + r.activeMeta + ')', e.winDays, e.winVol, e.sess, e.effCvr, e.ctr, e.nat, e.effPreM, e.score == null ? '' : e.score, e.tierLabel, e.benchSku, e.sugTotalQty, e.batchTargetQty, e.curSupply, e.sugAddQty, e.addUs, e.addCa, e.shipLabel, e.shipHint].map(escCsv).join(',');
      }));
      const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'goose-new-product-7d14d-restock-' + todayStr() + '.csv';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      toast('✅ 已导出 ' + rows.length + ' 款新品 7/14 天反应备货建议 CSV');
    }

    function renderFcSimOutputHtml() {
      const sim = S.fc.sim;
      const meta = FC_SEASON_META[sim.seasonId] || FC_SEASON_META.spring;
      const cutInfo = fcNextCutoffDays(meta.mmdd, (DATA && DATA.baseDate) || todayStr());
      const scenFactor = S.fc.scen === 'cons' ? 0.75 : S.fc.scen === 'opt' ? 1.30 : 1.00;
      const ev = evaluateEarlyReaction({
        winDays: Number(sim.winDays) === 14 ? 14 : 7,
        usVol: Number(sim.vol) || 0, caVol: 0,
        sess: Number(sim.sess) || 0, impr: Math.max(500, Math.round((Number(sim.sess) || 0) / Math.max(0.005, (Number(sim.ctr) || 1.2) / 100))),
        ctr: Number(sim.ctr) || 0, rawCvr: (Number(sim.sess) > 0 ? Math.round((Number(sim.vol) / Number(sim.sess)) * 1000) / 10 : 10),
        nat: Number(sim.nat) || 0, tacos: Number(sim.tacos) || 0,
        preM: Number(sim.preM) || 0, price: Number(sim.price) || 19.99,
        usAvail: 50, curSupply: Number(sim.curSupply) || 0,
        seasonId: sim.seasonId, dLeft: cutInfo.days, cutoffDate: cutInfo.cutoffDate,
        scenFactor: scenFactor, uncensored: S.fc.uncensored !== false
      });
      return '<div style="margin-top:10px;padding:12px 14px;border-radius:10px;background:#F8FAFC;border:1px solid #E2E8F0;display:flex;flex-wrap:wrap;gap:14px;align-items:center;justify-content:space-between">'
        + '<div style="min-width:240px"><div class="row-w" style="gap:6px"><span class="tag ' + ev.tierCls + '" style="font-size:12.5px">' + ev.tierLabel + (ev.score != null ? (' · ' + ev.score + '分') : '') + '</span>'
        + '<span class="tag tag-n">' + esc(meta.name) + ' · 剩' + ev.dLeft + '天(' + cutInfo.cutoffDate.slice(5) + ')</span>'
        + '<span class="sub">' + esc(ev.phaseLabel) + ' (折算系数 ' + ev.earlyFactor + 'x)</span></div>'
        + '<div class="sub" style="margin-top:5px">' + esc(ev.benchSku) + ' ｜ ' + ev.winDays + '天S门槛≥' + ev.sVolBench + '单 · A门槛≥' + ev.aVolBench + '单 ｜ 校准CVR ' + ev.effCvr + '%</div></div>'
        + '<div class="tnum" style="display:flex;gap:18px;flex-wrap:wrap;align-items:center">'
        + '<div><div class="sub">建议全季备货</div><div class="b" style="font-size:17px">' + ev.sugTotalQty.toLocaleString() + ' 件</div><div class="sub">历史' + ev.histRem + ' / 外推' + ev.velRem + '</div></div>'
        + '<div><div class="sub">阶段锁仓(' + ev.batchPct + '%)</div><div class="b" style="font-size:17px">' + ev.batchTargetQty.toLocaleString() + ' 件</div><div class="sub">现供 ' + ev.curSupply.toLocaleString() + ' 件</div></div>'
        + '<div><div class="sub">本次建议下单</div><div class="b ' + (ev.sugAddQty > 0 ? 'td' : 'tok') + '" style="font-size:19px">' + (ev.sugAddQty > 0 ? ('+' + ev.sugAddQty.toLocaleString() + ' 件') : '0 件 (暂不加单)') + '</div>'
        + (ev.sugAddQty > 0 ? ('<div class="sub">US <b style="color:#2563EB">' + ev.addUs + '</b> / CA <b style="color:#DC2626">' + ev.addCa + '</b></div>') : '') + '</div>'
        + '<div style="max-width:270px"><span class="tag ' + ev.shipCls + '">' + esc(ev.shipLabel) + '</span><div class="sub" style="margin-top:4px">' + esc(ev.shipHint) + '</div></div>'
        + '</div></div>';
    }

    function onFcSimInput(key, val) {
      if (key === 'seasonId') S.fc.sim[key] = val;
      else S.fc.sim[key] = val === '' ? 0 : Number(val);
      const box = document.getElementById('fcSimOut');
      if (box) box.innerHTML = renderFcSimOutputHtml();
    }

    function rForecastEarlyReaction(modeBar, prebuiltModel) {
      const m = prebuiltModel || buildNewProductReactionModel();
      const allRows = m.rows;
      const isUnc = S.fc.uncensored !== false;

      const seaCnt = {};
      const tierCnt = { S: 0, A: 0, B: 0, TRAP: 0, C: 0, WAIT: 0 };
      let kpiS = 0, kpiAddTot = 0, kpiAddSku = 0, kpiSeaAdd = 0, kpiAirAdd = 0, kpiBlock = 0, kpiWait = 0;
      allRows.forEach(function (r) {
        if (!seaCnt[r.seasonId]) seaCnt[r.seasonId] = { id: r.seasonId, name: r.seaName, dLeft: r.dLeft, n: 0, add: 0, sN: 0 };
        seaCnt[r.seasonId].n++;
        seaCnt[r.seasonId].add += r.ev.sugAddQty;
        if (r.ev.earlyTier === 'S') { seaCnt[r.seasonId].sN++; kpiS++; }
        if (tierCnt[r.ev.earlyTier] !== undefined) tierCnt[r.ev.earlyTier]++;
        if (r.ev.sugAddQty > 0) {
          kpiAddTot += r.ev.sugAddQty; kpiAddSku++;
          if (r.ev.shipCode === 'sea') kpiSeaAdd += r.ev.sugAddQty;
          else if (r.ev.shipCode === 'air') kpiAirAdd += r.ev.sugAddQty;
        }
        if (r.ev.shipCode === 'block') kpiBlock++;
        if (r.ev.shipCode === 'wait') kpiWait++;
      });

      const q = S.fc.earlyQ.trim().toLowerCase();
      const fil = allRows.filter(function (r) {
        if (S.fc.earlySea !== 'all' && r.seasonId !== S.fc.earlySea) return false;
        if (S.fc.earlyTier !== 'all' && r.ev.earlyTier !== S.fc.earlyTier) return false;
        if (S.fc.earlyShip !== 'all' && r.ev.shipCode !== S.fc.earlyShip) return false;
        if (q && (r.msku + ' ' + r.model + ' ' + r.seaName + ' ' + r.principal + ' ' + r.store).toLowerCase().indexOf(q) === -1) return false;
        return true;
      }).sort(function (a, b) {
        if (S.fc.earlySort === 'score_desc') return (b.ev.score == null ? -1 : b.ev.score) - (a.ev.score == null ? -1 : a.ev.score) || b.ev.winVol - a.ev.winVol;
        if (S.fc.earlySort === 'dleft_asc') return a.dLeft - b.dLeft || b.ev.sugAddQty - a.ev.sugAddQty;
        if (S.fc.earlySort === 'vol_desc') return b.ev.winVol - a.ev.winVol || (b.ev.score || 0) - (a.ev.score || 0);
        if (S.fc.earlySort === 'num') return a.mNum - b.mNum;
        // Default: actionable restock qty first, then S/A score, then TRAP/WAIT
        const rank = function (x) { return x.ev.sugAddQty > 0 ? 0 : x.ev.earlyTier === 'TRAP' ? 1 : x.ev.earlyTier === 'WAIT' ? 2 : 3; };
        return rank(a) - rank(b) || b.ev.sugAddQty - a.ev.sugAddQty || (b.ev.score == null ? -1 : b.ev.score) - (a.ev.score == null ? -1 : a.ev.score);
      });

      // Controls bar
      const ctl = '<div class="row-b">'
        + '<div class="row-w">'
        + '<div class="pills">'
        + '<button class="pill ' + (S.fc.earlyScope === 'new14' ? 'on-ac' : '') + '" onclick="S.fc.earlyScope=\'new14\';render()">🌱 仅看7/14天新起广</button>'
        + '<button class="pill ' + (S.fc.earlyScope === 'active30' ? 'on-ac' : '') + '" onclick="S.fc.earlyScope=\'active30\';render()">🚀 近30天起量新品</button>'
        + '<button class="pill ' + (S.fc.earlyScope === 'future_all' ? 'on' : '') + '" onclick="S.fc.earlyScope=\'future_all\';render()">全部在售窗口新品</button></div>'
        + '<div class="seg" style="width:238px">'
        + '<button class="seg-b ' + (S.fc.earlyWin === 'auto' ? 'on' : '') + '" onclick="S.fc.earlyWin=\'auto\';render()">自动(7/14天)</button>'
        + '<button class="seg-b ' + (S.fc.earlyWin === 'd7' ? 'on' : '') + '" onclick="S.fc.earlyWin=\'d7\';render()">统一看7天</button>'
        + '<button class="seg-b ' + (S.fc.earlyWin === 'd14' ? 'on' : '') + '" onclick="S.fc.earlyWin=\'d14\';render()">统一看14天</button></div>'
        + '<label class="pill ' + (isUnc ? 'on-dg' : '') + '" style="cursor:pointer" title="开启后S/A按不断货满销曲线备货"><input type="checkbox" style="display:none" ' + (isUnc ? 'checked' : '') + ' onchange="S.fc.uncensored=this.checked;render()"/> 🔥 不断货还原</label>'
        + '</div>'
        + '<div class="row-w">'
        + '<button class="btn btn-sm ' + (S.fc.earlySimOpen ? 'btn-p' : 'btn-soft') + '" onclick="S.fc.earlySimOpen=!S.fc.earlySimOpen;render()">🧮 新测款手动试算器</button>'
        + '<button class="btn btn-sm ' + (S.fc.earlyBenchOpen ? 'btn-p' : 'btn-soft') + '" onclick="S.fc.earlyBenchOpen=!S.fc.earlyBenchOpen;render()">📚 2026历史51款基准</button>'
        + '<input data-fk="fc_eq" class="ctl" style="width:125px;padding:4px 8px" value="' + esc(S.fc.earlyQ) + '" oninput="onSearchInp(function(){S.fc.earlyQ=event.target.value})" oncompositionend="window._ime=false;S.fc.earlyQ=this.value;render()" placeholder="搜编号/MSKU..." />'
        + '<button class="btn btn-sm btn-p" onclick="exportEarlyReactionCsv()">⬇ 导出建议CSV</button>'
        + '</div></div>';

      // Top 4 KPI cards
      const kpis = '<div class="g4">'
        + '<div class="card c-pad"><div class="sub">🔥 7/14天早筛 · S级爆款胚 / A潜力</div><div class="b tnum tok" style="font-size:22px;margin-top:4px">' + kpiS + ' 款S胚 <span class="sub">/ ' + tierCnt.A + ' 款A级</span></div><div class="sub" style="margin-top:4px">当前范围共 <b>' + allRows.length + '</b> 款有广告/页面数据新品（双店铺）</div></div>'
        + '<div class="card c-pad"><div class="sub">📦 本次建议立即下单/追单总量</div><div class="b tnum td" style="font-size:22px;margin-top:4px">+' + kpiAddTot.toLocaleString() + ' 件 <span class="sub">(' + kpiAddSku + '款)</span></div><div class="sub" style="margin-top:4px">已扣在库+在途+国内仓+工厂待到；7天锁55%首批 / 14天锁85%主力</div></div>'
        + '<div class="card c-pad"><div class="sub">🚢 季节到达时间 · 物流方式拆解</div><div class="b tnum tt" style="font-size:20px;margin-top:4px">海运 ' + kpiSeaAdd.toLocaleString() + ' <span class="sub">/ 空派 ' + kpiAirAdd.toLocaleString() + '</span></div><div class="sub" style="margin-top:4px">≥60天走海运(55天红线) · 35~59天仅高毛利S/A小批空派</div></div>'
        + '<div class="card c-pad"><div class="sub">🛡️ 风险拦截（伪爆款 & 弱反应 & 数据未满）</div><div class="b tnum tw" style="font-size:22px;margin-top:4px">' + kpiBlock + ' 款禁追单 <span class="sub">/ ' + kpiWait + ' 款蓄水</span></div><div class="sub" style="margin-top:4px">⚠️ 伪爆款 <b>' + tierCnt.TRAP + '</b> 款 · 🔴 止损 <b>' + tierCnt.C + '</b> 款（严防薄利爆单亏钱）</div></div></div>';

      // Collapsible 2026 Historical Reference Benchmark Card
      const benchCard = S.fc.earlyBenchOpen ? (function () {
        const mkTbl = function (title, list) {
          return '<div style="flex:1;min-width:340px"><div class="b" style="font-size:12.5px;margin-bottom:6px">' + title + '</div>'
            + '<table class="ct" style="font-size:11.5px"><thead><tr><th>定级</th><th>US单量中位</th><th>CVR</th><th>CTR</th><th>自然单</th><th>全季双站实销</th><th>2026标杆</th></tr></thead><tbody>'
            + list.map(function (x) {
                return '<tr><td><span class="tag ' + x.cls + '">' + x.lbl + '</span></td><td class="tnum b">' + x.vol + '</td><td class="tnum">' + x.cvr + '</td><td class="tnum">' + x.ctr + '</td><td class="tnum">' + x.nat + '</td><td class="tnum">' + x.full + '</td><td class="sub">' + x.ref + '</td></tr>';
              }).join('') + '</tbody></table></div>';
        };
        return '<div class="card c-pad" style="background:#FFFDF7;border-color:#FDE68A">'
          + '<div class="row-b" style="margin-bottom:8px"><div class="b" style="font-size:13.5px">📚 2026 秋冬 51 款实测早筛基准 &amp; 季节提前量校准公式</div>'
          + '<button class="btn btn-sm" onclick="S.fc.earlyBenchOpen=false;render()">收起</button></div>'
          + '<div class="sub" style="margin-bottom:10px;line-height:1.6">① <b>季节提前量折算</b>：距截单 ≥130天(超早淡季)单量门槛 ×<b>0.55</b>，90~129天 ×<b>0.72</b>，60~89天 ×<b>0.90</b>，&lt;60天(旺季) ×<b>1.15</b>，防止淡季错杀春季S胚或旺季误判顺风单。② <b>贝叶斯融合防噪</b>：7天按「60%历史基准+40%速度外推」并先锁<b>55%首批</b>；14天按「35%历史+65%外推」锁足<b>85%主力仓</b>。③ <b>交期红线</b>：距截单≥60天走海运，35~59天海运已来不及仅允许高裸毛(≥32%)S/A小批空派，&lt;35天严禁新下单。</div>'
          + '<div style="display:flex;gap:14px;flex-wrap:wrap">'
          + mkTbl('🌱 开启广告首 7 天 (W1) 2026实测中位', FC_HIST_BENCH_2026.d7)
          + mkTbl('⚡ 开启广告前 14 天 (W1–W2) 2026实测中位', FC_HIST_BENCH_2026.d14)
          + '</div></div>';
      })() : '';

      // Collapsible Interactive Manual New-SKU Simulator
      const simCard = S.fc.earlySimOpen ? (function () {
        const sim = S.fc.sim;
        const seaOpts = Object.keys(FC_SEASON_META).map(function (k) {
          return '<option value="' + k + '"' + (sim.seasonId === k ? ' selected' : '') + '>' + FC_SEASON_META[k].name + ' (截单 ' + FC_SEASON_META[k].mmdd + ')</option>';
        }).join('');
        return '<div class="card c-pad" style="border-color:#93C5FD;background:#F8FBFF">'
          + '<div class="row-b" style="margin-bottom:8px"><div class="b" style="font-size:13.5px">🧮 新测款 7/14 天备货数量手动试算器（输入任意刚起广新品数据，秒出备货与物流建议）</div>'
          + '<button class="btn btn-sm" onclick="S.fc.earlySimOpen=false;render()">收起</button></div>'
          + '<div class="row-w" style="gap:10px">'
          + '<div><div class="sub">目标季节</div><select class="ctl" style="padding:4px 8px" onchange="onFcSimInput(\'seasonId\',this.value)">' + seaOpts + '</select></div>'
          + '<div><div class="sub">已起广窗口</div><select class="ctl" style="padding:4px 8px" onchange="onFcSimInput(\'winDays\',this.value)"><option value="7"' + (Number(sim.winDays) === 7 ? ' selected' : '') + '>首 7 天 (W1)</option><option value="14"' + (Number(sim.winDays) === 14 ? ' selected' : '') + '>前 14 天 (W1-W2)</option></select></div>'
          + '<div><div class="sub">窗口单量(单)</div><input type="number" class="ctl" style="width:76px;padding:4px 7px" value="' + sim.vol + '" oninput="onFcSimInput(\'vol\',this.value)"/></div>'
          + '<div><div class="sub">US访客(Sessions)</div><input type="number" class="ctl" style="width:86px;padding:4px 7px" value="' + sim.sess + '" oninput="onFcSimInput(\'sess\',this.value)"/></div>'
          + '<div><div class="sub">主图CTR(%)</div><input type="number" step="0.1" class="ctl" style="width:74px;padding:4px 7px" value="' + sim.ctr + '" oninput="onFcSimInput(\'ctr\',this.value)"/></div>'
          + '<div><div class="sub">广告前裸毛(%)</div><input type="number" step="1" class="ctl" style="width:78px;padding:4px 7px" value="' + sim.preM + '" oninput="onFcSimInput(\'preM\',this.value)"/></div>'
          + '<div><div class="sub">自然单(%)</div><input type="number" step="1" class="ctl" style="width:72px;padding:4px 7px" value="' + sim.nat + '" oninput="onFcSimInput(\'nat\',this.value)"/></div>'
          + '<div><div class="sub">TACoS(%)</div><input type="number" step="1" class="ctl" style="width:72px;padding:4px 7px" value="' + sim.tacos + '" oninput="onFcSimInput(\'tacos\',this.value)"/></div>'
          + '<div><div class="sub">当前总供给(件)</div><input type="number" step="10" class="ctl" style="width:86px;padding:4px 7px" value="' + sim.curSupply + '" oninput="onFcSimInput(\'curSupply\',this.value)"/></div>'
          + '</div>'
          + '<div id="fcSimOut">' + renderFcSimOutputHtml() + '</div></div>';
      })() : '';

      // Season countdown chips + Tier / Shipping filter bar
      const seaList = Object.keys(seaCnt).map(function (k) { return seaCnt[k]; }).sort(function (a, b) { return a.dLeft - b.dLeft; });
      const seaBar = seaList.length ? ('<div class="pills" style="flex-wrap:wrap">'
        + '<button class="pill ' + (S.fc.earlySea === 'all' ? 'on' : '') + '" onclick="S.fc.earlySea=\'all\';render()">全部季节 <span class="pcnt">' + allRows.length + '</span></button>'
        + seaList.map(function (st) {
            const shipHint = st.dLeft >= 60 ? ('海运剩' + (st.dLeft - 55) + 'd') : st.dLeft >= 35 ? '仅空派窗' : '截单倒计时';
            return '<button class="pill ' + (S.fc.earlySea === st.id ? 'on-ac' : '') + '" onclick="S.fc.earlySea=(S.fc.earlySea===\'' + st.id + '\'?\'all\':\'' + st.id + '\');render()">'
              + esc(st.name) + ' <span class="sub">剩' + st.dLeft + 'd·' + shipHint + '</span> <span class="pcnt">' + st.n + '</span>'
              + (st.add > 0 ? (' <b class="td">+' + st.add + '</b>') : '') + '</button>';
          }).join('') + '</div>') : '';

      const filBar = '<div class="rubric-bar"><div class="pills">'
        + '<button class="pill ' + (S.fc.earlyTier === 'all' ? 'on' : '') + '" onclick="S.fc.earlyTier=\'all\';render()">全部反应 ' + allRows.length + '</button>'
        + '<button class="pill ' + (S.fc.earlyTier === 'S' ? 'on-ac' : '') + '" onclick="S.fc.earlyTier=(S.fc.earlyTier===\'S\'?\'all\':\'S\');render()">🔥 S爆款胚 <span class="pcnt">' + tierCnt.S + '</span></button>'
        + '<button class="pill ' + (S.fc.earlyTier === 'A' ? 'on-ac' : '') + '" onclick="S.fc.earlyTier=(S.fc.earlyTier===\'A\'?\'all\':\'A\');render()">⭐ A潜力 <span class="pcnt">' + tierCnt.A + '</span></button>'
        + '<button class="pill ' + (S.fc.earlyTier === 'TRAP' ? 'on-dg' : '') + '" onclick="S.fc.earlyTier=(S.fc.earlyTier===\'TRAP\'?\'all\':\'TRAP\');render()">⚠️ 伪爆款拦截 <span class="pcnt">' + tierCnt.TRAP + '</span></button>'
        + '<button class="pill ' + (S.fc.earlyTier === 'B' ? 'on' : '') + '" onclick="S.fc.earlyTier=(S.fc.earlyTier===\'B\'?\'all\':\'B\');render()">🟡 B观察 <span class="pcnt">' + tierCnt.B + '</span></button>'
        + '<button class="pill ' + (S.fc.earlyTier === 'C' ? 'on-dg' : '') + '" onclick="S.fc.earlyTier=(S.fc.earlyTier===\'C\'?\'all\':\'C\');render()">🔴 C止损 <span class="pcnt">' + tierCnt.C + '</span></button>'
        + '<button class="pill ' + (S.fc.earlyTier === 'WAIT' ? 'on' : '') + '" onclick="S.fc.earlyTier=(S.fc.earlyTier===\'WAIT\'?\'all\':\'WAIT\');render()">🌱 蓄水未满 <span class="pcnt">' + tierCnt.WAIT + '</span></button>'
        + '</div><div class="row-w">'
        + '<select class="ctl" style="padding:3px 8px;font-size:12px" onchange="S.fc.earlyShip=this.value;render()">'
        + '<option value="all"' + (S.fc.earlyShip === 'all' ? ' selected' : '') + '>全部交期指令</option>'
        + '<option value="sea"' + (S.fc.earlyShip === 'sea' ? ' selected' : '') + '>🚢 建议海运补单</option>'
        + '<option value="air"' + (S.fc.earlyShip === 'air' ? ' selected' : '') + '>✈️ 仅空派/美森补洞</option>'
        + '<option value="enough"' + (S.fc.earlyShip === 'enough' ? ' selected' : '') + '>✅ 现供已覆阶段目标</option>'
        + '<option value="block"' + (S.fc.earlyShip === 'block' ? ' selected' : '') + '>🚫 拦截/停止补单</option>'
        + '<option value="wait"' + (S.fc.earlyShip === 'wait' ? ' selected' : '') + '>⏳ 跑满数据再定</option></select>'
        + '<select class="ctl" style="padding:3px 8px;font-size:12px" onchange="S.fc.earlySort=this.value;render()">'
        + '<option value="add_desc"' + (S.fc.earlySort === 'add_desc' ? ' selected' : '') + '>按建议下单量降序</option>'
        + '<option value="score_desc"' + (S.fc.earlySort === 'score_desc' ? ' selected' : '') + '>按7/14天早筛分</option>'
        + '<option value="vol_desc"' + (S.fc.earlySort === 'vol_desc' ? ' selected' : '') + '>按窗口单量降序</option>'
        + '<option value="dleft_asc"' + (S.fc.earlySort === 'dleft_asc' ? ' selected' : '') + '>按截单临近排序</option>'
        + '<option value="num"' + (S.fc.earlySort === 'num' ? ' selected' : '') + '>按编号升序</option></select>'
        + '</div></div>';

      // Main Table
      const tbl = '<div class="card" style="overflow:hidden"><div class="tw"><table class="ct"><thead><tr>'
        + '<th>新品 SKU / 起广状态</th>'
        + '<th>7/14天早期反应实测</th>'
        + '<th>早筛定级 &amp; 2026历史对标</th>'
        + '<th>季节倒计时 &amp; 备货总量推算</th>'
        + '<th>本次建议下单 &amp; 美加拆仓</th>'
        + '<th>物流交期门控 &amp; 操作</th>'
        + '</tr></thead><tbody>'
        + (fil.map(function (r) {
          const e = r.ev;
          const shopBadge = r.store === 'InGozen' ? '<span class="tag tag-in" style="margin-right:4px">InGozen</span>' : '';
          const clickAttr = 'openDrawer(\'' + r.store + ':US:' + r.asin + '\')';
          const imgHtml = imgT(r.asin, 40, !r.p.hasMainImg);
          const thinBadge = e.isThinStock ? ' <span class="tag tag-wn" title="当前FBA可售≤8件且高转化，已做限速补偿">薄库限速</span>' : '';
          const estBadge = e.isEstMargin ? '<span class="sub">(估)</span>' : '';
          const addBadge = e.sugAddQty > 0
            ? ('<div class="b td" style="font-size:15px">+' + e.sugAddQty.toLocaleString() + ' 件</div>'
              + '<div class="sub">补 <b style="color:#2563EB">US ' + e.addUs + '</b> / <b style="color:#DC2626">CA ' + e.addCa + '</b></div>'
              + '<div class="alloc-bar" style="margin-top:3px"><div class="alloc-us" style="width:' + e.usPct + '%"></div><div class="alloc-ca" style="width:' + e.caPct + '%"></div></div>')
            : ('<div class="b ' + (e.shipCode === 'enough' ? 'tok' : 'muted') + '">0 件（暂不新下单）</div>'
              + '<div class="sub">现供 ' + e.curSupply.toLocaleString() + ' 件' + (e.batchTargetQty > 0 ? (' / 目标 ' + e.batchTargetQty) : '') + '</div>');

          return '<tr>'
            + '<td><div class="row-w" style="flex-wrap:nowrap;gap:9px;cursor:pointer" onclick="' + clickAttr + '">' + imgHtml
            + '<div><div class="b">' + shopBadge + esc(r.msku) + ' <span class="tag ' + r.stageCls + '">' + r.stageBadge + '</span></div>'
            + '<div class="sub">' + esc(r.principal) + ' · ' + esc(r.activeMeta) + thinBadge + '</div></div></div></td>'
            + '<td class="tnum" style="min-width:175px"><div><span class="tag tag-n">' + e.winDays + '天窗</span> <b>' + e.winVol + '单</b> <span class="sub">(7d:' + r.d7Vol + ' → 14d:' + r.d14Vol + ')</span></div>'
            + '<div class="sub" style="margin-top:3px">CVR <b>' + e.effCvr + '%</b>' + (e.sess > 0 ? ('(' + e.sess + '访)') : '') + ' · CTR <b>' + e.ctr + '%</b></div>'
            + '<div class="sub">自然 <b>' + e.nat + '%</b> · 裸毛 <b class="' + (e.effPreM < 21 ? 'td' : e.effPreM >= 35 ? 'tok' : '') + '">' + e.effPreM + '%</b>' + estBadge + ' · TAC ' + e.tacos + '%</div></td>'
            + '<td style="min-width:175px"><div><span class="tag ' + e.tierCls + '">' + e.tierLabel + (e.score != null ? (' ' + e.score + '分') : '') + '</span></div>'
            + '<div class="sub" style="margin-top:3px">' + esc(e.benchSku) + '</div>'
            + '<div class="sub tnum">' + e.winDays + 'd基准: S≥' + e.sVolBench + '单 · A≥' + e.aVolBench + '单 <span title="季节提前量折算系数">(' + e.earlyFactor + 'x)</span></div></td>'
            + '<td class="tnum" style="min-width:175px"><div><b>' + esc(r.seaName) + '</b> · 剩<b class="' + (r.dLeft < 60 ? 'td' : 'tt') + '">' + r.dLeft + '天</b> <span class="sub">(' + r.cutoffDate.slice(5) + ')</span></div>'
            + '<div class="sub" style="margin-top:3px">建议全季备货 <b>' + e.sugTotalQty.toLocaleString() + '件</b> <span class="sub">(锁' + e.batchPct + '%=' + e.batchTargetQty + ')</span></div>'
            + '<div class="sub">现总供给 <b>' + e.curSupply.toLocaleString() + '</b> <span class="sub">(美在库' + r.usAvail + '/途' + r.usInb + '·加' + r.caOnWay + '·未发' + (r.localTot + r.waitQty) + ')</span></div></td>'
            + '<td class="tnum" style="min-width:130px">' + addBadge + '</td>'
            + '<td style="max-width:235px"><span class="tag ' + e.shipCls + '">' + esc(e.shipLabel) + '</span>'
            + '<div class="sub" style="margin-top:3px;line-height:1.45">' + esc(e.shipHint) + '</div>'
            + '<div style="margin-top:5px"><button class="btn btn-sm btn-soft" onclick="' + clickAttr + '">详情</button> '
            + '<button class="btn btn-sm" onclick="quickLog(\'' + r.store + '\',\'US\',\'' + r.asin + '\',\'货件跟进\',\'' + jsq(r.msku + ' [' + e.winDays + 'd早筛 ' + e.tierLabel + '] ' + e.shipLabel + (e.sugAddQty > 0 ? (' (US ' + e.addUs + '/CA ' + e.addCa + ')') : '') + '：' + e.shipHint) + '\')">+待办</button></div></td>'
            + '</tr>';
        }).join('') || '<tr><td colspan="6" class="empty">当前筛选条件下暂无刚起广新品（可点上方「🚀 近30天起量新品」或「全部在售窗口新品」扩大查看，或打开「🧮 新测款手动试算器」）</td></tr>')
        + '</tbody></table></div></div>';

      return '<div class="stack">' + modeBar + ctl + kpis + benchCard + simCard + seaBar + filBar + tbl + '</div>';
    }

    function rForecast() {
      const earlyModelQuick = buildNewProductReactionModel();
      const earlyAddCnt = earlyModelQuick.rows.filter(function (r) { return r.ev.sugAddQty > 0; }).length;
      const modeBar = '<div class="card c-pad" style="padding:10px 14px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px">'
        + '<div class="pills">'
        + '<button class="pill ' + (S.fc.mode !== 'early' ? 'on-ac' : '') + '" style="font-size:13px;padding:6px 14px" onclick="S.fc.mode=\'full\';render()">📊 全季供需与美加拆仓推演</button>'
        + '<button class="pill ' + (S.fc.mode === 'early' ? 'on-ac' : '') + '" style="font-size:13px;padding:6px 14px" onclick="S.fc.mode=\'early\';render()">🌱 新品反应备货建议 (7/14天起广) <span class="pcnt">' + earlyModelQuick.rows.length + '</span>' + (earlyAddCnt > 0 ? (' <b class="td" style="margin-left:3px">· ' + earlyAddCnt + '款需补</b>') : '') + '</button>'
        + '</div>'
        + '<div class="sub">' + (S.fc.mode === 'early' ? '对标2026历史51款 W1(7d)/W1-W2(14d) 实测中位 · 结合季节截单倒计时与海运(55d)/空派(25d)交期给备货量' : '全季三阶段单量推演 · 体检已采备货缺口/超备与未发池双站拆仓') + '</div>'
        + '</div>';
      if (S.fc.mode === 'early') return rForecastEarlyReaction(modeBar, earlyModelQuick);

      const m = buildForecastModel();
      const allRows = m.rows, fx = m.USD_RMB;
      const seaStats = {};
      const actCnt = { reorder: 0, over: 0, ok: 0, reprice: 0, prep: 0 };
      allRows.forEach(function (r) {
        if (!seaStats[r.seasonId]) seaStats[r.seasonId] = { id: r.seasonId, name: r.seaName, dLeft: r.dLeft, n: 0, prepN: 0, pur: 0, sup: 0, dem: 0, sh: 0, ov: 0, gpCur: 0, gpUncap: 0 };
        const st = seaStats[r.seasonId];
        st.n++;
        if (r.isPrep) st.prepN++;
        st.pur += r.purQty; st.sup += r.remSupply; st.dem += r.predRemDemand;
        if (r.gap > 0) st.sh += r.gap; else st.ov += (-r.gap);
        st.gpCur += r.gpCurUsd; st.gpUncap += r.gpUncapUsd;
        if (actCnt[r.actType] !== undefined) actCnt[r.actType]++;
      });

      const q = S.fc.q.trim().toLowerCase();
      const fil = allRows.filter(function (r) {
        if (S.fc.sea !== 'all' && r.seasonId !== S.fc.sea) return false;
        if (S.fc.act !== 'all' && r.actType !== S.fc.act) return false;
        if (q && (r.msku + ' ' + r.model + ' ' + r.seaName + ' ' + r.principal + ' ' + r.store + ' ' + (r.cnName || '')).toLowerCase().indexOf(q) === -1) return false;
        return true;
      }).sort(function (a, b) {
        if (S.fc.sort === 'num') return a.mNum - b.mNum;
        if (a.isPrep !== b.isPrep) return a.isPrep ? 1 : -1;
        if (S.fc.sort === 'shortage') return b.gap - a.gap || b.remSupply - a.remSupply;
        if (S.fc.sort === 'over') return b.overstock - a.overstock || b.remSupply - a.remSupply;
        if (S.fc.sort === 'score') return (b.score == null ? -1 : b.score) - (a.score == null ? -1 : a.score) || b.remSupply - a.remSupply;
        return b.gpUncapUsd - a.gpUncapUsd || b.remSupply - a.remSupply;
      });

      // Totals for currently filtered view
      let tPur = 0, tSup = 0, tDem = 0, tSh = 0, tOv = 0, tUnship = 0, tSendU = 0, tSendC = 0, tReal30 = 0, tGpCur = 0, tGpUncap = 0, tRisk = 0;
      fil.forEach(function (r) {
        tPur += r.purQty; tSup += r.remSupply; tDem += r.predRemDemand;
        if (r.gap > 0) tSh += r.gap; else tOv += (-r.gap);
        tUnship += r.unshipped; tSendU += r.sendUs; tSendC += r.sendCa;
        tReal30 += r.realized30Usd; tGpCur += r.gpCurUsd; tGpUncap += r.gpUncapUsd; tRisk += r.riskUsd;
      });
      const totCurFull = tReal30 + tGpCur;
      const totUncapFull = tReal30 + tGpUncap;
      const uPctAll = tUnship > 0 ? Math.round(tSendU / tUnship * 100) : 75;
      const cPctAll = 100 - uPctAll;
      const fWan = function (usd) { return '¥' + (usd * fx / 10000).toFixed(1) + '万'; };
      const isUnc = S.fc.uncensored !== false;

      // Controls bar
      const ctl = '<div class="row-b">'
        + '<div class="row-w"><div class="seg" style="width:256px">'
        + '<button class="seg-b ' + (S.fc.scen === 'cons' ? 'on' : '') + '" onclick="S.fc.scen=\'cons\';render()">保守 0.75x</button>'
        + '<button class="seg-b ' + (S.fc.scen === 'base' ? 'on' : '') + '" onclick="S.fc.scen=\'base\';render()">基准 1.0x</button>'
        + '<button class="seg-b ' + (S.fc.scen === 'opt' ? 'on' : '') + '" onclick="S.fc.scen=\'opt\';render()">乐观 1.3x</button></div>'
        + '<label class="pill ' + (isUnc ? 'on-dg' : '') + '" style="cursor:pointer" title="2026圣诞/万圣S级均在节前1个月断货，截断22%-38%峰值需求；开启后仅上调S/A峰值，B/C/TRAP不变"><input type="checkbox" style="display:none" ' + (isUnc ? 'checked' : '') + ' onchange="S.fc.uncensored=this.checked;render()"/> 🔥 不断货还原 (S+30% / A+15%)</label>'
        + '<div class="pills">'
        + '<button class="pill ' + (S.fc.scope === 'future' ? 'on-ac' : '') + '" onclick="S.fc.scope=\'future\';S.fc.sea=\'all\';render()">🌸 未来窗口期</button>'
        + '<button class="pill ' + (S.fc.scope === 'all' ? 'on' : '') + '" onclick="S.fc.scope=\'all\';S.fc.sea=\'all\';render()">全部季节</button></div></div>'
        + '<div class="row-w">'
        + '<select class="ctl" style="padding:4px 8px" onchange="S.fc.sort=this.value;render()">'
        + '<option value="gp_uncap"' + (S.fc.sort === 'gp_uncap' ? ' selected' : '') + '>按满销预计毛利</option>'
        + '<option value="shortage"' + (S.fc.sort === 'shortage' ? ' selected' : '') + '>按缺口追单优先</option>'
        + '<option value="over"' + (S.fc.sort === 'over' ? ' selected' : '') + '>按超备溢余降序</option>'
        + '<option value="score"' + (S.fc.sort === 'score' ? ' selected' : '') + '>按14天定级分</option>'
        + '<option value="num"' + (S.fc.sort === 'num' ? ' selected' : '') + '>按编号升序</option></select>'
        + '<input data-fk="fc_q" class="ctl" style="width:130px;padding:4px 8px" value="' + esc(S.fc.q) + '" oninput="onSearchInp(function(){S.fc.q=event.target.value})" oncompositionend="window._ime=false;S.fc.q=this.value;render()" placeholder="搜编号/MSKU..." />'
        + '<button class="btn btn-sm btn-p" onclick="exportForecastCsv()">⬇ 导出拆仓/追单CSV</button></div></div>';

      // Top 4 KPI cards
      const kpis = '<div class="g4">'
        + '<div class="card c-pad"><div class="sub">💰 按现已下单可售 · 全季总毛利</div><div class="b tnum tok" style="font-size:22px;margin-top:4px">' + fWan(totCurFull) + ' <span class="sub">($' + totCurFull.toLocaleString() + ')</span></div><div class="sub" style="margin-top:4px">含近30天已落袋 ' + fWan(tReal30) + ' · 扣压货风险(' + fWan(tRisk) + ')后 <b>' + fWan(totCurFull - tRisk) + '</b></div></div>'
        + '<div class="card c-pad"><div class="sub">🚀 补足S/A缺口 · 满销预计总毛利</div><div class="b tnum tt" style="font-size:22px;margin-top:4px">' + fWan(totUncapFull) + ' <span class="sub">($' + totUncapFull.toLocaleString() + ')</span></div><div class="sub" style="margin-top:4px">追单可多赚 <b class="tok">+' + fWan(Math.max(0, tGpUncap - tGpCur)) + '</b>（已自动剔除亏钱伪爆款）</div></div>'
        + '<div class="card c-pad"><div class="sub">📦 剩余总供给 vs 预测剩余需求</div><div class="b tnum" style="font-size:22px;margin-top:4px">' + tSup.toLocaleString() + ' <span class="sub">/ 需 ' + tDem.toLocaleString() + '件</span></div><div class="sub" style="margin-top:4px">缺口 <b class="td">+' + tSh.toLocaleString() + '件</b> · 超备溢余 <b class="tw">-' + tOv.toLocaleString() + '件</b>（含筹备供给）</div></div>'
        + '<div class="card c-pad"><div class="sub">🌎 手头未发池 (' + tUnship.toLocaleString() + '件) 双站精准拆仓</div><div class="b tnum" style="font-size:19px;margin-top:4px"><span style="color:#2563EB">US ' + tSendU.toLocaleString() + '</span> <span class="sub">/</span> <span style="color:#DC2626">CA ' + tSendC.toLocaleString() + '</span></div>'
        + '<div class="alloc-bar"><div class="alloc-us" style="width:' + uPctAll + '%"></div><div class="alloc-ca" style="width:' + cPctAll + '%"></div></div>'
        + '<div class="sub" style="margin-top:4px">实发配比 <b>US ' + uPctAll + '% / CA ' + cPctAll + '%</b>（已含Giga+InGozen及未建Listing采购池）</div></div></div>';

      // Season structural mismatch cards
      const seaList = Object.keys(seaStats).map(function (k) { return seaStats[k]; }).sort(function (a, b) { return a.dLeft - b.dLeft; });
      const seaCards = seaList.length ? ('<div class="g' + Math.min(4, Math.max(2, seaList.length)) + '">' + seaList.map(function (st) {
        const netDiff = st.dem - st.sup;
        const badge = st.dem === 0 ? '<span class="tag tag-in">筹备 ' + st.prepN + '款</span>'
          : netDiff > 150 ? '<span class="tag tag-dg">缺口 +' + st.sh + '</span>'
          : netDiff < -150 ? '<span class="tag tag-wn">超备 -' + st.ov + '</span>'
          : '<span class="tag tag-ok">基本匹配</span>';
        return '<button class="gcard ' + (S.fc.sea === st.id ? 'on' : '') + '" onclick="S.fc.sea=(S.fc.sea===\'' + st.id + '\'?\'all\':\'' + st.id + '\');render()">'
          + '<div class="row-b"><b style="font-size:13px">' + esc(st.name) + ' (' + st.n + '款)</b>' + badge + '</div>'
          + '<div class="sub tnum" style="margin-top:5px">剩<b>' + st.dLeft + '天</b>截单 · 供给 <b>' + st.sup.toLocaleString() + '</b> / 推演需 <b>' + st.dem.toLocaleString() + '</b></div>'
          + '<div class="sub tnum" style="margin-top:2px">' + (st.prepN > 0 ? ('含筹备/未建 ' + st.prepN + '款 · ') : '') + '满销 <b class="tt">' + fWan(st.gpUncap) + '</b></div></button>';
      }).join('') + '</div>') : '';

      // Action filter pills
      const actBar = '<div class="rubric-bar"><div class="pills">'
        + '<button class="pill ' + (S.fc.act === 'all' ? 'on' : '') + '" onclick="S.fc.act=\'all\';render()">全部 ' + allRows.length + '</button>'
        + '<button class="pill ' + (S.fc.act === 'reorder' ? 'on-dg' : '') + '" onclick="S.fc.act=(S.fc.act===\'reorder\'?\'all\':\'reorder\');render()">🔴 需追单 <span class="pcnt">' + actCnt.reorder + '</span></button>'
        + '<button class="pill ' + (S.fc.act === 'over' ? 'on-ac' : '') + '" onclick="S.fc.act=(S.fc.act===\'over\'?\'all\':\'over\');render()">⚠️ 超备刹车 <span class="pcnt">' + actCnt.over + '</span></button>'
        + '<button class="pill ' + (S.fc.act === 'ok' ? 'on-ac' : '') + '" onclick="S.fc.act=(S.fc.act===\'ok\'?\'all\':\'ok\');render()">✅ 健康匹配 <span class="pcnt">' + actCnt.ok + '</span></button>'
        + '<button class="pill ' + (S.fc.act === 'reprice' ? 'on-dg' : '') + '" onclick="S.fc.act=(S.fc.act===\'reprice\'?\'all\':\'reprice\');render()">🚨 薄利先提价 <span class="pcnt">' + actCnt.reprice + '</span></button>'
        + '<button class="pill ' + (S.fc.act === 'prep' ? 'on-ac' : '') + '" onclick="S.fc.act=(S.fc.act===\'prep\'?\'all\':\'prep\');render()">📦 筹备/未建Listing <span class="pcnt">' + actCnt.prep + '</span></button>'
        + '</div><div class="sub">图例：<span style="color:#64748B">■ 推广期</span> · <span style="color:#D97706">■ 爬坡期</span> · <span style="color:#059669">■ 爆发期</span> ｜ 双店铺全量拉取</div></div>';

      const tbl = '<div class="card" style="overflow:hidden"><div class="tw"><table class="ct"><thead><tr>'
        + '<th>SKU / 季节 / 截单</th>'
        + '<th>分阶段单量预测 (推/爬/爆)</th>'
        + '<th>已下单备货体检</th>'
        + '<th>美加拆仓分配 (未发池)</th>'
        + '<th>单件净利 &amp; 总毛利预测</th>'
        + '<th>行动指令</th>'
        + '</tr></thead><tbody>'
        + (fil.map(function (r) {
          const shopBadge = r.store === 'InGozen' ? '<span class="tag tag-in" style="margin-right:4px">InGozen</span>' : '';
          const clickAttr = r.asin ? ('openDrawer(\'' + r.store + ':US:' + r.asin + '\')') : ('openPoDrawer(\'' + jsq(r.model) + '\')');
          const imgHtml = r.asin ? imgT(r.asin, 40, r.p && !r.p.hasMainImg) : skuImgT('', r.picUrl, 40, r.model.slice(-3), r.cnName || r.model);
          const scCls = r.tier === 'TRAP' ? 'tag-trap' : r.tier === 'S' ? 'tag-ok' : r.tier === 'A' ? 'tag-wn' : r.tier === 'C' ? 'tag-dg' : r.tier === 'PREP' ? 'tag-n' : 'tag-ac';
          const scoreBadge = '<span class="tag ' + scCls + '">' + r.tier + (r.score != null ? (' ' + r.score + '分') : '') + '</span>';

          let stageCell = '', auditCell = '', gpCell = '';
          if (r.isPrep) {
            stageCell = '<td class="tnum" style="min-width:175px"><div class="b muted">' + (r.isPreListing ? '尚未建亚马逊Listing' : '待起量自动推演') + '</div>'
              + '<div class="sub">' + (r.isPreListing ? esc((r.cnName || r.model).slice(0, 22)) : ('近30d双站 ' + (r.us30 + r.ca30) + '单（≥5单启动曲线）')) + '</div></td>';
            auditCell = '<td class="tnum"><div><span class="b tt">已备 ' + r.remSupply + ' 件</span></div>'
              + '<div class="sub">已采 ' + r.purQty + ' · 工厂待到 ' + r.waitQty + '</div>'
              + '<div class="sub">美加在库/途 ' + (r.usOnWay + r.caOnWay) + ' · 国内仓 ' + r.localTot + '</div></td>';
            gpCell = '<td class="tnum"><div class="sub">' + (r.realized30Usd ? ('近30d毛利 $' + r.realized30Usd) : '待起量后测算全季毛利') + '</div>'
              + '<div class="sub">先按季节配比首批铺货</div></td>';
          } else {
            const totSt = Math.max(1, r.predRemDemand);
            const pW = Math.round(r.predPromo / totSt * 100);
            const rW = Math.round(r.predRamp / totSt * 100);
            const kW = Math.max(0, 100 - pW - rW);
            const gapHtml = r.gap > 0
              ? '<span class="b td">+缺 ' + r.gap + ' 件</span>'
              : '<span class="b ' + (r.overstock > 120 ? 'tw' : 'tok') + '">余 ' + r.overstock + ' 件</span>';
            stageCell = '<td class="tnum" style="min-width:175px"><div><b>' + r.predRemDemand.toLocaleString() + '件</b> <span class="sub">(现日销 ' + r.totDaily + '/天)</span></div>'
              + '<div class="sub">推<b>' + r.predPromo + '</b> / 爬<b>' + r.predRamp + '</b> / 爆<b>' + r.predPeak + '</b></div>'
              + '<div class="stage-bar"><div class="stage-p" style="width:' + pW + '%"></div><div class="stage-r" style="width:' + rW + '%"></div><div class="stage-k" style="width:' + kW + '%"></div></div></td>';
            auditCell = '<td class="tnum"><div>' + gapHtml + '</div><div class="sub">已采 ' + r.purQty + ' · 剩供 <b>' + r.remSupply + '</b></div><div class="sub">美加在库/途 ' + (r.usOnWay + r.caOnWay) + ' · 未发 ' + r.unshipped + '</div></td>';
            gpCell = '<td class="tnum"><div class="b ' + (r.gpCurUsd >= 0 ? 'tok' : 'td') + '">现供 $' + r.gpCurUsd.toLocaleString() + ' <span class="sub">(' + fWan(r.gpCurUsd) + ')</span></div>'
              + '<div class="sub">满销 <b>$' + r.gpUncapUsd.toLocaleString() + '</b> · 单净 <b>$' + r.unitNetUsd.toFixed(1) + '</b> (TAC ' + r.expTacos + '%)</div>'
              + (r.riskUsd > 300 ? ('<div class="sub tw">压货货值风险 ~$' + r.riskUsd.toLocaleString() + '</div>') : '') + '</td>';
          }

          return '<tr>'
            + '<td><div class="row-w" style="flex-wrap:nowrap;gap:9px;cursor:pointer" onclick="' + clickAttr + '">' + imgHtml
            + '<div><div class="b">' + shopBadge + esc(r.msku) + ' ' + scoreBadge + '</div>'
            + '<div class="sub">' + esc(r.seaName) + ' · 剩<b>' + r.dLeft + '天</b>(' + r.cutoffDate.slice(5) + ')' + (r.preAdM ? (' · 裸毛' + r.preAdM + '%') : '') + '</div></div></div></td>'
            + stageCell + auditCell
            + '<td class="tnum" style="min-width:145px"><div>配比 <b style="color:#2563EB">US ' + r.usPct + '%</b> / <b style="color:#DC2626">CA ' + r.caPct + '%</b></div>'
            + '<div class="sub">未发(' + r.unshipped + ') → 发U <b style="color:#2563EB">' + r.sendUs + '</b> · 发C <b style="color:#DC2626">' + r.sendCa + '</b></div>'
            + '<div class="alloc-bar"><div class="alloc-us" style="width:' + r.usPct + '%"></div><div class="alloc-ca" style="width:' + r.caPct + '%"></div></div></td>'
            + gpCell
            + '<td style="max-width:225px"><span class="tag ' + r.actCls + '">' + esc(r.actLabel) + '</span><div class="sub" style="margin-top:3px">' + esc(r.actHint) + '</div>'
            + '<div style="margin-top:5px"><button class="btn btn-sm btn-soft" onclick="' + clickAttr + '">' + (r.asin ? '详情' : '采购单') + '</button>'
            + (r.asin ? (' <button class="btn btn-sm" onclick="quickLog(\'' + r.store + '\',\'US\',\'' + r.asin + '\',\'货件跟进\',\'' + jsq(r.msku + ' ' + r.actLabel + '：' + r.actHint + '（未发池发US ' + r.sendUs + '/CA ' + r.sendCa + '）') + '\')">+待办</button>') : '') + '</div></td>'
            + '</tr>';
        }).join('') || '<tr><td colspan="6" class="empty">当前筛选条件下暂无产品</td></tr>') + '</tbody></table></div></div>';

      return '<div class="stack">' + modeBar + ctl + kpis + seaCards + actBar + tbl + '</div>';
    }

