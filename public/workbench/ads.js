    function rAds(d, sig) {
      window._adSnapPool = {};
      const regSnap = function (k, obj) { window._adSnapPool[k] = obj; return k; };

      const w = S.adWin || 'd7';
      const wDays = w === 'd30' ? 30 : w === 'd14' ? 14 : 7;
      const wLbl = '近' + wDays + '天';
      const shopOk = function (st) { return S.adShop === 'all' || (st || 'Giga') === S.adShop; };
      const curWinTp = (d.ads.termsByWin && d.ads.termsByWin[w]) || d.ads;
      const allCampsShop = (d.ads.campaigns || []).filter(function (c) { return shopOk(c.store); });
      const igCampCnt = (d.ads.campaigns || []).filter(function (c) { return c.store === 'InGozen'; }).length;

      // ==================== UPFRONT SKU CATALOG & MATCHER (ACROSS ALL 10 ADS VIEWS) ====================
      const skuMap = {};
      const ensureSkuItem = function (key) {
        if (!skuMap[key]) {
          skuMap[key] = {
            key: key, model: /^(?:HM|IG)\d{4,6}$/.test(key) ? key : '', mNum: 9999999,
            asins: [], asinsSet: {}, mskus: [], stores: [], sites: [], sName: '', sid: '', img: '',
            avail: 0, inb: 0, campCnt: 0, enabledCampCnt: 0, spendW: 0, ordW: 0, salesW: 0, d30Spend: 0,
            primaryAsin: '', primaryStore: 'Giga', primarySite: S.site === 'CA' ? 'CA' : 'US',
          };
          const nm = key.match(/(\d{4,6})/);
          if (nm) skuMap[key].mNum = Number(nm[1]);
        }
        return skuMap[key];
      };
      const addUniq = function (arr, v, maxN) {
        if (!v) return;
        if (arr.indexOf(v) === -1 && (!maxN || arr.length < maxN)) arr.push(v);
      };
      // 1) Seed from products (respecting store filter)
      (d.products || []).forEach(function (p) {
        if (!shopOk(p.store)) return;
        const mk = String(p.model || '').toUpperCase() || extractModelKey(p.msku) || String(p.asin || '').toUpperCase();
        if (!mk) return;
        const it = ensureSkuItem(mk);
        if (p.asin) { addUniq(it.asins, p.asin, 8); it.asinsSet[p.asin] = 1; if (!it.primaryAsin) it.primaryAsin = p.asin; }
        addUniq(it.mskus, p.msku || p.model, 6);
        addUniq(it.stores, p.store || 'Giga', 3);
        addUniq(it.sites, p.site || 'US', 3);
        if (!it.sName && (p.seasonName || p.sName)) { it.sName = p.seasonName || p.sName; it.sid = p.seasonId || p.sid || ''; }
        if (!it.img && p.img) it.img = p.img;
        if (!it.primaryStore && p.store) it.primaryStore = p.store;
        if (p.site) it.primarySite = p.site;
        it.avail += Number(p.avail || 0);
        it.inb += Number(p.inb || 0);
      });
      // 2) Enrich from byAsin
      (d.ads.byAsin || []).forEach(function (a) {
        const mk = String(a.model || '').toUpperCase() || extractModelKey(a.msku) || String(a.asin || '').toUpperCase();
        if (!mk) return;
        if (S.adShop !== 'all' && !skuMap[mk]) return;
        const it = ensureSkuItem(mk);
        if (a.asin) { addUniq(it.asins, a.asin, 8); it.asinsSet[a.asin] = 1; if (!it.primaryAsin) it.primaryAsin = a.asin; }
        addUniq(it.mskus, a.msku || a.model, 6);
        if (!it.sName && a.sName) { it.sName = a.sName; it.sid = a.sid || ''; }
        it.d30Spend = Math.max(it.d30Spend, Number(a.spend || 0));
      });
      // 3) Aggregate live campaign stats for active time window w
      const asinToSkuKey = {};
      Object.keys(skuMap).forEach(function (k) {
        (skuMap[k].asins || []).forEach(function (a) { if (!asinToSkuKey[a]) asinToSkuKey[a] = k; });
      });
      allCampsShop.forEach(function (c) {
        const hitKeys = {};
        (c.asins || []).forEach(function (a) { if (asinToSkuKey[a]) hitKeys[asinToSkuKey[a]] = 1; });
        if (c.asin && asinToSkuKey[c.asin]) hitKeys[asinToSkuKey[c.asin]] = 1;
        const m1 = extractModelKey(c.msku);
        const m2 = extractModelKey(c.name);
        if (m1) hitKeys[m1] = 1;
        if (m2) hitKeys[m2] = 1;
        if (!Object.keys(hitKeys).length && c.asin) hitKeys[String(c.asin).toUpperCase()] = 1;
        const mw = (c.w && c.w[w]) || c.w.d7 || { spends: 0, orders: 0, sales: 0 };
        const m30 = (c.w && c.w.d30) || mw;
        Object.keys(hitKeys).forEach(function (k) {
          const it = ensureSkuItem(k);
          if (c.asin) { addUniq(it.asins, c.asin, 8); it.asinsSet[c.asin] = 1; if (!it.primaryAsin) it.primaryAsin = c.asin; }
          if (c.msku) addUniq(it.mskus, c.msku, 6);
          addUniq(it.stores, c.store || 'Giga', 3);
          if (!it.sName && c.sName) { it.sName = c.sName; it.sid = c.sid || ''; }
          it.campCnt += 1;
          if (c.state === 'enabled') it.enabledCampCnt += 1;
          it.spendW += Number(mw.spends || 0);
          it.ordW += Number(mw.orders || 0);
          it.salesW += Number(mw.sales || 0);
          it.d30Spend += Number(m30.spends || 0);
        });
      });
      const adSkuList = Object.keys(skuMap).map(function (k) {
        const it = skuMap[k];
        it.spendW = Math.round(it.spendW * 100) / 100;
        it.salesW = Math.round(it.salesW * 100) / 100;
        it.acosW = it.salesW > 0 ? Math.round((it.spendW / it.salesW) * 1000) / 10 : (it.spendW > 0 ? 999 : 0);
        it.label = (it.mskus[0] && it.mskus[0] !== it.key) ? (it.key + ' · ' + it.mskus[0]) : it.key;
        return it;
      }).filter(function (it) {
        return it.campCnt > 0 || it.d30Spend > 0 || it.avail > 0 || it.inb > 0 || it.key === S.adSku;
      }).sort(function (a, b) {
        return (b.spendW - a.spendW) || (b.enabledCampCnt - a.enabledCampCnt) || (b.campCnt - a.campCnt) || (b.d30Spend - a.d30Spend) || (a.mNum - b.mNum);
      });

      const selSkuKey = String(S.adSku || '').trim().toUpperCase();
      const selSkuObj = selSkuKey ? (skuMap[selSkuKey] || {
        key: selSkuKey, model: extractModelKey(selSkuKey) || selSkuKey, asins: [], asinsSet: {},
        mskus: [selSkuKey], stores: [], sites: [], sName: '', sid: '', img: '',
        avail: 0, inb: 0, campCnt: 0, enabledCampCnt: 0, spendW: 0, ordW: 0, salesW: 0, acosW: 0,
        primaryAsin: '', primaryStore: 'Giga', primarySite: S.site === 'CA' ? 'CA' : 'US', label: selSkuKey
      }) : null;

      const matchSkuText = function (txt) {
        if (!selSkuObj || !txt) return false;
        const up = String(txt).toUpperCase();
        if (selSkuObj.model && up.indexOf(selSkuObj.model) !== -1) return true;
        if (selSkuObj.key && up.indexOf(selSkuObj.key) !== -1) return true;
        for (let i = 0; i < (selSkuObj.asins || []).length; i++) {
          if (up.indexOf(String(selSkuObj.asins[i]).toUpperCase()) !== -1) return true;
        }
        return false;
      };
      const campOkSku = function (c) {
        if (!selSkuObj) return true;
        if (c.asin && selSkuObj.asinsSet[c.asin]) return true;
        if ((c.asins || []).some(function (a) { return selSkuObj.asinsSet[a]; })) return true;
        return matchSkuText((c.msku || '') + ' ' + (c.name || ''));
      };
      const allCamps = allCampsShop.filter(campOkSku);
      const skuCampIdSet = {};
      allCamps.forEach(function (c) { skuCampIdSet[c.id] = 1; });
      const activeCamps = S.adShowPaused ? allCamps : allCamps.filter(function (c) { return c.state === 'enabled'; });
      const pausedCnt = allCamps.filter(function (c) { return c.state !== 'enabled'; }).length;

      const termOkSku = function (t) {
        if (!selSkuObj) return true;
        if (t.cid && skuCampIdSet[t.cid]) return true;
        if (t.asin && selSkuObj.asinsSet[t.asin]) return true;
        if ((t.asins || []).some(function (a) { return selSkuObj.asinsSet[a]; })) return true;
        if (selSkuObj.model && String(t.model || '').toUpperCase() === selSkuObj.model) return true;
        return matchSkuText((t.msku || '') + ' ' + (t.cn || '') + ' ' + (t.gn || ''));
      };
      const asinRowOkSku = function (a) {
        if (!selSkuObj) return true;
        if (a.asin && selSkuObj.asinsSet[a.asin]) return true;
        if (selSkuObj.model && String(a.model || '').toUpperCase() === selSkuObj.model) return true;
        return matchSkuText((a.msku || '') + ' ' + (a.model || ''));
      };

      const rawTerms = (curWinTp.actionTerms || []).filter(function (t) { return shopOk(t.store) && termOkSku(t); });
      const bleedTerms = rawTerms.filter(function (t) {
        if (!S.adShowNegged && t.alreadyNeg) return false;
        if (!S.adShowPaused && t.cState && t.cState !== 'enabled') return false;
        return (t.b === 'negate' || t.b === 'cross_season' || (t.ord === 0 && t.spn >= 4));
      });
      const bleedCamps = activeCamps.filter(function (c) {
        const dgW = (c.dg && c.dg[w]) || c.dg.d7;
        const mW = (c.w && c.w[w]) || c.w.d7;
        return c.state === 'enabled' && (dgW.status === 'inefficient' || (w === 'd7' && c.delta >= 10 && mW.spends >= 10));
      }).sort(function (a, b) { return ((b.w[w] || b.w.d7).spends) - ((a.w[w] || a.w.d7).spends); });
      const stockBrakes = (d.ads.stockBrake || []).filter(function (x) {
        if (!shopOk(x.store)) return false;
        if (!selSkuObj) return true;
        if (x.cid && skuCampIdSet[x.cid]) return true;
        if (x.asin && selSkuObj.asinsSet[x.asin]) return true;
        return matchSkuText((x.msku || '') + ' ' + (x.cn || ''));
      });
      const scaleCamps = activeCamps.filter(function (c) {
        if (c.state !== 'enabled') return false;
        const dgW = (c.dg && c.dg[w]) || c.dg.d7;
        const mW = (c.w && c.w[w]) || c.w.d7;
        const st = dgW.status;
        if (st === 'budget_capped' || st === 'winner') return true;
        const tight = c.oob || c.oobHrs >= 1.5 || (c.tibPct !== null && c.tibPct < 85);
        return tight && mW.orders >= 2 && mW.acos <= (c.tAcos || c.be) * 1.05;
      }).sort(function (a, b) { return ((b.w[w] || b.w.d7).orders) - ((a.w[w] || a.w.d7).orders) || b.oobHrs - a.oobHrs; });

      const filtConvWin = (curWinTp.convTerms || []).filter(function (t) { return shopOk(t.store) && termOkSku(t); });
      const wc = (!selSkuObj && S.adShop === 'all' && curWinTp.wordCloud)
        ? curWinTp.wordCloud
        : buildWcFromConvTerms(filtConvWin);
      const asinTerms = (curWinTp.asinTerms || []).filter(function (t) {
        if (!shopOk(t.store) || !termOkSku(t)) return false;
        if (!S.adShowPaused && t.cState && t.cState !== 'enabled') return false;
        return true;
      });
      const exactNegAll = (curWinTp.exactNegPool || []).filter(function (t) { return shopOk(t.store) && termOkSku(t); });
      const curNegHiddenCnt = (!selSkuObj && S.adShop === 'all')
        ? (curWinTp.alreadyNegHiddenCnt || 0)
        : exactNegAll.filter(function (t) { return t.alreadyNeg; }).length;
      const enDataHitCnt = exactNegAll.filter(function (t) {
        if (!S.enShowNegged && t.alreadyNeg) return false;
        if (!S.adShowPaused && t.cState && t.cState !== 'enabled') return false;
        const okV = S.enMetric === 'ctr' ? (t.ctr > S.enMinVal) : (t.cl > S.enMinVal);
        return okV && t.cvr < S.enMaxCvr;
      }).length;
      const snaps = (S.ops.adSnaps || []).filter(function (sn) {
        if (!selSkuObj) return true;
        if (sn.cid && skuCampIdSet[sn.cid]) return true;
        return matchSkuText((sn.msku || '') + ' ' + (sn.label || ''));
      });

      const byAsinList = (d.ads.byAsin || []).filter(asinRowOkSku);
      const abnAsinCnt = selSkuObj
        ? byAsinList.length
        : byAsinList.filter(function (a) { return a.acos > a.be || (a.abnCamps || 0) > 0; }).length;

      const sa = d.ads.structureAudit || { totalSpend30: 0, totalOverBudgetActive: 0, broadAutoPct: 0, mix: [], alerts: [], overBudgetWinners: [], skuGaps: [], sbGroups: [], sdPlaybook: { hasSd: false, pastBuyerOrders30: 0, promoteTargets: [] }, ownTrafficHeroes: [] };
      const saWinners = (sa.overBudgetWinners || []).filter(function (c) {
        if (!shopOk(c.store)) return false;
        if (!selSkuObj) return true;
        if (c.cid && skuCampIdSet[c.cid]) return true;
        if (c.asin && selSkuObj.asinsSet[c.asin]) return true;
        return matchSkuText((c.msku || '') + ' ' + (c.name || ''));
      });
      const saWinnersSafe = saWinners.filter(function (c) { return !c.stockWarn; });
      const saLostOrdDay = Math.round(saWinnersSafe.reduce(function (s, c) { return s + (c.estLostDailyOrd || 0); }, 0) * 10) / 10;
      const saSkuGapsAll = (sa.skuGaps || []).filter(function (x) {
        if (!shopOk(x.store)) return false;
        if (!selSkuObj) return true;
        if (x.asin && selSkuObj.asinsSet[x.asin]) return true;
        if (selSkuObj.model && String(x.model || '').toUpperCase() === selSkuObj.model) return true;
        return matchSkuText((x.msku || '') + ' ' + (x.model || ''));
      });
      const saMissingCoreCnt = saSkuGapsAll.filter(function (x) { return !x.hasExact || !x.hasAsinPt || !x.hasSb; }).length;

      // Upfront Visual Season -> Product Thumbnail + SKU Selector Bar
      const skuQ = (S.adSkuQ || '').trim().toLowerCase();
      const adSeaCnt = {};
      const adSeaName = {};
      adSkuList.forEach(function (it) {
        const sid = it.sid || 'evergreen';
        adSeaCnt[sid] = (adSeaCnt[sid] || 0) + 1;
        if (!adSeaName[sid]) adSeaName[sid] = it.sName || (sid === 'evergreen' ? '四季常青' : sid);
      });
      const adSeaList = sortSeasonsUpcoming(
        Object.keys(adSeaCnt).map(function (sid) { return { id: sid, name: adSeaName[sid], cnt: adSeaCnt[sid] }; })
      );
      if (S.adSkuSea !== 'all' && !adSeaCnt[S.adSkuSea]) S.adSkuSea = 'all';

      const filteredSkuOpts = adSkuList.filter(function (it) {
        if (S.adSkuSea !== 'all' && (it.sid || 'evergreen') !== S.adSkuSea) return false;
        if (!skuQ) return true;
        return (it.key + ' ' + it.mskus.join(' ') + ' ' + it.asins.join(' ') + ' ' + it.sName + ' ' + it.stores.join(' ')).toLowerCase().indexOf(skuQ) !== -1;
      });
      const showLimit = (S.adSkuSea === 'all' && !skuQ && !S.adSkuGridAll) ? 12 : filteredSkuOpts.length;
      const shownSkuTiles = filteredSkuOpts.slice(0, showLimit);

      const skuSelectHtml = '<div class="card" style="padding:11px 14px;border-color:' + (selSkuObj ? 'var(--ac)' : 'var(--line)') + ';background:' + (selSkuObj ? '#F5FCFA' : 'var(--surface)') + ';display:flex;flex-direction:column;gap:9px">'
        + '<div class="row-b" style="gap:8px;flex-wrap:wrap">'
        + '<div class="row-w" style="gap:7px;flex:1;min-width:min(100%,260px)">'
        + '<span class="b" style="font-size:12.5px;color:var(--ink);white-space:nowrap">按节日选款</span>'
        + '<input data-fk="ad_sku_q" class="ctl" style="width:155px;padding:4px 8px;font-size:12px" value="' + esc(S.adSkuQ) + '" oninput="onSearchInp(function(){S.adSkuQ=event.target.value})" oncompositionend="window._ime=false;S.adSkuQ=this.value;render()" placeholder="搜款号 / ASIN..." />'
        + (selSkuObj ? '<button class="btn btn-sm btn-dg" style="white-space:nowrap" onclick="S.adSku=\'\';render()">✕ 清除锁定 (' + esc(selSkuObj.key) + ')</button>' : '<span class="sub">点下方任意产品略缩图，立即聚焦该款全部广告</span>')
        + '</div>'
        + '<div class="row-w" style="gap:6px;max-width:100%">'
        + '<div class="seg" title="同步切换活动与搜索词的近7天 / 近14天 / 近30天实测数据">'
        + '<button class="seg-b ' + (w === 'd7' ? 'on' : '') + '" onclick="S.adWin=\'d7\';render()">近7天</button>'
        + '<button class="seg-b ' + (w === 'd14' ? 'on' : '') + '" onclick="S.adWin=\'d14\';render()">近14天</button>'
        + '<button class="seg-b ' + (w === 'd30' ? 'on' : '') + '" onclick="S.adWin=\'d30\';render()">近30天</button>'
        + '</div>'
        + '<div class="seg">'
        + '<button class="seg-b ' + (S.adShop === 'all' ? 'on' : '') + '" onclick="S.adShop=\'all\';S.shop=\'all\';render()">双店</button>'
        + '<button class="seg-b ' + (S.adShop === 'Giga' ? 'on' : '') + '" onclick="S.adShop=\'Giga\';S.shop=\'Giga\';render()">Giga</button>'
        + '<button class="seg-b ' + (S.adShop === 'InGozen' ? 'on' : '') + '" onclick="S.adShop=\'InGozen\';S.shop=\'InGozen\';render()">InGozen(' + igCampCnt + ')</button>'
        + '</div></div></div>'
        + '<div class="pills" style="gap:5px">'
        + '<button class="pill ' + (S.adSkuSea === 'all' ? 'on-ac' : '') + '" onclick="S.adSkuSea=\'all\';render()">全部季节 <span class="pcnt">' + adSkuList.length + '</span></button>'
        + adSeaList.map(function (s) {
          return '<button class="pill ' + (S.adSkuSea === s.id ? 'on-ac' : '') + '" onclick="S.adSkuSea=\'' + jsq(s.id) + '\';render()">' + esc(s.name) + ' <span class="pcnt">' + s.cnt + '</span></button>';
        }).join('')
        + '</div>'
        + (shownSkuTiles.length
          ? ('<div class="ad-sku-grid">'
            + shownSkuTiles.map(function (it) {
              const isOn = selSkuKey === it.key;
              const thumb = it.primaryAsin ? skuImgT(it.primaryAsin, it.img, 36, it.model, it.mskus[0] || it.key) : imgT('', 36);
              const acosTxt = it.acosW > 0 ? (' · ' + it.acosW + '%') : '';
              return '<button type="button" class="ad-sku-tile ' + (isOn ? 'on' : '') + '" onclick="S.adSku=(S.adSku===\'' + jsq(it.key) + '\'?\'\':\'' + jsq(it.key) + '\');if(S.adSku){S.adOnlyAbn=false;}render()" title="' + esc(it.label + ' · ' + it.sName + ' · ' + it.enabledCampCnt + '开') + '">'
                + thumb
                + '<div style="min-width:0;flex:1">'
                + '<div class="at-m">' + esc(it.key) + (it.stores.indexOf('InGozen') !== -1 && it.stores.length === 1 ? ' <span class="tag tag-n" style="font-size:9px;padding:0 3px">IG</span>' : '') + '</div>'
                + '<div class="at-s tnum">' + fM0(it.spendW, d.sym) + ' · ' + it.ordW + '单' + acosTxt + '</div>'
                + '</div></button>';
            }).join('')
            + '</div>'
            + (filteredSkuOpts.length > shownSkuTiles.length
              ? ('<div style="display:flex;justify-content:center"><button class="btn btn-sm btn-ghost" onclick="S.adSkuGridAll=true;render()">展开全部 ' + filteredSkuOpts.length + ' 款产品 ▾</button></div>')
              : (S.adSkuSea === 'all' && !skuQ && S.adSkuGridAll && filteredSkuOpts.length > 12
                ? '<div style="display:flex;justify-content:center"><button class="btn btn-sm btn-ghost" onclick="S.adSkuGridAll=false;render()">收起至前 12 款 ▴</button></div>'
                : '')))
          : '<div class="sub" style="padding:6px 0">当前筛选下无匹配 SKU</div>')
        + (selSkuObj
          ? ('<div class="row-b" style="padding:8px 11px;border-radius:8px;background:#fff;border:1px solid #B2E2DA;gap:10px;flex-wrap:wrap">'
            + '<div class="row-w" style="gap:9px">'
            + (selSkuObj.primaryAsin ? skuImgT(selSkuObj.primaryAsin, selSkuObj.img, 36, selSkuObj.model, selSkuObj.mskus[0] || selSkuObj.key) : '')
            + '<div><div class="b" style="font-size:13px">已锁定 SKU：' + esc(selSkuObj.label)
            + (selSkuObj.sName ? (' <span class="tag tag-ac" style="font-size:10.5px">' + esc(selSkuObj.sName) + '</span>') : '')
            + (selSkuObj.stores.length ? (' <span class="tag tag-n" style="font-size:10.5px">' + esc(selSkuObj.stores.join(' + ')) + '</span>') : '')
            + '</div><div class="sub" style="margin-top:2px">'
            + (selSkuObj.asins.length ? ('ASIN: <span style="font-family:monospace">' + esc(selSkuObj.asins.slice(0, 3).join(' / ')) + '</span> · ') : '')
            + '关联开启活动 <b>' + selSkuObj.enabledCampCnt + '</b>/' + selSkuObj.campCnt + ' 个 · 实时可售 <b>' + selSkuObj.avail + '</b> 件' + (selSkuObj.inb > 0 ? (' (在途 ' + selSkuObj.inb + ')') : '')
            + '</div></div></div>'
            + '<div class="row-w tnum" style="gap:12px;font-size:12px">'
            + '<span>' + wLbl + '花费 <b>' + fM(selSkuObj.spendW, d.sym) + '</b></span>'
            + '<span>出单 <b class="tok">' + selSkuObj.ordW + ' 单</b></span>'
            + '<span>ACoS <b class="' + (selSkuObj.acosW > 35 ? 'td' : 'tok') + '">' + fP(selSkuObj.acosW) + '</b></span>'
            + (selSkuObj.primaryAsin ? ('<button class="btn btn-sm btn-soft" onclick="openDrawer(\'' + (selSkuObj.primaryStore || 'Giga') + ':' + (selSkuObj.primarySite || 'US') + ':' + selSkuObj.primaryAsin + '\')">360°详情</button>') : '')
            + '</div></div>')
          : '')
        + '</div>';

      if (S.adView === 'asin' || S.adView === 'roots') S.adView = 'desk';

      const subBar = skuSelectHtml + '<div class="row-b" style="gap:8px;flex-wrap:wrap"><div class="pills ad-views">'
        + '<button class="pill ' + (S.adView === 'desk' ? 'on-ac' : '') + '" onclick="S.adView=\'desk\';render()">今日行动台 <span class="pcnt">' + (bleedTerms.length + stockBrakes.length + scaleCamps.length) + '</span></button>'
        + '<button class="pill ' + (S.adView === 'exact_neg' ? 'on-ac' : '') + '" onclick="S.adView=\'exact_neg\';render()">精准否词 <span class="pcnt">' + enDataHitCnt + '</span></button>'
        + '<button class="pill ' + (S.adView === 'structure' ? 'on-ac' : '') + '" onclick="S.adView=\'structure\';render()">结构缺口体检 <span class="pcnt">' + (saWinners.length + saMissingCoreCnt) + '</span></button>'
        + '<button class="pill ' + (S.adView === 'cloud' ? 'on-ac' : '') + '" onclick="S.adView=\'cloud\';render()">出单词云 <span class="pcnt">' + (wc.queries || []).length + '</span></button>'
        + '<button class="pill ' + (S.adView === 'product' ? 'on-ac' : '') + '" onclick="S.adView=\'product\';render()">按产品调优 <span class="pcnt">' + abnAsinCnt + '</span></button>'
        + '<button class="pill ' + (S.adView === 'expand' ? 'on-ac' : '') + '" onclick="S.adView=\'expand\';render()">高转化拓词</button>'
        + '<button class="pill ' + (S.adView === 'campaigns' ? 'on-ac' : '') + '" onclick="S.adView=\'campaigns\';render()">全部活动 <span class="pcnt">' + activeCamps.length + '</span></button>'
        + '<button class="pill ' + (S.adView === 'track' ? 'on-ac' : '') + '" onclick="S.adView=\'track\';render()">7 天追踪 <span class="pcnt">' + snaps.length + '</span></button>'
        + '</div></div>';

      // ==================== VIEW 0C: EXACT NEGATION (SKU-ATTRIBUTE AUTO-SCREENER + DATA THRESHOLD) ====================
      if (S.adView === 'exact_neg') {
        if (S.enTab === 'theme' || !S.enTab) S.enTab = 'attr';
        const enQ = (S.enQ || '').trim().toLowerCase();

        // Build product lookup by model/asin for attribute extraction
        const prodByModel = {};
        const prodByAsin = {};
        (d.products || []).forEach(function (p) {
          const mk = extractModelKey(p.model || p.msku);
          if (mk && !prodByModel[mk]) prodByModel[mk] = p;
          if (p.asin && !prodByAsin[p.asin]) prodByAsin[p.asin] = p;
        });
        const selProd = selSkuObj
          ? (prodByAsin[selSkuObj.primaryAsin] || prodByModel[selSkuObj.model || selSkuObj.key] || null)
          : null;

        // Rule-based SKU attribute screener (replicates Gemini irrelevant term filtering!)
        const CLOTHING_RE = /\b(outfit|outfits|clothes|clothing|costume|costumes|dress|dresses|hat|hats|raincoat|robe|bathrobe|hoodie|suit|vest|scarf|sweater|shirt|jacket|apron|cape|coat|bow|bonnet|bandana|accessories|accessory|wear|apparel|fashion|bikini|swimsuit|pajama|tuxedo|skirt|pants|shorts|boots|shoes|glasses|sunglasses|umbrella|wig|tutu|poncho|overalls|jersey|uniform)\b/i;
        const DIY_STORAGE_RE = /\b(sewing\s+patterns?|patterns?|crochet|crocheted|knit|knitting|knitted|storage|suitcase|closet|hanger|hangers|wardrobe|organizer|rack|stand|diy|template|pdf)\b/i;
        const MINI_SIZE_RE = /\b(mini|miniature|desktop|desk|7\s*inch|8\s*inch|10\s*inch|12\s*inch|14\s*inch|15\s*inch|17\s*inch|small\s+goose|tiny)\b/i;
        const ANIMALS = ['cow', 'duck', 'frog', 'pig', 'dog', 'cat', 'chicken', 'rooster', 'bunny', 'rabbit', 'gnome', 'skeleton', 'flamingo', 'deer', 'bear', 'turkey', 'bee', 'ladybug', 'butterfly'];
        const STYLES = ['raincoat', 'bathrobe', 'robe', 'hoodie', 'police', 'cop', 'nurse', 'doctor', 'chef', 'cowboy', 'witch', 'santa', 'elf', 'reindeer', 'birthday', 'graduation', 'wedding', 'bride', 'bikini', 'swimsuit', 'pajama', 'tuxedo', 'baseball', 'football', 'golf', 'soccer', 'pirate', 'vampire', 'ghost', 'pumpkin', 'scarecrow', 'snowman', 'gardener', 'farmer', 'mermaid', 'princess', 'fairy', 'angel'];
        const SEASONS_MAP = [
          { id: 'christmas', re: /\b(christmas|xmas|santa|grinch|reindeer|gingerbread|nutcracker|elf)\b/i, lbl: '圣诞' },
          { id: 'halloween', re: /\b(halloween|witch|spooky|ghost|skeleton|vampire|pumpkin|mummy)\b/i, lbl: '万圣节' },
          { id: 'thanksgiving', re: /\b(thanksgiving|turkey|pilgrim)\b/i, lbl: '感恩节' },
          { id: 'valentine', re: /\b(valentine|valentines|cupid|galentine)\b/i, lbl: '情人节' },
          { id: 'st_patrick', re: /\b(st\.?\s*patrick|patricks|shamrock|leprechaun|irish|clover)\b/i, lbl: '圣帕特里克' },
          { id: 'easter', re: /\b(easter|bunny|rabbit|easter\s+egg)\b/i, lbl: '复活节' },
          { id: 'patriotic', re: /\b(4th\s+of\s+july|fourth\s+of\s+july|july\s+4|patriotic|independence\s+day|memorial\s+day|uncle\s+sam)\b/i, lbl: '独立日' },
          { id: 'winter', re: /\b(winter|snowman|snowflake|puffer|ski)\b/i, lbl: '冬季' },
          { id: 'fall', re: /\b(fall|autumn|harvest|maple|scarecrow)\b/i, lbl: '秋季' },
          { id: 'summer', re: /\b(summer|beach|hawaiian|luau|bikini|swimsuit|pool|flamingo)\b/i, lbl: '夏季' },
          { id: 'spring', re: /\b(spring|floral|tulip|daisy|gardener)\b/i, lbl: '春季' },
        ];
        const COLORS = ['red', 'blue', 'green', 'yellow', 'purple', 'pink', 'black', 'orange', 'white', 'brown'];

        const evalAttrMismatch = function (t) {
          const q = String(t.q || '').trim().toLowerCase();
          if (!q || /^b0[a-z0-9]{8}$/i.test(q)) return null;
          const p = selProd || prodByAsin[t.asin] || prodByModel[extractModelKey(t.msku || t.cn)] || null;
          const titleL = String((p && p.title) || '').toLowerCase();
          const sid = (p && p.seasonId) || t.sid || '';
          const reasons = [];
          let tier = 0;

          if (/\b(goose|geese)\b/i.test(q) && !CLOTHING_RE.test(q)) {
            reasons.push('鹅本体(非衣服)'); tier = 1;
          }
          if (!/\b(goose|geese|duck)\b/i.test(q) && /\b(decor|statue|ornament|yard|garden|lawn|figurine)\b/i.test(q)) {
            reasons.push('泛庭院装饰'); tier = 1;
          }
          const diyM = q.match(DIY_STORAGE_RE);
          if (diyM && titleL.indexOf(diyM[1].toLowerCase()) === -1) {
            reasons.push('图纸/收纳:' + diyM[1]); tier = 1;
          }
          const szM = q.match(MINI_SIZE_RE);
          if (szM && !/\b(mini|14|15|17|small)\b/i.test(titleL)) {
            reasons.push('尺寸不符:' + szM[1]); tier = 1;
          }
          for (let i = 0; i < ANIMALS.length; i++) {
            const an = ANIMALS[i];
            if (new RegExp('\\b' + an + 's?\\b', 'i').test(q) && titleL.indexOf(an) === -1) {
              reasons.push('错动物/角色:' + an); tier = 1; break;
            }
          }
          if (sid) {
            for (let i = 0; i < SEASONS_MAP.length; i++) {
              const sm = SEASONS_MAP[i];
              if (sm.id === sid) continue;
              if (sm.re.test(q) && !sm.re.test(titleL)) {
                reasons.push('节日冲突:' + sm.lbl); tier = 1; break;
              }
            }
          }
          if (titleL) {
            for (let i = 0; i < STYLES.length; i++) {
              const st = STYLES[i];
              if (new RegExp('\\b' + st + 's?\\b', 'i').test(q) && titleL.indexOf(st) === -1) {
                reasons.push('款式冲突:' + st); tier = 1; break;
              }
            }
          }
          if (!tier && titleL) {
            for (let i = 0; i < COLORS.length; i++) {
              const cl = COLORS[i];
              if (new RegExp('\\b' + cl + '\\b', 'i').test(q) && titleL.indexOf(cl) === -1) {
                reasons.push('颜色不符:' + cl); tier = 2; break;
              }
            }
          }
          if (!reasons.length) return null;
          if ((t.ord || 0) >= 1 && tier === 1) tier = 2;
          return { tier: tier, reasons: reasons };
        };

        const attrPool = exactNegAll.filter(function (t) {
          if (!S.enShowNegged && t.alreadyNeg) return false;
          if (!S.adShowPaused && t.cState && t.cState !== 'enabled') return false;
          if (enQ && (t.q + ' ' + t.cn + ' ' + t.gn + ' ' + t.msku + ' ' + t.sName).toLowerCase().indexOf(enQ) === -1) return false;
          return true;
        });
        const attrDefinite = [];
        const attrSuspect = [];
        attrPool.forEach(function (t, i) {
          const res = evalAttrMismatch(t);
          if (!res) return;
          const row = Object.assign({}, t, { _k: 'ena_' + t.cid + '_' + t.agid + '_' + t.q + '_' + i, _tier: res.tier, _reasons: res.reasons });
          if (res.tier === 1) attrDefinite.push(row);
          else attrSuspect.push(row);
        });
        attrDefinite.sort(function (a, b) { return (b.spn || 0) - (a.spn || 0) || (b.cl || 0) - (a.cl || 0); });
        attrSuspect.sort(function (a, b) { return (b.spn || 0) - (a.spn || 0) || (b.cl || 0) - (a.cl || 0); });

        const uniqDefQueries = [];
        const seenDefQ = {};
        attrDefinite.forEach(function (r) {
          const ql = String(r.q || '').trim().toLowerCase();
          if (ql && !seenDefQ[ql]) { seenDefQ[ql] = 1; uniqDefQueries.push(r.q); }
        });
        window._attrDefPlaintext = uniqDefQueries.join('\n');

        const dataRows = exactNegAll.filter(function (t) {
          if (!S.enShowNegged && t.alreadyNeg) return false;
          if (!S.adShowPaused && t.cState && t.cState !== 'enabled') return false;
          const okV = S.enMetric === 'ctr' ? (t.ctr > S.enMinVal) : (t.cl > S.enMinVal);
          if (!okV || t.cvr >= S.enMaxCvr) return false;
          if (enQ && (t.q + ' ' + t.cn + ' ' + t.gn + ' ' + t.msku + ' ' + t.sName).toLowerCase().indexOf(enQ) === -1) return false;
          return true;
        }).map(function (t, i) {
          return Object.assign({}, t, { _k: 'end_' + t.cid + '_' + t.agid + '_' + t.q + '_' + i });
        }).sort(function (a, b) {
          return (S.enMetric === 'ctr' ? (b.ctr - a.ctr) : (b.cl - a.cl)) || b.spn - a.spn;
        });

        const curRows = S.enTab === 'data' ? dataRows : attrDefinite;
        curRows.forEach(function (r) { if (S.enPick[r._k] === undefined && !r.alreadyNeg) S.enPick[r._k] = true; });
        window._enRows = curRows;
        const pickedCnt = curRows.filter(function (r) { return S.enPick[r._k]; }).length;
        const curSpendSum = curRows.reduce(function (s, r) { return s + (r.spn || 0); }, 0);

        const enTop = '<div class="card c-pad" style="display:flex;flex-direction:column;gap:10px">'
          + '<div class="row-b" style="flex-wrap:wrap;gap:8px"><div class="row-w" style="gap:8px">'
          + '<div class="seg" style="width:360px">'
          + '<button class="seg-b ' + (S.enTab === 'attr' ? 'on' : '') + '" onclick="S.enTab=\'attr\';render()">按产品属性筛无关词 (' + uniqDefQueries.length + ')</button>'
          + '<button class="seg-b ' + (S.enTab === 'data' ? 'on' : '') + '" onclick="S.enTab=\'data\';render()">数据阈值精准否词 (' + dataRows.length + ')</button>'
          + '</div>'
          + '<span class="sub">基于 <b>' + wLbl + '</b> 实跑搜索词 · ' + (selProd ? ('已按 <b>' + esc(selSkuObj.key) + '</b> 标题属性自动比对') : '在上方点选单个 SKU 可按该品属性精准筛词') + '</span>'
          + '</div>'
          + '<div class="row-w" style="gap:6px">'
          + '<label class="sub row-w" style="cursor:pointer"><input type="checkbox" ' + (S.enShowNegged ? 'checked' : '') + ' onchange="S.enShowNegged=this.checked;render()"/> 含后台已否</label>'
          + '<input data-fk="en_q" class="ctl" style="width:155px;padding:4px 8px" value="' + esc(S.enQ) + '" oninput="onSearchInp(function(){S.enQ=event.target.value})" oncompositionend="window._ime=false;S.enQ=this.value;render()" placeholder="搜搜索词/活动..." />'
          + '<button class="btn btn-sm" onclick="(window._enRows||[]).forEach(function(r){S.enPick[r._k]=true});render()">全选</button>'
          + '<button class="btn btn-sm btn-ghost" onclick="(window._enRows||[]).forEach(function(r){S.enPick[r._k]=false});render()">清空</button>'
          + '<button class="btn btn-sm btn-soft" onclick="copyExactNegPicked()">复制已选 (' + pickedCnt + ')</button>'
          + '<button class="btn btn-sm btn-dg" ' + (pickedCnt === 0 ? 'disabled' : '') + ' onclick="exportExactNegBulk()">导出 Bulk (' + pickedCnt + ')</button>'
          + '</div></div>';

        let filterBox = '';
        if (S.enTab === 'data') {
          filterBox = '<div class="row-b" style="padding-top:8px;border-top:1px dashed var(--line);flex-wrap:wrap;gap:8px">'
            + '<div class="row-w" style="gap:8px;flex-wrap:wrap">'
            + '<span class="b" style="font-size:12px">精准否词数据阈值：</span>'
            + '<div class="seg" style="width:210px">'
            + '<button class="seg-b ' + (S.enMetric === 'clicks' ? 'on' : '') + '" onclick="S.enMetric=\'clicks\';render()">点击量 &gt; 阈值</button>'
            + '<button class="seg-b ' + (S.enMetric === 'ctr' ? 'on' : '') + '" onclick="S.enMetric=\'ctr\';render()">点击率 CTR &gt; %</button>'
            + '</div>'
            + '<label class="row-w" style="font-size:12px;gap:4px">' + (S.enMetric === 'ctr' ? 'CTR &gt;' : '点击量 &gt;')
            + '<input type="number" class="ctl tnum" style="width:66px;padding:4px 6px" value="' + S.enMinVal + '" onchange="S.enMinVal=Math.max(1,Number(this.value)||20);render()"/>' + (S.enMetric === 'ctr' ? '%' : '次') + '</label>'
            + '<label class="row-w" style="font-size:12px;gap:4px">且 转化率 CVR &lt; '
            + '<input type="number" step="0.5" class="ctl tnum" style="width:62px;padding:4px 6px" value="' + S.enMaxCvr + '" onchange="S.enMaxCvr=Math.max(0.5,Number(this.value)||4);render()"/>%</label>'
            + '</div>'
            + '<div class="sub">命中 <b class="td tnum">' + dataRows.length + '</b> 条高点低转词 · 累计消耗 <b class="td tnum">' + fM(curSpendSum, d.sym) + '</b></div></div>';
        } else {
          filterBox = '<div style="padding-top:8px;border-top:1px dashed var(--line);display:flex;flex-direction:column;gap:8px">'
            + (selProd ? ('<div class="sub">当前比对基准：<b>' + esc(selProd.msku) + '</b> · ' + esc(selProd.seasonName) + ' · <span style="color:var(--ink2)">' + esc((selProd.title || '').slice(0, 110)) + '</span></div>') : '')
            + (uniqDefQueries.length
              ? ('<div style="background:#0F172A;color:#E2E8F0;border-radius:10px;padding:12px 14px">'
                + '<div class="row-b" style="margin-bottom:8px"><span style="font-size:12px;font-weight:700;color:#fff">1. 明确无关词（直接复制，领星勾选精确否定 · 去重共 ' + uniqDefQueries.length + ' 词 · 累计浪费 ' + fM(curSpendSum, d.sym) + '）</span>'
                + '<button class="btn btn-sm" style="background:#1E293B;color:#fff;border-color:#334155" onclick="copyTxt(window._attrDefPlaintext,\'明确无关词(' + uniqDefQueries.length + ')\')">一键复制纯文本</button></div>'
                + '<pre style="margin:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;line-height:1.65;max-height:185px;overflow-y:auto;white-space:pre-wrap;color:#CBD5E1">' + esc(window._attrDefPlaintext) + '</pre></div>')
              : '<div class="sub">当前筛选下暂未发现明确属性冲突的 0 单无关搜索词（已扫描 ' + attrPool.length + ' 条实跑搜索词）</div>')
            + '</div>';
        }

        const enTable = '<div class="card" style="overflow:hidden"><div class="tw"><table class="ct"><thead><tr>'
          + '<th style="width:32px">选</th><th>待精准否定搜索词</th><th>' + (S.enTab === 'attr' ? '属性冲突原因' : '点击 / CTR') + '</th><th>转化率 / 订单</th><th>' + wLbl + '花费 / CPC</th><th>来源活动 / 广告组</th><th style="width:68px">操作</th>'
          + '</tr></thead><tbody>'
          + (curRows.slice(0, 120).map(function (t) {
            const on = Boolean(S.enPick[t._k]);
            const shB = t.store === 'InGozen' ? '<span class="tag tag-in" style="margin-right:3px">IG</span>' : '';
            return '<tr style="' + (t.alreadyNeg ? 'opacity:.52' : '') + '">'
              + '<td><input type="checkbox" ' + (on ? 'checked' : '') + ' onchange="S.enPick[\'' + jsq(t._k) + '\']=this.checked;render()"/></td>'
              + '<td><div class="b" style="font-size:12.5px">' + shB + esc(t.q) + (t.alreadyNeg ? ' <span class="tag tag-n">后台已否</span>' : '') + '</div>'
              + '<div class="sub">' + esc((t.msku || t.sName) + (t.owner ? (' · ' + t.owner) : '')) + '</div></td>'
              + (S.enTab === 'attr'
                ? ('<td>' + (t._reasons || []).map(function (rs) { return '<span class="tag tag-dg" style="margin-right:4px">' + esc(rs) + '</span>'; }).join('') + '</td>')
                : ('<td class="tnum"><b class="' + (S.enMetric === 'clicks' ? 'td' : '') + '">' + t.cl + ' 点击</b> · <b class="' + (S.enMetric === 'ctr' ? 'td' : '') + '">CTR ' + t.ctr + '%</b><div class="sub">曝光 ' + (t.impr || 0).toLocaleString('en-US') + '</div></td>'))
              + '<td class="tnum"><b class="' + (t.cvr < S.enMaxCvr ? 'td' : 'tok') + '">' + t.cvr + '%</b><div class="sub">' + t.ord + ' 单 · ' + t.cl + '点</div></td>'
              + '<td class="tnum"><b class="td">' + fM(t.spn, t.sym || d.sym) + '</b><div class="sub">CPC ' + fM(t.cpc, t.sym || d.sym) + '</div></td>'
              + '<td style="max-width:210px"><div class="b" style="font-size:11.5px">' + esc(t.cn) + '</div><div class="sub">' + esc(t.gn + ' · ' + t.site) + '</div></td>'
              + '<td><button class="btn btn-sm btn-ghost" onclick="copyTxt(\'' + jsq(t.q) + '\',\'精准否词\')">复制</button></td></tr>';
          }).join('') || '<tr><td colspan="7" class="empty"><b>当前条件下暂无需要精准否定的搜索词</b>' + (S.enTab === 'attr' ? '可切换近30天或选择其他 SKU 检查' : '可放宽上方点击/转化率阈值查看') + '</td></tr>')
          + '</tbody></table></div></div>';

        const suspectHtml = (S.enTab === 'attr' && attrSuspect.length)
          ? ('<div class="card" style="overflow:hidden"><div class="c-head"><h2>2. 疑似冲突词 · 人工复核区 (' + attrSuspect.length + ' 条 · 含颜色不符或曾出单冲突词，未混入上方一键否词)</h2></div>'
            + '<div class="tw"><table class="ct"><thead><tr><th>搜索词</th><th>疑似原因</th><th>点击 / 订单 / 花费</th><th>来源活动</th><th style="width:68px">操作</th></tr></thead><tbody>'
            + attrSuspect.slice(0, 40).map(function (t) {
              return '<tr><td><b>' + esc(t.q) + '</b></td><td>' + (t._reasons || []).map(function (rs) { return '<span class="tag tag-wn" style="margin-right:4px">' + esc(rs) + '</span>'; }).join('') + '</td>'
                + '<td class="tnum">' + t.cl + '点 · <b>' + t.ord + '单</b> · ' + fM(t.spn, t.sym || d.sym) + '</td>'
                + '<td class="sub">' + esc(t.cn) + '</td>'
                + '<td><button class="btn btn-sm btn-ghost" onclick="copyTxt(\'' + jsq(t.q) + '\',\'搜索词\')">复制</button></td></tr>';
            }).join('') + '</tbody></table></div></div>')
          : '';

        return '<div class="stack">' + subBar + enTop + filterBox + '</div>' + enTable + suspectHtml + '</div>';
      }

      // ==================== VIEW 0B: AD STRUCTURE GAP AUDIT & OVER-BUDGET WINNERS ====================
      if (S.adView === 'structure') {
        // Dynamically compute spend mix for the active 7/14/30d window AND current owner/shop filter!
        const classifyMixB = function (c) {
          const nm = String(c.name || ''), sp = String(c.sp || '').toUpperCase();
          if (sp === 'SB' || sp === 'SBV' || /^SB[-_\s]/i.test(nm)) return 'sb';
          if (sp === 'SD' || /^SD[-_\s]/i.test(nm)) return 'sd';
          if (c.tt === '自动' || /自动|auto|\-AT\-|\-AT\b/i.test(nm)) return 'auto';
          if (/asin|定投|定位|竞品|防守|关联|\-PT\b/i.test(nm)) return 'asinPt';
          if (/精准|精确|exact|\-EX\-|\-EX\b/i.test(nm)) return 'exact';
          if (/词组|phrase|\-PH\-|\-PH\b|\sPH$/i.test(nm)) return 'phrase';
          return 'broad';
        };
        const dynMixMap = {
          broad: { id: 'broad', label: 'SP 广泛', target: '35~50%', spend: 0, sales: 0, orders: 0, enabled: 0 },
          auto: { id: 'auto', label: 'SP 自动', target: '15~25%', spend: 0, sales: 0, orders: 0, enabled: 0 },
          exact: { id: 'exact', label: 'SP 精准', target: '15~25%', spend: 0, sales: 0, orders: 0, enabled: 0 },
          phrase: { id: 'phrase', label: 'SP 词组', target: '5~10%', spend: 0, sales: 0, orders: 0, enabled: 0 },
          asinPt: { id: 'asinPt', label: 'ASIN 定投', target: '8~15%', spend: 0, sales: 0, orders: 0, enabled: 0 },
          sb: { id: 'sb', label: 'SB 品牌/视频', target: '10~15%', spend: 0, sales: 0, orders: 0, enabled: 0 },
          sd: { id: 'sd', label: 'SD 老客再营销', target: '3~8%', spend: 0, sales: 0, orders: 0, enabled: 0 },
        };
        let dynTotalSpend = 0, dynOobCnt = 0;
        const fxRate = (DATA && DATA.fx) || 0.73;
        allCamps.forEach(function (c) {
          const mb = dynMixMap[classifyMixB(c)];
          const mw = (c.w && c.w[w]) || c.w.d30;
          const mult = (S.site === 'ALL' && c.site === 'CA') ? fxRate : 1;
          const spV = (mw.spends || 0) * mult, saV = (mw.sales || 0) * mult;
          mb.spend += spV; mb.sales += saV; mb.orders += (mw.orders || 0);
          if (c.state === 'enabled') { mb.enabled++; if (c.oob || c.oobHrs >= 1) dynOobCnt++; }
          dynTotalSpend += spV;
        });
        const dynMixList = Object.keys(dynMixMap).map(function (k) {
          const x = dynMixMap[k];
          return Object.assign({}, x, {
            spend: Math.round(x.spend * 100) / 100,
            pct: dynTotalSpend > 0 ? Math.round((x.spend / dynTotalSpend) * 1000) / 10 : 0,
            acos: x.sales > 0 ? Math.round((x.spend / x.sales) * 1000) / 10 : 0,
          });
        });
        const mixColors = { broad: '#2563EB', auto: '#7C3AED', exact: '#0D7A6F', phrase: '#0EA5E9', asinPt: '#D97706', sb: '#10B981', sd: '#EC4899' };
        const mixRows = dynMixList.map(function (m) {
          const col = mixColors[m.id] || '#64748B';
          const isAlert = (m.id === 'broad' && m.pct > 60) || (m.id === 'exact' && m.pct < 8) || (m.id === 'asinPt' && m.pct < 5) || (m.id === 'sb' && m.pct < 6) || (m.id === 'sd' && m.pct === 0);
          return '<div class="hbar-row" style="cursor:default">'
            + '<span class="hbar-l" style="width:110px;font-weight:700">' + esc(m.label) + '</span>'
            + '<div class="hbar-tr" style="flex:1"><div class="hbar-f" style="width:' + Math.max(m.pct > 0 ? 1.5 : 0, Math.min(100, m.pct)) + '%;background:' + col + '"></div></div>'
            + '<span class="tnum" style="width:270px;text-align:right;font-size:11.5px">'
            + '<b style="color:' + (isAlert ? '#B42318' : 'var(--ink)') + '">' + m.pct + '%</b> · ' + fM0(m.spend, d.sym) + ' (' + m.enabled + '开) · ACOS ' + (m.acos > 0 ? (m.acos + '%') : '-') + ' <span class="sub">| 目标 ' + esc(m.target) + '</span>'
            + '</span></div>';
        }).join('');

        const alertChips = (sa.alerts || []).map(function (a) {
          const cls = a.tone === 'danger' ? 'tag-dg' : a.tone === 'ok' ? 'tag-ok' : 'tag-wn';
          return '<span class="tag ' + cls + '" style="font-size:11.5px;padding:4px 9px">' + esc(a.text) + '</span>';
        }).join('');

        const mixCard = '<div class="card"><div class="c-head"><h2>📊 全盘广告结构健康度（' + wLbl + '总花费 ' + fM0(dynTotalSpend, d.sym) + ' · 撞预算开启活动 ' + dynOobCnt + ' 个' + (S.owner !== 'all' ? (' · ' + esc(S.owner)) : '') + '）</h2>'
          + '<span class="sub">红字 = 偏离鹅服类目健康区间</span></div>'
          + '<div class="c-pad"><div style="display:flex;flex-direction:column;gap:7px">' + mixRows + '</div>'
          + (alertChips ? ('<div class="row-w" style="gap:6px;margin-top:10px;padding-top:9px;border-top:1px dashed var(--line);flex-wrap:wrap">' + alertChips + '</div>') : '')
          + '</div></div>';

        // Register Bulk rows for Over-Budget Profitable Winners
        const oobBulkMap = {};
        const oobKeys = [];
        saWinners.forEach(function (c) {
          const k = 'oob_' + c.cid;
          if (!c.stockWarn) {
            oobKeys.push(k);
            if (S.adStructPick[k] === undefined) S.adStructPick[k] = true;
            oobBulkMap[k] = { entity: 'Campaign', op: 'Update', cid: c.cid, cn: c.name, state: 'enabled', bud: c.sugBud };
          }
        });
        window._oobBulkMap = oobBulkMap;
        window._oobBulkKeys = oobKeys;
        const oobPickedCnt = oobKeys.filter(function (k) { return S.adStructPick[k]; }).length;

        const oobTable = '<div class="card" style="overflow:hidden"><div class="c-head">'
          + '<h2>🔥 撞预算盈利活动急诊表（' + saWinners.length + ' 个盈利撞顶 · 库存安全可立即加预算 ' + saWinnersSafe.length + ' 个 · 预计日漏 ~' + saLostOrdDay + ' 单）</h2>'
          + '<div class="row-w">'
          + '<button class="btn btn-sm" onclick="(window._oobBulkKeys||[]).forEach(function(k){S.adStructPick[k]=true});render()">全选安全加预算</button>'
          + '<button class="btn btn-sm btn-ghost" onclick="(window._oobBulkKeys||[]).forEach(function(k){S.adStructPick[k]=false});render()">取消全选</button>'
          + '<button class="btn btn-sm btn-p" ' + (oobPickedCnt === 0 ? 'disabled' : '') + ' onclick="exportOverBudgetBulk()">⬇ 导出提预算 SP Bulk (' + oobPickedCnt + ')</button>'
          + '</div></div>'
          + '<div class="tw" style="max-height:360px"><table class="ct"><thead><tr><th style="width:32px">选</th><th>盈利撞顶活动 / SKU</th><th>7d / 30d 表现</th><th>断预算时长 &amp; 预计日漏单</th><th>实时FBA库存护栏</th><th>建议日预算</th></tr></thead><tbody>'
          + (saWinners.map(function (c) {
            const k = 'oob_' + c.cid;
            const shB = c.store === 'InGozen' ? '<span class="tag tag-in" style="margin-right:3px">IG</span>' : '';
            const stockTag = c.avail === null
              ? '<span class="sub">多SKU/未匹配</span>'
              : (c.stockWarn
                ? ('<span class="tag tag-dg">⚠️ 仅剩 ' + c.avail + ' 件(先补货)</span><div class="sub">在途 ' + c.inb + ' 件</div>')
                : ('<span class="tag tag-ok">✅ 可售 ' + c.avail + ' 件</span><div class="sub">' + (c.inb > 0 ? ('在途 ' + c.inb + ' 件') : '库存健康') + '</div>'));
            return '<tr style="' + (c.stockWarn ? 'background:#FFF7F6' : '') + '">'
              + '<td>' + (c.stockWarn ? '<span title="低库存保护不建议盲目加预算">🛡️</span>' : ('<input type="checkbox" ' + (S.adStructPick[k] ? 'checked' : '') + ' onchange="S.adStructPick[\'' + jsq(k) + '\']=this.checked;render()"/>')) + '</td>'
              + '<td style="max-width:250px"><div class="b">' + shB + esc(c.name) + '</div><div class="sub">' + esc(c.sName) + (c.msku ? (' · ' + esc(c.msku)) : '') + ' · 目标ACoS ' + c.tAcos + '%</div></td>'
              + '<td class="tnum"><b class="tok">7d: ' + c.d7Ord + '单 / ' + fP(c.d7Acos) + '</b><div class="sub">30d: ' + c.d30Ord + '单 / ' + fP(c.d30Acos) + ' · 花 ' + fM0(c.d30Sp, d.sym) + '</div></td>'
              + '<td class="tnum"><span class="tag ' + (c.oobHrs >= 8 ? 'tag-dg' : 'tag-wn') + '">日均断预算 ' + c.oobHrs + 'h</span><div class="sub" style="margin-top:3px">预计日漏 <b class="td">~' + c.estLostDailyOrd + ' 单</b></div></td>'
              + '<td class="tnum">' + stockTag + '</td>'
              + '<td class="tnum">' + (c.stockWarn ? ('<span class="sub">维持 ' + fM0(c.bud, d.sym) + '</span>') : ('<b class="tok">' + fM0(c.bud, d.sym) + ' → ' + fM0(c.sugBud, d.sym) + '</b>')) + '<div class="sub" style="max-width:190px;white-space:normal">' + esc(c.advice) + '</div></td>'
              + '</tr>';
          }).join('') || '<tr><td colspan="6" class="empty">🎉 当前没有撞预算上限的盈利活动！</td></tr>') + '</tbody></table></div></div>';

        // Per-SKU 4-Pillar Coverage Matrix
        const gapSeaCnt = {};
        saSkuGapsAll.forEach(function (x) { gapSeaCnt[x.sid] = (gapSeaCnt[x.sid] || 0) + 1; });
        const filGaps = saSkuGapsAll.filter(function (x) {
          if (S.adStructSea !== 'all' && x.sid !== S.adStructSea) return false;
          if (S.adStructOnlyGap && x.gapCount === 0 && !x.isBudgetCapped) return false;
          return true;
        });
        window._structGapRows = filGaps;

        const gapSeaBar = '<div class="row-b" style="gap:8px;flex-wrap:wrap"><div class="pills">'
          + '<button class="pill ' + (S.adStructSea === 'all' ? 'on' : '') + '" onclick="S.adStructSea=\'all\';render()">全部季节 (' + saSkuGapsAll.length + ')</button>'
          + d.seasons.filter(function (s) { return gapSeaCnt[s.id]; }).map(function (s) {
            return '<button class="pill ' + (S.adStructSea === s.id ? 'on-ac' : '') + '" onclick="S.adStructSea=\'' + s.id + '\';render()">' + esc(s.name) + ' <span class="pcnt">' + gapSeaCnt[s.id] + '</span></button>';
          }).join('') + '</div>'
          + '<div class="row-w">'
          + '<label class="sub row-w" style="cursor:pointer"><input type="checkbox" ' + (S.adStructOnlyGap ? 'checked' : '') + ' onchange="S.adStructOnlyGap=this.checked;render()"/> 仅看有缺口款</label>'
          + '<button class="btn btn-sm btn-soft" onclick="exportStructPlanCsv()">⬇ 导出缺口补建方案 CSV</button>'
          + '</div></div>';

        const okTag = function (ok, lbl) {
          return '<span class="tag ' + (ok ? 'tag-ok' : 'tag-dg') + '" style="font-size:10.5px;padding:1px 6px">' + (ok ? '✓ ' : '✗ ') + lbl + '</span>';
        };
        const gapTable = '<div class="card" style="overflow:hidden"><div class="c-head">'
          + '<h2>🎯 主力 &amp; 窗口期 SKU 结构缺口体检（' + filGaps.length + ' 款 · 精准词 / ASIN互投 / SB / SD / 预算）</h2>'
          + '<span class="sub">点词/ASIN芯片即可一键复制，去后台直接补建</span></div>'
          + '<div style="padding:8px 12px;border-bottom:1px solid var(--line)">' + gapSeaBar + '</div>'
          + '<div class="tw" style="max-height:440px"><table class="ct"><thead><tr><th>SKU / 等级 / 季节</th><th>30d单量 / 库存 / ACoS</th><th>5维结构覆盖体检</th><th>推荐补建：高转化精准词 (点复制)</th><th>推荐补建：自家爆款互投 ASIN (点复制)</th></tr></thead><tbody>'
          + (filGaps.map(function (x) {
            const grBadge = (x.grade === 'S' || x.grade === 'A')
              ? ('<span class="tag tag-ok" style="font-size:10px">' + x.grade + '级</span>')
              : (x.isFutureWindow ? '<span class="tag tag-in" style="font-size:10px">窗口期</span>' : '');
            const exChips = x.hasExact
              ? '<span class="sub tok">✓ 已覆盖精准词</span>'
              : ((x.recExactTerms || []).length
                ? x.recExactTerms.map(function (t) {
                  return '<button class="btn btn-sm btn-ghost" style="padding:2px 6px;font-size:11px;margin:2px 3px 2px 0;border:1px solid var(--line)" title="点击复制精准词 | 30d ' + t.ord + '单 · CVR ' + t.cvr + '% · 建议竞价 ' + fM(t.sugBid, d.sym) + '" onclick="copyTxt(\'' + jsq(t.q) + '\',\'精准词\')">' + esc(t.q) + ' <b class="tok">(' + t.ord + '单)</b></button>';
                }).join('')
                : '<span class="sub">待跑出转化词后转精准</span>');
            const ptChips = x.hasAsinPt
              ? '<span class="sub tok">✓ 已有ASIN定投</span>'
              : ((x.recDefenseAsins || []).length
                ? ('<div class="row-w" style="gap:4px;flex-wrap:wrap">' + x.recDefenseAsins.map(function (h) {
                  return '<button class="btn btn-sm btn-ghost" style="padding:2px 6px;font-size:10.5px;border:1px solid var(--line);font-family:monospace" title="自家高流量爆款：' + esc(h.msku + ' · ' + h.sName + ' · 30d ' + h.ord30 + '单') + '" onclick="copyTxt(\'' + jsq(h.asin) + '\',\'互投ASIN\')">' + esc(h.asin) + ' <span class="sub">(' + h.ord30 + '单)</span></button>';
                }).join('') + '<button class="btn btn-sm btn-soft" style="padding:2px 6px;font-size:10.5px" onclick="copyTxt(\'' + jsq(x.recDefenseAsins.map(function (h) { return h.asin; }).join('\\n')) + '\',\'3个互投ASIN\')">📋全复制</button></div>')
                : '<span class="sub">—</span>');
            return '<tr>'
              + '<td style="min-width:210px"><div class="row-w" style="flex-wrap:nowrap;gap:8px">' + skuImgT(x.asin, x.img, 36, x.model, x.msku)
              + '<div style="min-width:0"><div class="b" style="font-size:12px"><a href="javascript:void(0)" class="tt" onclick="jumpAsin(\'' + (S.site === 'CA' ? 'CA' : 'US') + ':' + x.asin + '\')">' + esc(x.msku) + '</a> ' + grBadge + '</div>'
              + '<div class="sub" style="font-size:10.5px">' + esc(x.asin + ' · ' + x.sName) + ' · ' + x.activeCampCnt + '个开启活动</div></div></div></td>'
              + '<td class="tnum" style="white-space:nowrap"><b>' + x.ord30 + ' 单</b> <span class="sub">(7d:' + x.ord7 + ')</span><div class="sub">可售 ' + x.avail + (x.inb > 0 ? (' · 在途' + x.inb) : '') + ' · ACoS ' + fP(x.acos30) + '</div></td>'
              + '<td style="min-width:215px"><div class="row-w" style="gap:4px;flex-wrap:wrap">'
              + okTag(x.hasExact, '精准词') + okTag(x.hasAsinPt, 'ASIN互投') + okTag(x.hasSb, 'SB横幅') + okTag(x.hasSd, 'SD老客')
              + (x.isBudgetCapped ? '<span class="tag tag-wn" style="font-size:10.5px;padding:1px 6px">🔥 盈利撞顶</span>' : '')
              + '</div></td>'
              + '<td style="max-width:260px">' + exChips + '</td>'
              + '<td style="max-width:250px">' + ptChips + '</td>'
              + '</tr>';
          }).join('') || '<tr><td colspan="5" class="empty">🎉 当前筛选下所有主力款结构均已覆盖完整！</td></tr>') + '</tbody></table></div></div>';

        // Bottom Dual Playbook Cards: SB 3-Pack Seasonal Bundles + SD Past-Purchaser Cross-Season Remarketing
        const sbCard = '<div class="card"><div class="c-head"><h2>🎨 SB 品牌横幅 · 按季节 3 款打包方案</h2><span class="sub">加站实测 ACOS 12.6% · 建议复制到美站</span></div>'
          + '<div class="c-pad" style="display:flex;flex-direction:column;gap:8px;max-height:360px;overflow-y:auto">'
          + ((sa.sbGroups || []).map(function (g) {
            const asinsStr = g.top3.map(function (x) { return x.asin; }).join('\\n');
            const kwsStr = (g.recKws || []).join('\\n');
            return '<div style="padding:9px 11px;border:1px solid ' + (g.hasActiveSb ? '#ABEFC6' : 'var(--line)') + ';border-radius:8px;background:' + (g.hasActiveSb ? '#F6FCF8' : 'var(--subtle)') + '">'
              + '<div class="row-b" style="margin-bottom:6px">'
              + '<div class="row-w" style="gap:6px"><span class="b">' + esc(g.sName) + '</span>'
              + (g.hasActiveSb ? ('<span class="tag tag-ok">✓ 已有SB (' + esc(g.activeSbNames[0] || '') + ')</span>') : '<span class="tag tag-dg">✗ 缺SB横幅</span>')
              + (g.isFutureWindow ? '<span class="tag tag-in">窗口期优先</span>' : '') + '</div>'
              + '<div class="row-w" style="gap:4px">'
              + '<button class="btn btn-sm btn-soft" style="padding:2px 7px;font-size:11px" onclick="copyTxt(\'' + jsq(asinsStr) + '\',\'' + jsq(g.sName) + ' 3个ASIN\')">📋 复制3个ASIN</button>'
              + (kwsStr ? ('<button class="btn btn-sm btn-ghost" style="padding:2px 7px;font-size:11px" onclick="copyTxt(\'' + jsq(kwsStr) + '\',\'' + jsq(g.sName) + ' 推荐词\')">📋 复制推荐词</button>') : '')
              + '</div></div>'
              + '<div class="row-w" style="gap:8px;flex-wrap:wrap">'
              + g.top3.map(function (x) {
                return '<div class="row-w" style="gap:5px;padding:3px 7px;background:#fff;border:1px solid var(--line);border-radius:6px;font-size:11px">'
                  + skuImgT(x.asin, x.img, 24, x.model, x.msku)
                  + '<span><b>' + esc(x.model) + '</b> <span class="sub">' + esc(x.asin) + ' · ' + x.ord30 + '单/存' + x.avail + '</span></span></div>';
              }).join('') + '</div>'
              + (g.recKws && g.recKws.length ? ('<div class="sub" style="margin-top:5px">建议投词：<b>' + esc(g.recKws.join(' / ')) + '</b></div>') : '')
              + '</div>';
          }).join('') || '<div class="empty">暂无可打包的季节产品组</div>')
          + '</div></div>';

        const sdInfo = sa.sdPlaybook || { hasSd: false, pastBuyerOrders30: 0, promoteTargets: [] };
        const sdAsinsStr = (sdInfo.promoteTargets || []).map(function (x) { return x.asin; }).join('\\n');
        const sdCard = '<div class="card"><div class="c-head"><h2>🔁 SD 展示型推广 · 已购老客跨季节再营销</h2>'
          + (sdInfo.hasSd ? '<span class="tag tag-ok">✓ 已开启 ' + sdInfo.enabledSdCount + ' 个</span>' : '<span class="tag tag-dg">✗ 当前为 0（强烈建议补充）</span>') + '</div>'
          + '<div class="c-pad" style="display:flex;flex-direction:column;gap:10px">'
          + '<div style="padding:10px 12px;border-radius:8px;background:#FFF8EB;border:1px solid #FDE68A;font-size:12px;line-height:1.65">'
          + '<div><b>🎯 受众池规模：</b>近 30 天秋冬/圣诞/万圣节已购鹅服老客共 <b class="td">' + (sdInfo.pastBuyerOrders30 || 0) + ' 单</b>（100% 家里真有 23 寸鹅！）</div>'
          + '<div><b>🛠️ 后台建组 3 步：</b>① 选 <b>Sponsored Display → 受众 → 购买再营销（30~90天）</b>，圈定自家秋冬/圣诞老爆款；② 推广商品放下方 <b>5 个窗口期主推款</b>；③ 同步开一条 <b>浏览未购再营销（14天）</b>，日预算 $15 起测。</div></div>'
          + '<div class="row-b"><span class="b" style="font-size:12.5px">📌 本期优先推给老客的 5 个窗口期主推款：</span>'
          + (sdAsinsStr ? ('<button class="btn btn-sm btn-p" onclick="copyTxt(\'' + jsq(sdAsinsStr) + '\',\'5个SD主推ASIN\')">📋 一键复制全部 ASIN</button>') : '') + '</div>'
          + '<div style="display:flex;flex-direction:column;gap:5px">'
          + ((sdInfo.promoteTargets || []).map(function (x) {
            return '<div class="row-b" style="padding:5px 9px;border:1px solid var(--line);border-radius:6px;font-size:11.5px">'
              + '<span><b>' + esc(x.msku) + '</b> <span class="sub" style="font-family:monospace">' + esc(x.asin) + '</span> <span class="tag tag-ac" style="font-size:10px">' + esc(x.sName) + '</span></span>'
              + '<span class="tnum">30d <b>' + x.ord30 + '单</b> · 可售 <b>' + x.avail + '件</b></span></div>';
          }).join('') || '<div class="sub">当前窗口期暂无在库主推款</div>')
          + '</div></div></div>';

        return '<div class="stack">' + subBar + mixCard + oobTable + gapTable + '<div class="g2">' + sbCard + sdCard + '</div></div>';
      }

      // ==================== VIEW 0 (NEW DEFAULT): TODAY'S AD ACTION DESK + SP BULK EXPORT ====================
      if (S.adView === 'desk') {
        const bleedWaste = bleedTerms.reduce(function (s, t) { return s + (t.spn || 0); }, 0);
        const brakeSp7 = stockBrakes.reduce(function (s, x) { return s + (x.d7Sp || 0); }, 0);
        const scaleOrd7 = scaleCamps.reduce(function (s, c) { return s + (c.w.d7.orders || 0); }, 0);
        const bulkMap = {};
        const deskKeys = { bleedTerms: [], stock: [], scale: [] };

        bleedTerms.forEach(function (t, i) {
          const k = 'bt_' + t.cid + '_' + t.agid + '_' + i;
          deskKeys.bleedTerms.push(k);
          if (S.adBulkPick[k] === undefined && t.ord === 0 && !t.alreadyNeg) S.adBulkPick[k] = true;
          bulkMap[k] = {
            bulk: { entity: 'Negative Keyword', op: 'Create', cid: t.cid, agid: t.agid, cn: t.cn, gn: t.gn, state: 'enabled', kw: t.q, match: t.b === 'cross_season' ? 'Negative Phrase' : 'Negative Exact' },
            snap: { type: 'term_neg', cid: t.cid, label: t.msku || t.cn, action: '否定词: ' + t.q, acos7: t.acos, cpc7: t.cpc, cvr7: t.cvr, sp7: t.spn, ord7: t.ord }
          };
        });
        bleedCamps.forEach(function (c) {
          const k = 'bc_' + c.id;
          const m = (c.w && c.w[w]) || c.w.d7;
          const dg = (c.dg && c.dg[w]) || c.dg.d7;
          bulkMap[k] = {
            bulk: { entity: 'Campaign', op: 'Update', cid: c.id, cn: c.name, state: 'enabled', bud: Math.max(2, Math.round(c.bud * 0.75)) },
            snap: { type: 'camp', cid: c.id, store: c.store, label: c.name, msku: c.msku, action: dg.tag + ' 降价至' + fM(dg.sugBid, c.sym), acos7: m.acos, cpc7: m.cpc, cvr7: m.cvr, sp7: m.spends, ord7: m.orders }
          };
        });
        stockBrakes.forEach(function (x) {
          const k = 'sb_' + x.cid;
          deskKeys.stock.push(k);
          if (S.adBulkPick[k] === undefined && x.avail === 0) S.adBulkPick[k] = true;
          bulkMap[k] = {
            bulk: x.avail === 0
              ? { entity: 'Campaign', op: 'Update', cid: x.cid, cn: x.cn, state: 'paused' }
              : { entity: 'Campaign', op: 'Update', cid: x.cid, cn: x.cn, state: 'enabled', bud: Math.max(2, Math.round(x.bud * 0.5)) },
            snap: { type: 'camp', cid: x.cid, store: x.store, label: x.cn, msku: x.msku, action: x.avail === 0 ? '断货暂停广告' : '低库存降预算50%', acos7: x.d7Acos, cpc7: 0, cvr7: 0, sp7: x.d7Sp, ord7: x.d7Ord }
          };
        });
        scaleCamps.forEach(function (c) {
          const k = 'sc_' + c.id;
          deskKeys.scale.push(k);
          const m = (c.w && c.w[w]) || c.w.d7;
          const dg = (c.dg && c.dg[w]) || c.dg.d7;
          const newBud = dg.sugBud || Math.round(c.bud * 1.3);
          bulkMap[k] = {
            bulk: { entity: 'Campaign', op: 'Update', cid: c.id, cn: c.name, state: 'enabled', bud: newBud },
            snap: { type: 'camp', cid: c.id, store: c.store, label: c.name, msku: c.msku, action: '盈利放量 预算 ' + fM0(c.bud, c.sym) + '→' + fM0(newBud, c.sym), acos7: m.acos, cpc7: m.cpc, cvr7: m.cvr, sp7: m.spends, ord7: m.orders }
          };
        });
        const scaleOrdWin = scaleCamps.reduce(function (s, c) { return s + (((c.w && c.w[w]) || c.w.d7).orders || 0); }, 0);
        window._deskBulkMap = bulkMap;
        window._deskKeyGroups = deskKeys;
        const pickedCnt = Object.keys(bulkMap).filter(function (k) { return S.adBulkPick[k]; }).length;

        const kpiCards = '<div class="g3">'
          + '<button class="card c-pad desk-kpi ' + (S.adDeskTab === 'bleed' ? 'on-dg' : '') + '" onclick="S.adDeskTab=\'bleed\';render()">'
          + '<div class="row-b"><span class="b td">🔴 1. 立刻止血（' + wLbl + '未否废词 + 低效活动）</span><span class="tag tag-dg">' + bleedTerms.length + '词 · ' + bleedCamps.length + '活动</span></div>'
          + '<div class="b tnum td" style="font-size:22px;margin-top:6px">' + fM(bleedWaste, d.sym) + ' <span class="sub">' + wLbl + '可砍掉未否废耗</span></div>'
          + '<div class="sub" style="margin-top:4px">已自动隐藏 <b>' + curNegHiddenCnt + '</b> 个后台已否词 · 已自动剔除暂停活动 · 推广期新品放宽目标ACoS防误杀</div></button>'

          + '<button class="card c-pad desk-kpi ' + (S.adDeskTab === 'stock' ? 'on-wn' : '') + '" onclick="S.adDeskTab=\'stock\';render()">'
          + '<div class="row-b"><span class="b tw">📦 2. 库存联动刹车（可售 ≤10 件在烧广）</span><span class="tag tag-wn">' + stockBrakes.length + ' 个活动</span></div>'
          + '<div class="b tnum tw" style="font-size:22px;margin-top:6px">' + fM(brakeSp7, d.sym) + ' <span class="sub">近7天低库存广告消耗</span></div>'
          + '<div class="sub" style="margin-top:4px">直接打通实时FBA库存与在途ETA，可售0件一键勾选 Bulk 暂停</div></button>'

          + '<button class="card c-pad desk-kpi ' + (S.adDeskTab === 'scale' ? 'on-ok' : '') + '" onclick="S.adDeskTab=\'scale\';render()">'
          + '<div class="row-b"><span class="b tok">🚀 3. 盈利放量抢单（撞预算盈利 ' + saWinners.length + ' 个）</span><span class="tag tag-ok">' + scaleCamps.length + ' 个活动</span></div>'
          + '<div class="b tnum tok" style="font-size:22px;margin-top:6px">' + scaleOrdWin + ' 单 <span class="sub">' + wLbl + '贡献' + (saLostOrdDay > 0 ? (' · 撞顶日漏 ~' + saLostOrdDay + '单') : '') + '</span></div>'
          + '<div class="sub" style="margin-top:4px">结合日均断预算时长、FBA库存护栏 &amp; 首页顶部份额，直接给建议日预算</div></button>'
          + '</div>';

        const structBanner = (sa.alerts && sa.alerts.length)
          ? ('<div class="card" style="padding:8px 12px;background:#FFFDF7;border-color:#FDE68A;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">'
            + '<div class="row-w" style="gap:6px;flex-wrap:wrap"><span class="b" style="font-size:12px">🏗️ 广告结构体检预警：</span>'
            + sa.alerts.slice(0, 3).map(function (a) {
              return '<span class="tag ' + (a.tone === 'danger' ? 'tag-dg' : a.tone === 'ok' ? 'tag-ok' : 'tag-wn') + '" style="font-size:11px">' + esc(a.text) + '</span>';
            }).join('') + '</div>'
            + '<button class="btn btn-sm btn-p" onclick="S.adView=\'structure\';render()">🏗️ 查看缺口体检 &amp; SB/SD 方案 →</button></div>')
          : '';

        const bulkBar = '<div class="bulk-bar">'
          + '<div><div class="b" style="font-size:13.5px">⚡ 亚马逊 SP Bulk 批量执行台 · 已勾选 <span style="color:#6EE7B7">' + pickedCnt + '</span> 项操作</div>'
          + '<div class="sub">导出标准 Amazon Sponsored Products Bulk CSV，去亚马逊后台「批量操作」上传即可 10 秒改完</div></div>'
          + '<div class="row-w">'
          + '<label class="sub row-w" style="cursor:pointer"><input type="checkbox" ' + (S.adShowNegged ? 'checked' : '') + ' onchange="S.adShowNegged=this.checked;render()"/> 显示后台已否词(' + curNegHiddenCnt + ')</label>'
          + '<label class="sub row-w" style="cursor:pointer"><input type="checkbox" ' + (S.adShowPaused ? 'checked' : '') + ' onchange="S.adShowPaused=this.checked;render()"/> 含已暂停(' + pausedCnt + ')</label>'
          + '<button class="btn btn-sm" style="background:#fff;color:#102A27;border:0;font-weight:700" onclick="exportDeskBulk(false)">⬇ 导出 SP Bulk (' + pickedCnt + ')</button>'
          + '<button class="btn btn-sm btn-p" onclick="exportDeskBulk(true)">📸 导出并记7天追踪</button>'
          + '</div></div>';

        let deskBody = '';
        if (S.adDeskTab === 'bleed') {
          deskBody = '<div class="card" style="overflow:hidden"><div class="c-head"><h2>✂️ ' + wLbl + '未否废词止血清单（' + bleedTerms.length + ' 条 · 自动排除后台已否词与已暂停活动，同组同词已聚合去重）</h2>'
            + '<div class="row-w"><button class="btn btn-sm" onclick="setAllDeskBulk(\'bleedTerms\',true)">全选废词</button>'
            + '<button class="btn btn-sm btn-ghost" onclick="setAllDeskBulk(\'bleedTerms\',false)">取消全选</button></div></div>'
            + '<div class="tw"><table class="ct"><thead><tr><th style="width:32px">选</th><th>搜索词 / 归属SKU</th><th>所在活动 / 广告组</th><th>花费 / 点击 / 单(连带)</th><th>ACoS / 建议竞价</th><th>执行动作</th></tr></thead><tbody>'
            + (bleedTerms.slice(0, 60).map(function (t, i) {
              const k = 'bt_' + t.cid + '_' + t.agid + '_' + i;
              const on = Boolean(S.adBulkPick[k]);
              const shB = t.store === 'InGozen' ? '<span class="tag tag-in" style="margin-right:3px">IG</span>' : '';
              return '<tr style="' + (t.alreadyNeg ? 'opacity:.55' : '') + '">'
                + '<td><input type="checkbox" ' + (on ? 'checked' : '') + ' onchange="togAdBulk(\'' + jsq(k) + '\')"/></td>'
                + '<td><div class="b">' + shB + esc(t.q) + (t.alreadyNeg ? ' <span class="tag tag-n">后台已否</span>' : '') + (t.b === 'cross_season' ? ' <span class="tag tag-dg">跨季:' + esc(t.qs) + '</span>' : '') + haloTag(t.indOrd, t.haloPct) + '</div>'
                + '<div class="sub">' + esc((t.msku || t.sName) + ' · 目标ACoS ' + t.tAcos + '%') + '</div></td>'
                + '<td style="max-width:210px"><div class="b" style="font-size:12px">' + esc(t.cn) + '</div><div class="sub">' + esc(t.gn) + '</div></td>'
                + '<td class="tnum"><b class="td">' + fM(t.spn, d.sym) + '</b><div class="sub">' + t.cl + '点 · ' + t.ord + '单' + (t.indOrd > 0 ? ('(连带' + t.indOrd + ')') : '') + '</div></td>'
                + '<td class="tnum"><b class="' + (t.acos > t.tAcos ? 'td' : 'tok') + '">' + fP(t.acos) + '</b>' + bidMoveHtml(t.cpc, t.sugBid, d.sym) + '</td>'
                + '<td><span class="tag ' + (t.ord === 0 ? 'tag-dg' : 'tag-wn') + '">' + esc(t.act) + '</span></td></tr>';
            }).join('') || '<tr><td colspan="6" class="empty">🎉 当前无未否的烧钱废词！</td></tr>') + '</tbody></table></div></div>'

            + '<div class="card" style="overflow:hidden"><div class="c-head"><h2>🛑 ' + wLbl + '低效/飙升开启活动（' + bleedCamps.length + ' 个 · 按生命周期目标ACoS精准算竞价）</h2></div>'
            + '<div class="tw"><table class="ct"><thead><tr><th style="width:32px">选</th><th>广告活动 / 阶段</th><th>' + wLbl + '花费/单(连带)</th><th>ACoS (7/14/30d)</th><th>公式建议竞价</th><th>诊断与追踪</th></tr></thead><tbody>'
            + (bleedCamps.slice(0, 45).map(function (c) {
              const k = 'bc_' + c.id, m = (c.w && c.w[w]) || c.w.d7, dg = (c.dg && c.dg[w]) || c.dg.d7;
              const shB = c.store === 'InGozen' ? '<span class="tag tag-in" style="margin-right:3px">IG</span>' : '';
              const sk = regSnap('dbc_' + c.id, { type: 'camp', cid: c.id, store: c.store, label: c.name, msku: c.msku, action: dg.tag + ' 降竞价→' + fM(dg.sugBid, c.sym), acos7: m.acos, cpc7: m.cpc, cvr7: m.cvr, sp7: m.spends, ord7: m.orders });
              return '<tr><td><input type="checkbox" ' + (S.adBulkPick[k] ? 'checked' : '') + ' onchange="togAdBulk(\'' + jsq(k) + '\')"/></td>'
                + '<td style="max-width:230px"><div class="b">' + shB + esc(c.name) + '</div><div class="sub">' + adStageTag(c.stage) + ' 目标 ' + c.tAcos + '% · ' + esc(c.sName) + (c.asin ? (' · <a href="javascript:void(0)" class="tt b" onclick="jumpAsin(\'' + c.site + ':' + c.asin + '\')">' + esc(c.msku) + '</a>') : '') + '</div></td>'
                + '<td class="tnum"><b class="td">' + fM(m.spends, c.sym) + '</b><div class="sub">' + m.orders + '单 · CVR ' + m.cvr + '%' + haloTag(m.indOrd, c.haloPct) + '</div></td>'
                + '<td class="tnum"><b class="td">' + fP(m.acos) + '</b><div class="sub">' + fP(c.w.d7.acos) + '/' + fP(c.w.d14.acos) + '/' + fP(c.w.d30.acos) + '</div></td>'
                + '<td>' + bidMoveHtml(m.cpc, dg.sugBid, c.sym) + '<div class="sub">预算 ' + fM0(c.bud, c.sym) + '</div></td>'
                + '<td style="max-width:230px"><span class="tag ' + (dg.tone === 'danger' ? 'tag-dg' : 'tag-wn') + '">' + esc(dg.tag) + '</span><div class="sub" style="margin-top:2px">' + esc(dg.advice) + '</div>'
                + '<button class="btn btn-sm btn-soft" style="margin-top:4px" onclick="recordAdSnapByKey(\'' + sk + '\')">📸 已调·记7天追踪</button></td></tr>';
            }).join('') || '<tr><td colspan="6" class="empty">✅ ' + wLbl + '无低效烧钱活动</td></tr>') + '</tbody></table></div></div>';
        } else if (S.adDeskTab === 'stock') {
          deskBody = '<div class="card" style="overflow:hidden"><div class="c-head"><h2>📦 库存联动刹车清单（' + stockBrakes.length + ' 个开启活动 · 关联SKU实时可售 ≤10 件）</h2>'
            + '<div class="row-w"><button class="btn btn-sm" onclick="setAllDeskBulk(\'stock\',true)">全选导出暂停/降预算Bulk</button>'
            + '<button class="btn btn-sm btn-ghost" onclick="setAllDeskBulk(\'stock\',false)">取消全选</button></div></div>'
            + '<div class="tw"><table class="ct"><thead><tr><th style="width:32px">选</th><th>广告活动 / SKU</th><th>实时库存与在途</th><th>近7天 / 30天消耗</th><th>Bulk动作</th><th>控速建议</th></tr></thead><tbody>'
            + (stockBrakes.map(function (x) {
              const k = 'sb_' + x.cid;
              const shB = x.store === 'InGozen' ? '<span class="tag tag-in" style="margin-right:3px">IG</span>' : '';
              return '<tr><td><input type="checkbox" ' + (S.adBulkPick[k] ? 'checked' : '') + ' onchange="togAdBulk(\'' + jsq(k) + '\')"/></td>'
                + '<td style="max-width:240px"><div class="b">' + shB + esc(x.cn) + '</div><div class="sub"><a href="javascript:void(0)" class="tt b" onclick="openDrawer(\'' + x.store + ':' + (S.site === 'CA' ? 'CA' : 'US') + ':' + x.asin + '\')">' + esc(x.msku) + '</a> · ' + esc(x.sName) + ' · 日预算 ' + fM0(x.bud, d.sym) + '</div></td>'
                + '<td class="tnum"><b class="' + (x.avail === 0 ? 'td' : 'tw') + '">可售 ' + x.avail + ' 件</b><div class="sub">在途 ' + x.inb + ' 件' + (x.nextEta ? (' (D+' + x.nextEta + '到)') : '') + ' · 日销 ' + x.vel + '</div></td>'
                + '<td class="tnum"><b class="td">' + fM(x.d7Sp, d.sym) + '</b> <span class="sub">(' + x.d7Ord + '单)</span><div class="sub">30d花 ' + fM0(x.d30Sp, d.sym) + '</div></td>'
                + '<td><span class="tag ' + (x.avail === 0 ? 'tag-dg' : 'tag-wn') + '">' + (x.avail === 0 ? '⏸ Bulk 暂停' : '✂️ 预算减半→' + fM0(Math.max(2, Math.round(x.bud * 0.5)), d.sym)) + '</span></td>'
                + '<td class="sub" style="max-width:240px">' + esc(x.reason) + '</td></tr>';
            }).join('') || '<tr><td colspan="6" class="empty">🎉 当前没有可售 ≤10 件却仍在烧广告的活动！</td></tr>') + '</tbody></table></div></div>';
        } else {
          deskBody = '<div class="card" style="overflow:hidden"><div class="c-head"><h2>🚀 ' + wLbl + '盈利放量抢单清单（' + scaleCamps.length + ' 个活动 · 结合断预算时长 &amp; 首页顶部份额）</h2>'
            + '<div class="row-w"><button class="btn btn-sm" onclick="setAllDeskBulk(\'scale\',true)">全选导出加预算Bulk</button>'
            + '<button class="btn btn-sm btn-ghost" onclick="setAllDeskBulk(\'scale\',false)">取消全选</button>'
            + '<button class="btn btn-sm btn-soft" onclick="S.adView=\'structure\';render()">🔥 去撞预算急诊表（含库存护栏）</button></div></div>'
            + '<div class="tw"><table class="ct"><thead><tr><th style="width:32px">选</th><th>广告活动 / 阶段</th><th>' + wLbl + '单量 / ACoS / CVR</th><th>预算健康度 &amp; 顶位份额</th><th>建议新预算 &amp; 竞价</th><th>追踪</th></tr></thead><tbody>'
            + (scaleCamps.map(function (c) {
              const k = 'sc_' + c.id, m = (c.w && c.w[w]) || c.w.d7, dg = (c.dg && c.dg[w]) || c.dg.d7;
              const newBud = dg.sugBud || Math.round(c.bud * 1.3);
              const shB = c.store === 'InGozen' ? '<span class="tag tag-in" style="margin-right:3px">IG</span>' : '';
              const oobBadge = c.oobHrs >= 1 ? ('<span class="tag tag-dg">日均断预算 ' + c.oobHrs + 'h</span>')
                : (c.tibPct !== null && c.tibPct < 85 ? ('<span class="tag tag-wn">预算在线 ' + c.tibPct + '%</span>') : '<span class="tag tag-ok">预算充足</span>');
              const tosTxt = c.topShare > 0 ? ('首页顶部份额 <b>' + c.topShare + '%</b>' + (c.pTop > 0 ? (' (顶位+' + c.pTop + '%)') : '')) : (c.pTop > 0 ? ('顶位溢价 +' + c.pTop + '%') : '—');
              const sk = regSnap('dsc_' + c.id, { type: 'camp', cid: c.id, store: c.store, label: c.name, msku: c.msku, action: '盈利放量 预算' + fM0(c.bud, c.sym) + '→' + fM0(newBud, c.sym), acos7: m.acos, cpc7: m.cpc, cvr7: m.cvr, sp7: m.spends, ord7: m.orders });
              return '<tr><td><input type="checkbox" ' + (S.adBulkPick[k] ? 'checked' : '') + ' onchange="togAdBulk(\'' + jsq(k) + '\')"/></td>'
                + '<td style="max-width:230px"><div class="b">' + shB + esc(c.name) + '</div><div class="sub">' + adStageTag(c.stage) + ' 目标 ' + c.tAcos + '% · ' + esc(c.sName) + haloTag(m.indOrd, c.haloPct) + '</div></td>'
                + '<td class="tnum"><b class="tok">' + m.orders + '单 · ' + fP(m.acos) + '</b><div class="sub">花 ' + fM(m.spends, c.sym) + ' · CVR ' + m.cvr + '%</div></td>'
                + '<td>' + oobBadge + '<div class="sub" style="margin-top:3px">' + tosTxt + '</div></td>'
                + '<td class="tnum"><b class="tok">' + fM0(c.bud, c.sym) + ' → ' + fM0(newBud, c.sym) + '</b>' + bidMoveHtml(m.cpc, dg.sugBid, c.sym) + '</td>'
                + '<td><button class="btn btn-sm btn-soft" onclick="recordAdSnapByKey(\'' + sk + '\')">📸 记7天追踪</button></td></tr>';
            }).join('') || '<tr><td colspan="6" class="empty">当前筛选下暂无超预算或低顶位盈利活动</td></tr>') + '</tbody></table></div></div>';
        }
        return '<div class="stack">' + subBar + kpiCards + structBanner + bulkBar + deskBody + '</div>';
      }

      // ==================== VIEW 1: CONVERTING KEYWORDS WORKBENCH (CLEAN HIGH-EXTRACTION REDESIGN v5.7) ====================
      if (S.adView === 'cloud') {
        const rawList = (S.wcMode === 'roots' ? wc.roots : wc.queries) || [];
        const sCnt = {};
        rawList.forEach(function (it) { (it.sids || []).forEach(function (sid) { sCnt[sid] = (sCnt[sid] || 0) + 1; }); });
        const wcQ = (S.wcQ || '').trim().toLowerCase();
        const fil = rawList.filter(function (it) {
          if (S.wcSea !== 'all' && (it.sids || []).indexOf(S.wcSea) === -1) return false;
          if (S.wcOnlyProfit && it.acos > 25) return false;
          if (S.wcOnlyNew && it.alreadyExact) return false;
          if (S.wcMetric === 'indOrd' && (it.indOrd || 0) <= 0) return false;
          if (wcQ && (it.q + ' ' + (it.models || []).join(' ') + ' ' + (it.sName || '') + ' ' + (it.sampleQ || []).join(' ')).toLowerCase().indexOf(wcQ) === -1) return false;
          return true;
        }).sort(function (a, b) {
          return S.wcMetric === 'sales' ? (b.sales - a.sales) : S.wcMetric === 'indOrd' ? (b.indOrd - a.indOrd || b.ord - a.ord) : (b.ord - a.ord || b.sales - a.sales);
        });
        window._wcRows = fil;

        const selObj = fil.find(function (x) { return x.q === S.wcSel; }) || fil[0] || null;
        if (selObj) S.wcSel = selObj.q;
        const wcPickedCnt = fil.filter(function (it) { return S.wcPick[it.q]; }).length;
        const totOrd = fil.reduce(function (s, x) { return s + (x.ord || 0); }, 0);
        const newExactCnt = fil.filter(function (x) { return !x.alreadyExact; }).length;
        const profitCnt = fil.filter(function (x) { return x.acos <= 25; }).length;

        const wcBar = '<div class="card c-pad" style="display:flex;flex-direction:column;gap:9px">'
          + '<div class="row-b" style="flex-wrap:wrap;gap:8px"><div class="row-w" style="gap:8px;flex-wrap:wrap">'
          + '<div class="seg" style="width:210px">'
          + '<button class="seg-b ' + (S.wcMode === 'queries' ? 'on' : '') + '" onclick="S.wcMode=\'queries\';S.wcSel=\'\';render()">🔎 完整出单词 (' + (wc.queries || []).length + ')</button>'
          + '<button class="seg-b ' + (S.wcMode === 'roots' ? 'on' : '') + '" onclick="S.wcMode=\'roots\';S.wcSel=\'\';render()">🧩 核心词根 (' + (wc.roots || []).length + ')</button></div>'
          + '<div class="seg" style="width:228px">'
          + '<button class="seg-b ' + (S.wcMetric === 'ord' ? 'on' : '') + '" onclick="S.wcMetric=\'ord\';render()">按出单</button>'
          + '<button class="seg-b ' + (S.wcMetric === 'sales' ? 'on' : '') + '" onclick="S.wcMetric=\'sales\';render()">按销售额</button>'
          + '<button class="seg-b ' + (S.wcMetric === 'indOrd' ? 'on' : '') + '" onclick="S.wcMetric=\'indOrd\';render()">✨按连带</button></div>'
          + '<label class="sub row-w" style="cursor:pointer"><input type="checkbox" ' + (S.wcOnlyNew ? 'checked' : '') + ' onchange="S.wcOnlyNew=this.checked;render()"/> ✨仅看未建精准(' + newExactCnt + ')</label>'
          + '<label class="sub row-w" style="cursor:pointer"><input type="checkbox" ' + (S.wcOnlyProfit ? 'checked' : '') + ' onchange="S.wcOnlyProfit=this.checked;render()"/> 💰仅看盈利≤25%(' + profitCnt + ')</label>'
          + '</div>'
          + '<div class="row-w" style="gap:6px">'
          + '<input data-fk="wc_q" class="ctl" style="width:165px;padding:4px 8px" value="' + esc(S.wcQ) + '" oninput="onSearchInp(function(){S.wcQ=event.target.value})" oncompositionend="window._ime=false;S.wcQ=this.value;render()" placeholder="搜出单词/款号..." />'
          + '<button class="btn btn-sm" onclick="(window._wcRows||[]).slice(0,30).forEach(function(r){S.wcPick[r.q]=true});render()">全选Top30</button>'
          + '<button class="btn btn-sm btn-ghost" onclick="S.wcPick={};render()">清空</button>'
          + '<button class="btn btn-sm btn-soft" onclick="copyWcPicked()">📋 复制已选 (' + (wcPickedCnt || Math.min(30, fil.length)) + ')</button>'
          + '<button class="btn btn-sm btn-p" ' + (wcPickedCnt === 0 ? 'disabled' : '') + ' onclick="exportWcBatchBulk()">⬇ 批量建精准 Bulk (' + wcPickedCnt + ')</button>'
          + '</div></div>'
          + '<div class="pills" style="padding-top:7px;border-top:1px dashed var(--line)">'
          + '<button class="pill ' + (S.wcSea === 'all' ? 'on' : '') + '" onclick="S.wcSea=\'all\';render()">全部季节 (' + rawList.length + ')</button>'
          + d.seasons.filter(function (s) { return sCnt[s.id]; }).map(function (s) {
            return '<button class="pill ' + (S.wcSea === s.id ? 'on-ac' : '') + '" onclick="S.wcSea=\'' + s.id + '\';render()">' + esc(s.name) + ' <span class="pcnt">' + sCnt[s.id] + '</span></button>';
          }).join('')
          + '<span class="sub" style="margin-left:auto">当前筛选共 <b>' + fil.length + '</b> 词 · 合计 <b>' + totOrd + '</b> 单（' + wLbl + '实测搜索词 · 已按负责人' + (selSkuObj ? ('/SKU ' + esc(selSkuObj.key)) : '') + '过滤）</span></div></div>';

        // Compact Top-24 High-Signal Tag Strip (readable uniform sizing, click to toggle pick & inspect!)
        const topStrip = '<div class="card c-pad"><div class="row-b" style="margin-bottom:8px"><span class="b" style="font-size:12.5px">🔥 Top 24 高频出单词速览（点击标签即可勾选/取消，方便快速挑词）</span>'
          + '<div class="row-w sub" style="gap:10px;font-size:11px"><span style="color:#047857;font-weight:700">● ≤20%暴利</span><span style="color:#0D7A6F;font-weight:700">● 20-35%健康</span><span style="color:#6941C6;font-weight:700">● 高连带</span><span style="color:#B45309;font-weight:700">● &gt;35%偏高</span></div></div>'
          + '<div style="display:flex;flex-wrap:wrap;gap:6px">'
          + (fil.slice(0, 24).map(function (it) {
            const picked = Boolean(S.wcPick[it.q]);
            const bdCol = (it.indOrd >= 2 && it.haloPct >= 35) ? '#7C3AED' : it.acos <= 20 ? '#047857' : it.acos <= 35 ? '#0D7A6F' : '#B45309';
            const bgCol = picked ? '#102A27' : (it.acos <= 20 ? '#ECFDF5' : it.acos <= 35 ? '#F0FDFA' : '#FFFBEB');
            const fgCol = picked ? '#FFFFFF' : bdCol;
            const badgeV = S.wcMetric === 'sales' ? fM0(it.sales, d.sym) : S.wcMetric === 'indOrd' ? ('连' + it.indOrd) : (it.ord + '单');
            return '<button style="padding:5px 10px;border-radius:999px;border:1.5px solid ' + (picked ? '#102A27' : bdCol) + ';background:' + bgCol + ';color:' + fgCol + ';font-size:12px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:5px;transition:all .12s" '
              + 'title="' + esc(it.q + ' | 出单 ' + it.ord + ' · CVR ' + it.cvr + '% · ACoS ' + it.acos + '% · 建议竞价 ' + fM(it.sugBid, d.sym)) + '" '
              + 'onclick="S.wcPick[\'' + jsq(it.q) + '\']=!S.wcPick[\'' + jsq(it.q) + '\'];S.wcSel=\'' + jsq(it.q) + '\';render()">'
              + (picked ? '✓ ' : '') + esc(it.q)
              + '<span style="font-size:10.5px;opacity:.85;padding:1px 5px;border-radius:999px;background:' + (picked ? 'rgba(255,255,255,.18)' : 'rgba(0,0,0,.06)') + '">' + badgeV + ' · ' + it.acos + '%</span>'
              + (!it.alreadyExact ? '<span style="font-size:10px">✨</span>' : '') + '</button>';
          }).join('') || '<div class="empty" style="width:100%;padding:12px">当前筛选下暂无出单词</div>')
          + '</div></div>';

        // Full Structured Extraction Table (replaces hard-to-extract giant floating cloud!)
        const extractTbl = '<div class="card" style="overflow:hidden"><div class="c-head"><h2>📋 出单词结构化提取表（共 ' + fil.length + ' 词 · 勾选后右上角一键复制或批量导出 SP Bulk）</h2>'
          + '<span class="sub">✨ = 尚未建立精准投放，优先勾选拓词</span></div>'
          + '<div class="tw" style="max-height:58vh"><table class="ct"><thead><tr>'
          + '<th style="width:32px">选</th><th>出单词 / 精准状态</th><th>出单 (直接+连带)</th><th>销售额 / 花费</th><th>CVR / ACoS</th><th>现CPC → 建议精准竞价</th><th>关联款号 / 示例词</th><th>单行操作</th>'
          + '</tr></thead><tbody>'
          + (fil.slice(0, 80).map(function (it) {
            const on = Boolean(S.wcPick[it.q]);
            return '<tr style="' + (on ? 'background:#F0FDFA;' : '') + '">'
              + '<td><input type="checkbox" ' + (on ? 'checked' : '') + ' onchange="S.wcPick[\'' + jsq(it.q) + '\']=this.checked;render()"/></td>'
              + '<td><div class="b" style="font-size:12.5px">' + esc(it.q) + ' '
              + (it.alreadyExact ? '<span class="tag tag-n" style="font-size:10px">已有精准</span>' : '<span class="tag tag-ok" style="font-size:10px">✨可建精准</span>')
              + haloTag(it.indOrd, it.haloPct) + '</div></td>'
              + '<td class="tnum"><b class="tok">' + it.ord + ' 单</b><div class="sub">' + it.dirOrd + '直 + ' + it.indOrd + '连</div></td>'
              + '<td class="tnum"><b>' + fM0(it.sales, d.sym) + '</b><div class="sub">花 ' + fM0(it.spn, d.sym) + '</div></td>'
              + '<td class="tnum"><b>' + it.cvr + '%</b> <span class="sub">(' + it.cl + '点)</span><div class="b ' + (it.acos <= 25 ? 'tok' : it.acos <= 40 ? 'tw' : 'td') + '">ACoS ' + it.acos + '%</div></td>'
              + '<td>' + bidMoveHtml(it.cpc, it.sugBid, d.sym) + '</td>'
              + '<td class="sub" style="max-width:210px;white-space:normal"><b>' + esc((it.models || []).slice(0, 4).join(', ') || it.sName) + '</b>'
              + (it.sampleQ && it.sampleQ.length ? ('<div>' + esc(it.sampleQ.slice(0, 2).join(' / ')) + '</div>') : '') + '</td>'
              + '<td style="white-space:nowrap"><div class="row-w" style="gap:4px">'
              + '<button class="btn btn-sm btn-ghost" onclick="copyTxt(\'' + jsq(it.q) + '\',\'出单词\')">📋</button>'
              + '<button class="btn btn-sm btn-soft" onclick="exportWcExactBulk(\'' + jsq(it.q) + '\',' + (it.sugBid || 0.65) + ')">⬇Bulk</button>'
              + '</div></td></tr>';
          }).join('') || '<tr><td colspan="8" class="empty">当前筛选下暂无出单词</td></tr>')
          + '</tbody></table></div></div>';

        return '<div class="stack">' + subBar + wcBar + topStrip + extractTbl + '</div>';
      }

      // ==================== VIEW 2: COMPETITOR ASIN ATTACK / DEFENSE ====================
      if (S.adView === 'asin') {
        const defend = asinTerms.filter(function (t) { return (!S.adShowNegged ? !t.alreadyNeg : true) && (t.ord === 0 || t.acos > t.tAcos); }).sort(function (a, b) { return b.spn - a.spn; });
        const attack = asinTerms.filter(function (t) { return t.ord >= 1 && t.acos <= t.tAcos * 1.15; }).sort(function (a, b) { return b.ord - a.ord || a.acos - b.acos; });
        window._asinDefendRows = defend;
        window._asinAttackRows = attack;
        const isDef = S.asinTab !== 'attack';
        const rows = isDef ? defend : attack;
        return '<div class="stack">' + subBar
          + '<div class="row-b"><div class="pills">'
          + '<button class="pill ' + (isDef ? 'on-dg' : '') + '" onclick="S.asinTab=\'defend\';render()">🚫 烧钱竞品ASIN·防守否定 <span class="pcnt">' + defend.length + '</span></button>'
          + '<button class="pill ' + (!isDef ? 'on-ac' : '') + '" onclick="S.asinTab=\'attack\';render()">🎯 出单竞品ASIN·进攻定位 <span class="pcnt">' + attack.length + '</span></button>'
          + '</div><div class="row-w">'
          + '<button class="btn btn-sm ' + (isDef ? 'btn-dg' : 'btn-p') + '" onclick="exportAsinBulk(\'' + (isDef ? 'defend' : 'attack') + '\')">⬇ 一键导出亚马逊 ' + (isDef ? '否定商品' : '精准商品定位') + ' Bulk (' + rows.length + ')</button>'
          + '</div></div>'
          + '<div class="card" style="overflow:hidden"><div class="c-head"><h2>' + (isDef ? '🚫 跑出 0 单 / 高 ACoS 的竞品 ASIN（Bulk 自动生成 Negative Product Targeting）' : '🎯 在竞品详情页高转化的 ASIN（Bulk 自动生成 Product Targeting 精准攻占）') + '</h2></div>'
          + '<div class="tw"><table class="ct"><thead><tr><th>竞品 ASIN（点开看链接）</th><th>我方归属 SKU / 活动</th><th>花费 / 点击</th><th>单量 (直接+连带) / ACoS</th><th>现CPC → 建议竞价</th><th>建议</th></tr></thead><tbody>'
          + (rows.map(function (t) {
            const amzUrl = (S.site === 'CA' ? 'https://www.amazon.ca/dp/' : 'https://www.amazon.com/dp/') + t.q.toUpperCase();
            return '<tr><td><a href="' + amzUrl + '" target="_blank" class="b tt" style="font-family:monospace">' + esc(t.q.toUpperCase()) + ' ↗</a>' + (t.alreadyNeg ? ' <span class="tag tag-n">已否</span>' : '') + haloTag(t.indOrd, t.haloPct) + '</td>'
              + '<td style="max-width:220px"><div class="b" style="font-size:12px">' + esc(t.msku || t.sName) + '</div><div class="sub">' + esc(t.cn) + '</div></td>'
              + '<td class="tnum"><b>' + fM(t.spn, d.sym) + '</b> <span class="sub">(' + t.cl + '点)</span></td>'
              + '<td class="tnum"><b>' + t.ord + '单</b> <span class="sub">(' + t.dirOrd + '+' + t.indOrd + ')</span> · <b class="' + (t.ord > 0 && t.acos <= t.tAcos ? 'tok' : 'td') + '">' + fP(t.acos) + '</b></td>'
              + '<td>' + bidMoveHtml(t.cpc, t.sugBid, d.sym) + '</td>'
              + '<td><span class="tag ' + (isDef ? 'tag-dg' : 'tag-ok') + '">' + (isDef ? '否定商品(ASIN)' : '精准定位 ' + fM(t.sugBid, d.sym)) + '</span></td></tr>';
          }).join('') || '<tr><td colspan="6" class="empty">当前筛选下暂无竞品 ASIN 搜索词记录</td></tr>') + '</tbody></table></div></div></div>';
      }

      // ==================== VIEW 3: 7-DAY CLOSED-LOOP OPTIMIZATION TRACKER ====================
      if (S.adView === 'track') {
        const campById = {};
        (d.ads.campaigns || []).forEach(function (c) { campById[c.id] = c; });
        return '<div class="stack">' + subBar
          + '<div class="card" style="overflow:hidden"><div class="c-head"><div><h2>📈 广告调优 7 天效果闭环追踪（共 ' + snaps.length + ' 条记录）</h2>'
          + '<div class="sub">在「今日行动台」导出 Bulk 或点击「📸 记7天追踪」时自动冻结当时的 7d ACoS/CPC/CVR，随时对比今日最新 7 天效果！</div></div></div>'
          + '<div class="tw"><table class="ct"><thead><tr><th>调优日期 / 进度</th><th>活动 / 动作</th><th>改前 7d 快照</th><th>当前最新 7d 表现</th><th>效果变化</th><th>复盘备注</th></tr></thead><tbody>'
          + (snaps.map(function (sn) {
            const cur = sn.cid ? campById[sn.cid] : null;
            const daysAgo = diffDaysYMD(sn.date) !== null ? Math.max(0, -diffDaysYMD(sn.date)) : 0;
            const dayTag = daysAgo >= 7 ? '<span class="tag tag-ok">已满' + daysAgo + '天·可复盘</span>' : '<span class="tag tag-in">第' + daysAgo + '天观察中</span>';
            let nowHtml = '<span class="sub">未匹配到当前7d活动</span>', deltaHtml = '<span class="sub">—</span>';
            if (cur) {
              const m = cur.w.d7;
              nowHtml = '<div class="b">' + fP(m.acos) + ' · ' + m.orders + '单</div><div class="sub">花 ' + fM(m.spends, cur.sym) + ' · CPC ' + fM(m.cpc, cur.sym) + ' · CVR ' + m.cvr + '%</div>';
              if (sn.acos7 < 900 && m.acos < 900 && (sn.acos7 > 0 || m.acos > 0)) {
                const da = Math.round((m.acos - sn.acos7) * 10) / 10;
                const dc = Math.round((m.cpc - (sn.cpc7 || 0)) * 100) / 100;
                deltaHtml = '<div class="b ' + (da <= 0 ? 'tok' : 'td') + '">ACoS ' + (da > 0 ? ('+' + da) : da) + '% ' + (da <= -3 ? '✅改善' : da >= 3 ? '⚠️恶化' : '平稳') + '</div>'
                  + '<div class="sub">CPC ' + (dc >= 0 ? ('+' + dc.toFixed(2)) : dc.toFixed(2)) + ' · 单量 ' + (sn.ord7 || 0) + '→' + m.orders + '</div>';
              } else {
                deltaHtml = '<div class="sub">花费 ' + fM0(sn.sp7, cur.sym) + ' → ' + fM0(m.spends, cur.sym) + ' · 状态 ' + esc(cur.state) + '</div>';
              }
            }
            return '<tr><td class="tnum"><div class="b">' + esc(sn.date) + '</div><div style="margin-top:3px">' + dayTag + '</div></td>'
              + '<td style="max-width:230px"><div class="b" style="font-size:12.5px">' + esc(sn.label || sn.msku || '广告调优') + '</div><div class="sub">' + esc(sn.action || '') + '</div></td>'
              + '<td class="tnum"><div><b>' + fP(sn.acos7) + '</b> · ' + (sn.ord7 || 0) + '单</div><div class="sub">花 ' + fM(sn.sp7, d.sym) + ' · CPC ' + fM(sn.cpc7, d.sym) + '</div></td>'
              + '<td class="tnum">' + nowHtml + '</td>'
              + '<td class="tnum">' + deltaHtml + '</td>'
              + '<td><div class="row-w" style="gap:5px"><input class="ctl" style="width:150px;padding:4px 7px;font-size:12px" value="' + esc(sn.note || '') + '" placeholder="记录复盘结论..." oninput="updAdSnapNote(\'' + jsq(sn.id) + '\',this.value)"/><button class="btn btn-sm btn-ghost" onclick="delAdSnap(\'' + jsq(sn.id) + '\')">✕</button></div></td></tr>';
          }).join('') || '<tr><td colspan="6" class="empty"><b>还没有调优追踪快照</b>去「⚡ 今日行动台」点击「📸 导出并记7天追踪」或任意活动行的「📸 记7天追踪」，系统会自动追踪改后7天 ACoS/CPC 变化！</td></tr>') + '</tbody></table></div></div></div>';
      }

      const viz = renderAdsViz({ sym: d.sym, ads: { campaigns: allCamps, byAsin: byAsinList, roots: d.ads.roots } });

      // ==================== VIEW 4: PRODUCT-FIRST SKU OPTIMIZER ====================
      if (S.adView === 'product') {
        const sCnt = {}; byAsinList.forEach(function (a) { sCnt[a.sid] = (sCnt[a.sid] || 0) + 1; });
        const sBar = '<div class="pills">'
          + '<button class="pill ' + (S.adSea === 'all' ? 'on' : '') + '" onclick="S.adSea=\'all\';render()">全部季节</button>'
          + d.seasons.filter(function (s) { return sCnt[s.id]; }).map(function (s) {
            return '<button class="pill ' + (S.adSea === s.id ? 'on-ac' : '') + '" onclick="S.adSea=\'' + s.id + '\';render()">' + esc(s.name) + ' <span class="pcnt">' + sCnt[s.id] + '</span></button>';
          }).join('') + '</div>';

        const q = S.adQ.trim().toLowerCase();
        const list = byAsinList.filter(function (a) {
          if (!selSkuObj && S.adOnlyAbn && !(a.acos > a.be || (a.abnCamps || 0) > 0)) return false;
          if (!selSkuObj && S.adSea !== 'all' && a.sid !== S.adSea) return false;
          return !q || (a.msku + ' ' + a.model + ' ' + a.asin + ' ' + a.sName).toLowerCase().indexOf(q) !== -1;
        }).sort(function (a, b) {
          return S.adSort === 'num' ? (a.mNum - b.mNum) : ((b.acos > b.be ? 1 : 0) - (a.acos > a.be ? 1 : 0) || b.spend - a.spend);
        });

        const sel = list.find(function (a) { return (a.site + ':' + a.asin) === S.selAsin; }) || list[0];
        if (sel) S.selAsin = sel.site + ':' + sel.asin;

        const left = list.map(function (a) {
          const k = a.site + ':' + a.asin, bad = a.acos > a.be;
          const nRCnt = (a.negRoots || []).length;
          const eCnt = (a.expHead || []).length + (a.expLt || []).length;
          return '<div class="ai ' + (sel && k === S.selAsin ? 'on' : '') + '" onclick="S.selAsin=\'' + k + '\';render()">' + imgT(a.asin, 38)
            + '<div style="flex:1;min-width:0"><div class="row-b" style="gap:4px"><span class="b" style="font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(a.msku || a.model) + '</span><span class="tnum b ' + (bad ? 'td' : 'tok') + '" style="font-size:12px">' + fP(a.acos) + '</span></div>'
            + '<div class="row-b sub" style="margin-top:2px"><span>' + esc(a.sName) + (nRCnt > 0 ? (' · <b class="td">✂️' + nRCnt + '根</b>') : '') + (eCnt > 0 ? (' · <b class="tok">🚀' + eCnt + '</b>') : '') + '</span><span class="tnum">' + fM0(a.spend, a.sym) + '</span></div></div>'
            + '<span class="dot ' + (bad ? 'dot-dg' : 'dot-ok') + '"></span></div>';
        }).join('') || '<div class="empty">当前筛选无产品</div>';

        let right = '<div class="card c-pad empty">请从左侧或上方散点图选择一个产品</div>';
        if (sel) {
          const a = sel;
          const skuKey = a.site + ':' + a.asin;
          const camps = activeCamps.filter(function (c) { return c.site === a.site && (c.asins || []).indexOf(a.asin) !== -1; })
            .sort(function (x, y) { const sc = function (c) { return c.dg.d7.status === 'inefficient' ? 3 : c.dg.d7.status === 'budget_capped' ? 2 : 1; }; return sc(y) - sc(x) || y.w.d7.spends - x.w.d7.spends; });
          const nRoots = a.negRoots || [];
          const pRoots = a.presetRoots || [];
          if (!S.skuRootPicked[skuKey]) {
            const init = {};
            nRoots.forEach(function (r) { init[r.root] = true; });
            S.skuRootPicked[skuKey] = init;
          }
          const spicked = S.skuRootPicked[skuKey];
          const pickedRootArr = Object.keys(spicked).filter(function (k) { return spicked[k]; });
          window._copySkuNegRoots = pickedRootArr.join('\n');
          if (!window._skuBulkInfo) window._skuBulkInfo = {};
          window._skuBulkInfo[skuKey] = { msku: a.msku || a.model, groups: a.groups || [] };

          const ownExp = (a.expHead || []).concat(a.expLt || []);
          const seenQ = {};
          ownExp.forEach(function (t) { seenQ[String(t.query || '').toLowerCase()] = 1; });
          const borrowExp = S.skuExpBorrow
            ? (d.ads.exp.head || []).concat(d.ads.exp.lt || []).filter(function (t) {
                return t.seasonId === a.sid && !seenQ[String(t.query || '').toLowerCase()];
              }).slice(0, 20).map(function (t) { return Object.assign({}, t, { fromSelf: false }); })
            : [];
          const mergedExp = ownExp.concat(borrowExp).filter(function (t) { return !S.skuExpOnlyNew || !t.alreadyExact; });
          window._copySkuExp = mergedExp.map(function (t) { return t.query; }).join('\n');
          window._skuExpRows = mergedExp;

          const showN = S.aTTab === 'neg';
          const tl = (showN ? a.negs : a.harvs).filter(function (t) { return !showN || S.adShowNegged || !t.alreadyNeg; });
          window._copySkuTerms = tl.map(function (t) { return t.q; }).join('\n');

          const skuSubTabs = '<div class="row-b"><div class="pills">'
            + '<button class="pill ' + (S.skuAdTab === 'campaigns' ? 'on' : '') + '" onclick="S.skuAdTab=\'campaigns\';render()">🛑 活动 &amp; 广告组 <span class="pcnt">' + camps.length + '/' + a.groups.length + '</span></button>'
            + '<button class="pill ' + (S.skuAdTab === 'neg_roots' ? 'on-dg' : '') + '" onclick="S.skuAdTab=\'neg_roots\';render()">✂️ 该款否定词根 <span class="pcnt">' + nRoots.length + (pRoots.length ? ('+' + pRoots.length + '前置') : '') + '</span></button>'
            + '<button class="pill ' + (S.skuAdTab === 'expand' ? 'on-ac' : '') + '" onclick="S.skuAdTab=\'expand\';render()">🚀 该款高转化拓词 <span class="pcnt">' + ownExp.length + (borrowExp.length ? ('+' + borrowExp.length + '同季') : '') + '</span></button>'
            + '<button class="pill ' + (S.skuAdTab === 'terms' ? 'on' : '') + '" onclick="S.skuAdTab=\'terms\';render()">🔍 搜索词明细 <span class="pcnt">' + (a.negs.length + a.harvs.length) + '</span></button>'
            + '</div></div>';

          let skuBody = '';
          if (S.skuAdTab === 'neg_roots') {
            skuBody = '<div class="card c-pad stack">'
              + '<div class="row-b"><div><div class="b" style="font-size:15px">✂️ 【' + esc(a.msku || a.model) + '】专属否定词根（全属性不符即抓，支持一键 SP Bulk）</div>'
              + '<div class="sub" style="margin-top:3px">自动过滤跨季/节日、主题款式、宠物/人群、尺码(7"/17"/mini/desk)、品类本体不符词根</div></div>'
              + '<div class="row-w">'
              + '<button class="btn btn-dg btn-sm" onclick="exportSkuBulkNegs(\'' + skuKey + '\')">⬇ 导出SP Bulk否词根 (' + pickedRootArr.length + ')</button>'
              + '<button class="btn btn-sm" onclick="copyTxt(window._copySkuNegRoots,\'' + jsq((a.msku || a.model) + ' 否词根(' + pickedRootArr.length + ')') + '\')">📋 复制</button>'
              + '<button class="btn btn-sm btn-soft" onclick="quickLog(\'Giga\',\'' + a.site + '\',\'' + a.asin + '\',\'广告调优\',\'' + jsq((a.msku || a.model) + ' 否定' + pickedRootArr.length + '个词根: ' + pickedRootArr.slice(0, 5).join(', ')) + '\')">+记入复盘</button>'
              + '</div></div>'
              + (nRoots.length ? ('<div class="row-w" style="gap:7px">' + nRoots.map(function (r) {
                const on = Boolean(spicked[r.root]);
                const pTag = r.priority === 3 ? '跨季' : r.priority === 2 ? '属性不符' : '0单废根';
                return '<span class="rchip ' + (on ? 'sel' : '') + '" title="触发词：' + esc((r.sampleQueries || []).join(' / ')) + '" onclick="togSkuRoot(\'' + skuKey + '\',\'' + jsq(r.root) + '\')">'
                  + (on ? '✓ ' : '+ ') + '<b>' + esc(r.root) + '</b> <span class="rc-s">' + pTag + ' · ' + fM(r.spends, a.sym) + '</span></span>';
              }).join('') + '</div>'
                + '<div class="tw" style="margin-top:6px"><table class="ct"><thead><tr><th>否定词根</th><th>判定原因</th><th>触发的搜索词示例</th><th>花费 / 点击 / 订单</th></tr></thead><tbody>'
                + nRoots.map(function (r) {
                  const tc = r.priority === 3 ? 'tag-dg' : r.priority === 2 ? 'tag-wn' : 'tag-n';
                  return '<tr><td><b class="td">' + esc(r.root) + '</b></td><td><span class="tag ' + tc + '">' + esc(r.reasonType) + '</span></td><td class="sub">' + esc((r.sampleQueries || []).join(' / ')) + '</td><td class="tnum">' + fM(r.spends, a.sym) + ' / ' + r.clicks + '点 / ' + r.orders + '单</td></tr>';
                }).join('') + '</tbody></table></div>')
                : '<div class="empty" style="padding:18px"><b>✅ 该款近期实测搜索词中暂未发现属性/跨季冲突词根</b>可直接勾选下方「前置互斥季节词根」提前防御！</div>')
              + (pRoots.length ? ('<div style="padding-top:12px;border-top:1px solid var(--line)"><div class="row-b" style="margin-bottom:8px"><span class="b">🛡️ 该款前置互斥季节词根（新品提前防跑偏 · ' + pRoots.length + '个）</span><button class="btn btn-sm btn-ghost" onclick="pickAllSkuPre(\'' + skuKey + '\')">全选前置词根</button></div>'
                + '<div class="row-w" style="gap:7px">' + pRoots.map(function (r) {
                  const on = Boolean(spicked[r.root]);
                  return '<span class="rchip ' + (on ? 'sel-pre' : '') + '" onclick="togSkuRoot(\'' + skuKey + '\',\'' + jsq(r.root) + '\')">' + (on ? '✓ ' : '+ ') + esc(r.root) + ' <span class="rc-s">' + esc(r.fromSeason) + (r.burnedSpend > 0 ? (' · 已烧' + fM0(r.burnedSpend, a.sym)) : '') + '</span></span>';
                }).join('') + '</div></div>') : '')
              + '</div>';
          } else if (S.skuAdTab === 'expand') {
            skuBody = '<div class="card" style="overflow:hidden"><div class="c-head"><div><h2>🚀 【' + esc(a.msku || a.model) + '】高转化拓词（大词 + 长尾词）</h2><div class="sub">本款已出单高转化词 (' + ownExp.length + ') + 可一键借用同季节【' + esc(a.sName) + '】爆款词</div></div>'
              + '<div class="row-w">'
              + '<label class="sub row-w" style="cursor:pointer"><input type="checkbox" ' + (S.skuExpBorrow ? 'checked' : '') + ' onchange="S.skuExpBorrow=this.checked;render()"/> 借同季节爆款词</label>'
              + '<label class="sub row-w" style="cursor:pointer"><input type="checkbox" ' + (S.skuExpOnlyNew ? 'checked' : '') + ' onchange="S.skuExpOnlyNew=this.checked;render()"/> 仅未开精准</label>'
              + '<button class="btn btn-p btn-sm" onclick="copyTxt(window._copySkuExp,\'' + jsq((a.msku || a.model) + ' 拓词(' + mergedExp.length + ')') + '\')">📋 复制 (' + mergedExp.length + ')</button>'
              + '<button class="btn btn-sm" onclick="expSkuPoolCsv(\'' + jsq(a.msku || a.model) + '\')">⬇ CSV</button>'
              + '</div></div>'
              + '<div class="tw"><table class="ct"><thead><tr><th>高转化拓词</th><th>类型 / 来源</th><th>订单 / CVR</th><th>ACoS / 建议竞价</th><th>状态</th></tr></thead><tbody>'
              + (mergedExp.map(function (t) {
                const isHead = (t.kind === 'head') || (t.wordCount <= 3);
                return '<tr><td><b>' + esc(t.query) + '</b> <span class="sub">' + (t.wordCount || '') + '词</span></td>'
                  + '<td><span class="tag ' + (isHead ? 'tag-wn' : 'tag-in') + '">' + (isHead ? '🔥 大词' : '🎯 长尾') + '</span> '
                  + (t.fromSelf ? '<span class="tag tag-ok">本款已出单</span>' : '<span class="tag tag-ac">✨同季爆款</span>') + '</td>'
                  + '<td class="tnum"><b>' + t.orders + '单</b> <span class="tok">(' + t.cvr + '%)</span></td>'
                  + '<td class="tnum"><b class="tok">' + fP(t.acos) + '</b><div class="sub">建议 <b class="tt">' + fM(t.suggestedBid, a.sym) + '</b></div></td>'
                  + '<td>' + (t.alreadyExact ? '<span class="tag tag-n">已有精准</span>' : '<span class="tag tag-ok">✨ 建精准组</span>') + '</td></tr>';
              }).join('') || '<tr><td colspan="5" class="empty" style="padding:18px">该款暂无高转化拓词，勾选上方「借同季节爆款词」可借用同季优质词</td></tr>')
              + '</tbody></table></div></div>';
          } else if (S.skuAdTab === 'terms') {
            skuBody = '<div class="card" style="overflow:hidden"><div class="c-head"><div class="pills"><button class="pill ' + (showN ? 'on-dg' : '') + '" onclick="S.aTTab=\'neg\';render()">🚫 待否词 (' + a.negs.filter(function (x) { return !x.alreadyNeg; }).length + ')</button><button class="pill ' + (!showN ? 'on-ac' : '') + '" onclick="S.aTTab=\'harv\';render()">🎯 优质投词 (' + a.harvs.length + ')</button></div><button class="btn btn-sm btn-p" onclick="copyTxt(window._copySkuTerms,\'词表\')">📋 复制</button></div><div class="tw"><table class="ct"><thead><tr><th>搜索词</th><th>花费/点</th><th>单(连带)/ACoS</th><th>现CPC → 建议竞价</th><th>动作</th></tr></thead><tbody>'
              + (tl.map(function (t) { return '<tr><td><b>' + esc(t.q) + '</b>' + (t.alreadyNeg ? ' <span class="tag tag-n">已否</span>' : '') + (t.b === 'cross_season' ? ' <span class="tag tag-dg">跨季:' + esc(t.qs) + '</span>' : '') + haloTag(t.indOrd, t.haloPct) + '</td><td class="tnum">' + fM(t.spn, a.sym) + '/' + t.cl + '点</td><td class="tnum">' + t.ord + '单' + (t.indOrd > 0 ? ('(连' + t.indOrd + ')') : '') + ' · ' + fP(t.acos) + '</td><td>' + bidMoveHtml(t.cpc, t.sugBid, a.sym) + '</td><td><span class="tag ' + (showN ? 'tag-dg' : 'tag-ok') + '">' + esc(t.act) + '</span></td></tr>'; }).join('') || '<tr><td colspan="5" class="empty" style="padding:18px">暂无</td></tr>')
              + '</tbody></table></div></div>';
          } else {
            skuBody = '<div class="card" style="overflow:hidden"><div class="c-head"><h2>🛑 该产品的开启广告活动（7 / 14 / 30天 · ' + camps.length + '个）</h2><div class="seg" style="width:156px"><button class="seg-b ' + (S.adWin === 'd7' ? 'on' : '') + '" onclick="S.adWin=\'d7\';render()">7天</button><button class="seg-b ' + (S.adWin === 'd14' ? 'on' : '') + '" onclick="S.adWin=\'d14\';render()">14天</button><button class="seg-b ' + (S.adWin === 'd30' ? 'on' : '') + '" onclick="S.adWin=\'d30\';render()">30天</button></div></div><div class="tw"><table class="ct"><thead><tr><th>广告活动 / 阶段</th><th>近' + S.adWin.slice(1) + 'd花费/单</th><th>ACoS (7/14/30d)</th><th>现CPC → 建议竞价</th><th>直接怎么调</th><th>追踪</th></tr></thead><tbody>'
              + (camps.map(function (c) {
                const m = c.w[S.adWin], dg = c.dg[S.adWin], dk = 'camp_' + c.id;
                const sk = regSnap('psc_' + c.id, { type: 'camp', cid: c.id, store: c.store, label: c.name, msku: a.msku, action: dg.tag + ' 调至' + fM(dg.sugBid, c.sym), acos7: c.w.d7.acos, cpc7: c.w.d7.cpc, cvr7: c.w.d7.cvr, sp7: c.w.d7.spends, ord7: c.w.d7.orders });
                return '<tr class="' + (isDone(dk) ? 'done' : '') + '"><td style="max-width:210px"><div class="b">' + esc(c.name) + '</div><div class="sub">' + adStageTag(c.stage) + ' 目标' + c.tAcos + '% · 预算 ' + fM0(c.bud, c.sym) + (c.topShare > 0 ? (' · 顶位' + c.topShare + '%') : '') + '</div></td>'
                  + '<td class="tnum"><div class="b">' + fM(m.spends, c.sym) + '</div><div class="sub">' + m.orders + '单 · CVR ' + m.cvr + '%' + haloTag(m.indOrd, c.haloPct) + '</div></td>'
                  + '<td class="tnum"><div class="b ' + (m.acos > c.tAcos ? 'td' : 'tok') + '">' + fP(m.acos) + '</div><div class="sub">' + fP(c.w.d7.acos) + '/' + fP(c.w.d14.acos) + '/' + fP(c.w.d30.acos) + '</div></td>'
                  + '<td>' + bidMoveHtml(m.cpc, dg.sugBid, c.sym) + '</td>'
                  + '<td style="max-width:190px"><span class="tag ' + (dg.tone === 'danger' ? 'tag-dg' : dg.tone === 'success' ? 'tag-ok' : 'tag-wn') + '">' + esc(dg.tag) + '</span><div class="sub" style="margin-top:3px">' + esc(dg.advice) + '</div></td>'
                  + '<td><div class="row-w" style="gap:4px"><button class="btn btn-sm" onclick="toggleDone(\'' + dk + '\',\'已调\')">' + (isDone(dk) ? '恢复' : '✓') + '</button><button class="btn btn-sm btn-soft" title="记录快照，7天后对比效果" onclick="recordAdSnapByKey(\'' + sk + '\')">📸</button></div></td></tr>';
              }).join('') || '<tr><td colspan="6" class="sub" style="text-align:center;padding:16px">该产品暂无关联开启活动数据，请看下方广告组</td></tr>') + '</tbody></table></div></div>'
              + '<div class="card" style="overflow:hidden"><div class="c-head"><h2>📊 广告组诊断 (' + a.groups.length + ')</h2></div><div class="tw"><table class="ct"><thead><tr><th>广告组</th><th>花费/单</th><th>ACoS</th><th>优化建议</th></tr></thead><tbody>'
              + a.groups.map(function (g) {
                return '<tr><td style="max-width:220px"><div class="b">' + esc(g.gn) + '</div><div class="sub">' + g.sp + (g.oob ? ' · ⚡超预算' : '') + '</div></td><td class="tnum"><b>' + fM(g.spn, a.sym) + '</b><div class="sub">' + g.ord + '单 (' + g.cvr + '%)</div></td><td class="tnum b ' + (g.acos > a.be ? 'td' : 'tok') + '">' + fP(g.acos) + '</td><td><span class="tag ' + (g.tone === 'danger' ? 'tag-dg' : g.tone === 'success' ? 'tag-ok' : 'tag-wn') + '">' + esc(g.tag) + '</span><div class="sub" style="margin-top:3px">' + esc(g.adv) + '</div></td></tr>';
              }).join('') + '</tbody></table></div></div>';
          }

          right = '<div class="stack">'
            + '<div class="card c-pad"><div class="row-b"><div class="row-w" style="gap:12px"><div style="cursor:zoom-in" onclick="openLb(\'' + a.asin + '\')">' + imgT(a.asin, 58) + '</div><div><div class="b" style="font-size:15.5px">' + esc(a.msku || a.model) + ' <span class="tag ' + (a.acos > a.be ? 'tag-dg' : 'tag-ok') + '">ACoS ' + fP(a.acos) + ' / 盈亏 ' + a.be + '%</span></div><div class="sub" style="margin-top:3px">' + esc(a.owner + ' · ' + a.sName + ' · 订单毛利率 ' + a.gm + '% · 30d广告费 ' + fM(a.spend, a.sym)) + '</div></div></div><div class="row-w"><button class="btn btn-sm" onclick="quickLog(\'Giga\',\'' + a.site + '\',\'' + a.asin + '\',\'广告调优\',\'' + jsq(a.msku + ' 广告调优') + '\')">+记入复盘</button><button class="btn btn-sm btn-soft" onclick="openDrawer(\'Giga:' + a.site + ':' + a.asin + '\')">360°</button></div></div>'
            + (a.recs.length ? '<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:5px">' + a.recs.map(function (r, i) { return '<div style="font-size:12.5px"><span class="tag ' + (r.tone === 'danger' ? 'tag-dg' : r.tone === 'success' ? 'tag-ok' : 'tag-wn') + '">' + (i + 1) + '. ' + esc(r.tag) + '</span> <span class="muted">' + esc(r.text) + '</span></div>'; }).join('') + '</div>' : '') + '</div>'
            + skuSubTabs + skuBody + '</div>';
        }

        return '<div class="stack">' + subBar + viz
          + '<div class="row-b">' + sBar + '<div class="row-w"><label class="sub row-w" style="cursor:pointer"><input type="checkbox" ' + (S.adOnlyAbn ? 'checked' : '') + ' onchange="S.adOnlyAbn=this.checked;render()"/> 仅看异常产品</label><button class="btn btn-sm" onclick="S.adSort=(S.adSort===\'num\'?\'abn\':\'num\');render()">' + (S.adSort === 'num' ? '排序：编号升序' : '排序：异常优先') + '</button><input data-fk="ad_q" class="ctl" style="width:150px" value="' + esc(S.adQ) + '" oninput="onSearchInp(function(){S.adQ=event.target.value})" oncompositionend="window._ime=false;S.adQ=this.value;render()" placeholder="搜编号 / MSKU..." /></div></div>'
          + '<div class="md"><div class="card alist"><div class="ascroll">' + left + '</div></div><div>' + right + '</div></div></div>';
      }

      // ==================== VIEW 5: INTERACTIVE ROOT NEGATOR ====================
      if (S.adView === 'roots') {
        let list = d.ads.roots || [];
        if (selSkuObj) {
          const skuIrr = [], seenIrr = {}, skuPre = [], seenPre = {};
          let wasteSum = 0;
          byAsinList.forEach(function (a) {
            (a.negRoots || []).forEach(function (r) {
              if (!seenIrr[r.root]) { seenIrr[r.root] = 1; skuIrr.push(r); wasteSum += Number(r.spends || 0); }
            });
            (a.presetRoots || []).forEach(function (r) {
              if (!seenPre[r.root]) { seenPre[r.root] = 1; skuPre.push(r); }
            });
          });
          if (byAsinList.length > 0) {
            list = [{
              seasonId: 'sku_' + selSkuObj.key,
              seasonName: selSkuObj.key + (selSkuObj.sName ? (' · ' + selSkuObj.sName) : '') + ' 专属',
              isEvergreen: selSkuObj.sid === 'evergreen',
              totalRootWaste: Math.round(wasteSum * 100) / 100,
              irrelevantRoots: skuIrr,
              presetConflictRoots: skuPre,
            }];
          } else if (selSkuObj.sid) {
            list = list.filter(function (r) { return r.seasonId === selSkuObj.sid; });
          }
        }
        if (!list.length) return '<div class="stack">' + subBar + '<div class="card c-pad empty">当前 SKU 暂无实测废词根</div></div>';
        const sel = list.find(function (r) { return r.seasonId === S.selRootSea; }) || list[0];
        S.selRootSea = sel.seasonId;
        if (!S.rootPicked[sel.seasonId]) { const init = {}; sel.irrelevantRoots.forEach(function (r) { init[r.root] = true; }); S.rootPicked[sel.seasonId] = init; }
        const picked = S.rootPicked[sel.seasonId];
        const arr = Object.keys(picked).filter(function (k) { return picked[k]; });
        window._curRootSel = sel;
        window._copyPickedRoots = arr.join('\n');
        return '<div class="stack">' + subBar + '<div class="pills">' + list.map(function (r) { return '<button class="pill ' + (r.seasonId === sel.seasonId ? 'on-ac' : '') + '" onclick="S.selRootSea=\'' + r.seasonId + '\';render()">' + esc(r.seasonName) + (r.totalRootWaste > 0 ? (' <span class="pcnt">' + fM0(r.totalRootWaste, d.sym) + '</span>') : '') + '</button>'; }).join('') + '</div>'
          + '<div class="card c-pad"><div class="row-b" style="margin-bottom:14px"><div><div class="b" style="font-size:15px">✂️ 【' + esc(sel.seasonName) + '】点选词根 → 一键词组否定</div><div class="sub">已默认选中全部实测废根，点芯片即可增删</div></div><div class="row-w"><button class="btn btn-dg" onclick="copyTxt(window._copyPickedRoots,\'' + jsq(sel.seasonName) + ' 否词根(' + arr.length + ')\')">📋 复制已选 (' + arr.length + ')</button><button class="btn" onclick="expRootsCsv(\'' + sel.seasonId + '\')">⬇ CSV</button></div></div>'
          + '<div class="row-w" style="gap:8px">' + (sel.irrelevantRoots.map(function (r) { const on = Boolean(picked[r.root]); return '<span class="rchip ' + (on ? 'sel' : '') + '" title="示例：' + esc((r.sampleQueries || []).join(' / ')) + '" onclick="togRoot(\'' + sel.seasonId + '\',\'' + jsq(r.root) + '\')">' + (on ? '✓ ' : '+ ') + esc(r.root) + ' <span class="rc-s">' + fM0(r.spends, d.sym) + '·' + r.termCount + '词</span></span>'; }).join('') || '<span class="sub">✅ 近期无实测烧钱废根，可直接勾选下方前置互斥词根</span>') + '</div>'
          + (!sel.isEvergreen ? '<div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--line)"><div class="row-b" style="margin-bottom:8px"><span class="b">🛡️ 前置互斥季节词根</span><button class="btn btn-sm btn-ghost" onclick="pickAllPre(\'' + sel.seasonId + '\')">全选互斥词根</button></div><div class="row-w" style="gap:7px">' + sel.presetConflictRoots.map(function (r) { const on = Boolean(picked[r.root]); return '<span class="rchip ' + (on ? 'sel-pre' : '') + '" onclick="togRoot(\'' + sel.seasonId + '\',\'' + jsq(r.root) + '\')">' + (on ? '✓ ' : '+ ') + esc(r.root) + ' <span class="rc-s">' + esc(r.fromSeason) + '</span></span>'; }).join('') + '</div></div>' : '') + '</div></div>';
      }

      // ==================== VIEW 6: HIGH-CVR EXPANSION (v6.2 STRATEGY-ALIGNED) ====================
      if (S.adView === 'expand') {
        const expBucket = (S.expKind === 'exact' || S.expKind === 'lt') ? 'exact' : (S.expKind === 'asin' ? 'asin' : 'jianlou');
        const expScope = selSkuObj ? (S.expScope || 'sku') : 'all';
        const isEvergreenSku = selSkuObj && (selSkuObj.sid === 'evergreen' || /四季/.test(selSkuObj.sName || ''));
        const isAsinQ = function (q) { return /^b0[a-z0-9]{8}$/i.test(String(q || '').trim()); };
        const isJianlouHead = function (q) {
          const s = String(q || '').toLowerCase().trim();
          const wc = s.split(/\s+/).filter(Boolean).length;
          if (wc <= 3) return true;
          return /^(porch|concrete|cement|lawn|yard|outdoor|funny|cute|large|23\s*inch|23in)?\s*(porch\s+)?(goose|geese)\s+(outfit|outfits|clothes|costume|costumes|clothing|accessories|dress|dresses|decor)$/.test(s);
        };
        const agg = {};
        const addExpRow = function (qRaw, patch) {
          const q = String(qRaw || '').trim();
          if (!q) return;
          const ql = q.toLowerCase();
          if (!agg[ql]) {
            agg[ql] = {
              query: q,
              wordCount: q.split(/\s+/).filter(Boolean).length,
              orders: 0, sales: 0, spn: 0, cl: 0,
              alreadyExact: false,
              hitModels: [],
              seasonId: patch.seasonId || '',
              seasonName: patch.seasonName || '通用',
              site: patch.site || 'US',
              currency: patch.currency || (patch.site === 'CA' ? 'CAD' : 'USD'),
              principal: patch.principal || '',
              fromLive: false,
            };
          }
          const e = agg[ql];
          if (patch.fromLive) {
            e.orders += (patch.orders || 0);
            e.sales += (patch.sales || 0);
            e.spn += (patch.spn || 0);
            e.cl += (patch.cl || 0);
            e.fromLive = true;
          } else if (!e.fromLive && e.orders === 0) {
            e.orders = patch.orders || 0;
            e.sales = patch.sales || 0;
            e.spn = patch.spn || 0;
            e.cl = patch.cl || 0;
          }
          if (patch.alreadyExact) e.alreadyExact = true;
          if (patch.seasonName && e.seasonName === '通用') e.seasonName = patch.seasonName;
          if (patch.seasonId && !e.seasonId) e.seasonId = patch.seasonId;
          (patch.hitModels || []).forEach(function (m) {
            const mu = String(m || '').toUpperCase();
            if (mu && e.hitModels.indexOf(mu) === -1 && e.hitModels.length < 8) e.hitModels.push(mu);
          });
        };

        // 1) Live window converting terms (primary source)
        const liveConv = (curWinTp.convTerms || []).filter(function (t) {
          if (!shopOk(t.store)) return false;
          if ((t.ord || 0) < 1) return false;
          if (!selSkuObj) return true;
          if (expScope === 'sku') return termOkSku(t);
          return (t.sid && selSkuObj.sid && t.sid === selSkuObj.sid) || termOkSku(t);
        });
        liveConv.forEach(function (t) {
          addExpRow(t.q, {
            orders: t.ord || 0, sales: t.sales || 0, spn: t.spn || 0, cl: t.cl || 0,
            alreadyExact: Boolean(t.alreadyExact),
            hitModels: t.model ? [t.model] : [],
            seasonId: t.sid || '', seasonName: t.sName || '通用',
            site: t.site || (t.currency === 'CAD' ? 'CA' : 'US'),
            currency: t.currency || (t.site === 'CA' ? 'CAD' : 'USD'),
            principal: t.owner || '',
            fromLive: true,
          });
        });

        // 2) Live converting ASIN terms (for ASIN detail-page targeting bucket)
        const liveAsinConv = (curWinTp.asinTerms || []).filter(function (t) {
          if (!shopOk(t.store)) return false;
          if ((t.ord || 0) < 1) return false;
          if (!selSkuObj) return true;
          if (expScope === 'sku') return termOkSku(t);
          return (t.sid && selSkuObj.sid && t.sid === selSkuObj.sid) || termOkSku(t);
        });
        liveAsinConv.forEach(function (t) {
          addExpRow(t.q, {
            orders: t.ord || 0, sales: t.sales || 0, spn: t.spn || 0, cl: t.cl || 0,
            alreadyExact: Boolean(t.alreadyExact),
            hitModels: t.model ? [t.model] : [],
            seasonId: t.sid || '', seasonName: t.sName || '通用',
            site: t.site || (t.currency === 'CAD' ? 'CA' : 'US'),
            currency: t.currency || (t.site === 'CA' ? 'CAD' : 'USD'),
            principal: t.owner || '',
            fromLive: true,
          });
        });

        // 3) Supplement from 30d precomputed d.ads.exp pool if missing in current window
        const expMatchSkuOrSea = function (t) {
          if (!selSkuObj) return true;
          const hms = (t.hitModels || []).map(function (m) { return String(m || '').toUpperCase(); });
          const directHit = (selSkuObj.model && hms.indexOf(selSkuObj.model) !== -1) || (selSkuObj.key && hms.indexOf(selSkuObj.key) !== -1);
          if (expScope === 'sku') return directHit;
          return directHit || (t.seasonId && selSkuObj.sid && t.seasonId === selSkuObj.sid);
        };
        (d.ads.exp.head || []).concat(d.ads.exp.lt || []).filter(expMatchSkuOrSea).forEach(function (t) {
          const estSales = (t.orders || 0) * 16;
          const estSpn = (t.acos && estSales) ? +(estSales * t.acos / 100).toFixed(2) : 0;
          addExpRow(t.query, {
            orders: t.orders || 0,
            sales: estSales,
            spn: estSpn,
            cl: (t.cvr > 0 && t.orders > 0) ? Math.round(t.orders * 100 / t.cvr) : 0,
            alreadyExact: Boolean(t.alreadyExact),
            hitModels: t.hitModels || [],
            seasonId: t.seasonId || '', seasonName: t.seasonName || '通用',
            site: t.site || 'US', currency: t.currency || 'USD',
            principal: t.principal || '',
            fromLive: false,
          });
        });

        const allExp = Object.keys(agg).map(function (k) {
          const e = agg[k];
          const acos = e.sales > 0 ? +(e.spn / e.sales * 100).toFixed(1) : 0;
          const cvr = e.cl > 0 ? +(e.orders / e.cl * 100).toFixed(1) : 0;
          const cpc = e.cl > 0 ? +(e.spn / e.cl).toFixed(2) : 0;
          const bucket = isAsinQ(e.query) ? 'asin' : (isJianlouHead(e.query) ? 'jianlou' : 'exact');
          let suggestedBid = 0.25;
          let matchLbl = '精准 EX';
          let playNote = '';
          if (bucket === 'jianlou') {
            suggestedBid = Math.max(0.18, Math.min(0.25, +(cpc > 0 ? Math.min(cpc, 0.25) : 0.22).toFixed(2)));
            matchLbl = '低价捡漏(广泛/词组)';
            playNote = cpc > 0.28 ? ('现CPC $' + cpc.toFixed(2) + '偏高，压至≤$0.25捡漏') : '控低价稳吃大词流量';
          } else if (bucket === 'asin') {
            suggestedBid = Math.max(0.18, Math.min(0.32, +(cpc > 0 ? Math.min(cpc * 0.9, 0.30) : 0.24).toFixed(2)));
            matchLbl = '商品定投 PT';
            playNote = acos > 0 && acos <= 25 ? '低ACoS优质竞品，蹭详情页' : '低价测试竞品详情页流量';
          } else {
            suggestedBid = Math.max(0.22, Math.min(0.55, +(cpc > 0 ? cpc * 0.95 : 0.35).toFixed(2)));
            matchLbl = isEvergreenSku ? '小额精准测试' : '精准收割 EX';
            playNote = isEvergreenSku
              ? (e.orders >= 2 && (acos === 0 || acos <= 25) ? '四季款达标词，可小额开精准' : '四季款慎高价开精准，建议先放捡漏')
              : (e.orders >= 2 ? '旺季核心转化词，建精准组+TOS' : '单量尚少，继续观察或低价精准');
          }
          return Object.assign({}, e, {
            acos: acos, cvr: cvr, cpc: cpc, bucket: bucket,
            suggestedBid: suggestedBid, matchLbl: matchLbl, playNote: playNote,
          });
        }).filter(function (t) {
          return (selSkuObj || S.expSea === 'all' || t.seasonId === S.expSea);
        });

        const jianlouPool = allExp.filter(function (t) { return t.bucket === 'jianlou'; }).sort(function (a, b) { return b.orders - a.orders || a.acos - b.acos; });
        const exactPool = allExp.filter(function (t) { return t.bucket === 'exact'; }).sort(function (a, b) { return b.orders - a.orders || a.acos - b.acos; });
        const asinPool = allExp.filter(function (t) { return t.bucket === 'asin'; }).sort(function (a, b) { return b.orders - a.orders || a.acos - b.acos; });
        const curPool = expBucket === 'jianlou' ? jianlouPool : (expBucket === 'asin' ? asinPool : exactPool);
        const fil = curPool.filter(function (t) { return !S.expOnlyNew || !t.alreadyExact; });
        window._curExpRows = fil;
        window._copyExp = fil.map(function (t) { return t.query; }).join('\n');

        const stratBanner = selSkuObj
          ? (isEvergreenSku
            ? '<div style="padding:10px 12px;border-radius:10px;background:rgba(245,158,11,.08);border:1px solid rgba(245,158,11,.28);font-size:12px;line-height:1.55"><b style="color:#b45309">💡 四季款拓词策略（' + esc(selSkuObj.key) + ' · 逛街发现型）：</b>四季款单打高价精准小词极易亏损，优先从 <b>① 低价捡漏大词（控 CPC ≤ $0.25）</b> 和 <b>③ 高转化竞品 ASIN 详情页定投</b> 拿高毛利单量，并配合 SB 多款组合；精准长尾仅挑 ACoS ≤ 25% 且 ≥2 单的词小额测试。</div>'
            : '<div style="padding:10px 12px;border-radius:10px;background:rgba(13,148,136,.07);border:1px solid rgba(13,148,136,.24);font-size:12px;line-height:1.55"><b style="color:var(--ac)">💡 季节款拓词策略（' + esc(selSkuObj.key) + ' · ' + esc(selSkuObj.sName || '季节款') + '）：</b>旺季窗口集中，优先将 <b>② 核心精准/长尾词</b> 收割进精准组（EX）配合 10%–20% 顶位（TOS）推自然位；<b>① 低价捡漏大词</b> 单开低价广泛组控 CPC ≤ $0.25 补量，<b>③ 竞品 ASIN</b> 低价蹭头部详情页。</div>')
          : '<div style="padding:10px 12px;border-radius:10px;background:var(--bg2);border:1px solid var(--line);font-size:12px;line-height:1.55"><b>💡 分层拓词逻辑（' + wLbl + ' 实测融合）：</b>按大鹅服装实战策略自动拆为 <b>① 低价捡漏大词（CPC ≤ $0.25）</b>、<b>② 核心精准/长尾词</b>、<b>③ 高转化竞品 ASIN 定投</b> 三类。上方锁定具体 SKU 后可一键切换「本款实测 / 同季节已验证」并匹配专属打法。</div>';

        const scopeToggle = selSkuObj
          ? '<div class="pills"><button class="pill ' + (expScope === 'sku' ? 'on' : '') + '" onclick="S.expScope=\'sku\';render()">📌 本款实测</button><button class="pill ' + (expScope === 'season' ? 'on-ac' : '') + '" onclick="S.expScope=\'season\';render()">🌐 同季节已验证(' + esc(selSkuObj.sName || '同季') + ')</button></div>'
          : '';

        return '<div class="stack">' + subBar + stratBanner
          + '<div class="card c-pad" style="display:flex;flex-direction:column;gap:10px">'
          + '<div class="row-b" style="flex-wrap:wrap;gap:8px">'
          + '<div class="row-w" style="gap:6px">'
          + '<button class="pill ' + (expBucket === 'jianlou' ? 'on-wn' : '') + '" onclick="S.expKind=\'jianlou\';render()">🧲 低价捡漏大词 (' + jianlouPool.length + ')</button>'
          + '<button class="pill ' + (expBucket === 'exact' ? 'on-ac' : '') + '" onclick="S.expKind=\'exact\';render()">🎯 核心精准 / 长尾 (' + exactPool.length + ')</button>'
          + '<button class="pill ' + (expBucket === 'asin' ? 'on' : '') + '" onclick="S.expKind=\'asin\';render()">🏷️ 竞品 ASIN 定投 (' + asinPool.length + ')</button>'
          + '</div>'
          + '<div class="row-w" style="gap:8px">' + scopeToggle
          + '<label class="row-w sub" style="cursor:pointer"><input type="checkbox" ' + (S.expOnlyNew ? 'checked' : '') + ' onchange="S.expOnlyNew=this.checked;render()"/> 仅看未开精准</label>'
          + '<button class="btn btn-p btn-sm" onclick="copyTxt(window._copyExp,\'拓词(' + fil.length + ')\')">📋 复制(' + fil.length + ')</button>'
          + '<button class="btn btn-sm" onclick="expPoolCsv()">⬇ 建组CSV</button>'
          + '</div></div></div>'
          + '<div class="card" style="overflow:hidden"><div class="tw"><table class="ct"><thead><tr><th>' + (expBucket === 'asin' ? '高转化竞品 ASIN' : '实测高转化词') + '</th><th>季节 / 出单款</th><th>订单 / CVR</th><th>ACoS / 现CPC → 建议价</th><th>推荐打法</th></tr></thead><tbody>'
          + (fil.slice(0, 120).map(function (t) {
            const sy = t.currency === 'CAD' ? 'CA$' : '$';
            const acosCls = t.acos > 0 && t.acos <= 25 ? 'tok' : (t.acos <= 35 ? 'tw' : 'td');
            const qCell = expBucket === 'asin'
              ? '<a href="https://www.amazon.com/dp/' + esc(t.query.toUpperCase()) + '" target="_blank" class="b tt">' + esc(t.query.toUpperCase()) + ' ↗</a>'
              : '<b>' + esc(t.query) + '</b> <span class="sub">' + t.wordCount + '词</span>';
            return '<tr><td>' + qCell + (t.alreadyExact ? ' <span class="tag tag-n" style="margin-left:4px">已有精准</span>' : '') + '</td>'
              + '<td>' + esc(t.seasonName) + '<div class="sub">' + esc((t.hitModels || []).join(', ') || '—') + '</div></td>'
              + '<td class="tnum"><b>' + t.orders + '单</b>' + (t.cvr > 0 ? (' <span class="tok">(' + t.cvr + '%)</span>') : '') + '<div class="sub">' + (t.cl > 0 ? (t.cl + '点 · ' + fM(t.spn, sy)) : '历史30d池') + '</div></td>'
              + '<td class="tnum"><b class="' + acosCls + '">' + (t.acos > 0 ? fP(t.acos) : '—') + '</b><div class="sub">' + (t.cpc > 0 ? (fM(t.cpc, sy) + ' → ') : '建议 ') + '<b class="tt">' + fM(t.suggestedBid, sy) + '</b></div></td>'
              + '<td><span class="tag ' + (expBucket === 'jianlou' ? 'tag-wn' : (expBucket === 'asin' ? 'tag-in' : 'tag-ok')) + '">' + esc(t.matchLbl) + '</span><div class="sub" style="margin-top:2px">' + esc(t.playNote) + '</div></td></tr>';
          }).join('') || '<tr><td colspan="5" class="empty">当前筛选下暂无实测高转化词' + (selSkuObj && expScope === 'sku' ? ' — 可点击上方「🌐 同季节已验证」参考同季爆款出单词' : '') + '</td></tr>')
          + '</tbody></table></div></div></div>';
      }

      // ==================== VIEW 7: ALL CAMPAIGNS TABLE (ENABLED-FIRST + INGOZEN + FORMULA BID + TOS IS) ====================
      const fil = activeCamps.filter(function (c) {
        if (S.adFil === 'inefficient' && c.dg[w].status !== 'inefficient') return false;
        if (S.adFil === 'budget_capped' && c.dg[w].status !== 'budget_capped') return false;
        return true;
      }).sort(function (a, b) { return b.w[w].spends - a.w[w].spends; });
      return '<div class="stack">' + subBar + viz
        + '<div class="row-b"><div class="pills"><button class="pill ' + (S.adFil === 'inefficient' ? 'on-dg' : '') + '" onclick="S.adFil=\'inefficient\';render()">🛑 止损烧钱</button><button class="pill ' + (S.adFil === 'budget_capped' ? 'on-ac' : '') + '" onclick="S.adFil=\'budget_capped\';render()">⚡ 盈利超预算</button><button class="pill ' + (S.adFil === 'all' ? 'on' : '') + '" onclick="S.adFil=\'all\';render()">全部开启(' + activeCamps.length + ')</button></div>'
        + '<div class="row-w"><label class="sub row-w" style="cursor:pointer"><input type="checkbox" ' + (S.adShowPaused ? 'checked' : '') + ' onchange="S.adShowPaused=this.checked;render()"/> 含已暂停(' + pausedCnt + ')</label>'
        + '<span class="sub">当前窗口：<b>' + wLbl + '</b></span></div></div>'
        + '<div class="card" style="overflow:hidden"><div class="tw"><table class="ct"><thead><tr><th>广告活动 / 阶段</th><th>' + wLbl + '花费 / 单(连带)</th><th>ACoS (7/14/30d)</th><th>现CPC → 建议竞价</th><th>预算 &amp; 顶位份额</th><th>建议 / 追踪</th></tr></thead><tbody>'
        + fil.slice(0, 100).map(function (c) {
          const m = c.w[w], dg = c.dg[w];
          const shB = c.store === 'InGozen' ? '<span class="tag tag-in" style="margin-right:3px">IG</span>' : '';
          const sk = regSnap('allc_' + c.id, { type: 'camp', cid: c.id, store: c.store, label: c.name, msku: c.msku, action: dg.tag, acos7: c.w.d7.acos, cpc7: c.w.d7.cpc, cvr7: c.w.d7.cvr, sp7: c.w.d7.spends, ord7: c.w.d7.orders });
          return '<tr><td style="max-width:220px"><div class="b">' + shB + esc(c.name) + '</div><div class="sub">' + adStageTag(c.stage) + ' 目标' + c.tAcos + '% · ' + esc(c.sName) + (c.asin ? (' · <a href="javascript:void(0)" class="tt b" onclick="jumpAsin(\'' + c.site + ':' + c.asin + '\')">' + esc(c.msku) + '</a>') : '') + '</div></td>'
            + '<td class="tnum"><b>' + fM(m.spends, c.sym) + '</b><div class="sub">' + m.orders + '单 · ' + m.cvr + '%' + haloTag(m.indOrd, c.haloPct) + '</div></td>'
            + '<td class="tnum"><b class="' + (m.acos > c.tAcos ? 'td' : 'tok') + '">' + fP(m.acos) + '</b><div class="sub">' + fP(c.w.d7.acos) + '/' + fP(c.w.d14.acos) + '/' + fP(c.w.d30.acos) + '</div></td>'
            + '<td>' + bidMoveHtml(m.cpc, dg.sugBid, c.sym) + '</td>'
            + '<td class="tnum"><div>预算 ' + fM0(c.bud, c.sym) + (c.oobHrs >= 1 ? (' <span class="td">断' + c.oobHrs + 'h</span>') : '') + '</div><div class="sub">' + (c.topShare > 0 ? ('顶位 ' + c.topShare + '%') : '—') + '</div></td>'
            + '<td style="max-width:220px"><span class="tag ' + (dg.tone === 'danger' ? 'tag-dg' : dg.tone === 'success' ? 'tag-ok' : 'tag-wn') + '">' + esc(dg.tag) + '</span><div class="sub">' + esc(dg.advice) + '</div>'
            + '<button class="btn btn-sm btn-soft" style="margin-top:3px" onclick="recordAdSnapByKey(\'' + sk + '\')">📸 追踪</button></td></tr>';
        }).join('') + '</tbody></table></div></div></div>';
    }

