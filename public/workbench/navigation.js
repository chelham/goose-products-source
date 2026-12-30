    const NAV_SVGS = {
      home: '<svg class="nav-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>',
      sku_desk: '<svg class="nav-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>',
      ads: '<svg class="nav-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/></svg>',
      supply: '<svg class="nav-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="3" width="15" height="13" rx="1"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>',
      launch: '<svg class="nav-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>',
      goals: '<svg class="nav-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>'
    };

    const TAB_TO_HUB = {
      today: 'home', daily: 'home',
      sku_desk: 'sku_desk',
      ads: 'ads',
      pacing: 'supply', inventory: 'supply', fbm_anomaly: 'supply',
      anomaly: 'launch', listing: 'launch', profit: 'launch', forecast: 'launch', pricing: 'launch',
      goals: 'goals'
    };

    const NAV_BADGE_BG = {
      home: '#0F172A',
      sku_desk: '#2563EB',
      ads: '#EA580C',
      supply: '#059669',
      launch: '#7C3AED',
      goals: '#0F766E'
    };

    function renderSide(d, sig) {
      const pAn7 = sig.profAbn.d7.length;
      const fbmNeedCnt = getFbmNeedActionCount();
      const homeUrg = sig.paceUrg.length + pAn7 + sig.imgSprint.length + fbmNeedCnt;
      const supplyUrg = sig.paceUrg.length + fbmNeedCnt;
      const launchUrg = pAn7 + sig.imgSprint.length;
      const curHub = TAB_TO_HUB[S.tab] || 'home';
      const items = [
        { grp: '日常运营' },
        { hub: 'home', id: 'today', t: '工作台', c: homeUrg, u: homeUrg > 0 },
        { hub: 'sku_desk', id: 'sku_desk', t: '单品决策台', c: d.products.length, u: false },
        { hub: 'ads', id: 'ads', t: '广告中心', c: sig.abnAsins.length, u: sig.adBad.length > 0 },
        { grp: '链路与规划' },
        { hub: 'supply', id: 'pacing', t: '供应链与物流', c: supplyUrg, u: supplyUrg > 0 },
        { hub: 'launch', id: 'anomaly', t: '新品与备货', c: launchUrg, u: pAn7 > 0 },
        { hub: 'goals', id: 'goals', t: '年度目标', c: 0, u: false }
      ];
      document.getElementById('sideNav').innerHTML = items.map(function (it) {
        if (it.grp) return '<div class="nav-grp">' + it.grp + '</div>';
        const isOn = curHub === it.hub;
        const bg = NAV_BADGE_BG[it.hub] || '#475569';
        const badge = '<span class="nav-badge" style="background:' + bg + '">' + (NAV_SVGS[it.hub] || '') + '</span>';
        return '<button class="nav-i ' + (isOn ? 'on' : '') + '" onclick="goTab(\'' + it.id + '\')"><span class="nav-l">' + badge + '<span>' + it.t + '</span></span>' + (it.c > 0 ? '<span class="cnt tnum ' + (it.u ? 'urg' : '') + '">' + it.c + '</span>' : '') + '</button>';
      }).join('');
      const igCnt = d.products.filter(function (p) { return p.store === 'InGozen'; }).length;
      document.getElementById('snapMeta').textContent = d.shop.alias + ' · Giga ' + (d.products.length - igCnt) + ' · InGozen ' + igCnt;
    }

    function renderHubTabs(d, sig) {
      const hub = TAB_TO_HUB[S.tab] || 'home';
      const pAn7 = sig.profAbn.d7.length;
      const fbmNeedCnt = getFbmNeedActionCount();
      let tabs = null;
      if (hub === 'home') {
        tabs = [
          { id: 'today', t: '今日待办', c: sig.paceUrg.length + pAn7 + fbmNeedCnt, u: (sig.paceUrg.length + pAn7 + fbmNeedCnt) > 0 },
          { id: 'daily', t: '复盘记录', c: sig.openTasks.length, u: false }
        ];
      } else if (hub === 'supply') {
        const invCnt = ((DATA && DATA.inventoryLedger) || []).filter(function (x) {
          return ledMatchesShop(x) && (S.owner === 'all' || x.principal === S.owner);
        }).length;
        tabs = [
          { id: 'pacing', mode: 'matrix', t: '断货控速 (50天)', c: sig.paceUrg.length, u: sig.paceUrg.length > 0, active: S.tab === 'pacing' && S.pMode !== 'freight' },
          { id: 'inventory', t: '采购与全盘库存', c: invCnt, u: false, active: S.tab === 'inventory' },
          { id: 'pacing', mode: 'freight', t: '货代物流 (YT/NZ)', c: 0, u: false, active: S.tab === 'pacing' && S.pMode === 'freight' },
          { id: 'fbm_anomaly', t: 'FBM 尾程售后', c: fbmNeedCnt, u: fbmNeedCnt > 0, active: S.tab === 'fbm_anomaly' }
        ];
      } else if (hub === 'launch') {
        tabs = [
          { id: 'anomaly', t: '利润异常 & FBM', c: pAn7, u: pAn7 > 0 },
          { id: 'listing', t: '新品图片进度', c: sig.imgSprint.length, u: sig.imgSprint.length > 0 },
          { id: 'profit', t: '14天新品定级', c: sig.sGrade.length, u: false },
          { id: 'forecast', t: '备货推演', c: 0, u: false },
          { id: 'pricing', t: '新品定价测算', c: (DATA && DATA.pricingCatalog ? DATA.pricingCatalog.length : 0), u: false }
        ];
      }
      if (!tabs) return '';
      return '<div class="hub-tabs">' + tabs.map(function (tb) {
        const on = tb.active !== undefined ? tb.active : (S.tab === tb.id);
        const click = tb.mode
          ? ('S.pMode=\'' + tb.mode + '\';goTab(\'' + tb.id + '\')')
          : ('goTab(\'' + tb.id + '\')');
        return '<button class="hub-tab ' + (on ? 'on' : '') + '" onclick="' + click + '"><span>' + tb.t + '</span>'
          + (tb.c > 0 ? '<span class="hub-cnt tnum ' + (tb.u ? 'urg' : '') + '">' + tb.c + '</span>' : '') + '</button>';
      }).join('') + '</div>';
    }

    const PAGE_META = {
      today: ['工作台', '今日优先处理事项与待办'],
      daily: ['工作台 · 复盘记录', '多 SKU 操作基线追踪'],
      sku_desk: ['单品决策台', '一屏查销量、毛利、库存、广告与复盘'],
      ads: ['广告中心', '异常调优、否词拓词与活动结构'],
      pacing: ['供应链与物流', '50天控速矩阵与货代在途'],
      fbm_anomaly: ['供应链与物流 · FBM 售后', '尾程异常追踪与英文邮件模版'],
      inventory: ['供应链与物流 · 全盘库存', '采购、国内仓与 FBA 全链路'],
      anomaly: ['新品与备货 · 利润异常', '7/14/30天净利监控与 FBM 核算'],
      listing: ['新品与备货 · 新品图片', '双店无主图与首发货进度'],
      profit: ['新品与备货 · 14天定级', '100分评分卡与种子预警'],
      forecast: ['新品与备货 · 备货推演', '全季供需与新品反应补货'],
      pricing: ['新品与备货 · 定价测算', 'FBA / FBM 毛利反推'],
      goals: ['年度目标', '2026 / 2027 销售额与毛利进度']
    };

    window._ime = false;
    window._prcRaw = {};
    window._rendering = false;
    function onSearchInp(fn) {
      if (window._ime) return;
      fn();
      render();
    }
    function render() {
      if (window._rendering) return;
      window._rendering = true;
      try {
        const d = getData();
        if (!d) { document.getElementById('app').innerHTML = '<div class="card c-pad">数据未加载</div>'; return; }
        const root = document.getElementById('app');
        root.setAttribute('data-view', S.tab);
        root.classList.toggle('ops-view', S.tab !== 'today' && S.tab !== 'sku_desk');
        const viewKey = S.tab + '|' + (S.tab === 'pacing' ? (S.pMode + '|' + S.frFil) : (S.tab === 'ads' ? S.adView : (S.tab === 'forecast' ? S.fc.mode : (S.tab === 'goals' ? String(S.goals.year) : (S.tab === 'fbm_anomaly' ? S.fbm.scope : (S.tab === 'sku_desk' ? S.skuDesk.tab : ''))))));
        const sameView = window._lastRenderView === viewKey;
        const prevWinY = sameView ? (window.scrollY || document.documentElement.scrollTop || 0) : 0;
        const prevTwScrolls = [];
        if (sameView && root && root.querySelectorAll) {
          root.querySelectorAll('.tw').forEach(function (el) {
            prevTwScrolls.push({ top: el.scrollTop || 0, left: el.scrollLeft || 0 });
          });
        }
        const ae = document.activeElement;
        const fk = (ae && ae.getAttribute) ? ae.getAttribute('data-fk') : null;
        let ss = null, se = null;
        if (fk) { try { ss = ae.selectionStart; se = ae.selectionEnd; } catch (e) {} }
        const sig = computeSignals(d);
        renderSide(d, sig);
        document.querySelectorAll('#siteSw button').forEach(function (b) { b.classList.toggle('on', b.dataset.site === S.site); });
        document.querySelectorAll('#shopSw button').forEach(function (b) { b.classList.toggle('on', b.dataset.shop === S.shop); });
        document.querySelectorAll('#ownerSw button').forEach(function (b) { b.classList.toggle('on', b.dataset.owner === S.owner); });
        const pm = PAGE_META[S.tab] || PAGE_META.today;
        document.getElementById('pTitle').textContent = pm[0];
        document.getElementById('pSub').textContent = pm[1];
        const hubNav = renderHubTabs(d, sig);
        if (!workbenchPages.ready(S.tab, root, hubNav)) return;
        // Start reads only after the matching page is ready and still selected.
        if (S.tab === 'goals' && !S.goals.data && !S.goals.loading && !S.goals.error)
          loadGoalsSummary(S.goals.year);
        if (S.tab === 'fbm_anomaly' && !S.fbm.data && !S.fbm.loading && !S.fbm.error) {
          if (DATA.fbmAnomalies?.ok) S.fbm.data = DATA.fbmAnomalies;
          else loadFbmAnomalies(false);
        }
        let html = '';
        if (S.tab === 'today') html = rToday(d, sig);
        else if (S.tab === 'sku_desk') html = rSkuDesk(d, sig);
        else if (S.tab === 'goals') html = rGoals();
        else if (S.tab === 'daily') html = rDaily(d, sig);
        else if (S.tab === 'ads') html = rAds(d, sig);
        else if (S.tab === 'pacing') html = rPacing(d, sig);
        else if (S.tab === 'fbm_anomaly') html = rFbmAnomaly();
        else if (S.tab === 'inventory') html = rInventory(d, sig);
        else if (S.tab === 'listing') html = rListing(d, sig);
        else if (S.tab === 'anomaly') html = rAnomaly(d, sig);
        else if (S.tab === 'forecast') html = rForecast();
        else if (S.tab === 'pricing') html = rPricing(d, sig);
        else html = rProfit(d, sig);
        root.innerHTML = hubNav + html;
        window._lastRenderView = viewKey;
        if (sameView) {
          if (prevTwScrolls.length && root.querySelectorAll) {
            const nextTws = root.querySelectorAll('.tw');
            for (let i = 0; i < Math.min(prevTwScrolls.length, nextTws.length); i++) {
              nextTws[i].scrollTop = prevTwScrolls[i].top;
              nextTws[i].scrollLeft = prevTwScrolls[i].left;
            }
          }
          if (prevWinY > 0) window.scrollTo(0, prevWinY);
        }
        if (fk && root.querySelector) {
          const nxt = root.querySelector('[data-fk="' + fk + '"]');
          if (nxt) {
            nxt.focus();
            if (ss !== null && nxt.setSelectionRange) {
              try { nxt.setSelectionRange(ss, se); } catch (e) {}
            }
          }
        }
      } catch (e) {
        document.getElementById('app').innerHTML = '<div class="card c-pad td">渲染异常：' + esc(e && e.message ? e.message : e) + '</div>';
      } finally {
        window._rendering = false;
      }
    }

