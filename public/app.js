// GooseOps 2.0 Full CA + US Operations Workbench
// Modules:
// 1. 每日事项与 SKU 复盘 (Daily Tasks + Baseline vs Current SKU Review Timeline)
// 2. 货件库存预警 (50-Day Inventory Pacing with In-Transit FBA Shipments & Weighted Daily Velocity)
// 3. 新品图片 & Listing 进度面板 (Future 2-7m Seasonal Window + Shipped-No-Stock Tracker)
// 4. 广告优化中心 (7/14/30d Total Campaigns + By-SKU Ad Groups + One-Click Seasonal Root Negator + Head/Long-Tail Keyword Expansion)
// 5. 新品利润面板 (Future 2-7m Seasonal Window + 7/14/30d Order-Profit Trends & S/A/B/C Grading)

const FX_CAD_TO_USD = 0.73;

const LISTING_STAGES = [
  ['not_started', '未开始', 'badge-danger'],
  ['shooting', '拍摄/出图中', 'badge-warning'],
  ['images_done', '主图/附图OK', 'badge-info'],
  ['aplus_done', 'A+/视频OK', 'badge-info'],
  ['seo_done', '埋词/文案OK', 'badge-teal'],
  ['ready', '✅ 可开售', 'badge-success'],
];

const state = {
  us: null,
  ca: null,
  opsStore: { dailyTasks: [], listingProgress: {}, shipmentOverrides: {} },
  site: 'US',         // 'US' | 'CA' | 'ALL'
  owner: 'all',       // 'all' | '车翠婷' | '郭可盈'
  tab: 'ads',         // 'daily' | 'pacing' | 'listing' | 'ads' | 'profit'

  // Module 1: Daily Ops & SKU Review
  dailySub: 'tasks',  // 'tasks' | 'review'
  taskDateFilter: 'all', // 'today' | 'all'
  taskStatusFilter: 'all',
  reviewSkuKey: '',

  // Module 2: 50-Day Inventory Pacing
  pacingSub: 'sku',   // 'sku' | 'shipments'
  velMode: 'weighted', // 'weighted' | 'd7' | 'd14' | 'd30'
  pacingFilter: 'all', // 'all' | 'gap_pacing' | 'no_inbound_risk' | 'shipped_zero_stock' | 'stockout_now'
  pacingQuery: '',

  // Module 3: New-Product Image & Listing Progress
  listingScope: 'future_2_7m', // 'shipped_no_stock' | 'future_2_7m' | 'future_3_7m' | 'all'
  listingStageFilter: 'all',
  listingQuery: '',

  // Module 4: Ad Optimization Center
  adSubTab: 'campaigns', // 'campaigns' | 'by_asin' | 'root_negate' | 'expansion'
  campWindow: 'd30',     // 'd7' | 'd14' | 'd30'
  campFilter: 'all',     // 'all' | 'inefficient' | 'worsening' | 'budget_capped' | 'winner'
  campQuery: '',
  adAsinDays: 30,
  selectedAsinKey: '',
  adAsinSeason: 'all',
  adAsinStatus: 'all',
  adAsinQuery: '',
  adDetailTermTab: 'negate',
  selectedRootSeasonId: 'spring',
  expSubTab: 'head',     // 'head' | 'long_tail'
  expSeasonFilter: 'all',
  expOnlyNewExact: false,

  // Module 5: New-Product Profit & Grading
  profitScope: 'future_2_7m', // 'future_2_7m' | 'future_3_7m' | 'recent_90d' | 'all'
  profitWindow: 'd30',        // 'd7' | 'd14' | 'd30'
  profitGrade: 'all',         // 'all' | 'S' | 'A' | 'B' | 'C' | 'PREP'
  profitSeason: 'all',
  profitQuery: '',
  profitSort: 'profit',

  // Drawer
  drawerKey: null,
  simCost: 0, simSea: 0, simAir: 0, simProdDays: 12, simSeaDays: 28, simAirDays: 10,
};

// ==================== HELPERS ====================
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmtMoney(v, sym = '$') {
  const n = Number(v || 0);
  return `${n < 0 ? '-' : ''}${sym}${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function fmtInt(v) { return Math.round(Number(v || 0)).toLocaleString('en-US'); }
function fmtPct(v) { return (v == null || Number(v) >= 999) ? '无单' : `${Number(v).toFixed(1)}%`; }
function imgUrl(u) { return u ? u.replace('_SL75_', '_SL200_') : ''; }
function imgTag(u, alt, sz = 44) {
  const src = imgUrl(u);
  if (src) return `<img src="${esc(src)}" alt="${esc(alt)}" class="thumb" style="width:${sz}px;height:${sz}px" loading="lazy" />`;
  return `<div class="thumb-ph" style="width:${sz}px;height:${sz}px">无图</div>`;
}
function siteBadge(site) {
  return site === 'CA'
    ? '<span class="badge badge-danger" style="padding:1px 6px;font-size:11px">CA</span>'
    : '<span class="badge badge-info" style="padding:1px 6px;font-size:11px">US</span>';
}
function ownerBadge(name) {
  if (name === '车翠婷') return '<span class="badge badge-owner-cct">车翠婷·CCT</span>';
  if (name === '郭可盈') return '<span class="badge badge-owner-gky">郭可盈·GKY</span>';
  return `<span class="badge badge-neutral">${esc(name || '未分配')}</span>`;
}
function toneBadge(t) {
  return t === 'danger' ? 'badge-danger' : t === 'warning' ? 'badge-warning' : t === 'success' ? 'badge-success' : t === 'info' ? 'badge-info' : t === 'teal' ? 'badge-teal' : 'badge-neutral';
}
function miniStat(lbl, val, cls = '') {
  return `<div class="mini-stat"><div class="lbl">${lbl}</div><div class="val tnum ${cls}">${val}</div></div>`;
}
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.classList.add('show');
  clearTimeout(window._tt); window._tt = setTimeout(() => el.classList.remove('show'), 2500);
}
function copyText(txt, label) {
  if (!txt) return showToast('当前列表为空');
  navigator.clipboard?.writeText(txt).then(() => showToast(`已复制：${label}`)).catch(() => showToast('复制失败，请手动复制'));
}
function downloadCsv(filename, headers, rows) {
  const ec = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const content = '\uFEFF' + [headers.map(ec).join(','), ...rows.map((r) => r.map(ec).join(','))].join('\r\n');
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const u = URL.createObjectURL(blob); const a = document.createElement('a');
  a.href = u; a.download = filename; document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(u);
  showToast(`已导出 ${filename}（${rows.length} 条）`);
}
function openLightbox(url, cap) {
  if (!url) return;
  document.getElementById('lightboxImg').src = imgUrl(url);
  document.getElementById('lightboxCap').textContent = cap || '';
  document.getElementById('imgLightbox').classList.add('open');
}
function todayStr() { return new Date().toISOString().slice(0, 10); }

// ==================== DATA FETCHING (SEQUENTIAL TO PREVENT MCP THROTTLING) ====================
async function loadDualSite(forceRefresh = false, adDays = state.adAsinDays) {
  const root = document.getElementById('appRoot');
  const btn = document.getElementById('refreshBtn');
  btn.disabled = true; btn.textContent = '⏳ 同步中...';
  if (!state.us) {
    root.innerHTML = '<div class="card loading-box"><div class="spinner"></div><div>正在依次安全同步 🇺🇸 美国站 (5845) 与 🇨🇦 加拿大站 (5846) 7/14/30天订单利润、广告活动、搜索词与在途货件...</div></div>';
  }
  try {
    const q = `days=${adDays}${forceRefresh ? '&refresh=1' : ''}`;
    const usRes = await fetch(`/api/workbench?sid=5845&${q}`).then((r) => r.json());
    if (usRes.error) throw new Error(`US站加载失败: ${usRes.error}`);
    const caRes = await fetch(`/api/workbench?sid=5846&${q}`).then((r) => r.json());
    if (caRes.error) throw new Error(`CA站加载失败: ${caRes.error}`);

    state.us = { ...usRes, sym: '$' };
    state.ca = { ...caRes, sym: 'CA$' };
    state.opsStore = usRes.opsStore || caRes.opsStore || state.opsStore;
    render();
    showToast(forceRefresh ? '已完成美加双站实时同步！' : '已加载美加双站工作台数据');
  } catch (err) {
    root.innerHTML = `<div class="card card-pad"><h3 class="text-danger">加载领星数据失败</h3><p>${esc(err.message)}</p><button class="btn btn-primary" onclick="loadDualSite(true)">重试同步</button></div>`;
  } finally {
    btn.disabled = false; btn.textContent = '🔄 同步领星';
  }
}

// Recompute 50-day pacing dynamically in browser if user changes velocity basis (weighted / 7d / 14d / 30d)
function computeDynamicPacing(p) {
  const vel = state.velMode === 'd7' ? p.windows.d7.dailyVel
    : state.velMode === 'd14' ? p.windows.d14.dailyVel
    : state.velMode === 'd30' ? p.windows.d30.dailyVel
    : p.weightedVel;

  if (state.velMode === 'weighted') return p.pacing;

  const ships = p.pacing.shipments || [];
  const inByDay = {};
  let totalIn = 0;
  ships.forEach((sh) => {
    totalIn += sh.qtyInTransit;
    const d = Math.max(1, Math.min(50, sh.daysUntilEta));
    inByDay[d] = (inByDay[d] || 0) + sh.qtyInTransit;
  });
  const tl = [];
  let stock = p.inventory.available;
  let firstOut = null, outCnt = 0;
  for (let day = 1; day <= 50; day++) {
    const inc = inByDay[day] || 0;
    stock = stock + inc - vel;
    if (stock <= 0) { if (firstOut === null) firstOut = day; outCnt++; }
    tl.push({ day, stock: Math.max(0, Math.round(stock * 10) / 10), incoming: inc });
  }
  const nextSh = ships[0] || null;
  const nextDay = nextSh ? nextSh.daysUntilEta : null;
  const hasGap = Boolean(vel > 0 && firstOut !== null && nextDay !== null && firstOut < nextDay);
  const safeTargetVel = hasGap && nextDay > 0 ? Math.round((p.inventory.available / nextDay) * 100) / 100 : null;
  const slowdownPct = hasGap && vel > 0 ? Math.max(0, Math.min(95, Math.round((1 - safeTargetVel / vel) * 100))) : 0;

  let pacingStatus = 'healthy', pacingLabel = '50天安全';
  if (p.inventory.available <= 0 && totalIn > 0) { pacingStatus = 'shipped_zero_stock'; pacingLabel = '在途未入仓'; }
  else if (p.inventory.available <= 0 && vel > 0) { pacingStatus = 'stockout_now'; pacingLabel = '已断货'; }
  else if (hasGap) { pacingStatus = 'gap_pacing'; pacingLabel = `第${firstOut}天断档·需控速`; }
  else if (firstOut !== null) { pacingStatus = 'no_inbound_risk'; pacingLabel = `第${firstOut}天售罄`; }

  return {
    ...p.pacing,
    weightedVel: vel,
    firstStockoutDay: firstOut,
    stockoutDaysCount: outCnt,
    hasGapBeforeArrival: hasGap,
    safeTargetVel,
    slowdownPct,
    pacingStatus,
    pacingLabel,
    timeline50d: tl,
  };
}

// ==================== ACTIVE SITE + GLOBAL OWNER VIEW ====================
function getActiveData() {
  if (!state.us || !state.ca) return null;
  const ownerOk = (owner) => state.owner === 'all' || owner === state.owner;

  const base = state.site === 'US' ? state.us
    : state.site === 'CA' ? state.ca
    : mergeSites(state.us, state.ca);

  const products = base.products.filter((p) => ownerOk(p.principal));
  const allowedAsins = new Set(products.map((p) => `${p.site}:${p.asin}`));
  const campaigns = base.ads.campaigns.filter((c) => ownerOk(c.principal));
  const byAsin = base.ads.byAsin.filter((a) => ownerOk(a.principal));
  const shipments = base.shipments.filter((sh) => {
    const prod = base.products.find((p) => p.asin === sh.asin && p.site === (sh.site || base.shop.country));
    return !prod || ownerOk(prod.principal);
  });

  return {
    ...base,
    products,
    shipments,
    ads: {
      ...base.ads,
      campaigns,
      byAsin,
      expansionPool: {
        headTerms: base.ads.expansionPool.headTerms.filter((t) => state.owner === 'all' || t.principal === state.owner),
        longTailTerms: base.ads.expansionPool.longTailTerms.filter((t) => state.owner === 'all' || t.principal === state.owner),
      },
    },
    allowedAsins,
  };
}

function mergeSites(us, ca) {
  const fx = FX_CAD_TO_USD;
  const products = [...us.products, ...ca.products];
  const shipments = [
    ...us.shipments.map((s) => ({ ...s, site: 'US' })),
    ...ca.shipments.map((s) => ({ ...s, site: 'CA' })),
  ].sort((a, b) => a.daysUntilEta - b.daysUntilEta);
  const campaigns = [...us.ads.campaigns, ...ca.ads.campaigns].sort((a, b) => b.w.d30.spends - a.w.d30.spends);
  const byAsin = [...us.ads.byAsin, ...ca.ads.byAsin].sort((a, b) => (b.totalSpend * (b.site === 'CA' ? fx : 1)) - (a.totalSpend * (a.site === 'CA' ? fx : 1)));

  // Merge rootNegateByType across US & CA
  const rnMap = new Map();
  for (const src of [us.ads.rootNegateByType, ca.ads.rootNegateByType]) {
    const mul = src === ca.ads.rootNegateByType ? fx : 1;
    for (const rt of src) {
      if (!rnMap.has(rt.seasonId)) {
        rnMap.set(rt.seasonId, { ...rt, termCount: 0, totalRootWaste: 0, rMap: new Map(), pMap: new Map() });
      }
      const m = rnMap.get(rt.seasonId);
      m.termCount += rt.termCount;
      m.totalRootWaste += rt.totalRootWaste * mul;
      rt.irrelevantRoots.forEach((r) => {
        if (!m.rMap.has(r.root)) m.rMap.set(r.root, { ...r, spends: 0, clicks: 0, orders: 0, termCount: 0, sampleQueries: [] });
        const e = m.rMap.get(r.root);
        e.spends += r.spends * mul; e.clicks += r.clicks; e.orders += r.orders; e.termCount += r.termCount;
        r.sampleQueries.forEach((q) => { if (e.sampleQueries.length < 3 && !e.sampleQueries.includes(q)) e.sampleQueries.push(q); });
      });
      rt.presetConflictRoots.forEach((p) => {
        if (!m.pMap.has(p.root)) m.pMap.set(p.root, { ...p, burnedSpend: 0 });
        m.pMap.get(p.root).burnedSpend += p.burnedSpend * mul;
      });
    }
  }
  const rootNegateByType = [...rnMap.values()].map((m) => ({
    seasonId: m.seasonId, seasonName: m.seasonName, seasonColor: m.seasonColor, isEvergreen: m.isEvergreen,
    termCount: m.termCount, totalRootWaste: Math.round(m.totalRootWaste * 100) / 100,
    irrelevantRoots: [...m.rMap.values()].map((x) => ({ ...x, spends: Math.round(x.spends * 100) / 100 })).sort((a, b) => b.priority - a.priority || b.spends - a.spends),
    presetConflictRoots: [...m.pMap.values()].map((x) => ({ ...x, burnedSpend: Math.round(x.burnedSpend * 100) / 100 })).sort((a, b) => b.burnedSpend - a.burnedSpend),
  })).sort((a, b) => b.totalRootWaste - a.totalRootWaste);

  return {
    shop: { alias: 'Giga-US + Giga-CA (美加合并折算USD)', country: 'ALL', currency: 'USD' },
    sym: '$',
    dateRange: us.dateRange,
    seasonOverview: us.seasonOverview,
    products,
    shipments,
    ads: {
      summary: {
        totalTerms: us.ads.summary.totalTerms + ca.ads.summary.totalTerms,
        asinCount: byAsin.length,
        adGroupCount: us.ads.summary.adGroupCount + ca.ads.summary.adGroupCount,
      },
      campaigns,
      byAsin,
      rootNegateByType,
      expansionPool: {
        headTerms: [...us.ads.expansionPool.headTerms, ...ca.ads.expansionPool.headTerms].sort((a, b) => b.orders - a.orders),
        longTailTerms: [...us.ads.expansionPool.longTailTerms, ...ca.ads.expansionPool.longTailTerms].sort((a, b) => b.cvr - a.cvr),
      },
      terms: [...us.ads.terms, ...ca.ads.terms],
    },
  };
}

// ==================== MAIN RENDER ====================
function render() {
  const d = getActiveData();
  if (!d) return;

  document.getElementById('headerSub').textContent =
    `${d.shop.alias} · 共 ${d.products.length} 款 (MSKU: CCT/GKY) · 负责人: ${state.owner === 'all' ? '车翠婷 + 郭可盈' : state.owner} · 订单利润口径`;

  document.querySelectorAll('#siteSwitcher button').forEach((b) => b.classList.toggle('active', b.dataset.site === state.site));
  document.querySelectorAll('#mainTabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.tab));

  const root = document.getElementById('appRoot');
  if (state.tab === 'daily') root.innerHTML = renderDailyTab(d);
  else if (state.tab === 'pacing') root.innerHTML = renderPacingTab(d);
  else if (state.tab === 'listing') root.innerHTML = renderListingTab(d);
  else if (state.tab === 'ads') root.innerHTML = renderAdsTab(d);
  else root.innerHTML = renderProfitTab(d);
}

// ============================================================================
// MODULE 1: 每日事项与 SKU 复盘
// ============================================================================
function renderDailyTab(d) {
  const tasks = (state.opsStore.dailyTasks || []).filter((t) => {
    if (state.site !== 'ALL' && t.site !== state.site) return false;
    if (state.owner !== 'all' && t.principal && t.principal !== state.owner) return false;
    if (state.taskDateFilter === 'today' && t.date !== todayStr()) return false;
    if (state.taskStatusFilter !== 'all' && t.status !== state.taskStatusFilter) return false;
    return true;
  });

  // Auto-generated operational alerts (one-click add to today's tasks!)
  const sysAlerts = [];
  d.products.filter((p) => p.pacing.hasGapBeforeArrival).slice(0, 3).forEach((p) => {
    sysAlerts.push({
      site: p.site, asin: p.asin, msku: p.msku, model: p.model, principal: p.principal,
      category: '提价控速',
      title: `${p.msku} 预计第${p.pacing.firstStockoutDay}天断档，控速至 ${p.pacing.safeTargetVel}件/天`,
      note: p.pacing.pacingAdvice,
      tone: 'danger',
    });
  });
  d.products.filter((p) => p.urgentImageAlert).slice(0, 3).forEach((p) => {
    sysAlerts.push({
      site: p.site, asin: p.asin, msku: p.msku, model: p.model, principal: p.principal,
      category: '主图Listing',
      title: `${p.msku} 在途货件 ${p.pacing.nextArrivalDay}天后到仓，抓紧完成图片/Listing`,
      note: `当前进度：${p.listingStatus.stage}`,
      tone: 'warning',
    });
  });
  d.ads.campaigns.filter((c) => c.diag.d7.status === 'inefficient').slice(0, 3).forEach((c) => {
    const firstAsin = c.linkedAsins[0] || {};
    sysAlerts.push({
      site: c.site, asin: firstAsin.asin || '', msku: firstAsin.msku || '', model: firstAsin.model || '', principal: c.principal,
      category: '广告调优',
      title: `排查低效活动「${c.name.slice(0, 32)}」(近7天 ${fmtMoney(c.w.d7.spends, c.sym)} / ACoS ${fmtPct(c.w.d7.acos)})`,
      note: c.diag.d7.advice,
      tone: 'danger',
    });
  });

  const skuOptions = d.products.map((p) =>
    `<option value="${p.site}:${p.asin}">${p.site} · ${esc(p.msku)} (${esc(p.principal)} · ${esc(p.seasonName)})</option>`
  ).join('');

  const topSub = `
    <div class="flex-between mb-4">
      <div class="seg-group" style="background:#fff">
        <button class="seg-btn ${state.dailySub === 'tasks' ? 'active' : ''}" onclick="state.dailySub='tasks';render()">📝 每日事项记录 (${tasks.length})</button>
        <button class="seg-btn ${state.dailySub === 'review' ? 'active' : ''}" onclick="state.dailySub='review';render()">📊 按 SKU 复盘时间轴（动作前后数据对照）</button>
      </div>
      <div class="subtext">记录永久保存在本机 <code>data/ops-store.json</code>，每次记事项自动拍下该 SKU 当时基线数据</div>
    </div>`;

  if (state.dailySub === 'review') {
    const skusWithTasks = d.products.map((p) => {
      const logs = (state.opsStore.dailyTasks || []).filter((t) => t.asin === p.asin && t.site === p.site);
      return { p, logs };
    }).sort((a, b) => b.logs.length - a.logs.length || b.p.metrics.volume - a.p.metrics.volume);

    const sel = skusWithTasks.find((x) => `${x.p.site}:${x.p.asin}` === state.reviewSkuKey) || skusWithTasks[0];
    if (sel) state.reviewSkuKey = `${sel.p.site}:${sel.p.asin}`;

    const leftList = skusWithTasks.slice(0, 80).map(({ p, logs }) => {
      const k = `${p.site}:${p.asin}`;
      return `<div class="asin-item ${sel && k === state.reviewSkuKey ? 'active' : ''}" onclick="state.reviewSkuKey='${k}';render()">
        ${imgTag(p.image, p.asin, 40)}
        <div style="flex:1;min-width:0">
          <div class="flex-between"><b>${esc(p.msku || p.model)}</b><span class="badge ${logs.length ? 'badge-teal' : 'badge-neutral'}">${logs.length} 条记录</span></div>
          <div class="flex-wrap mt-1">${siteBadge(p.site)}${ownerBadge(p.principal)}<span class="subtext">${esc(p.seasonName)}</span></div>
        </div>
      </div>`;
    }).join('');

    let rightPane = '<div class="card card-pad subtext">请选择左侧 SKU</div>';
    if (sel) {
      const p = sel.p, sym = p.currency === 'CAD' ? 'CA$' : '$';
      const timeline = sel.logs.length === 0
        ? '<div class="card-pad subtext" style="text-align:center;padding:36px">该 SKU 暂无操作复盘记录，可在上方「每日事项记录」中为其新增操作日志。</div>'
        : sel.logs.map((t) => {
            const b = t.baseline;
            const deltaVel = b ? Math.round((p.weightedVel - b.dailyVel) * 100) / 100 : null;
            const deltaGm = b ? Math.round((p.windows.d7.orderMargin - b.orderMargin) * 10) / 10 : null;
            const deltaCvr = b ? Math.round((p.windows.d7.cvr - b.cvr) * 10) / 10 : null;
            return `<div class="task-card">
              <div style="flex:1">
                <div class="flex-wrap">
                  <span class="badge badge-neutral">${esc(t.date)}</span>
                  <span class="badge badge-teal">${esc(t.category)}</span>
                  <span class="badge ${t.status === 'done' ? 'badge-success' : 'badge-warning'}">${t.status === 'done' ? '已完成' : '待跟进'}</span>
                  <b>${esc(t.title)}</b>
                </div>
                ${t.note ? `<div class="subtext mt-1">备注：${esc(t.note)}</div>` : ''}
                ${b ? `<div class="grid grid-4 mt-2">
                  ${miniStat('日销对比(基线→今)', `${b.dailyVel} → ${p.weightedVel}`, deltaVel >= 0 ? 'text-success' : 'text-danger')}
                  ${miniStat('CVR对比(基线→近7d)', `${b.cvr}% → ${p.windows.d7.cvr}%`, deltaCvr >= 0 ? 'text-success' : 'text-danger')}
                  ${miniStat('订单毛利(基线→近7d)', `${b.orderMargin}% → ${p.windows.d7.orderMargin}%`, deltaGm >= 0 ? 'text-success' : 'text-danger')}
                  ${miniStat('可售库存(基线→今)', `${b.availStock} → ${p.inventory.available}`)}
                </div>` : ''}
                <div class="mt-2 flex-wrap">
                  <input class="input-ctl" style="flex:1;min-width:220px" value="${esc(t.reviewResult || '')}" placeholder="写下复盘结论（回车保存）..." onchange="saveTaskReview('${t.id}', this.value)" />
                </div>
              </div>
            </div>`;
          }).join('');

      rightPane = `<div class="space-y">
        <div class="card card-pad">
          <div class="flex-between">
            <div style="display:flex;gap:12px;align-items:center">
              ${imgTag(p.image, p.asin, 64)}
              <div>
                <div class="flex-wrap">${siteBadge(p.site)}${ownerBadge(p.principal)}<b style="font-size:15px">${esc(p.msku)}</b><span class="badge badge-neutral">${esc(p.asin)}</span></div>
                <div class="subtext mt-1">${esc(p.title)}</div>
                <div class="subtext mt-1 tnum">当前：加权日销 <b>${p.weightedVel}</b> · 近7d订单毛利 <b>${p.windows.d7.orderMargin}%</b> · 30d订单毛利 <b>${p.windows.d30.orderMargin}%</b> · 可售 <b>${p.inventory.available}</b> / 在途 <b>${p.inventory.inbound}</b></div>
              </div>
            </div>
            <button class="btn btn-teal" onclick="openDrawer('${p.site}:${p.asin}')">打开 360° 详情</button>
          </div>
        </div>
        <div class="card"><div class="card-head"><h3>📌 ${esc(p.msku)} 历史操作与前后数据复盘（${sel.logs.length} 条）</h3></div>${timeline}</div>
      </div>`;
    }
    return topSub + `<div class="master-detail"><div class="card asin-list-wrap"><div class="card-head"><h3>选择 SKU 复盘</h3></div><div class="asin-list-scroll">${leftList}</div></div><div>${rightPane}</div></div>`;
  }

  return topSub + `
    <div class="grid grid-3 mb-4" style="grid-template-columns: 1.25fr 1fr 1fr">
      <!-- Quick Add Form -->
      <div class="card card-pad" style="grid-column: span 2">
        <h3 style="margin:0 0 10px;font-size:14px">➕ 快速记录今日运营事项（自动绑定 SKU 基线供日后复盘）</h3>
        <div class="grid grid-3">
          <label class="subtext">日期<input id="newTaskDate" type="date" class="input-ctl" style="width:100%;margin-top:3px" value="${todayStr()}" /></label>
          <label class="subtext">动作分类<select id="newTaskCat" class="input-ctl" style="width:100%;margin-top:3px"><option>广告调优</option><option>提价控速</option><option>主图Listing</option><option>货件跟进</option><option>新品上架</option><option>常规复盘</option></select></label>
          <label class="subtext">关联 SKU (MSKU)<select id="newTaskSku" class="input-ctl" style="width:100%;margin-top:3px"><option value="">-- 不绑定具体 SKU --</option>${skuOptions}</select></label>
        </div>
        <div class="grid grid-2 mt-2">
          <input id="newTaskTitle" class="input-ctl" placeholder="事项内容，如：春季款否掉 winter 词根 / 提价 $2 控速防断货..." />
          <div style="display:flex;gap:8px">
            <input id="newTaskNote" class="input-ctl" style="flex:1" placeholder="执行细节 / 预期目标（选填）..." />
            <button class="btn btn-primary" onclick="submitNewTask()">保存事项</button>
          </div>
        </div>
      </div>

      <!-- System Suggested Alerts -->
      <div class="card" style="overflow:hidden">
        <div class="card-head"><h3>⚡ 系统预警 · 一键转待办 (${sysAlerts.length})</h3></div>
        <div style="max-height:190px;overflow-y:auto">
          ${sysAlerts.length === 0 ? '<div class="card-pad subtext">暂无紧急系统预警</div>' : sysAlerts.map((a, idx) => `
            <div style="padding:8px 12px;border-bottom:1px solid #F1F0EA" class="flex-between">
              <div style="min-width:0;flex:1">
                <div class="flex-wrap">${siteBadge(a.site)}<span class="badge ${toneBadge(a.tone)}">${esc(a.category)}</span><span style="font-size:12px;font-weight:600">${esc(a.title)}</span></div>
              </div>
              <button class="btn btn-sm btn-teal" onclick="quickAddAlertTask(${idx})">➕ 转待办</button>
            </div>`).join('')}
        </div>
      </div>
    </div>

    <div class="card" style="overflow:hidden">
      <div class="card-head">
        <div class="flex-wrap">
          <h3>📋 运营事项清单 (${tasks.length})</h3>
          <button class="btn btn-sm ${state.taskDateFilter === 'today' ? 'btn-primary' : 'btn-outline'}" onclick="state.taskDateFilter='today';render()">仅看今日</button>
          <button class="btn btn-sm ${state.taskDateFilter === 'all' ? 'btn-primary' : 'btn-outline'}" onclick="state.taskDateFilter='all';render()">全部日期</button>
          <button class="btn btn-sm ${state.taskStatusFilter === 'todo' ? 'btn-danger' : 'btn-outline'}" onclick="state.taskStatusFilter=(state.taskStatusFilter==='todo'?'all':'todo');render()">仅看未完成</button>
        </div>
      </div>
      <div>
        ${tasks.length === 0
          ? '<div class="card-pad subtext" style="text-align:center;padding:36px">暂无事项记录，请在上方添加或从右侧系统预警一键转入。</div>'
          : tasks.map((t) => `<div class="task-card ${t.status === 'done' ? 'done' : ''}">
              <div style="display:flex;gap:10px;align-items:flex-start;flex:1">
                <input type="checkbox" ${t.status === 'done' ? 'checked' : ''} onchange="toggleTaskDone('${t.id}', this.checked)" style="margin-top:3px;width:16px;height:16px;cursor:pointer" />
                <div style="flex:1">
                  <div class="flex-wrap">
                    <span class="badge badge-neutral">${esc(t.date)}</span>
                    ${siteBadge(t.site)}
                    ${t.principal ? ownerBadge(t.principal) : ''}
                    <span class="badge badge-teal">${esc(t.category)}</span>
                    ${t.msku ? `<button class="btn btn-sm btn-soft" onclick="jumpToSkuReview('${t.site}:${t.asin}')">${esc(t.msku)} 复盘→</button>` : ''}
                    <b>${esc(t.title)}</b>
                  </div>
                  ${t.note ? `<div class="subtext mt-1">${esc(t.note)}</div>` : ''}
                  ${t.reviewResult ? `<div class="subtext mt-1 text-teal fw-bold">复盘结论：${esc(t.reviewResult)}</div>` : ''}
                </div>
              </div>
              <button class="btn btn-sm btn-soft" onclick="deleteTask('${t.id}')">删除</button>
            </div>`).join('')}
      </div>
    </div>`;
}
// Keep current sysAlerts accessible for quickAddAlertTask
window._lastSysAlerts = [];

// ============================================================================
// MODULE 2: 货件库存预警 (未来 50 天递减预测 & 在途货件控速)
// ============================================================================
function renderPacingTab(d) {
  const rows = d.products.map((p) => ({ p, pc: computeDynamicPacing(p) }));
  const gapCnt = rows.filter((x) => x.pc.hasGapBeforeArrival).length;
  const riskCnt = rows.filter((x) => x.pc.pacingStatus === 'no_inbound_risk').length;
  const zeroInbCnt = rows.filter((x) => x.pc.pacingStatus === 'shipped_zero_stock').length;
  const totalInTransit = rows.reduce((s, x) => s + x.p.inventory.inbound, 0);

  const q = state.pacingQuery.trim().toLowerCase();
  const filtered = rows.filter(({ p, pc }) => {
    if (state.pacingFilter !== 'all' && pc.pacingStatus !== state.pacingFilter) return false;
    if (q && !`${p.msku} ${p.asin} ${p.model} ${p.title} ${p.seasonName}`.toLowerCase().includes(q)) return false;
    return true;
  }).sort((a, b) => {
    const pri = (st) => st === 'gap_pacing' ? 5 : st === 'stockout_now' ? 4 : st === 'no_inbound_risk' ? 3 : st === 'shipped_zero_stock' ? 2 : 1;
    return pri(b.pc.pacingStatus) - pri(a.pc.pacingStatus) || b.pc.weightedVel - a.pc.weightedVel;
  });

  const kpis = `
    <div class="grid grid-4 mb-4">
      <div class="card card-pad" style="border-left:4px solid var(--danger);cursor:pointer" onclick="state.pacingFilter='gap_pacing';render()"><div class="fw-bold text-danger">🚨 断档需控速 SKU</div><div class="kpi-val tnum text-danger">${gapCnt}</div><div class="subtext">在途到达前将断货，需降速控销</div></div>
      <div class="card card-pad" style="border-left:4px solid var(--warning);cursor:pointer" onclick="state.pacingFilter='no_inbound_risk';render()"><div class="fw-bold text-warning">⚠️ 50天内售罄（缺补货）</div><div class="kpi-val tnum text-warning">${riskCnt}</div><div class="subtext">未来50天内库存将归零</div></div>
      <div class="card card-pad" style="border-left:4px solid var(--accent);cursor:pointer" onclick="state.pacingFilter='shipped_zero_stock';render()"><div class="fw-bold text-teal">📦 已发货无库存（在途新品）</div><div class="kpi-val tnum text-teal">${zeroInbCnt}</div><div class="subtext">货件在途待入仓，联动图片进度</div></div>
      <div class="card card-pad" style="cursor:pointer" onclick="state.pacingSub='shipments';render()"><div class="subtext">在途总件数 / 活跃货件明细</div><div class="kpi-val tnum">${fmtInt(totalInTransit)} <span class="subtext">件 · ${d.shipments.length} 条明细</span></div><div class="subtext">默认 30天到仓（可单票改天数）</div></div>
    </div>`;

  const ctrl = `
    <div class="card card-pad mb-4 flex-between">
      <div class="flex-wrap">
        <div class="seg-group">
          <button class="seg-btn ${state.pacingSub === 'sku' ? 'active' : ''}" onclick="state.pacingSub='sku';render()">📊 SKU 50天库存预测与控速</button>
          <button class="seg-btn ${state.pacingSub === 'shipments' ? 'active' : ''}" onclick="state.pacingSub='shipments';render()">🚢 在途货件明细 & 到仓天数微调 (${d.shipments.length})</button>
        </div>
        <div class="seg-group" title="切换递减预测的平均日销口径">
          <button class="seg-btn ${state.velMode === 'weighted' ? 'active' : ''}" onclick="state.velMode='weighted';render()">加权日销 (50%×7d+30%×14d+20%×30d)</button>
          <button class="seg-btn ${state.velMode === 'd7' ? 'active' : ''}" onclick="state.velMode='d7';render()">7日均</button>
          <button class="seg-btn ${state.velMode === 'd14' ? 'active' : ''}" onclick="state.velMode='d14';render()">14日均</button>
          <button class="seg-btn ${state.velMode === 'd30' ? 'active' : ''}" onclick="state.velMode='d30';render()">30日均</button>
        </div>
      </div>
      <div class="flex-wrap">
        <select class="input-ctl" onchange="state.pacingFilter=this.value;render()">
          <option value="all" ${state.pacingFilter==='all'?'selected':''}>全部状态 (${rows.length})</option>
          <option value="gap_pacing" ${state.pacingFilter==='gap_pacing'?'selected':''}>🚨 断档需控速 (${gapCnt})</option>
          <option value="no_inbound_risk" ${state.pacingFilter==='no_inbound_risk'?'selected':''}>⚠️ 50天内售罄 (${riskCnt})</option>
          <option value="shipped_zero_stock" ${state.pacingFilter==='shipped_zero_stock'?'selected':''}>📦 在途未入仓 (${zeroInbCnt})</option>
        </select>
        <input class="input-ctl" value="${esc(state.pacingQuery)}" oninput="state.pacingQuery=this.value;render()" placeholder="搜 MSKU / ASIN / 季节..." />
      </div>
    </div>`;

  if (state.pacingSub === 'shipments') {
    return kpis + ctrl + `<div class="card" style="overflow:hidden">
      <div class="card-head"><h3>🚢 在途 FBA 货件列表（默认按发货日 + 30天到达，修改天数即实时重算 50天库存曲线）</h3></div>
      <div class="table-wrap"><table class="clean-table">
        <thead><tr><th>货件号 / 计划名</th><th>站点 / MSKU</th><th>状态 / 运输方式</th><th>创建日期</th><th>发出 / 已收 / 在途</th><th>预计在途天数（可改）</th><th>预计到仓日 / 倒计时</th></tr></thead>
        <tbody>${d.shipments.map((sh) => `<tr>
          <td><b>${esc(sh.shipmentId)}</b><div class="subtext">${esc(sh.localStaName)}</div></td>
          <td>${siteBadge(sh.site || d.shop.country)} <b>${esc(sh.msku)}</b><div class="subtext">${esc(sh.asin)}</div></td>
          <td><span class="badge badge-info">${esc(sh.status)}</span> <span class="subtext">${esc(sh.mode)}</span></td>
          <td class="tnum">${esc(sh.createDate)}</td>
          <td class="tnum">${sh.qtyShipped} / ${sh.qtyReceived} / <b class="text-teal">${sh.qtyInTransit}件</b></td>
          <td><input type="number" min="5" max="90" class="input-ctl tnum" style="width:74px" value="${sh.transitDays}" onchange="saveShipmentTransit('${esc(sh.shipmentId)}', this.value)" /> 天 ${sh.customTransit ? '<span class="badge badge-teal">已改</span>' : ''}</td>
          <td class="tnum"><b>${esc(sh.etaDate)}</b><div class="subtext ${sh.isOverdue ? 'text-danger fw-bold' : ''}">${sh.isOverdue ? '已超预计日(核查入仓)' : `还剩 ${sh.daysUntilEta} 天`}</div></td>
        </tr>`).join('') || '<tr><td colspan="7" class="subtext" style="text-align:center;padding:30px">暂无进行中在途货件</td></tr>'}</tbody>
      </table></div>
    </div>`;
  }

  return kpis + ctrl + `<div class="card" style="overflow:hidden">
    <div class="card-head">
      <span class="subtext">未来 50 天库存色带图例：<b class="text-success">■ 绿色充足</b> · <b class="text-warning">■ 黄色≤10天</b> · <b class="text-danger">■ 红色断货</b> · <b style="color:#1D4ED8">□ 蓝框=在途到仓日</b></span>
      <span class="subtext">共 ${filtered.length} 个 SKU</span>
    </div>
    <div class="table-wrap"><table class="clean-table">
      <thead><tr><th>产品 / MSKU / 负责人</th><th>可售 / 在途 / 最近到仓</th><th>预测日销 (7/14/30d)</th><th>未来 50 天库存递减色带 (D+1 ~ D+50)</th><th>状态 & 控速建议</th><th>操作</th></tr></thead>
      <tbody>${filtered.map(({ p, pc }) => {
        const maxS = Math.max(10, p.inventory.available, ...pc.timeline50d.map((x) => x.stock));
        const strip = pc.timeline50d.map((pt) => {
          const h = Math.max(12, Math.min(100, Math.round((pt.stock / maxS) * 100)));
          const cls = pt.stock <= 0 ? 'strip-out' : (pc.weightedVel > 0 && pt.stock / pc.weightedVel <= 10) ? 'strip-warn' : 'strip-ok';
          return `<div class="strip-cell ${cls} ${pt.incoming > 0 ? 'strip-in' : ''}" style="height:${h}%" title="第${pt.day}天: 结余${pt.stock}件${pt.incoming > 0 ? ` (+在途入仓${pt.incoming}件)` : ''}"></div>`;
        }).join('');
        const stTone = pc.pacingStatus === 'gap_pacing' || pc.pacingStatus === 'stockout_now' ? 'danger'
          : pc.pacingStatus === 'no_inbound_risk' ? 'warning' : pc.pacingStatus === 'shipped_zero_stock' ? 'teal' : 'success';
        return `<tr>
          <td><div style="display:flex;gap:8px;align-items:center">${imgTag(p.image, p.asin, 42)}<div><div class="flex-wrap">${state.site === 'ALL' ? siteBadge(p.site) : ''}${ownerBadge(p.principal)}<b class="text-teal" style="cursor:pointer" onclick="openDrawer('${p.site}:${p.asin}')">${esc(p.msku)}</b></div><div class="subtext">${esc(p.asin)} · ${esc(p.seasonName)}</div></div></div></td>
          <td class="tnum">可售 <b>${p.inventory.available}</b> / 在途 <b class="text-teal">${p.inventory.inbound}</b><div class="subtext">${pc.nextArrivalDay ? `最近到仓：D+${pc.nextArrivalDay} (+${pc.nextArrivalQty}件)` : '无在途货件'}</div></td>
          <td class="tnum"><b>${pc.weightedVel} 件/天</b><div class="subtext">${p.windows.d7.dailyVel} / ${p.windows.d14.dailyVel} / ${p.windows.d30.dailyVel}</div></td>
          <td><div class="strip-50">${strip}</div><div class="flex-between subtext" style="font-size:10px;margin-top:2px"><span>今天</span><span>D+25</span><span>D+50 (${pc.timeline50d[49].stock}件)</span></div></td>
          <td style="max-width:260px"><span class="badge ${toneBadge(stTone)}">${esc(pc.pacingLabel)}</span>${pc.hasGapBeforeArrival ? `<div class="fw-bold text-danger mt-1" style="font-size:12px">建议控速至 ${pc.safeTargetVel} 件/天 (降速 ${pc.slowdownPct}%)</div>` : `<div class="subtext mt-1">${pc.firstStockoutDay ? `第${pc.firstStockoutDay}天售罄（断货${pc.stockoutDaysCount}天）` : '50天内不断货'}</div>`}</td>
          <td><div class="flex-wrap"><button class="btn btn-sm btn-teal" onclick="openDrawer('${p.site}:${p.asin}')">详情</button><button class="btn btn-sm btn-soft" onclick="addPacingToTask('${p.site}:${p.asin}')">➕ 控速待办</button></div></td>
        </tr>`;
      }).join('')}</tbody>
    </table></div>
  </div>`;
}

// ============================================================================
// MODULE 3: 新品图片 & Listing 进度面板 (3~7个月未来节日窗口 + 已发货无库存)
// ============================================================================
function renderListingTab(d) {
  const scopeFilter = (p) => {
    if (state.listingScope === 'shipped_no_stock') return p.shippedNoStock;
    if (state.listingScope === 'future_2_7m') return p.futureWindow.isFuture2to7m || p.shippedNoStock;
    if (state.listingScope === 'future_3_7m') return p.futureWindow.isFuture3to7m || p.shippedNoStock;
    return true;
  };
  const q = state.listingQuery.trim().toLowerCase();
  const basePool = d.products.filter(scopeFilter);
  const filtered = basePool.filter((p) => {
    if (state.listingStageFilter !== 'all' && p.listingStatus.stage !== state.listingStageFilter) return false;
    if (q && !`${p.msku} ${p.asin} ${p.model} ${p.title} ${p.seasonName}`.toLowerCase().includes(q)) return false;
    return true;
  }).sort((a, b) => (b.urgentImageAlert ? 1 : 0) - (a.urgentImageAlert ? 1 : 0) || (b.shippedNoStock ? 1 : 0) - (a.shippedNoStock ? 1 : 0) || (a.pacing.nextArrivalDay || 999) - (b.pacing.nextArrivalDay || 999));

  const urgentCnt = basePool.filter((p) => p.urgentImageAlert).length;
  const shippedZeroCnt = d.products.filter((p) => p.shippedNoStock).length;
  const readyCnt = basePool.filter((p) => p.listingStatus.stage === 'ready').length;
  const pendingCnt = basePool.length - readyCnt;

  return `
    <div class="grid grid-4 mb-4">
      <div class="card card-pad" style="border-left:4px solid var(--danger)"><div class="fw-bold text-danger">🚨 货快到仓但图未完工</div><div class="kpi-val tnum text-danger">${urgentCnt}</div><div class="subtext">在途 ≤14天到仓且尚未「可开售」</div></div>
      <div class="card card-pad" style="border-left:4px solid var(--accent);cursor:pointer" onclick="state.listingScope='shipped_no_stock';render()"><div class="fw-bold text-teal">📦 已发货无库存新品</div><div class="kpi-val tnum text-teal">${shippedZeroCnt}</div><div class="subtext">已建FBA货件但可售=0，重点备图</div></div>
      <div class="card card-pad"><div class="subtext">当前窗口待推进 / 已就绪</div><div class="kpi-val tnum"><span class="text-warning">${pendingCnt}</span> / <span class="text-success">${readyCnt}</span></div><div class="subtext">未来节日窗口新品共 ${basePool.length} 款</div></div>
      <div class="card card-pad"><div class="subtext">当前新品季节窗口说明</div><div class="fw-bold mt-2 text-teal">明年 2月 ~ 7/8月 未来节日</div><div class="subtext mt-1">自动覆盖：情人节、ST.P、复活节、春季、爱国日、夏季</div></div>
    </div>

    <div class="card card-pad mb-4 flex-between">
      <div class="seg-group">
        <button class="seg-btn ${state.listingScope === 'future_2_7m' ? 'active' : ''}" onclick="state.listingScope='future_2_7m';render()">🌸 未来2~7个月季节新品 + 已发货无库存</button>
        <button class="seg-btn ${state.listingScope === 'shipped_no_stock' ? 'active' : ''}" onclick="state.listingScope='shipped_no_stock';render()">📦 仅看已发货没库存 (${shippedZeroCnt})</button>
        <button class="seg-btn ${state.listingScope === 'future_3_7m' ? 'active' : ''}" onclick="state.listingScope='future_3_7m';render()">📅 严格 &gt;3个月未来节日</button>
        <button class="seg-btn ${state.listingScope === 'all' ? 'active' : ''}" onclick="state.listingScope='all';render()">全部 CCT/GKY</button>
      </div>
      <div class="flex-wrap">
        <select class="input-ctl" onchange="state.listingStageFilter=this.value;render()">
          <option value="all">全部进度状态</option>
          ${LISTING_STAGES.map(([id, lbl]) => `<option value="${id}" ${state.listingStageFilter === id ? 'selected' : ''}>${lbl}</option>`).join('')}
        </select>
        <input class="input-ctl" value="${esc(state.listingQuery)}" oninput="state.listingQuery=this.value;render()" placeholder="搜 MSKU / ASIN / 季节..." />
      </div>
    </div>

    <div class="card" style="overflow:hidden">
      <div class="card-head"><h3>🎨 新品图片 & Listing 制作进度表（点击复选框或切换阶段即自动保存本机）</h3><span class="subtext">共 ${filtered.length} 款</span></div>
      <div class="table-wrap"><table class="clean-table">
        <thead><tr><th>主图 & MSKU / 负责人</th><th>未来节日窗口</th><th>库存 / 在途到仓倒计时</th><th>当前阶段</th><th>5项进度打卡（点击即保存）</th><th>美工/卡点备注</th></tr></thead>
        <tbody>${filtered.map((p) => {
          const lp = p.listingStatus;
          const lpKey = `${p.site}_${p.asin}`;
          return `<tr style="${p.urgentImageAlert ? 'background:#FFF5F5' : ''}">
            <td><div style="display:flex;gap:10px;align-items:center"><div style="cursor:zoom-in" onclick="openLightbox('${esc(p.image)}','${esc(p.msku)}')">${imgTag(p.image, p.asin, 50)}</div><div><div class="flex-wrap">${state.site === 'ALL' ? siteBadge(p.site) : ''}${ownerBadge(p.principal)}<b>${esc(p.msku)}</b>${p.shippedNoStock ? '<span class="badge badge-danger">已发无库</span>' : ''}</div><div class="subtext">${esc(p.asin)} · ${esc(p.title.slice(0, 36))}</div></div></div></td>
            <td><span class="badge badge-teal">${esc(p.seasonName)}</span><div class="subtext mt-1">${esc(p.futureWindow.windowTag)}</div></td>
            <td class="tnum">可售 <b>${p.inventory.available}</b> / 在途 <b class="text-teal">${p.inventory.inbound}</b><div class="subtext ${p.urgentImageAlert ? 'text-danger fw-bold' : ''}">${p.pacing.nextArrivalDay ? `最近货件 ${p.pacing.nextArrivalDay} 天后到仓` : '暂无在途'}</div></td>
            <td><select class="input-ctl" onchange="saveListingField('${lpKey}', { stage: this.value })">${LISTING_STAGES.map(([id, lbl]) => `<option value="${id}" ${lp.stage === id ? 'selected' : ''}>${lbl}</option>`).join('')}</select></td>
            <td><div class="flex-wrap">
              ${[['mainImgOk','主图'],['galleryOk','附图'],['aplusOk','A+'],['videoOk','视频'],['seoOk','埋词']].map(([fk, fl]) =>
                `<span class="check-pill ${lp[fk] ? 'checked' : ''}" onclick="saveListingField('${lpKey}', { ${fk}: ${!lp[fk]} })">${lp[fk] ? '✓' : '○'} ${fl}</span>`
              ).join('')}
            </div></td>
            <td><input class="input-ctl" style="width:180px" value="${esc(lp.note || '')}" placeholder="美工进度/卡点..." onchange="saveListingField('${lpKey}', { note: this.value })" /></td>
          </tr>`;
        }).join('') || '<tr><td colspan="6" class="subtext" style="text-align:center;padding:32px">当前筛选下暂无新品</td></tr>'}</tbody>
      </table></div>
    </div>`;
}

// ============================================================================
// MODULE 4: 广告优化中心 (7/14/30天总活动 + SKU广告组 + 一键词根否词 + 拓词池)
// ============================================================================
function renderAdsTab(d) {
  const camps = d.ads.campaigns;
  const cw = state.campWindow;
  const ineffCnt = camps.filter((c) => c.diag[cw].status === 'inefficient').length;
  const oobCnt = camps.filter((c) => c.diag[cw].status === 'budget_capped').length;
  const totalRootWaste = d.ads.rootNegateByType.reduce((s, r) => s + r.totalRootWaste, 0);

  return `
    <div class="flex-between mb-4">
      <div class="seg-group" style="background:#fff">
        <button class="seg-btn ${state.adSubTab === 'campaigns' ? 'active' : ''}" onclick="state.adSubTab='campaigns';render()">📊 总广告活动面板 (${camps.length} 活动 · 7/14/30天)</button>
        <button class="seg-btn ${state.adSubTab === 'by_asin' ? 'active' : ''}" onclick="state.adSubTab='by_asin';render()">🔍 按 SKU 定位广告活动 (${d.ads.byAsin.length})</button>
        <button class="seg-btn ${state.adSubTab === 'root_negate' ? 'active' : ''}" onclick="state.adSubTab='root_negate';render()">✂️ 按节日季节 · 一键词根否词 (${fmtMoney(totalRootWaste, d.sym)})</button>
        <button class="seg-btn ${state.adSubTab === 'expansion' ? 'active' : ''}" onclick="state.adSubTab='expansion';render()">🚀 高转化大词 / 长尾词拓词 (${d.ads.expansionPool.headTerms.length + d.ads.expansionPool.longTailTerms.length})</button>
      </div>
      <div class="subtext">🛑 低效活动 <b>${ineffCnt}</b> · ⚡ 盈利超预算 <b>${oobCnt}</b></div>
    </div>
    ${state.adSubTab === 'campaigns' ? renderCampaignsPanel(d)
      : state.adSubTab === 'by_asin' ? renderAdsBySkuPanel(d)
      : state.adSubTab === 'root_negate' ? renderRootNegatePanel(d)
      : renderExpansionPanel(d)}`;
}

// 4A: Total Campaigns Panel (7 / 14 / 30 days)
function renderCampaignsPanel(d) {
  const cw = state.campWindow;
  const q = state.campQuery.trim().toLowerCase();
  const filtered = d.ads.campaigns.filter((c) => {
    if (state.campFilter === 'inefficient' && c.diag[cw].status !== 'inefficient') return false;
    if (state.campFilter === 'worsening' && !(c.acosDelta7vs30 >= 8 && c.w.d7.spends >= 10)) return false;
    if (state.campFilter === 'budget_capped' && c.diag[cw].status !== 'budget_capped') return false;
    if (state.campFilter === 'winner' && c.diag[cw].status !== 'winner') return false;
    if (q && !`${c.name} ${c.portfolioName} ${c.seasonName} ${c.principal}`.toLowerCase().includes(q)) return false;
    return true;
  }).sort((a, b) => b.w[cw].spends - a.w[cw].spends);

  const totSpend = filtered.reduce((s, c) => s + c.w[cw].spends * (state.site === 'ALL' && c.site === 'CA' ? FX_CAD_TO_USD : 1), 0);
  const totSales = filtered.reduce((s, c) => s + c.w[cw].sales * (state.site === 'ALL' && c.site === 'CA' ? FX_CAD_TO_USD : 1), 0);
  const totOrders = filtered.reduce((s, c) => s + c.w[cw].orders, 0);

  return `
    <div class="card card-pad mb-4 flex-between">
      <div class="flex-wrap">
        <span class="fw-bold">时间周期：</span>
        <div class="seg-group">
          <button class="seg-btn ${cw === 'd7' ? 'active' : ''}" onclick="state.campWindow='d7';render()">近 7 天</button>
          <button class="seg-btn ${cw === 'd14' ? 'active' : ''}" onclick="state.campWindow='d14';render()">近 14 天</button>
          <button class="seg-btn ${cw === 'd30' ? 'active' : ''}" onclick="state.campWindow='d30';render()">近 30 天</button>
        </div>
        <div class="flex-wrap" style="margin-left:8px">
          ${[['all','全部'],['inefficient','🛑 低效烧钱'],['worsening','📈 近7天ACoS恶化'],['budget_capped','⚡ 盈利超预算'],['winner','🚀 高效放量']].map(([k,l]) =>
            `<button class="btn btn-sm ${state.campFilter===k?'btn-primary':'btn-outline'}" onclick="state.campFilter='${k}';render()">${l}</button>`
          ).join('')}
        </div>
      </div>
      <div class="flex-wrap">
        <span class="subtext tnum">当前筛选花费 <b>${fmtMoney(totSpend, d.sym)}</b> · 订单 <b>${totOrders}</b> · ACoS <b>${totSales > 0 ? (totSpend / totSales * 100).toFixed(1) + '%' : '-'}</b></span>
        <input class="input-ctl" value="${esc(state.campQuery)}" oninput="state.campQuery=this.value;render()" placeholder="搜活动名 / 季节 / 组合..." />
      </div>
    </div>

    <div class="card" style="overflow:hidden">
      <div class="table-wrap"><table class="clean-table">
        <thead><tr><th>广告活动 / 负责人 / 关联 SKU</th><th>类型 / 日预算</th><th>花费 / CPC</th><th>点击 / 订单 / CVR</th><th>ACoS (7d / 14d / 30d)</th><th>诊断与优化动作</th></tr></thead>
        <tbody>${filtered.slice(0, 120).map((c) => {
          const m = c.w[cw], dg = c.diag[cw];
          const firstAsin = c.linkedAsins[0];
          return `<tr>
            <td style="max-width:290px">
              <div class="flex-wrap">${state.site === 'ALL' ? siteBadge(c.site) : ''}${ownerBadge(c.principal)}<b style="word-break:break-word">${esc(c.name)}</b></div>
              <div class="flex-wrap subtext mt-1">
                <span class="badge badge-neutral">${esc(c.seasonName)}</span>
                ${firstAsin ? `<button class="btn btn-sm btn-soft" onclick="jumpToAsinAds('${c.site}:${firstAsin.asin}')">${esc(firstAsin.msku || firstAsin.model)} →</button>` : ''}
              </div>
            </td>
            <td class="tnum"><span class="badge badge-neutral">${esc(c.sponsoredType)}·${esc(c.targetingType)}</span><div class="subtext mt-1">预算 ${fmtMoney(c.dailyBudget, c.sym)} ${c.isOutOfBudget ? '<b class="text-warning">⚡超预算</b>' : ''}</div></td>
            <td class="tnum"><b>${fmtMoney(m.spends, c.sym)}</b><div class="subtext">CPC ${fmtMoney(m.cpc, c.sym)}</div></td>
            <td class="tnum">${m.clicks}点 / <b>${m.orders}单</b><div class="subtext">CVR ${m.cvr}% · 售 ${fmtMoney(m.sales, c.sym)}</div></td>
            <td class="tnum">
              <b class="${m.acos > c.breakEvenAcos ? 'text-danger' : 'text-success'}">${fmtPct(m.acos)}</b>
              ${c.acosDelta7vs30 >= 8 ? `<span class="badge badge-danger" style="font-size:10px">7d恶化+${c.acosDelta7vs30}%</span>` : c.acosDelta7vs30 <= -8 ? `<span class="badge badge-success" style="font-size:10px">7d好转${c.acosDelta7vs30}%</span>` : ''}
              <div class="subtext">${fmtPct(c.w.d7.acos)} / ${fmtPct(c.w.d14.acos)} / ${fmtPct(c.w.d30.acos)}</div>
            </td>
            <td style="min-width:220px"><span class="badge ${toneBadge(dg.tone)}">${esc(dg.tag)}</span><div class="subtext mt-1">${esc(dg.advice)}</div></td>
          </tr>`;
        }).join('')}</tbody>
      </table></div>
    </div>`;
}

// 4B: By-SKU Ad Groups
function renderAdsBySkuPanel(d) {
  const q = state.adAsinQuery.trim().toLowerCase();
  const filtered = d.ads.byAsin.filter((a) => {
    if (state.adAsinSeason !== 'all' && a.seasonId !== state.adAsinSeason) return false;
    if (state.adAsinStatus !== 'all' && a.status !== state.adAsinStatus) return false;
    if (q && !`${a.msku} ${a.asin} ${a.model} ${a.title} ${a.seasonName}`.toLowerCase().includes(q)) return false;
    return true;
  });
  let sel = filtered.find((a) => `${a.site}:${a.asin}` === state.selectedAsinKey) || filtered[0] || null;
  if (sel) state.selectedAsinKey = `${sel.site}:${sel.asin}`;

  const sc = {}; d.ads.byAsin.forEach((a) => { sc[a.seasonId] = (sc[a.seasonId] || 0) + 1; });
  const sOpts = `<option value="all">全部季节 (${d.ads.byAsin.length})</option>` + d.seasonOverview.filter((s) => sc[s.id]).map((s) => `<option value="${s.id}" ${state.adAsinSeason === s.id ? 'selected' : ''}>${esc(s.name)} (${sc[s.id]})</option>`).join('');

  const listHtml = filtered.map((a) => {
    const k = `${a.site}:${a.asin}`, sym = a.currency === 'CAD' ? 'CA$' : '$';
    return `<div class="asin-item ${sel && k === state.selectedAsinKey ? 'active' : ''}" onclick="state.selectedAsinKey='${k}';render()">
      ${imgTag(a.image, a.asin, 40)}
      <div style="flex:1;min-width:0">
        <div class="flex-between"><b>${esc(a.msku || a.model)}</b><b class="tnum">${fmtMoney(a.totalSpend, sym)}</b></div>
        <div class="flex-wrap mt-1">${state.site === 'ALL' ? siteBadge(a.site) : ''}${ownerBadge(a.principal)}<span class="subtext">${esc(a.seasonName)}</span></div>
        <div class="flex-between mt-1 subtext"><span><b>${a.adGroupCount}</b> 广告组</span><span class="tnum fw-bold ${a.acos > a.breakEvenAcos ? 'text-danger' : 'text-success'}">ACoS ${fmtPct(a.acos)}</span></div>
      </div>
    </div>`;
  }).join('') || '<div class="card-pad subtext">无匹配 SKU</div>';

  let detail = '<div class="card card-pad subtext">请选择左侧 SKU</div>';
  if (sel) {
    const a = sel, sym = a.currency === 'CAD' ? 'CA$' : '$';
    const showNeg = state.adDetailTermTab === 'negate';
    const tList = showNeg ? a.negateTerms : a.harvestTerms;
    detail = `<div class="space-y">
      <div class="card card-pad">
        <div class="flex-between">
          <div style="display:flex;gap:12px">
            ${imgTag(a.image, a.asin, 68)}
            <div>
              <div class="flex-wrap">${siteBadge(a.site)}${ownerBadge(a.principal)}<b style="font-size:15px">${esc(a.msku || a.model)}</b><span class="badge badge-neutral">${esc(a.asin)}</span><span class="badge badge-teal">${esc(a.seasonName)}</span></div>
              <div class="subtext mt-1">${esc(a.title)}</div>
              <div class="subtext mt-1 tnum">订单毛利率 <b class="text-teal">${a.grossMargin}%</b> · 盈亏线 ACoS <b>${a.breakEvenAcos}%</b> · 当前统计窗：近 <b>${state.adAsinDays}</b> 天</div>
            </div>
          </div>
          <div class="flex-wrap">
            <div class="seg-group">
              ${[7, 14, 30].map((dd) => `<button class="seg-btn ${state.adAsinDays === dd ? 'active' : ''}" onclick="switchAdDetailDays(${dd})">${dd}天</button>`).join('')}
            </div>
            <button class="btn btn-teal" onclick="openDrawer('${a.site}:${a.asin}')">360° 档案</button>
          </div>
        </div>
        <div class="grid grid-6 mt-3">
          ${miniStat('广告花费', fmtMoney(a.totalSpend, sym))}${miniStat('广告销售', fmtMoney(a.totalSales, sym))}${miniStat('广告订单', `${a.totalOrders}单`)}
          ${miniStat('综合 ACoS', fmtPct(a.acos), a.acos > a.breakEvenAcos ? 'text-danger' : 'text-success')}${miniStat('广告 CVR', `${a.cvr}%`)}${miniStat('CPC', fmtMoney(a.cpc, sym))}
        </div>
      </div>
      <div class="card card-pad space-y">
        <div class="flex-between"><h3 style="margin:0;font-size:14px">⚡ 一目了然优化建议</h3><button class="btn btn-sm btn-soft" onclick="state.adSubTab='root_negate';state.selectedRootSeasonId='${a.seasonId}';render()">去【${esc(a.seasonName)}】一键词根否词 →</button></div>
        ${a.recommendations.map((r, i) => `<div class="rec-box rec-${r.tone}"><span class="rec-num">${i + 1}</span><div><b>[${esc(r.tag)}]</b> ${esc(r.text)}</div></div>`).join('')}
      </div>
      <div class="card" style="overflow:hidden">
        <div class="card-head"><h3>📊 该 SKU 关联的全部广告组（${a.adGroups.length} 组）</h3></div>
        <div class="table-wrap"><table class="clean-table">
          <thead><tr><th>广告组 / 活动 / 类型</th><th>点击 / 曝光</th><th>花费 / CPC</th><th>订单 / 销售 / CVR</th><th>ACoS</th><th>逐组优化建议</th></tr></thead>
          <tbody>${a.adGroups.map((g) => `<tr>
            <td style="max-width:240px"><b>${esc(g.adGroupName)}</b><div class="subtext">${esc(g.campaignName)}</div><div class="flex-wrap mt-1"><span class="badge badge-neutral">${esc(g.sponsoredType)}·${esc(g.targetingType)}</span>${g.isOutOfBudget ? '<span class="badge badge-warning">⚡超预算</span>' : ''}</div></td>
            <td class="tnum">${g.clicks}点<div class="subtext">${fmtInt(g.impressions)}曝 · ${g.ctr}%</div></td>
            <td class="tnum"><b>${fmtMoney(g.spends, sym)}</b><div class="subtext">CPC ${fmtMoney(g.cpc, sym)}</div></td>
            <td class="tnum"><b>${g.orders}单</b> (${fmtMoney(g.sales, sym)})<div class="subtext">CVR ${g.cvr}%</div></td>
            <td class="tnum"><b class="${g.acos > a.breakEvenAcos ? 'text-danger' : 'text-success'}">${fmtPct(g.acos)}</b></td>
            <td style="min-width:210px"><span class="badge ${toneBadge(g.actionTone)}">${esc(g.actionTag)}</span><div class="subtext mt-1">${esc(g.actionAdvice)}</div></td>
          </tr>`).join('')}</tbody>
        </table></div>
      </div>
      <div class="card" style="overflow:hidden">
        <div class="card-head">
          <div class="flex-wrap">
            <button class="btn btn-sm ${showNeg ? 'btn-danger' : 'btn-outline'}" onclick="state.adDetailTermTab='negate';render()">🚫 待否词 (${a.negateTerms.length})</button>
            <button class="btn btn-sm ${!showNeg ? 'btn-primary' : 'btn-outline'}" onclick="state.adDetailTermTab='harvest';render()">🎯 优质投词 (${a.harvestTerms.length})</button>
          </div>
          <button class="btn btn-sm btn-primary" onclick="copyText('${esc(tList.map((t) => t.query).join('\\n'))}', '${esc(a.msku)} 词表')">📋 一键复制</button>
        </div>
        <div class="table-wrap"><table class="clean-table">
          <thead><tr><th>搜索词</th><th>广告组</th><th>花费 / 点击</th><th>单 / CVR / ACoS</th><th>建议</th></tr></thead>
          <tbody>${tList.slice(0, 30).map((t) => `<tr><td><b>${esc(t.query)}</b> ${t.bucket === 'cross_season' ? `<span class="badge badge-danger">跨季:${esc(t.querySeasonName)}</span>` : ''}</td><td class="subtext">${esc(t.adGroupName)}</td><td class="tnum">${fmtMoney(t.spends, sym)} (${t.clicks}点)</td><td class="tnum"><b>${t.orders}单</b> · ${t.cvr}% · ${fmtPct(t.acos)}</td><td><span class="badge ${t.bucket === 'harvest' ? 'badge-success' : 'badge-danger'}">${esc(t.actionLabel)}</span></td></tr>`).join('') || '<tr><td colspan="5" class="subtext" style="text-align:center;padding:20px">暂无</td></tr>'}</tbody>
        </table></div>
      </div>
    </div>`;
  }

  return `<div class="master-detail">
    <div class="card asin-list-wrap">
      <div style="padding:10px;background:var(--subtle);border-bottom:1px solid var(--border)" class="space-y">
        <input class="input-ctl" style="width:100%" value="${esc(state.adAsinQuery)}" oninput="state.adAsinQuery=this.value;render()" placeholder="搜 MSKU / ASIN..." />
        <select class="input-ctl" style="width:100%;margin-top:6px" onchange="state.adAsinSeason=this.value;render()">${sOpts}</select>
      </div>
      <div class="asin-list-scroll">${listHtml}</div>
    </div>
    <div>${detail}</div>
  </div>`;
}

// 4C: One-Click Seasonal Irrelevant Root Negator
function renderRootNegatePanel(d) {
  const list = d.ads.rootNegateByType;
  let sel = list.find((r) => r.seasonId === state.selectedRootSeasonId) || list[0];
  if (sel) state.selectedRootSeasonId = sel.seasonId;
  if (!sel) return '<div class="card card-pad subtext">暂无词根数据</div>';

  return `<div class="space-y">
    <div class="flex-wrap">${list.map((rt) => `<button class="type-pill ${rt.seasonId === sel.seasonId ? 'active' : ''}" onclick="state.selectedRootSeasonId='${rt.seasonId}';render()">
      <div class="flex-wrap"><b>${esc(rt.seasonName)}</b>${rt.irrelevantRoots.length ? `<span class="badge badge-danger" style="font-size:10px;padding:1px 6px">${rt.irrelevantRoots.length}词根</span>` : ''}</div>
      <div style="font-size:11px;opacity:.85;margin-top:2px" class="tnum">词根废耗 ${fmtMoney(rt.totalRootWaste, d.sym)}</div>
    </button>`).join('')}</div>

    <div class="card card-pad" style="border-left:4px solid var(--danger)">
      <div class="flex-between mb-3">
        <div>
          <h3 style="margin:0;color:#991B1B">✂️ 【${esc(sel.seasonName)}】一键抓取不相关词根（直接用于 Amazon 词组否定 Negative Phrase）</h3>
          <div class="subtext mt-1">已自动保护本产品类型核心词与本季词，仅抓取「跨季互斥词根」「鹅服无关品类词根」与「0单废词根」</div>
        </div>
        <div class="flex-wrap">
          <button class="btn btn-danger" onclick="copyRootNegates('${sel.seasonId}', 'observed')">📋 一键复制实测无关词根 (${sel.irrelevantRoots.length})</button>
          ${!sel.isEvergreen ? `<button class="btn btn-primary" onclick="copyRootNegates('${sel.seasonId}', 'all')">📋 复制实测 + 全套互斥季节词根</button>` : ''}
          <button class="btn btn-outline" onclick="exportRootNegatesCsv('${sel.seasonId}')">⬇ 导出词组否定 CSV</button>
        </div>
      </div>

      ${sel.irrelevantRoots.length === 0
        ? `<div class="rec-box rec-success">✅ 近 ${state.adAsinDays} 天搜索词中暂未抓到明显烧钱的无关词根；建议直接复制下方「前置互斥季节词根」提前做词组否定！</div>`
        : `<div class="table-wrap"><table class="clean-table">
            <thead><tr><th>不相关词根 (Negative Phrase)</th><th>归因类型</th><th>命中词数</th><th>累计白花</th><th>点击 / 订单</th><th>命中的搜索词示例</th></tr></thead>
            <tbody>${sel.irrelevantRoots.map((r) => `<tr>
              <td class="fw-bold text-danger" style="font-size:14px">${esc(r.root)}</td>
              <td><span class="badge ${r.priority === 3 ? 'badge-danger' : r.priority === 2 ? 'badge-warning' : 'badge-neutral'}">${esc(r.reasonType)}</span></td>
              <td class="tnum">${r.termCount} 条</td>
              <td class="tnum fw-bold text-danger">${fmtMoney(r.spends, d.sym)}</td>
              <td class="tnum">${r.clicks}点 / ${r.orders}单</td>
              <td class="subtext">${esc((r.sampleQueries || []).join(' · '))}</td>
            </tr>`).join('')}</tbody>
          </table></div>`}

      ${!sel.isEvergreen ? `<div class="mt-3"><div class="fw-bold mb-3" style="margin-bottom:6px">🛡️ 【${esc(sel.seasonName)}】全系新品前置词组否定词根库（红底 = 近期已实际烧钱）：</div><div class="flex-wrap">${sel.presetConflictRoots.map((r) => `<span class="root-chip ${r.burnedSpend > 0 ? 'burned' : ''}">${esc(r.root)} <span style="opacity:.7">(${esc(r.fromSeason)}${r.burnedSpend > 0 ? `·已烧${fmtMoney(r.burnedSpend, d.sym)}` : ''})</span></span>`).join('')}</div></div>` : ''}
    </div>
  </div>`;
}

// 4D: High-CVR Head Terms & Long-Tail Terms Expansion Pool
function renderExpansionPanel(d) {
  const pool = state.expSubTab === 'head' ? d.ads.expansionPool.headTerms : d.ads.expansionPool.longTailTerms;
  const filtered = pool.filter((t) => {
    if (state.expSeasonFilter !== 'all' && t.seasonId !== state.expSeasonFilter) return false;
    if (state.expOnlyNewExact && t.alreadyExact) return false;
    return true;
  });

  return `<div class="space-y">
    <div class="card card-pad flex-between">
      <div class="flex-wrap">
        <div class="seg-group">
          <button class="seg-btn ${state.expSubTab === 'head' ? 'active' : ''}" onclick="state.expSubTab='head';render()">🔥 高转化大词 (≤3词 · ${d.ads.expansionPool.headTerms.length})</button>
          <button class="seg-btn ${state.expSubTab === 'long_tail' ? 'active' : ''}" onclick="state.expSubTab='long_tail';render()">🎯 高转化长尾词 (≥4词 · ${d.ads.expansionPool.longTailTerms.length})</button>
        </div>
        <select class="input-ctl" onchange="state.expSeasonFilter=this.value;render()">
          <option value="all">全部节日季节</option>
          ${d.seasonOverview.map((s) => `<option value="${s.id}" ${state.expSeasonFilter === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
        </select>
        <label class="flex-wrap subtext" style="cursor:pointer"><input type="checkbox" ${state.expOnlyNewExact ? 'checked' : ''} onchange="state.expOnlyNewExact=this.checked;render()" /> 仅看尚未开精准的拓词机会</label>
      </div>
      <div class="flex-wrap">
        <button class="btn btn-teal" onclick="copyExpansionPool()">📋 一键复制词表 (${filtered.length})</button>
        <button class="btn btn-primary" onclick="exportExpansionCsv()">⬇ 导出新建广告组批量 CSV</button>
      </div>
    </div>

    <div class="card" style="overflow:hidden">
      <div class="table-wrap"><table class="clean-table">
        <thead><tr><th>高转化优质词</th><th>所属季节 / 负责人</th><th>已验证款式</th><th>订单 / 销售额</th><th>CVR</th><th>ACoS / CPC</th><th>建议精准竞价</th><th>拓词状态</th></tr></thead>
        <tbody>${filtered.map((t) => {
          const sym = t.currency === 'CAD' ? 'CA$' : '$';
          return `<tr>
            <td>${state.site === 'ALL' ? siteBadge(t.site) : ''} <b>${esc(t.query)}</b> <span class="badge badge-neutral">${t.wordCount}词</span></td>
            <td><span class="badge badge-teal">${esc(t.seasonName)}</span> ${ownerBadge(t.principal)}</td>
            <td class="subtext">${esc((t.hitModels || []).join(', '))}</td>
            <td class="tnum"><b>${t.orders}单</b> (${fmtMoney(t.sales, sym)})</td>
            <td class="tnum fw-bold text-success">${t.cvr}%</td>
            <td class="tnum"><b class="text-success">${fmtPct(t.acos)}</b> <span class="subtext">/ CPC ${fmtMoney(t.cpc, sym)}</span></td>
            <td class="tnum fw-bold text-teal">${fmtMoney(t.suggestedBid, sym)}</td>
            <td>${t.alreadyExact ? '<span class="badge badge-neutral">已有精准·可加价</span>' : '<span class="badge badge-success">✨ 优先拓新精准组</span>'}</td>
          </tr>`;
        }).join('') || '<tr><td colspan="8" class="subtext" style="text-align:center;padding:32px">当前筛选下暂无拓词项</td></tr>'}</tbody>
      </table></div>
    </div>
  </div>`;
}

// ============================================================================
// MODULE 5: 新品利润面板 (未来 2~7 个月季节新品 + 7/14/30 天订单利润对比 & 定级备货)
// ============================================================================
function renderProfitTab(d) {
  const scopeOk = (p) => {
    if (state.profitScope === 'future_2_7m') return p.futureWindow.isFuture2to7m || p.shippedNoStock;
    if (state.profitScope === 'future_3_7m') return p.futureWindow.isFuture3to7m || p.shippedNoStock;
    if (state.profitScope === 'recent_90d') return p.ageDays <= 90;
    return true;
  };
  const basePool = d.products.filter(scopeOk);
  const wKey = state.profitWindow; // 'd7' | 'd14' | 'd30'
  const q = state.profitQuery.trim().toLowerCase();

  const filtered = basePool.filter((p) => {
    if (state.profitGrade !== 'all' && p.newGrade.code !== state.profitGrade) return false;
    if (state.profitSeason !== 'all' && p.seasonId !== state.profitSeason) return false;
    if (q && !`${p.msku} ${p.asin} ${p.model} ${p.title} ${p.seasonName}`.toLowerCase().includes(q)) return false;
    return true;
  }).sort((a, b) => {
    const wa = a.windows[wKey], wb = b.windows[wKey];
    if (state.profitSort === 'margin') return wb.orderMargin - a.windows[wKey].orderMargin;
    if (state.profitSort === 'vol') return wb.vol - wa.vol;
    if (state.profitSort === 'cvr') return wb.cvr - wa.cvr;
    return wb.orderProfit - wa.orderProfit;
  });

  const gCounts = { S: 0, A: 0, B: 0, C: 0, PREP: 0 };
  basePool.forEach((p) => { if (gCounts[p.newGrade.code] !== undefined) gCounts[p.newGrade.code]++; });
  const totWinSales = filtered.reduce((s, p) => s + p.windows[wKey].amt * (state.site === 'ALL' && p.site === 'CA' ? FX_CAD_TO_USD : 1), 0);
  const totWinProfit = filtered.reduce((s, p) => s + p.windows[wKey].orderProfit * (state.site === 'ALL' && p.site === 'CA' ? FX_CAD_TO_USD : 1), 0);
  const avgWinMargin = totWinSales > 0 ? (totWinProfit / totWinSales * 100) : 0;

  return `<div class="space-y">
    <div class="card card-pad flex-between">
      <div class="flex-wrap">
        <div class="seg-group">
          <button class="seg-btn ${state.profitScope === 'future_2_7m' ? 'active' : ''}" onclick="state.profitScope='future_2_7m';render()">🌸 未来2~7个月季节新品 (2月~7/8月)</button>
          <button class="seg-btn ${state.profitScope === 'future_3_7m' ? 'active' : ''}" onclick="state.profitScope='future_3_7m';render()">📅 严格 &gt;3个月未来节日</button>
          <button class="seg-btn ${state.profitScope === 'recent_90d' ? 'active' : ''}" onclick="state.profitScope='recent_90d';render()">🆕 近90天新上架</button>
          <button class="seg-btn ${state.profitScope === 'all' ? 'active' : ''}" onclick="state.profitScope='all';render()">全部 CCT/GKY</button>
        </div>
        <div class="seg-group" title="切换主表订单利润周期">
          <button class="seg-btn ${wKey === 'd7' ? 'active' : ''}" onclick="state.profitWindow='d7';render()">近 7 天订单利润</button>
          <button class="seg-btn ${wKey === 'd14' ? 'active' : ''}" onclick="state.profitWindow='d14';render()">近 14 天订单利润</button>
          <button class="seg-btn ${wKey === 'd30' ? 'active' : ''}" onclick="state.profitWindow='d30';render()">近 30 天订单利润</button>
        </div>
      </div>
      <div class="flex-wrap">
        <span class="subtext tnum">订单总毛利 <b class="text-success">${fmtMoney(totWinProfit, d.sym)}</b>（均订单毛利率 <b>${avgWinMargin.toFixed(1)}%</b>）</span>
        <input class="input-ctl" value="${esc(state.profitQuery)}" oninput="state.profitQuery=this.value;render()" placeholder="搜 MSKU / ASIN..." />
        <button class="btn btn-primary" onclick="exportProfitCsv()">⬇ 导出定级备货 CSV</button>
      </div>
    </div>

    <div class="grid grid-5">
      ${[
        ['S', '🏆 S级·主推返单', '高订单毛利 + 高转化', '#15803D'],
        ['A', '⚡ A级·调优放大', '高转压广告 / 高利优图', '#D97706'],
        ['B', '🌱 B级·冷启测款', '样本尚小继续观察', '#2563EB'],
        ['C', '⚠️ C级·警戒控投', '双低暂缓返单防压货', '#DC2626'],
        ['PREP', '📦 在途筹备', '已发货待入仓备图', '#0F766E'],
      ].map(([code, lbl, sub, col]) => `<button class="quad-btn ${state.profitGrade === code ? 'active' : ''}" style="border-left-color:${col}" onclick="state.profitGrade=(state.profitGrade==='${code}'?'all':'${code}');render()"><div class="flex-between"><b style="color:${col}">${lbl}</b><span class="kpi-val tnum" style="margin:0;color:${col}">${gCounts[code]}</span></div><div class="subtext mt-1">${sub}</div></button>`).join('')}
    </div>

    <div class="card" style="overflow:hidden">
      <div class="card-head">
        <h3>💰 新品订单利润监控表（当前主口径：近 ${wKey.slice(1)} 天领星订单利润，同屏对比 7d / 14d / 30d 趋势）</h3>
        <select class="input-ctl" onchange="state.profitSort=this.value;render()">
          <option value="profit" ${state.profitSort==='profit'?'selected':''}>按订单毛利额降序</option>
          <option value="margin" ${state.profitSort==='margin'?'selected':''}>按订单毛利率降序</option>
          <option value="vol" ${state.profitSort==='vol'?'selected':''}>按销量降序</option>
          <option value="cvr" ${state.profitSort==='cvr'?'selected':''}>按转化率降序</option>
        </select>
      </div>
      <div class="table-wrap"><table class="clean-table">
        <thead><tr><th>主图 & MSKU / 负责人</th><th>未来节日窗口</th><th>销量 / 销售额 (近${wKey.slice(1)}d)</th><th>订单毛利 / 利率 (近${wKey.slice(1)}d)</th><th>7d → 14d → 30d 订单毛利率趋势</th><th>CVR / TACoS</th><th>可售 / 在途 / 50天状态</th><th>新品定级 & 备货建议</th><th>操作</th></tr></thead>
        <tbody>${filtered.map((p) => {
          const sym = p.currency === 'CAD' ? 'CA$' : '$';
          const w = p.windows[wKey];
          const w7 = p.windows.d7, w14 = p.windows.d14, w30 = p.windows.d30;
          return `<tr>
            <td><div style="display:flex;gap:8px;align-items:center"><div style="cursor:pointer" onclick="openDrawer('${p.site}:${p.asin}')">${imgTag(p.image, p.asin, 46)}</div><div><div class="flex-wrap">${state.site === 'ALL' ? siteBadge(p.site) : ''}${ownerBadge(p.principal)}<b class="text-teal" style="cursor:pointer" onclick="openDrawer('${p.site}:${p.asin}')">${esc(p.msku)}</b></div><div class="subtext">${esc(p.asin)} · ${esc(p.title.slice(0, 32))}</div></div></div></td>
            <td><span class="badge badge-teal">${esc(p.seasonName)}</span><div class="subtext mt-1">${esc(p.futureWindow.windowTag)}</div></td>
            <td class="tnum"><b>${w.vol} 件</b><div class="subtext">${fmtMoney(w.amt, sym)} · 日均${w.dailyVel}</div></td>
            <td class="tnum"><b class="${w.orderProfit >= 0 ? 'text-success' : 'text-danger'}">${fmtMoney(w.orderProfit, sym)}</b><div class="fw-bold ${w.orderMargin >= 22 ? 'text-success' : w.orderMargin >= 10 ? 'text-warning' : 'text-danger'}">${w.orderMargin.toFixed(1)}%</div></td>
            <td class="tnum"><span class="fw-bold">${w7.orderMargin}%</span> → <span>${w14.orderMargin}%</span> → <span class="subtext">${w30.orderMargin}%</span>${p.marginTrend7vs30 >= 3 ? `<div class="text-success fw-bold" style="font-size:11px">▲ 7d爬升 +${p.marginTrend7vs30}%</div>` : p.marginTrend7vs30 <= -5 ? `<div class="text-danger fw-bold" style="font-size:11px">▼ 7d下滑 ${p.marginTrend7vs30}%</div>` : '<div class="subtext" style="font-size:11px">平稳</div>'}</td>
            <td class="tnum"><b>${w.cvr.toFixed(1)}%</b><div class="subtext">TACoS ${w.tacos}%</div></td>
            <td class="tnum">可售 ${p.inventory.available} / 在途 ${p.inventory.inbound}<div class="subtext">${esc(p.pacing.pacingLabel)}</div></td>
            <td style="max-width:220px"><span class="badge ${toneBadge(p.newGrade.tone)}">${esc(p.newGrade.label)}</span><div class="subtext mt-1">${esc(p.newGrade.advice)}</div></td>
            <td><button class="btn btn-sm btn-teal" onclick="openDrawer('${p.site}:${p.asin}')">主图 & 备货</button></td>
          </tr>`;
        }).join('') || '<tr><td colspan="9" class="subtext" style="text-align:center;padding:32px">当前筛选下暂无新品</td></tr>'}</tbody>
      </table></div>
    </div>
  </div>`;
}

// ============================================================================
// SKU 360° DETAIL DRAWER (MAIN IMAGE + 50-DAY PACING + SEA/AIR SIM + LOGS)
// ============================================================================
function findProd(key) {
  const [s, asin] = key.split(':');
  return (s === 'CA' ? state.ca.products : state.us.products).find((p) => p.asin === asin) || state.us.products.find((p) => p.asin === asin);
}
function openDrawer(key) {
  const p = findProd(key); if (!p) return;
  state.drawerKey = key;
  state.simCost = p.supply.unitPurchaseCost; state.simSea = p.supply.unitSeaFreight; state.simAir = p.supply.unitAirFreight;
  state.simProdDays = 12; state.simSeaDays = 28; state.simAirDays = 10;
  renderDrawer();
  document.getElementById('skuDrawer').classList.add('open');
}
function closeDrawer() { document.getElementById('skuDrawer').classList.remove('open'); }
function renderDrawer() {
  const p = findProd(state.drawerKey); if (!p) return;
  const sym = p.currency === 'CAD' ? 'CA$' : '$';
  document.getElementById('drawerTitle').textContent = `${p.msku} · ${p.principal} · ${p.seasonName} (${p.site})`;

  const seaLead = Number(state.simProdDays) + Number(state.simSeaDays);
  const airLead = Number(state.simProdDays) + Number(state.simAirDays);
  const fba = p.site === 'CA' ? 6.2 : 4.2;
  const adUnit = p.metrics.volume > 0 ? (p.metrics.spend / p.metrics.volume) : 0;
  const seaNet = p.metrics.price > 0 ? (p.metrics.price * 0.85 - fba - Number(state.simCost) - Number(state.simSea) - adUnit) : 0;
  const airNet = p.metrics.price > 0 ? (p.metrics.price * 0.85 - fba - Number(state.simCost) - Number(state.simAir) - adUnit) : 0;
  const seaGm = p.metrics.price > 0 ? (seaNet / p.metrics.price * 100) : 0;
  const airGm = p.metrics.price > 0 ? (airNet / p.metrics.price * 100) : 0;

  const pc = computeDynamicPacing(p);
  const logs = (state.opsStore.dailyTasks || []).filter((t) => t.asin === p.asin && t.site === p.site).slice(0, 5);

  document.getElementById('drawerBody').innerHTML = `<div class="space-y">
    <div style="display:flex;gap:14px;padding:14px;background:var(--subtle);border:1px solid var(--border);border-radius:14px">
      <div style="cursor:zoom-in;text-align:center" onclick="openLightbox('${esc(p.image)}','${esc(p.msku + ' · ' + p.title)}')">${imgTag(p.image, p.asin, 126)}<div class="subtext text-teal fw-bold mt-1">🔍 放大主图</div></div>
      <div style="flex:1;min-width:0">
        <div class="flex-wrap">${siteBadge(p.site)}${ownerBadge(p.principal)}<b style="font-size:15px">${esc(p.msku)}</b><span class="badge ${toneBadge(p.newGrade.tone)}">${esc(p.newGrade.label)}</span></div>
        <div class="subtext mt-1">${esc(p.title)}</div>
        <div class="subtext mt-2">ASIN: <b>${esc(p.asin)}</b> · 季节: <b>${esc(p.seasonName)}</b> (${esc(p.futureWindow.windowTag)})</div>
        <div class="flex-wrap mt-3">
          <button class="btn btn-sm btn-primary" onclick="closeDrawer();jumpToAsinAds('${p.site}:${p.asin}')">🎯 看该SKU广告组</button>
          <button class="btn btn-sm btn-teal" onclick="closeDrawer();jumpToSkuReview('${p.site}:${p.asin}')">📝 看SKU复盘 (${logs.length})</button>
          <a class="btn btn-sm btn-outline" href="${esc(p.amazonUrl)}" target="_blank">Amazon ↗</a>
        </div>
      </div>
    </div>

    <!-- 7/14/30d Order-Profit Comparison -->
    <div class="card card-pad">
      <div class="fw-bold mb-3" style="margin-bottom:8px">💰 7天 / 14天 / 30天 领星订单利润对比</div>
      <div class="grid grid-3 tnum">
        ${[['d7','近 7 天'],['d14','近 14 天'],['d30','近 30 天']].map(([k, l]) => {
          const w = p.windows[k];
          return `<div class="mini-stat"><div class="lbl">${l} (${w.vol}件 · CVR ${w.cvr}%)</div><div class="val ${w.orderMargin >= 22 ? 'text-success' : 'text-warning'}">${w.orderMargin}% (${fmtMoney(w.orderProfit, sym)})</div><div class="subtext">日均 ${w.dailyVel} · TACoS ${w.tacos}%</div></div>`;
        }).join('')}
      </div>
    </div>

    <!-- 50-Day Pacing Summary -->
    <div class="card card-pad">
      <div class="flex-between"><div class="fw-bold">🚢 50天库存预测与在途货件</div><span class="badge ${pc.hasGapBeforeArrival ? 'badge-danger' : 'badge-teal'}">${esc(pc.pacingLabel)}</span></div>
      <div class="subtext mt-2">${esc(pc.pacingAdvice)}</div>
      ${pc.shipments.length ? `<div class="mt-2 space-y" style="margin-top:8px">${pc.shipments.map((sh) => `<div class="flex-between subtext" style="padding:5px 8px;background:var(--subtle);border-radius:6px"><span><b>${esc(sh.shipmentId)}</b> · ${sh.qtyInTransit}件 (${esc(sh.mode)})</span><span>发货 ${sh.createDate} → 预计 <b>${sh.etaDate}</b> (D+${sh.daysUntilEta})</span></div>`).join('')}</div>` : ''}
    </div>

    <!-- Sea vs Air Simulator -->
    <div class="card card-pad space-y">
      <div class="fw-bold">🧮 海运 vs 空运返单利润模拟器（默认带入订单利润真实采购/头程成本）</div>
      <div class="grid grid-3">
        <label class="subtext">采购价(${sym})<input class="input-ctl" style="width:100%;margin-top:3px" type="number" step="0.1" value="${state.simCost}" oninput="state.simCost=this.value;renderDrawer()" /></label>
        <label class="subtext">海运头程(${sym})<input class="input-ctl" style="width:100%;margin-top:3px" type="number" step="0.1" value="${state.simSea}" oninput="state.simSea=this.value;renderDrawer()" /></label>
        <label class="subtext">空运头程(${sym})<input class="input-ctl" style="width:100%;margin-top:3px" type="number" step="0.1" value="${state.simAir}" oninput="state.simAir=this.value;renderDrawer()" /></label>
        <label class="subtext">生产(天)<input class="input-ctl" style="width:100%;margin-top:3px" type="number" value="${state.simProdDays}" oninput="state.simProdDays=this.value;renderDrawer()" /></label>
        <label class="subtext">海运(天)<input class="input-ctl" style="width:100%;margin-top:3px" type="number" value="${state.simSeaDays}" oninput="state.simSeaDays=this.value;renderDrawer()" /></label>
        <label class="subtext">空运(天)<input class="input-ctl" style="width:100%;margin-top:3px" type="number" value="${state.simAirDays}" oninput="state.simAirDays=this.value;renderDrawer()" /></label>
      </div>
      <div class="grid grid-2">
        ${miniStat(`🚢 海运周期 ${seaLead}天`, `${seaGm.toFixed(1)}% (${fmtMoney(seaNet, sym)}/件)`, seaGm >= 20 ? 'text-success' : 'text-warning')}
        ${miniStat(`✈️ 空运周期 ${airLead}天`, `${airGm.toFixed(1)}% (${fmtMoney(airNet, sym)}/件)`, airGm >= 15 ? 'text-teal' : 'text-danger')}
      </div>
    </div>
  </div>`;
}

// ==================== PERSISTENCE & ACTIONS ====================
async function submitNewTask() {
  const title = document.getElementById('newTaskTitle')?.value?.trim();
  if (!title) return showToast('请先填写事项内容');
  const date = document.getElementById('newTaskDate')?.value || todayStr();
  const category = document.getElementById('newTaskCat')?.value || '常规复盘';
  const note = document.getElementById('newTaskNote')?.value?.trim() || '';
  const skuVal = document.getElementById('newTaskSku')?.value || '';
  let site = state.site === 'ALL' ? 'US' : state.site, asin = '', msku = '', model = '', principal = state.owner === 'all' ? '' : state.owner, baseline = null;

  if (skuVal) {
    const p = findProd(skuVal);
    if (p) {
      site = p.site; asin = p.asin; msku = p.msku; model = p.model; principal = p.principal;
      baseline = { dailyVel: p.weightedVel, cvr: p.windows.d7.cvr || p.metrics.cvr, acos: p.metrics.acos, orderMargin: p.windows.d7.orderMargin || p.metrics.grossMargin, availStock: p.inventory.available, price: p.metrics.price };
    }
  }
  const res = await fetch('/api/ops/tasks', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date, site, asin, msku, model, principal, category, title, note, baseline }),
  }).then((r) => r.json());
  if (res.opsStore) { state.opsStore = res.opsStore; render(); showToast('已保存今日事项并拍下 SKU 基线！'); }
}

async function quickAddAlertTask(idx) {
  const d = getActiveData();
  const alerts = [];
  d.products.filter((p) => p.pacing.hasGapBeforeArrival).slice(0, 3).forEach((p) => alerts.push({ site: p.site, asin: p.asin, msku: p.msku, model: p.model, principal: p.principal, category: '提价控速', title: `${p.msku} 预计第${p.pacing.firstStockoutDay}天断档，控速至 ${p.pacing.safeTargetVel}件/天`, note: p.pacing.pacingAdvice }));
  d.products.filter((p) => p.urgentImageAlert).slice(0, 3).forEach((p) => alerts.push({ site: p.site, asin: p.asin, msku: p.msku, model: p.model, principal: p.principal, category: '主图Listing', title: `${p.msku} 在途货件 ${p.pacing.nextArrivalDay}天后到仓，抓紧完成图片/Listing`, note: `当前进度：${p.listingStatus.stage}` }));
  d.ads.campaigns.filter((c) => c.diag.d7.status === 'inefficient').slice(0, 3).forEach((c) => { const f = c.linkedAsins[0] || {}; alerts.push({ site: c.site, asin: f.asin || '', msku: f.msku || '', model: f.model || '', principal: c.principal, category: '广告调优', title: `排查低效活动「${c.name.slice(0, 32)}」`, note: c.diag.d7.advice }); });
  const a = alerts[idx]; if (!a) return;
  const p = a.asin ? findProd(`${a.site}:${a.asin}`) : null;
  const baseline = p ? { dailyVel: p.weightedVel, cvr: p.windows.d7.cvr, acos: p.metrics.acos, orderMargin: p.windows.d7.orderMargin, availStock: p.inventory.available, price: p.metrics.price } : null;
  const res = await fetch('/api/ops/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...a, date: todayStr(), baseline }) }).then((r) => r.json());
  if (res.opsStore) { state.opsStore = res.opsStore; render(); showToast('已加入今日事项！'); }
}

async function addPacingToTask(key) {
  const p = findProd(key); if (!p) return;
  const pc = computeDynamicPacing(p);
  const title = pc.hasGapBeforeArrival ? `${p.msku} 第${pc.firstStockoutDay}天断档，控速至 ${pc.safeTargetVel}件/天` : `${p.msku} 50天库存预警跟进 (${pc.pacingLabel})`;
  const baseline = { dailyVel: p.weightedVel, cvr: p.windows.d7.cvr, acos: p.metrics.acos, orderMargin: p.windows.d7.orderMargin, availStock: p.inventory.available, price: p.metrics.price };
  const res = await fetch('/api/ops/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date: todayStr(), site: p.site, asin: p.asin, msku: p.msku, model: p.model, principal: p.principal, category: '提价控速', title, note: pc.pacingAdvice, baseline }) }).then((r) => r.json());
  if (res.opsStore) { state.opsStore = res.opsStore; showToast(`已将 ${p.msku} 控速事项加入「每日事项」`); }
}

async function toggleTaskDone(id, checked) {
  const res = await fetch('/api/ops/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, status: checked ? 'done' : 'todo' }) }).then((r) => r.json());
  if (res.opsStore) { state.opsStore = res.opsStore; render(); }
}
async function saveTaskReview(id, reviewResult) {
  const res = await fetch('/api/ops/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, reviewResult }) }).then((r) => r.json());
  if (res.opsStore) { state.opsStore = res.opsStore; showToast('已保存复盘结论'); }
}
async function deleteTask(deleteId) {
  const res = await fetch('/api/ops/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ deleteId }) }).then((r) => r.json());
  if (res.opsStore) { state.opsStore = res.opsStore; render(); showToast('已删除'); }
}

async function saveListingField(key, patch) {
  const res = await fetch('/api/ops/listing-progress', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, patch }) }).then((r) => r.json());
  if (res.opsStore) {
    state.opsStore = res.opsStore;
    // Update in-memory product listingStatus immediately
    [state.us, state.ca].forEach((s) => s?.products.forEach((p) => {
      if (`${p.site}_${p.asin}` === key) {
        p.listingStatus = res.opsStore.listingProgress[key];
        p.urgentImageAlert = Boolean((p.shippedNoStock || p.futureWindow.isFuture2to7m) && p.pacing.nextArrivalDay !== null && p.pacing.nextArrivalDay <= 14 && p.listingStatus.stage !== 'ready');
      }
    }));
    render();
    showToast('已保存新品图片/Listing 进度');
  }
}

async function saveShipmentTransit(shipmentId, transitDays) {
  await fetch('/api/ops/shipment-override', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ shipmentId, transitDays: Number(transitDays) || 30 }) });
  showToast(`已更新货件 ${shipmentId} 为 ${transitDays} 天到达，正在重算50天预测...`);
  loadDualSite(false);
}

function switchAdDetailDays(dd) {
  state.adAsinDays = dd;
  loadDualSite(false, dd);
}
function jumpToAsinAds(key) {
  const [s] = key.split(':'); if (state.site !== 'ALL' && state.site !== s) state.site = s;
  state.tab = 'ads'; state.adSubTab = 'by_asin'; state.selectedAsinKey = key; render(); window.scrollTo({ top: 0, behavior: 'smooth' });
}
function jumpToSkuReview(key) {
  const [s] = key.split(':'); if (state.site !== 'ALL' && state.site !== s) state.site = s;
  state.tab = 'daily'; state.dailySub = 'review'; state.reviewSkuKey = key; render(); window.scrollTo({ top: 0, behavior: 'smooth' });
}
function copyRootNegates(seasonId, mode) {
  const sel = getActiveData().ads.rootNegateByType.find((r) => r.seasonId === seasonId); if (!sel) return;
  const set = new Set(sel.irrelevantRoots.map((r) => r.root));
  if (mode === 'all') sel.presetConflictRoots.forEach((r) => set.add(r.root));
  copyText([...set].join('\n'), `${sel.seasonName} 否定词根 (${set.size}个)`);
}
function exportRootNegatesCsv(seasonId) {
  const sel = getActiveData().ads.rootNegateByType.find((r) => r.seasonId === seasonId); if (!sel) return;
  downloadCsv(`goose-root-negate-${seasonId}-${state.site}.csv`, ['ProductType', 'NegativeRoot', 'MatchType', 'Reason', 'HitTerms', 'WastedSpend', 'SampleQueries'],
    sel.irrelevantRoots.map((r) => [sel.seasonName, r.root, 'negativePhrase', r.reasonType, r.termCount, r.spends, (r.sampleQueries || []).join(' | ')]));
}
function copyExpansionPool() {
  const d = getActiveData();
  const pool = (state.expSubTab === 'head' ? d.ads.expansionPool.headTerms : d.ads.expansionPool.longTailTerms)
    .filter((t) => (state.expSeasonFilter === 'all' || t.seasonId === state.expSeasonFilter) && (!state.expOnlyNewExact || !t.alreadyExact));
  copyText(pool.map((t) => t.query).join('\n'), `${state.expSubTab === 'head' ? '高转化大词' : '高转化长尾词'} (${pool.length}条)`);
}
function exportExpansionCsv() {
  const d = getActiveData();
  const pool = (state.expSubTab === 'head' ? d.ads.expansionPool.headTerms : d.ads.expansionPool.longTailTerms)
    .filter((t) => (state.expSeasonFilter === 'all' || t.seasonId === state.expSeasonFilter) && (!state.expOnlyNewExact || !t.alreadyExact));
  downloadCsv(`goose-expand-${state.expSubTab}-${state.site}.csv`, ['Site', 'Season', 'Owner', 'Keyword', 'Type', 'MatchType', 'SuggestedBid', 'Orders', 'CVR(%)', 'ACoS(%)', 'ValidatedModels'],
    pool.map((t) => [t.site, t.seasonName, t.principal, t.query, t.kind, 'exact', t.suggestedBid, t.orders, t.cvr, t.acos, (t.hitModels || []).join('|')]));
}
function exportProfitCsv() {
  const d = getActiveData();
  const rows = d.products.filter((p) => state.profitScope === 'future_2_7m' ? (p.futureWindow.isFuture2to7m || p.shippedNoStock) : state.profitScope === 'future_3_7m' ? (p.futureWindow.isFuture3to7m || p.shippedNoStock) : state.profitScope === 'recent_90d' ? p.ageDays <= 90 : true);
  downloadCsv(`goose-new-profit-${state.site}.csv`, ['Site', 'MSKU', 'ASIN', 'Owner', 'Season', 'Grade', '7dVol', '7dOrderMargin(%)', '14dOrderMargin(%)', '30dVol', '30dOrderProfit', '30dOrderMargin(%)', '30dCVR(%)', 'Avail', 'Inbound', 'PacingStatus'],
    rows.map((p) => [p.site, p.msku, p.asin, p.principal, p.seasonName, p.newGrade.label, p.windows.d7.vol, p.windows.d7.orderMargin, p.windows.d14.orderMargin, p.windows.d30.vol, p.windows.d30.orderProfit, p.windows.d30.orderMargin, p.windows.d30.cvr, p.inventory.available, p.inventory.inbound, p.pacing.pacingLabel]));
}

// ==================== GLOBAL EVENTS ====================
document.querySelectorAll('#siteSwitcher button').forEach((b) => b.addEventListener('click', () => { state.site = b.dataset.site; state.selectedAsinKey = ''; render(); }));
document.querySelectorAll('#mainTabs button').forEach((b) => b.addEventListener('click', () => { state.tab = b.dataset.tab; render(); }));
document.getElementById('ownerFilter').addEventListener('change', (e) => { state.owner = e.target.value; state.selectedAsinKey = ''; render(); });
document.getElementById('refreshBtn').addEventListener('click', () => loadDualSite(true));
document.getElementById('closeDrawerBtn').addEventListener('click', closeDrawer);
document.getElementById('skuDrawer').addEventListener('click', (e) => { if (e.target.id === 'skuDrawer') closeDrawer(); });
document.getElementById('imgLightbox').addEventListener('click', () => document.getElementById('imgLightbox').classList.remove('open'));

loadDualSite(false);
