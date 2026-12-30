    // ==================== 4.5 PROFIT ANOMALY MONITOR & FBM PROFIT BREAKDOWN (7 / 14 / 30d) ====================
    function calcFbmProductMetrics(p, wk, fcfg) {
      const wObj = p && p.w && p.w[wk];
      const fbm = wObj && wObj.fbm;
      if (!fbm || !(fbm.mfnV > 0)) return null;
      const isCa = p.site === 'CA';
      const perKg = Number(isCa ? fcfg.caPerKg : fcfg.usPerKg) || (isCa ? 105 : 90);
      const regRmb = Number(isCa ? fcfg.caRegRmb : fcfg.usRegRmb) || (isCa ? 20 : 18);
      const packRmb = Number(fcfg.packRmb != null ? fcfg.packRmb : 2);
      const shipAdjRmb = Number(fcfg.shipAdjRmb || 0);
      const fx = Number(isCa ? fcfg.cadRate : fcfg.usdRate) || (isCa ? 4.8 : 6.7);
      const targetM = Number(fcfg.targetMarginPct != null ? fcfg.targetMarginPct : 15);
      const weightG = Number(p.weightG || 140);
      const formulaRmb = Math.round(((weightG / 1000) * perKg + regRmb + packRmb) * 100) / 100;
      const histSum = (typeof DATA !== 'undefined' && DATA && DATA.fbmHistSummary) ? DATA.fbmHistSummary : null;
      const siteHistFloor = Number(isCa ? (histSum && histSum.CA ? histSum.CA.unitRmb : 32.17) : (histSum && histSum.US ? histSum.US.unitRmb : 37.16)) || (isCa ? 32.17 : 37.16);
      const useHist = fcfg.shipMode !== 'formula';
      let baseShipRmb = formulaRmb;
      let shipSrcLabel = '毛重公式';
      let shipSrcIsReal = false;
      if (useHist) {
        if (Number(p.fbmHistUnitRmb || 0) > 0) {
          baseShipRmb = Number(p.fbmHistUnitRmb);
          shipSrcIsReal = true;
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
      const fbmRev = Number(fbm.fbmRev || 0);
      const useRealAd = fcfg.adMode !== 'prorate';
      const adSpend = Math.round(Number(
        useRealAd
          ? (fbm.realFbmSpend != null ? fbm.realFbmSpend : fbm.fbmSpend)
          : (fbm.proRatedSpend != null ? fbm.proRatedSpend : fbm.fbmSpend)
      ) * 100) / 100;
      const adSrcLabel = fbm.pure
        ? '纯FBM全额'
        : useRealAd
          ? (fbm.fbmAdCamps > 0 ? ('实测-FBM(' + fbm.fbmAdCamps + '活动)') : (adSpend > 0 ? '实测-FBM广告' : '未开FBM广告'))
          : '全ASIN分摊';

      let preAdProfit = 0, netProfit = 0;
      if (fbm.pure) {
        preAdProfit = Math.round((fbm.lxGp - shipDeductCur + Number(fbm.totSpend || 0)) * 100) / 100;
        netProfit = Math.round((preAdProfit - adSpend) * 100) / 100;
      } else {
        preAdProfit = Math.round((fbmRev - fbm.fbmComm - fbm.mfnPur - shipDeductCur - fbm.fbmRef) * 100) / 100;
        netProfit = Math.round((preAdProfit - adSpend) * 100) / 100;
      }
      const preAdMarginPct = fbmRev > 0 ? Math.round((preAdProfit / fbmRev) * 1000) / 10 : 0;
      const netMarginPct = fbmRev > 0 ? Math.round((netProfit / fbmRev) * 1000) / 10 : 0;
      const fbmTacosPct = fbmRev > 0 ? Math.round((adSpend / fbmRev) * 1000) / 10 : 0;
      const shipSharePct = fbmRev > 0 ? Math.round((shipDeductCur / fbmRev) * 1000) / 10 : 0;
      const maxSafeTacosPct = Math.max(0, Math.round((preAdMarginPct - targetM) * 10) / 10);
      const tacosOverPct = Math.round((fbmTacosPct - maxSafeTacosPct) * 10) / 10;
      const unitRev = fbm.mfnV > 0 ? Math.round((fbmRev / fbm.mfnV) * 100) / 100 : 0;
      const unitPreAd = fbm.mfnV > 0 ? Math.round((preAdProfit / fbm.mfnV) * 100) / 100 : 0;
      const unitNet = fbm.mfnV > 0 ? Math.round((netProfit / fbm.mfnV) * 100) / 100 : 0;
      const maxSafeCpa = Math.max(0, Math.round((unitPreAd - unitRev * (targetM / 100)) * 100) / 100);
      const actualCpa = fbm.mfnV > 0 ? Math.round((adSpend / fbm.mfnV) * 100) / 100 : 0;

      let status = 'ok', tag = '🟢 FBM健康', sev = 1, advice = '';
      if (netMarginPct < 0) {
        status = 'loss'; tag = '🔴 FBM实亏'; sev = 4;
        if (preAdMarginPct < 8) {
          advice = '按' + shipSrcLabel + '扣运费(¥' + unitFbmRmb.toFixed(1) + '/件占' + shipSharePct + '%)后裸毛仅 ' + preAdMarginPct + '%，单靠控广告难扭亏，建议提价/加买家运费或转FBA。';
        } else {
          advice = '广告前裸毛 ' + preAdMarginPct + '%，但当前 -FBM 广告 TACoS ' + fbmTacosPct + '% 已击穿盈亏线，立刻降竞价/否高耗词，单单广告压至 ' + p.sym + maxSafeCpa.toFixed(2) + ' 内。';
        }
      } else if (netMarginPct < targetM && tacosOverPct > 1.5) {
        status = 'ad_over'; tag = '🟠 广告超红线'; sev = 3;
        advice = '广告 TACoS ' + fbmTacosPct + '% 超保' + targetM + '%红线(上限 ' + maxSafeTacosPct + '%) +' + tacosOverPct + '%，压低 CPC 或缩减泛词预算，控单单广告 ≤ ' + p.sym + maxSafeCpa.toFixed(2) + '。';
      } else if (netMarginPct < targetM) {
        status = 'thin'; tag = '🟡 FBM薄利'; sev = 2;
        advice = '裸毛 ' + preAdMarginPct + '%（运费¥' + unitFbmRmb.toFixed(1) + '/件占' + shipSharePct + '%），保' + targetM + '%广告空间仅 ' + maxSafeTacosPct + '%，建议小幅提价或转FBA降履约费。';
      } else {
        const room = Math.round((maxSafeTacosPct - fbmTacosPct) * 10) / 10;
        advice = '按' + shipSrcLabel + '扣运费后净毛利达标，距保' + targetM + '%红线还有 +' + Math.max(0, room) + '% 广告空间（单单可承受 ' + p.sym + maxSafeCpa.toFixed(2) + '），可稳推核心词。';
      }
      return {
        p, wk, fbm, weightG, formulaRmb, unitFbmRmb, unitFbmCur, grossShipCur, shipDeductCur, fx,
        shipSrcLabel, shipSrcIsReal,
        fbmRev, adSpend, adSrcLabel, preAdProfit, netProfit, preAdMarginPct, netMarginPct,
        fbmTacosPct, shipSharePct, maxSafeTacosPct, tacosOverPct,
        unitRev, unitPreAd, unitNet, maxSafeCpa, actualCpa,
        status, tag, sev, advice,
      };
    }

    function applyFbmAnRates() {
      const f = S.fbmAn;
      const isCa = S.site === 'CA';
      const num = function (id, def, min, max) {
        const el = document.getElementById(id);
        if (!el) return def;
        const v = Number(el.value);
        if (!Number.isFinite(v)) return def;
        return Math.max(min, Math.min(max, v));
      };
      if (isCa) {
        f.caPerKg = num('fbman_kg', 105, 10, 400);
        f.caRegRmb = num('fbman_reg', 20, 0, 150);
        f.cadRate = num('fbman_fx', 4.8, 2, 12);
      } else {
        f.usPerKg = num('fbman_kg', 90, 10, 400);
        f.usRegRmb = num('fbman_reg', 18, 0, 150);
        f.usdRate = num('fbman_fx', 6.7, 3, 12);
        if (document.getElementById('fbman_ca_kg')) {
          f.caPerKg = num('fbman_ca_kg', 105, 10, 400);
          f.caRegRmb = num('fbman_ca_reg', 20, 0, 150);
        }
      }
      f.packRmb = num('fbman_pack', 2, 0, 50);
      f.shipAdjRmb = num('fbman_adj', 0, -20, 50);
      f.targetMarginPct = num('fbman_tm', 15, 0, 50);
      render();
    }

    function resetFbmAnRates() {
      S.fbmAn.usPerKg = 90; S.fbmAn.usRegRmb = 18; S.fbmAn.usdRate = 6.7;
      S.fbmAn.caPerKg = 105; S.fbmAn.caRegRmb = 20; S.fbmAn.cadRate = 4.8;
      S.fbmAn.packRmb = 2; S.fbmAn.shipAdjRmb = 0; S.fbmAn.targetMarginPct = 15;
      S.fbmAn.deductMfnLog = false; S.fbmAn.adMode = 'real'; S.fbmAn.shipMode = 'hist';
      render();
      toast('↩ 已恢复默认：领星历史实收运费 + 真实-FBM独立广告');
    }

    function rFbmProfit(d, subSwitchHtml) {
      const f = S.fbmAn;
      const isCa = S.site === 'CA';
      const isAllSite = S.site === 'ALL';
      const sym = isCa ? 'CA$' : '$';
      const siteLbl = isCa ? '加拿大站 CA' : isAllSite ? '美+加合并' : '美国站 US';
      const curPerKg = isCa ? f.caPerKg : f.usPerKg;
      const curReg = isCa ? f.caRegRmb : f.usRegRmb;
      const curFx = isCa ? f.cadRate : f.usdRate;
      const histSum = (typeof DATA !== 'undefined' && DATA && DATA.fbmHistSummary) ? DATA.fbmHistSummary : { US: { unitRmb: 37.16, qty: 0 }, CA: { unitRmb: 32.17, qty: 0 }, months: [] };
      const useHistShip = f.shipMode !== 'formula';

      // Compute FBM rows for all 3 windows (Giga + InGozen)
      const byW = { d7: [], d14: [], d30: [] };
      ['d7', 'd14', 'd30'].forEach(function (wk) {
        (d.products || []).forEach(function (p) {
          const m = calcFbmProductMetrics(p, wk, f);
          if (m) byW[wk].push(m);
        });
      });

      const wk = f.win || 'd14';
      const baseAll = byW[wk] || [];

      // Filter by store, owner, mode, search
      const q = (f.q || '').trim().toLowerCase();
      const preStatus = baseAll.filter(function (m) {
        if (f.store !== 'all' && m.p.store !== f.store) return false;
        if (f.owner !== 'all' && m.p.principal !== f.owner) return false;
        if (f.mode === 'pure' && !m.fbm.pure) return false;
        if (f.mode === 'mixed' && m.fbm.pure) return false;
        if (q && (m.p.msku + ' ' + m.p.model + ' ' + m.p.asin + ' ' + m.p.seasonName + ' ' + m.p.principal).toLowerCase().indexOf(q) === -1) return false;
        return true;
      });

      const cntLoss = preStatus.filter(function (m) { return m.status === 'loss'; }).length;
      const cntAdOver = preStatus.filter(function (m) { return m.status === 'ad_over'; }).length;
      const cntThin = preStatus.filter(function (m) { return m.status === 'thin'; }).length;
      const cntOk = preStatus.filter(function (m) { return m.status === 'ok'; }).length;

      let fil = preStatus.filter(function (m) {
        if (f.status === 'all') return true;
        if (f.status === 'risk') return m.status !== 'ok';
        return m.status === f.status;
      });

      if (f.sort === 'margin_asc') fil.sort(function (a, b) { return a.netMarginPct - b.netMarginPct || b.fbm.mfnV - a.fbm.mfnV; });
      else if (f.sort === 'tacos_over') fil.sort(function (a, b) { return b.tacosOverPct - a.tacosOverPct || a.netMarginPct - b.netMarginPct; });
      else if (f.sort === 'vol_desc') fil.sort(function (a, b) { return b.fbm.mfnV - a.fbm.mfnV || a.netMarginPct - b.netMarginPct; });
      else if (f.sort === 'profit_asc') fil.sort(function (a, b) { return a.netProfit - b.netProfit; });
      else fil.sort(function (a, b) { return (a.p.mNum || 999999) - (b.p.mNum || 999999); });

      // Aggregate KPIs across preStatus (or fil when status selected); normalize CA->USD when S.site === 'ALL'
      const aggSrc = f.status === 'all' ? preStatus : fil;
      let sumVol = 0, sumRev = 0, sumAmt = 0, sumShipRev = 0, sumShipCost = 0, sumShipRmb = 0, sumSpend = 0, sumPreAd = 0, sumNet = 0, pureCnt = 0, histMatchedCnt = 0;
      const caToUsd = (f.cadRate || 4.8) / (f.usdRate || 6.7);
      aggSrc.forEach(function (m) {
        const mult = (isAllSite && m.p.site === 'CA') ? caToUsd : 1;
        sumVol += m.fbm.mfnV;
        sumRev += m.fbmRev * mult;
        sumAmt += m.fbm.mfnAmt * mult;
        sumShipRev += m.fbm.mfnShipRev * mult;
        sumShipCost += m.shipDeductCur * mult;
        sumShipRmb += m.unitFbmRmb * m.fbm.mfnV;
        sumSpend += m.adSpend * mult;
        sumPreAd += m.preAdProfit * mult;
        sumNet += m.netProfit * mult;
        if (m.fbm.pure) pureCnt += 1;
        if (m.shipSrcIsReal) histMatchedCnt += 1;
      });
      const avgPreM = sumRev > 0 ? Math.round((sumPreAd / sumRev) * 1000) / 10 : 0;
      const avgNetM = sumRev > 0 ? Math.round((sumNet / sumRev) * 1000) / 10 : 0;
      const avgTacos = sumRev > 0 ? Math.round((sumSpend / sumRev) * 1000) / 10 : 0;
      const avgUnitShipRmb = sumVol > 0 ? Math.round((sumShipRmb / sumVol) * 10) / 10 : 0;

      // Top Control & Filter Bar
      const ctl = '<div class="card c-pad">'
        + '<div class="row-b" style="flex-wrap:wrap;gap:8px">'
        + '<div class="pills">'
        + '<button class="pill ' + (wk === 'd7' ? 'on-ac' : '') + '" onclick="S.fbmAn.win=\'d7\';render()">近 7 天 FBM <span class="pcnt">' + byW.d7.length + '</span></button>'
        + '<button class="pill ' + (wk === 'd14' ? 'on-ac' : '') + '" onclick="S.fbmAn.win=\'d14\';render()">近 14 天 FBM <span class="pcnt">' + byW.d14.length + '</span></button>'
        + '<button class="pill ' + (wk === 'd30' ? 'on-ac' : '') + '" onclick="S.fbmAn.win=\'d30\';render()">近 30 天 FBM <span class="pcnt">' + byW.d30.length + '</span></button>'
        + '</div>'
        + '<div class="row-w" style="gap:6px;flex-wrap:wrap">'
        + '<div class="pills">'
        + '<button class="pill ' + (useHistShip ? 'on-ac' : '') + '" onclick="S.fbmAn.shipMode=\'hist\';render()" title="直接按领星近3月利润报表真实自配送收费(cgOtherUnitCosts)扣减，尚无历史单的新款按领星站点实收均价与毛重公式取高值兜底">📜 领星历史实收运费</button>'
        + '<button class="pill ' + (!useHistShip ? 'on' : '') + '" onclick="S.fbmAn.shipMode=\'formula\';render()" title="全部按本地毛重 × 运费单价 + 挂号费 + 包材计算">📐 毛重公式</button>'
        + '</div>'
        + '<div class="pills">'
        + '<button class="pill ' + (f.adMode !== 'prorate' ? 'on-ac' : '') + '" onclick="S.fbmAn.adMode=\'real\';render()" title="直接读取广告商品表里 -FBM 后缀 SKU 的真实独立广告花费，完全剔除 FBA 广告稀释">🎯 真实-FBM广告</button>'
        + '<button class="pill ' + (f.adMode === 'prorate' ? 'on' : '') + '" onclick="S.fbmAn.adMode=\'prorate\';render()" title="按 FBM 销售额占全 ASIN 比例分摊总广告费">📊 全ASIN分摊</button>'
        + '</div>'
        + '<div class="pills">'
        + '<button class="pill ' + (f.store === 'all' ? 'on' : '') + '" onclick="S.fbmAn.store=\'all\';render()">双店</button>'
        + '<button class="pill ' + (f.store === 'Giga' ? 'on' : '') + '" onclick="S.fbmAn.store=\'Giga\';render()">Giga</button>'
        + '<button class="pill ' + (f.store === 'InGozen' ? 'on' : '') + '" onclick="S.fbmAn.store=\'InGozen\';render()">InGozen</button>'
        + '</div>'
        + '<div class="pills">'
        + '<button class="pill ' + (f.owner === 'all' ? 'on' : '') + '" onclick="S.fbmAn.owner=\'all\';render()">全员</button>'
        + '<button class="pill ' + (f.owner === '车翠婷' ? 'on-ac' : '') + '" onclick="S.fbmAn.owner=\'车翠婷\';render()">车翠婷</button>'
        + '<button class="pill ' + (f.owner === '郭可盈' ? 'on' : '') + '" onclick="S.fbmAn.owner=\'郭可盈\';render()">郭可盈</button>'
        + '</div>'
        + '<div class="pills">'
        + '<button class="pill ' + (f.mode === 'all' ? 'on' : '') + '" onclick="S.fbmAn.mode=\'all\';render()">全部FBM</button>'
        + '<button class="pill ' + (f.mode === 'pure' ? 'on-ac' : '') + '" onclick="S.fbmAn.mode=\'pure\';render()">纯FBM</button>'
        + '<button class="pill ' + (f.mode === 'mixed' ? 'on' : '') + '" onclick="S.fbmAn.mode=\'mixed\';render()">FBA+FBM混合</button>'
        + '</div>'
        + '<select class="ctl" style="padding:4px 8px;font-size:12px" onchange="S.fbmAn.sort=this.value;render()">'
        + '<option value="margin_asc"' + (f.sort === 'margin_asc' ? ' selected' : '') + '>排序：净毛利率低→高</option>'
        + '<option value="tacos_over"' + (f.sort === 'tacos_over' ? ' selected' : '') + '>排序：广告超红线优先</option>'
        + '<option value="profit_asc"' + (f.sort === 'profit_asc' ? ' selected' : '') + '>排序：净毛利额低→高</option>'
        + '<option value="vol_desc"' + (f.sort === 'vol_desc' ? ' selected' : '') + '>排序：FBM销量高→低</option>'
        + '<option value="num_asc"' + (f.sort === 'num_asc' ? ' selected' : '') + '>排序：编号升序</option>'
        + '</select>'
        + '<input data-fk="fbman_q" class="ctl" style="width:140px;padding:4px 8px" value="' + esc(f.q || '') + '" oninput="onSearchInp(function(){S.fbmAn.q=event.target.value})" oncompositionend="window._ime=false;S.fbmAn.q=this.value;render()" placeholder="搜编号/MSKU/ASIN..." />'
        + '</div></div>'
        // Live FBM Shipping Benchmark & Formula Bar
        + '<div class="row-b" style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--line);flex-wrap:wrap;gap:8px">'
        + '<div class="row-w sub" style="gap:10px;flex-wrap:wrap">'
        + (useHistShip
          ? ('<span class="b" style="color:#065F46">📜 领星近3月实收自配送均价：美站 ¥' + (histSum.US ? histSum.US.unitRmb : 34.85) + '/件' + (histSum.US && histSum.US.qty ? ('(' + histSum.US.qty + '单)') : '') + ' · 加站 ¥' + (histSum.CA ? histSum.CA.unitRmb : 32.33) + '/件' + (histSum.CA && histSum.CA.qty ? ('(' + histSum.CA.qty + '单)') : '') + '</span>'
            + '<label class="row-w" style="gap:4px">单件微调(¥)<input id="fbman_adj" type="text" inputmode="decimal" class="ctl tnum" style="width:46px;padding:2px 6px" value="' + esc(f.shipAdjRmb || 0) + '" onchange="applyFbmAnRates()" title="如旺季运费上涨可在历史实收基础上统一加几元" /></label>')
          : ('<span class="b" style="color:var(--ink)">📐 ' + siteLbl + ' 毛重公式：</span>'
            + '<label class="row-w" style="gap:4px">' + (isAllSite ? '美¥/kg' : '运费(¥/kg)') + '<input id="fbman_kg" type="text" inputmode="decimal" class="ctl tnum" style="width:50px;padding:2px 6px" value="' + esc(curPerKg) + '" onchange="applyFbmAnRates()" /></label>'
            + '<label class="row-w" style="gap:4px">' + (isAllSite ? '美挂号¥' : '挂号费(¥/单)') + '<input id="fbman_reg" type="text" inputmode="decimal" class="ctl tnum" style="width:44px;padding:2px 6px" value="' + esc(curReg) + '" onchange="applyFbmAnRates()" /></label>'
            + (isAllSite ? ('<label class="row-w" style="gap:4px">加¥/kg<input id="fbman_ca_kg" type="text" inputmode="decimal" class="ctl tnum" style="width:50px;padding:2px 6px" value="' + esc(f.caPerKg) + '" onchange="applyFbmAnRates()" /></label><label class="row-w" style="gap:4px">加挂号¥<input id="fbman_ca_reg" type="text" inputmode="decimal" class="ctl tnum" style="width:44px;padding:2px 6px" value="' + esc(f.caRegRmb) + '" onchange="applyFbmAnRates()" /></label>') : '')
            + '<label class="row-w" style="gap:4px">包材¥<input id="fbman_pack" type="text" inputmode="decimal" class="ctl tnum" style="width:40px;padding:2px 6px" value="' + esc(f.packRmb != null ? f.packRmb : 2) + '" onchange="applyFbmAnRates()" /></label>'))
        + '<label class="row-w" style="gap:4px">汇率<input id="fbman_fx" type="text" inputmode="decimal" class="ctl tnum" style="width:44px;padding:2px 6px" value="' + esc(curFx) + '" onchange="applyFbmAnRates()" /></label>'
        + '<label class="row-w" style="gap:4px"><b style="color:#4338CA">目标净利率%</b><input id="fbman_tm" type="text" inputmode="decimal" class="ctl tnum" style="width:44px;padding:2px 6px;font-weight:700" value="' + esc(f.targetMarginPct) + '" onchange="applyFbmAnRates()" /></label>'
        + '<label class="row-w" style="gap:4px;cursor:pointer" title="领星订单利润里 FBM 默认会扣约¥3/单的 mfn_logistics_costs；不勾选更保守"><input type="checkbox"' + (f.deductMfnLog ? ' checked' : '') + ' onchange="S.fbmAn.deductMfnLog=this.checked;render()" />抵扣领星默认头程</label>'
        + '</div>'
        + '<div class="row-w" style="gap:6px">'
        + '<button class="btn btn-sm btn-soft" onclick="applyFbmAnRates()">🔄 重算</button>'
        + '<button class="btn btn-sm btn-ghost" onclick="resetFbmAnRates()">↩ 恢复默认</button>'
        + '</div></div></div>';

      // 4 Hero KPI Cards
      const kpis = '<div class="g4">'
        + '<div class="card c-pad">'
        + '<div class="row-b"><span class="sub b">✈️ FBM 独立出单 (' + wk.slice(1) + '天' + (isAllSite ? '·折USD' : '') + ')</span><span class="tag tag-in tnum">' + aggSrc.length + ' 款</span></div>'
        + '<div class="tnum" style="margin-top:6px"><span style="font-size:22px;font-weight:800">' + sumVol + ' 件</span> <span class="sub">· 实收 ' + fM(sumRev, sym) + '</span></div>'
        + '<div class="sub tnum" style="margin-top:8px">商品额 ' + fM(sumAmt, sym) + ' + 买家付运费 <b>' + fM(sumShipRev, sym) + '</b></div>'
        + '<div class="sub" style="margin-top:2px">零FBA数据混入 · 纯FBM <b>' + pureCnt + '</b>款 / 混FBA剥离 <b>' + (aggSrc.length - pureCnt) + '</b>款</div></div>'

        + '<div class="card c-pad">'
        + '<div class="row-b"><span class="sub b">📦 FBM 真实配送费 (' + (useHistShip ? '领星实收' : '毛重公式') + ')</span><span class="tag tag-wn tnum">均 ¥' + avgUnitShipRmb + '/件</span></div>'
        + '<div class="tnum" style="margin-top:6px"><span style="font-size:22px;font-weight:800;color:#B45309">-' + fM(sumShipCost, sym) + '</span> <span class="sub">(-¥' + Math.round(sumShipRmb).toLocaleString('en-US') + ')</span></div>'
        + '<div class="sub tnum" style="margin-top:8px">配送费占 FBM 实收 <b>' + (sumRev > 0 ? ((sumShipCost / sumRev) * 100).toFixed(1) : '0.0') + '%</b></div>'
        + '<div class="sub" style="margin-top:2px">' + (useHistShip ? ('已命中领星实收单价 <b>' + histMatchedCnt + '/' + aggSrc.length + '</b> 款，其余按站均/公式取高兜底') : ('按毛重公式 × ¥' + curPerKg + '/kg + ¥' + curReg + ' + 包材¥' + (f.packRmb != null ? f.packRmb : 2))) + '</div></div>'

        + '<div class="card c-pad">'
        + '<div class="row-b"><span class="sub b">💰 扣配送费后 FBM 真实毛利</span><span class="tag ' + (avgNetM >= f.targetMarginPct ? 'tag-ok' : avgNetM >= 0 ? 'tag-wn' : 'tag-dg') + ' tnum">' + avgNetM + '%</span></div>'
        + '<div class="tnum" style="margin-top:6px"><span style="font-size:22px;font-weight:800" class="' + (sumNet >= 0 ? 'tok' : 'td') + '">' + fM(sumNet, sym) + '</span> <span class="sub">· 广告前裸毛 ' + avgPreM + '%</span></div>'
        + '<div class="sub tnum" style="margin-top:8px">' + (f.adMode !== 'prorate' ? '真实-FBM广告' : '分摊广告') + ' <b class="tw">-' + fM(sumSpend, sym) + '</b>（TACoS <b>' + avgTacos + '%</b>）</div>'
        + '<div class="sub" style="margin-top:2px">整体保 ' + f.targetMarginPct + '% 广告红线：<b>' + Math.max(0, Math.round((avgPreM - f.targetMarginPct) * 10) / 10) + '%</b></div></div>'

        + '<div class="card c-pad">'
        + '<div class="row-b"><span class="sub b">🎯 FBM 广告健康度筛选</span><span class="sub">点击筛选</span></div>'
        + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px">'
        + '<button class="pill ' + (f.status === 'loss' ? 'on-dg' : '') + '" style="justify-content:space-between" onclick="S.fbmAn.status=(S.fbmAn.status===\'loss\'?\'all\':\'loss\');render()"><span>🔴 实亏</span><b>' + cntLoss + '</b></button>'
        + '<button class="pill ' + (f.status === 'ad_over' ? 'on-dg' : '') + '" style="justify-content:space-between" onclick="S.fbmAn.status=(S.fbmAn.status===\'ad_over\'?\'all\':\'ad_over\');render()"><span>🟠 超红线</span><b>' + cntAdOver + '</b></button>'
        + '<button class="pill ' + (f.status === 'thin' ? 'on-ac' : '') + '" style="justify-content:space-between" onclick="S.fbmAn.status=(S.fbmAn.status===\'thin\'?\'all\':\'thin\');render()"><span>🟡 薄利</span><b>' + cntThin + '</b></button>'
        + '<button class="pill ' + (f.status === 'ok' ? 'on-ac' : '') + '" style="justify-content:space-between" onclick="S.fbmAn.status=(S.fbmAn.status===\'ok\'?\'all\':\'ok\');render()"><span>🟢 健康</span><b>' + cntOk + '</b></button>'
        + '</div></div></div>';

      // Per-Product FBM Profit Breakdown Table
      const rowsHtml = fil.map(function (m) {
        const p = m.p, fbm = m.fbm;
        const rowKey = p.store + ':' + p.site + ':' + p.asin;
        const isExp = f.expKey === rowKey;
        const m7 = calcFbmProductMetrics(p, 'd7', f);
        const m14 = calcFbmProductMetrics(p, 'd14', f);
        const m30 = calcFbmProductMetrics(p, 'd30', f);
        const fmtTr = function (x) {
          if (!x) return '<span class="sub">—</span>';
          const cls = x.netMarginPct < 0 ? 'td' : x.netMarginPct < f.targetMarginPct ? 'tw' : 'tok';
          return '<b class="' + cls + '">' + x.netMarginPct + '%</b>';
        };
        const lxGhostDiff = fbm.pure ? Math.round((fbm.lxOm - m.netMarginPct) * 10) / 10 : null;
        const tagCls = m.status === 'loss' ? 'tag-dg' : m.status === 'ad_over' ? 'tag-dg' : m.status === 'thin' ? 'tag-wn' : 'tag-ok';
        const rowBg = m.status === 'loss' ? 'background:#FEF2F2;' : m.status === 'ad_over' ? 'background:#FFF7ED;' : '';

        let tr = '<tr style="' + rowBg + '">'
          + '<td><div class="row-w" style="flex-wrap:nowrap;gap:8px;cursor:pointer" onclick="openDrawer(\'' + rowKey + '\')">' + imgT(p.asin, 38)
          + '<div><div class="row-w" style="gap:5px"><b style="font-size:12.5px">' + esc(p.msku) + '</b>'
          + (isAllSite ? ('<span class="tag ' + (p.site === 'CA' ? 'tag-wn' : 'tag-n') + '" style="font-size:10px;padding:1px 5px">' + p.site + '</span>') : '')
          + '<span class="tag ' + (fbm.pure ? 'tag-in' : 'tag-n') + '" style="font-size:10px;padding:1px 5px">' + (fbm.pure ? '纯FBM' : '仅FBM单') + '</span>'
          + (p.store === 'InGozen' ? '<span class="tag tag-ac" style="font-size:10px;padding:1px 5px">InGozen</span>' : '') + '</div>'
          + '<div class="sub">' + esc(p.principal + ' · ' + p.seasonName + ' · ' + p.asin) + '</div></div></div></td>'

          + '<td class="tnum"><b style="font-size:13px">' + fbm.mfnV + ' 件</b>' + (!fbm.pure ? (' <span class="sub">(已剔FBA ' + fbm.afnV + ')</span>') : '')
          + '<div class="sub">单均实收 <b>' + p.sym + m.unitRev.toFixed(2) + '</b> (' + fM(m.fbmRev, p.sym) + ')</div>'
          + '<div class="sub">价' + fM(fbm.mfnAmt, p.sym) + ' + 买家运' + fM(fbm.mfnShipRev, p.sym) + '</div></td>'

          + '<td class="tnum"><b style="color:#B45309">-' + fM(m.shipDeductCur, p.sym) + '</b>'
          + '<div class="sub"><span class="tag ' + (m.shipSrcIsReal ? 'tag-ok' : 'tag-n') + '" style="font-size:9.5px;padding:0 4px">' + esc(m.shipSrcLabel) + '</span> <b>¥' + m.unitFbmRmb.toFixed(1) + '/件</b></div>'
          + '<div class="sub">' + m.weightG + 'g · 占实收 <b>' + m.shipSharePct + '%</b></div></td>'

          + '<td class="tnum"><b style="font-size:13.5px;color:' + (m.preAdMarginPct >= 25 ? '#047857' : m.preAdMarginPct >= 15 ? '#B45309' : '#DC2626') + '">' + m.preAdMarginPct + '%</b>'
          + '<div class="sub">' + fM(m.preAdProfit, p.sym) + ' (' + p.sym + m.unitPreAd.toFixed(2) + '/件)</div>'
          + '<div class="sub" style="color:#4338CA">盈亏平衡 TACoS 线</div></td>'

          + '<td class="tnum"><b class="' + (m.tacosOverPct > 0 ? 'td' : 'tok') + '" style="font-size:13.5px">' + m.fbmTacosPct + '%</b> <span class="sub">(' + fM(m.adSpend, p.sym) + ')</span>'
          + '<div class="sub">' + esc(m.adSrcLabel) + ' · 保' + f.targetMarginPct + '%上限 <b style="color:#4338CA">' + m.maxSafeTacosPct + '%</b>' + (m.tacosOverPct > 0 ? (' <span class="td b">超+' + m.tacosOverPct + '%</span>') : (' <span class="tok">余' + Math.abs(m.tacosOverPct).toFixed(1) + '%</span>')) + '</div>'
          + '<div class="sub">单单广告 ' + p.sym + m.actualCpa.toFixed(2) + ' / 上限 <b>' + p.sym + m.maxSafeCpa.toFixed(2) + '</b></div></td>'

          + '<td class="tnum"><div class="row-w" style="gap:5px;justify-content:flex-end"><span class="tag ' + tagCls + '" style="font-size:10px;padding:1px 5px">' + esc(m.tag) + '</span><b style="font-size:14px" class="' + (m.netMarginPct < 0 ? 'td' : m.netMarginPct < f.targetMarginPct ? 'tw' : 'tok') + '">' + m.netMarginPct + '%</b></div>'
          + '<div class="sub">净利 <b>' + fM(m.netProfit, p.sym) + '</b> (' + p.sym + m.unitNet.toFixed(2) + '/件)</div>'
          + '<div class="sub">' + (lxGhostDiff !== null ? ('领星原 ' + fbm.lxOm + '% · 运费虚高' + (lxGhostDiff >= 0 ? '+' : '') + lxGhostDiff + '%') : ('7→14→30d: ' + fmtTr(m7) + '→' + fmtTr(m14) + '→' + fmtTr(m30))) + '</div></td>'

          + '<td class="sub" style="max-width:215px;white-space:normal">' + esc(m.advice) + '</td>'

          + '<td style="white-space:nowrap">'
          + '<button class="btn btn-sm ' + (isExp ? 'btn-soft' : '') + '" style="padding:3px 7px;font-size:11px" onclick="S.fbmAn.expKey=(S.fbmAn.expKey===\'' + rowKey + '\'?\'\':\'' + rowKey + '\');render()">🔍 拆解</button> '
          + '<button class="btn btn-sm btn-soft" style="padding:3px 7px;font-size:11px" onclick="jumpAsin(\'' + p.site + ':' + p.asin + '\')">🎯 查广告</button> '
          + '<button class="btn btn-sm" style="padding:3px 7px;font-size:11px" onclick="quickLog(\'' + p.store + '\',\'' + p.site + '\',\'' + p.asin + '\',\'FBM广告调优\',\'' + jsq(p.msku + ' FBM净毛' + m.netMarginPct + '%(裸毛' + m.preAdMarginPct + '%,运费¥' + m.unitFbmRmb.toFixed(1) + ',TACoS ' + m.fbmTacosPct + '% vs 上限' + m.maxSafeTacosPct + '%)：' + m.advice) + '\')">+待办</button>'
          + '</td></tr>';

        if (isExp) {
          tr += '<tr style="background:#F8FAFC"><td colspan="8" style="padding:12px 14px">'
            + '<div class="row-b" style="margin-bottom:8px;flex-wrap:wrap;gap:6px">'
            + '<div class="b" style="color:#3730A3">🔍 ' + esc(p.msku) + ' (' + esc(p.asin) + ') · 近 ' + wk.slice(1) + ' 天纯 FBM 利润瀑布拆解（零 FBA · 运费口径：' + esc(m.shipSrcLabel) + ' · 广告口径：' + esc(m.adSrcLabel) + '）</div>'
            + '<button class="btn btn-sm btn-ghost" onclick="S.fbmAn.expKey=\'\';render()">收起</button></div>'
            + '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px">'
            + '<div class="stat-box" style="padding:7px 9px;background:#fff"><div class="sub">① FBM 实收总额</div><div class="b tnum" style="font-size:14px">' + fM(m.fbmRev, p.sym) + '</div><div class="sub">商品' + fM(fbm.mfnAmt, p.sym) + ' + 运费' + fM(fbm.mfnShipRev, p.sym) + '</div></div>'
            + '<div class="stat-box" style="padding:7px 9px;background:#fff"><div class="sub">② 平台佣金 (' + (fbm.sellFeeRate * 100).toFixed(1) + '%)</div><div class="b tnum">-' + fM(fbm.fbmComm, p.sym) + '</div><div class="sub">含商品+买家运费抽佣</div></div>'
            + '<div class="stat-box" style="padding:7px 9px;background:#fff"><div class="sub">③ 采购成本</div><div class="b tnum">-' + fM(fbm.mfnPur, p.sym) + '</div><div class="sub">均 ' + p.sym + (fbm.mfnV > 0 ? (fbm.mfnPur / fbm.mfnV).toFixed(2) : '0') + '/件</div></div>'
            + '<div class="stat-box" style="padding:7px 9px;background:#FFFBEB;border:1px solid #FDE68A"><div class="sub" style="color:#B45309">④ FBM 配送费 (' + esc(m.shipSrcLabel) + ')</div><div class="b tnum" style="color:#B45309">-' + fM(m.shipDeductCur, p.sym) + '</div><div class="sub">¥' + m.unitFbmRmb.toFixed(1) + ' (' + p.sym + m.unitFbmCur.toFixed(2) + ')/件 · 公式参考¥' + m.formulaRmb.toFixed(1) + '</div></div>'
            + '<div class="stat-box" style="padding:7px 9px;background:#fff"><div class="sub">⑤ 退款/促销分摊</div><div class="b tnum">-' + fM(fbm.fbmRef, p.sym) + '</div><div class="sub">' + (fbm.mfnLog > 0 ? ('领星原mfn头程 -' + fM(fbm.mfnLog, p.sym)) : '无额外头程') + '</div></div>'
            + '<div class="stat-box" style="padding:7px 9px;background:#EEF2FF;border:1px solid #C7D2FE"><div class="sub" style="color:#4338CA">⑥ 广告前裸毛 (红线)</div><div class="b tnum" style="color:#4338CA;font-size:14px">' + fM(m.preAdProfit, p.sym) + ' (' + m.preAdMarginPct + '%)</div><div class="sub">保' + f.targetMarginPct + '%上限 TACoS ' + m.maxSafeTacosPct + '%</div></div>'
            + '<div class="stat-box" style="padding:7px 9px;background:#fff"><div class="sub">⑦ FBM 广告 (' + esc(m.adSrcLabel) + ')</div><div class="b tnum tw">-' + fM(m.adSpend, p.sym) + '</div><div class="sub">TACoS ' + m.fbmTacosPct + '% · 分摊参考 ' + fM(fbm.proRatedSpend, p.sym) + '</div></div>'
            + '<div class="stat-box" style="padding:7px 9px;background:' + (m.netProfit >= 0 ? '#F0FDF4' : '#FEF2F2') + ';border:1px solid ' + (m.netProfit >= 0 ? '#BBF7D0' : '#FECACA') + '"><div class="sub">⑧ FBM 真实净毛利</div><div class="b tnum ' + (m.netProfit >= 0 ? 'tok' : 'td') + '" style="font-size:14px">' + fM(m.netProfit, p.sym) + ' (' + m.netMarginPct + '%)</div><div class="sub">7→14→30d: ' + fmtTr(m7) + '→' + fmtTr(m14) + '→' + fmtTr(m30) + '</div></div>'
            + '</div></td></tr>';
        }
        return tr;
      }).join('');

      const tableCard = '<div class="card" style="overflow:hidden">'
        + '<div class="c-head"><h2>✈️ ' + siteLbl + ' 近 ' + wk.slice(1) + ' 天 FBM 售卖产品利润细化清单（共 ' + fil.length + ' 款 · 领星历史实收运费 + 真实-FBM广告）</h2>'
        + '<span class="sub">运费默认按领星近3月真实自配送收费扣减 · 广告默认取 -FBM 独立广告费 · 点击「🔍 拆解」核对每一分钱</span></div>'
        + '<div class="tw"><table class="ct"><thead><tr>'
        + '<th>产品 / 店铺 / 模式</th><th class="tnum">FBM 销量 &amp; 实收</th><th class="tnum">领星实收配送费</th><th class="tnum">广告前裸毛(红线)</th><th class="tnum">FBM 广告 vs 保利上限</th><th class="tnum">FBM 真实毛利率</th><th>FBM 广告优化建议</th><th>操作</th>'
        + '</tr></thead><tbody>'
        + (rowsHtml || '<tr><td colspan="8"><div class="empty"><b>当前筛选下没有 FBM 出单产品</b>试试切换 14天 / 30天、放宽店铺/负责人筛选，或切换 US/CA 站点。</div></td></tr>')
        + '</tbody></table></div></div>';

      return '<div class="stack">' + subSwitchHtml + ctl + kpis + tableCard + '</div>';
    }

    function rAnomaly(d) {
      const fcfg = S.fbmAn;
      const fbmWin = fcfg.win || 'd14';
      const fbmAllCur = [];
      (d.products || []).forEach(function (p) {
        const m = calcFbmProductMetrics(p, fbmWin, fcfg);
        if (m) fbmAllCur.push(m);
      });
      const fbmRiskCnt = fbmAllCur.filter(function (m) { return m.status !== 'ok'; }).length;

      const subSwitch = '<div class="row-b" style="flex-wrap:wrap;gap:8px">'
        + '<div class="seg" style="width:auto">'
        + '<button class="seg-b ' + (S.anTab !== 'fbm' ? 'on' : '') + '" style="padding:6px 14px" onclick="S.anTab=\'all\';render()">利润异常总览（已扣实际 FBM 运费）</button>'
        + '<button class="seg-b ' + (S.anTab === 'fbm' ? 'on' : '') + '" style="padding:6px 14px" onclick="S.anTab=\'fbm\';render()">FBM 利润明细 (扣配送费 · ' + fbmAllCur.length + '款' + (fbmRiskCnt > 0 ? (' / ' + fbmRiskCnt + '异常') : '') + ')</button>'
        + '</div>'
        + (S.anTab !== 'fbm' && fbmAllCur.length > 0
          ? ('<button class="pill on-ac" onclick="S.anTab=\'fbm\';render()">✈️ ' + (S.site === 'CA' ? 'CA' : S.site === 'ALL' ? '美+加' : 'US') + '近' + fbmWin.slice(1) + '天有 ' + fbmAllCur.length + ' 款 FBM 出单' + (fbmRiskCnt > 0 ? ('（' + fbmRiskCnt + '款扣运费后亏损/薄利）') : '') + ' → 去优广告</button>')
          : '')
        + '</div>';

      if (S.anTab === 'fbm') return rFbmProfit(d, subSwitch);

      const scopeProds = d.products.filter(function (p) {
        return S.anScope === 'focus' ? isFocusCatalog(p) : true;
      });
      const byW = { d7: [], d14: [], d30: [] };
      ['d7', 'd14', 'd30'].forEach(function (wk) {
        scopeProds.forEach(function (p) {
          const a = detectProfitAnomaly(p, wk);
          if (a) byW[wk].push(a);
        });
        byW[wk].sort(function (a, b) { return b.sev - a.sev || a.adj.om - b.adj.om || b.w.vol - a.w.vol; });
      });

      const wk = S.anWin;
      const list = byW[wk] || [];
      const isLossA = function (a) { return a.type === 'loss' || a.adj.om < 0; };
      const isLowA = function (a) { return a.type === 'low_margin' || (a.adj.om >= 0 && a.adj.om < 15); };
      const isDropA = function (a) { return a.type === 'drop' || (a.adj30.om - a.adj7.om >= 10); };
      const isTacosA = function (a) { return a.type === 'high_tacos' || (a.w && a.w.tacos >= 28); };
      const cLoss = list.filter(isLossA).length;
      const cDrop = list.filter(isDropA).length;
      const cLow = list.filter(isLowA).length;
      const cTacos = list.filter(isTacosA).length;
      const q = S.anQ.trim().toLowerCase();
      const fil = list.filter(function (a) {
        if (S.anType === 'loss' && !isLossA(a)) return false;
        if (S.anType === 'low_margin' && !isLowA(a)) return false;
        if (S.anType === 'drop' && !isDropA(a)) return false;
        if (S.anType === 'high_tacos' && !isTacosA(a)) return false;
        return !q || (a.p.msku + ' ' + a.p.model + ' ' + a.p.seasonName + ' ' + a.p.store).toLowerCase().indexOf(q) !== -1;
      });

      const ctl = '<div class="row-b"><div class="pills">'
        + '<button class="pill ' + (wk === 'd7' ? 'on-dg' : '') + '" onclick="S.anWin=\'d7\';render()">近 7 天异常 <span class="pcnt">' + byW.d7.length + '</span></button>'
        + '<button class="pill ' + (wk === 'd14' ? 'on-dg' : '') + '" onclick="S.anWin=\'d14\';render()">近 14 天异常 <span class="pcnt">' + byW.d14.length + '</span></button>'
        + '<button class="pill ' + (wk === 'd30' ? 'on-dg' : '') + '" onclick="S.anWin=\'d30\';render()">近 30 天异常 <span class="pcnt">' + byW.d30.length + '</span></button>'
        + '</div><div class="row-w">'
        + '<div class="pills"><button class="pill ' + (S.anScope === 'focus' ? 'on-ac' : '') + '" onclick="S.anScope=\'focus\';render()">🌸 窗口期 + 四季产品</button><button class="pill ' + (S.anScope === 'all' ? 'on' : '') + '" onclick="S.anScope=\'all\';render()">全部产品</button></div>'
        + '<input data-fk="an_q" class="ctl" style="width:150px;padding:4px 8px" value="' + esc(S.anQ) + '" oninput="onSearchInp(function(){S.anQ=event.target.value})" oncompositionend="window._ime=false;S.anQ=this.value;render()" placeholder="搜编号/MSKU..." /></div></div>';

      const kpis = '<div class="g4">'
        + '<button class="gcard ' + (S.anType === 'loss' ? 'on' : '') + '" onclick="S.anType=(S.anType===\'loss\'?\'all\':\'loss\');render()"><div class="sub">🔴 订单亏损 (&lt;0%)</div><div class="gcard-v tnum td">' + cLoss + '</div></button>'
        + '<button class="gcard ' + (S.anType === 'low_margin' ? 'on' : '') + '" onclick="S.anType=(S.anType===\'low_margin\'?\'all\':\'low_margin\');render()"><div class="sub">🟠 低毛利警戒 (&lt;15%)</div><div class="gcard-v tnum tw">' + cLow + '</div></button>'
        + '<button class="gcard ' + (S.anType === 'drop' ? 'on' : '') + '" onclick="S.anType=(S.anType===\'drop\'?\'all\':\'drop\');render()"><div class="sub">📉 7d 较 30d 骤降 (≥10%)</div><div class="gcard-v tnum td">' + cDrop + '</div></button>'
        + '<button class="gcard ' + (S.anType === 'high_tacos' ? 'on' : '') + '" onclick="S.anType=(S.anType===\'high_tacos\'?\'all\':\'high_tacos\');render()"><div class="sub">🟡 广告侵蚀 (TACoS≥28%)</div><div class="gcard-v tnum tw">' + cTacos + '</div></button>'
        + '</div>';

      return '<div class="stack">' + subSwitch + ctl + kpis
        + '<div class="card" style="overflow:hidden"><div class="c-head"><h2>⚠️ 近 ' + wk.slice(1) + ' 天利润异常清单（共 ' + fil.length + ' 款 · 已扣领星真实FBM运费）</h2><span class="sub">FBM出单款已自动按领星近3月真实自配送收费扣减 · 点击 SKU 查看 360° 详情</span></div><div class="tw"><table class="ct"><thead><tr><th>产品 / 季节</th><th>异常类型</th><th>近' + wk.slice(1) + '天真实毛利</th><th>7d → 14d → 30d 实算毛利率</th><th>TACoS / CVR</th><th>排查动作</th><th>处理</th></tr></thead><tbody>'
        + (fil.map(function (a) {
          const p = a.p, w = a.w, adj = a.adj, dk = 'pan_' + wk + '_' + p.site + '_' + p.asin;
          const shopBadge = p.store === 'InGozen' ? '<span class="tag tag-in" style="margin-right:4px">InGozen</span>' : '';
          const fbmSub = adj.hasFbm
            ? ('<div class="sub" style="color:#B45309">已扣FBM运 -' + fM(adj.fbmShipDeduct, p.sym) + ' <span style="color:var(--muted)">(领星原 ' + fM(adj.rawOp, p.sym) + ')</span></div>')
            : '';
          const fbmOmSub = adj.hasFbm
            ? ('<div class="sub">领星原 ' + adj.rawOm + '% · ' + esc(adj.shipSrcLabel) + '</div>')
            : '';
          return '<tr class="' + (isDone(dk) ? 'done' : '') + '">'
            + '<td><div class="row-w" style="flex-wrap:nowrap;gap:9px;cursor:pointer" onclick="openDrawer(\'' + p.store + ':' + p.site + ':' + p.asin + '\')">' + imgT(p.asin, 40) + '<div><div class="b">' + shopBadge + esc(p.msku) + (adj.hasFbm ? (' <span class="tag ' + (adj.pureFbm ? 'tag-in' : 'tag-wn') + '" style="font-size:10px">' + (adj.pureFbm ? '纯FBM' : '含FBM ' + adj.mfnV + '单') + '</span>') : '') + '</div><div class="sub">' + esc(mLine(p)) + '</div></div></div></td>'
            + '<td><span class="tag ' + (a.sev >= 3 ? 'tag-dg' : 'tag-wn') + '">' + esc(a.tag) + '</span><div class="sub" style="margin-top:3px">' + esc(a.reasons[0] || '') + '</div></td>'
            + '<td class="tnum"><div class="b ' + (adj.op < 0 ? 'td' : 'tw') + '" style="font-size:14.5px">' + fM(adj.op, p.sym) + '</div><div class="sub">' + w.vol + '件 · ' + fM0(w.amt, p.sym) + '</div>' + fbmSub + '</td>'
            + '<td class="tnum"><b class="' + (a.adj7.om < 15 ? 'td' : 'tok') + '">' + a.adj7.om + '%</b> → ' + a.adj14.om + '% → <span class="sub">' + a.adj30.om + '%</span>' + fbmOmSub + '</td>'
            + '<td class="tnum">TACoS <b class="' + (w.tacos >= 25 ? 'td' : '') + '">' + w.tacos + '%</b><div class="sub">CVR ' + w.cvr + '% · 库 ' + p.avail + '</div></td>'
            + '<td style="max-width:190px" class="sub">' + esc(a.advice) + '</td>'
            + '<td><div class="row-w" style="gap:4px"><button class="btn btn-sm btn-soft" onclick="jumpAsin(\'' + p.site + ':' + p.asin + '\')">查广告</button>' + (adj.hasFbm ? ('<button class="btn btn-sm" onclick="S.anTab=\'fbm\';S.fbmAn.win=\'' + wk + '\';S.fbmAn.q=\'' + jsq(p.model || p.asin) + '\';render()">FBM拆解</button>') : '') + '<button class="btn btn-sm" onclick="quickLog(\'' + p.store + '\',\'' + p.site + '\',\'' + p.asin + '\',\'广告调优\',\'' + jsq(p.msku + ' ' + a.tag + '：' + a.advice) + '\')">+待办</button><button class="btn btn-sm btn-ghost" onclick="toggleDone(\'' + dk + '\',\'' + jsq(p.msku) + '\')">' + (isDone(dk) ? '恢复' : '✓') + '</button></div></td></tr>';
        }).join('') || '<tr><td colspan="7"><div class="empty"><b>🎉 近 ' + wk.slice(1) + ' 天当前范围没有利润异常产品！</b>切换 14天 / 30天 或「全部产品」查看</div></td></tr>')
        + '</tbody></table></div></div></div>';
    }

