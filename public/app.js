// GooseOps Live Local Web App Frontend (US + CA Dual-Site, Lingxing Order-Profit, ASIN -> AdGroup Diagnostics, Product-Type Collections)
const FX_CAD_TO_USD = 0.73;

const state = {
  us: null,
  ca: null,
  days: 30,
  site: 'US', // 'US' | 'CA' | 'ALL'
  tab: 'ads', // 'ads' | 'products' | 'overview' | 'calendar'
  adSubTab: 'by_asin', // 'by_asin' | 'by_type' | 'terms'
  selectedAsinKey: '',
  adAsinSeason: 'all',
  adAsinStatus: 'all',
  adAsinQuery: '',
  adDetailTermTab: 'negate',
  selectedTypeId: 'spring',
  typePoolFilter: 'all',
  termBucket: 'cross_season',
  termQuery: '',
  newDays: 90,
  excludeRefurb: true,
  prodSeason: 'all',
  prodQuad: 'all',
  prodQuery: '',
  prodSort: 'vol',
  drawerKey: null,
  simCost: 0, simSea: 0, simAir: 0, simProdDays: 12, simSeaDays: 28, simAirDays: 10,
};

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmtMoney(v, sym = '$') {
  const n = Number(v || 0);
  return `${n < 0 ? '-' : ''}${sym}${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function fmtInt(v) { return Math.round(Number(v || 0)).toLocaleString('en-US'); }
function fmtPct(v) { return (v == null || Number(v) >= 999) ? '无单' : `${Number(v).toFixed(1)}%`; }
function imgUrl(url) { return url ? url.replace('_SL75_', '_SL200_') : ''; }
function imgTag(url, alt, size = 44) {
  const src = imgUrl(url);
  if (src) return `<img src="${esc(src)}" alt="${esc(alt)}" class="thumb" style="width:${size}px;height:${size}px" loading="lazy" />`;
  return `<div class="thumb-ph" style="width:${size}px;height:${size}px">鹅服</div>`;
}
function siteBadge(site) {
  return site === 'CA'
    ? '<span class="badge badge-danger" style="padding:1px 6px;font-size:11px">CA</span>'
    : '<span class="badge badge-info" style="padding:1px 6px;font-size:11px">US</span>';
}
function toneBadge(t) { return t === 'danger' ? 'badge-danger' : t === 'warning' ? 'badge-warning' : t === 'success' ? 'badge-success' : t === 'info' ? 'badge-info' : 'badge-neutral'; }
function statusBadge(st, lbl) {
  const c = st === 'bleeding' ? 'badge-danger' : st === 'budget_capped' ? 'badge-success' : st === 'optimize' ? 'badge-warning' : st === 'scale' ? 'badge-info' : 'badge-neutral';
  return `<span class="badge ${c}">${esc(lbl)}</span>`;
}
function quadBadge(q, lbl) {
  const m = { star: 'badge-success', optimize_ad: 'badge-warning', fix_listing: 'badge-info', sunset: 'badge-danger', new_launch: 'badge-teal' };
  return `<span class="badge ${m[q] || 'badge-neutral'}">${esc(lbl)}</span>`;
}
function restockBadge(a, lbl) {
  const m = { reorder_sea: 'badge-success', reorder_air: 'badge-warning', cutoff_stop: 'badge-danger', clearance: 'badge-danger', optimize_ad_first: 'badge-warning', fix_first: 'badge-info', healthy: 'badge-teal' };
  return `<span class="badge ${m[a] || 'badge-neutral'}">${esc(lbl)}</span>`;
}
function miniStat(lbl, val, cls = '') {
  return `<div class="mini-stat"><div class="lbl">${lbl}</div><div class="val tnum ${cls}">${val}</div></div>`;
}
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.classList.add('show');
  clearTimeout(window._tt); window._tt = setTimeout(() => el.classList.remove('show'), 2400);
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

async function loadDualSite(forceRefresh = false) {
  const root = document.getElementById('appRoot');
  const btn = document.getElementById('refreshBtn');
  btn.disabled = true; btn.textContent = '⏳ 同步中...';
  root.innerHTML = '<div class="card loading-box"><div class="spinner"></div><div>正在从领星 OpenMCP 只读同步 US (5845) + CA (5846) 订单利润、广告组与搜索词数据...</div></div>';
  try {
    const q = `days=${state.days}&gooseOnly=1${forceRefresh ? '&refresh=1' : ''}`;
    const [usRes, caRes] = await Promise.all([
      fetch(`/api/workbench?sid=5845&${q}`).then((r) => r.json()),
      fetch(`/api/workbench?sid=5846&${q}`).then((r) => r.json()),
    ]);
    if (usRes.error) throw new Error(usRes.error);
    if (caRes.error) throw new Error(caRes.error);
    state.us = normalizeLive(usRes);
    state.ca = normalizeLive(caRes);
    render();
    showToast(forceRefresh ? '已完成美加双站实时同步！' : '已加载美加双站数据');
  } catch (err) {
    root.innerHTML = `<div class="card card-pad"><h3 class="text-danger">加载领星数据失败</h3><p>${esc(err.message)}</p><p class="subtext">请确认 .env 中 LINGXING_MCP_KEY 已配置且网络可访问 openmcp.lingxing.com</p></div>`;
  } finally {
    btn.disabled = false; btn.textContent = '🔄 实时同步领星';
  }
}

function normalizeLive(d) {
  const sym = d.shop.currency === 'CAD' ? 'CA$' : '$';
  return { ...d, sym };
}

function getActiveData() {
  if (state.site === 'US') return state.us;
  if (state.site === 'CA') return state.ca;
  const us = state.us, ca = state.ca, fx = FX_CAD_TO_USD;
  const products = [...us.products, ...ca.products];
  const byAsin = [...us.ads.byAsin, ...ca.ads.byAsin].sort((a, b) => (b.totalSpend * (b.site === 'CA' ? fx : 1)) - (a.totalSpend * (a.site === 'CA' ? fx : 1)));
  const terms = [...us.ads.terms, ...ca.ads.terms];

  const tMap = new Map();
  for (const src of [us.ads.byProductType, ca.ads.byProductType]) {
    const siteTag = src === ca.ads.byProductType ? 'CA' : 'US';
    const mul = siteTag === 'CA' ? fx : 1;
    for (const pt of src) {
      if (!tMap.has(pt.seasonId)) {
        tMap.set(pt.seasonId, {
          ...pt, asinCount: 0, totalSpend: 0, totalSales: 0, totalOrders: 0, asins: [],
          cMap: new Map(), nMap: new Map(), hMap: new Map(), rMap: new Map(),
        });
      }
      const m = tMap.get(pt.seasonId);
      m.asinCount += pt.asinCount; m.totalSpend += pt.totalSpend * mul; m.totalSales += pt.totalSales * mul; m.totalOrders += pt.totalOrders;
      pt.asins.forEach((a) => m.asins.push({ ...a, site: siteTag }));
      pt.crossSeasonNegates.forEach((x) => {
        const k = x.query.toLowerCase();
        if (!m.cMap.has(k)) m.cMap.set(k, { ...x, spends: 0, clicks: 0, orders: 0, hitModels: new Set() });
        const e = m.cMap.get(k); e.spends += x.spends * mul; e.clicks += x.clicks; e.orders += x.orders;
        (x.hitModels || []).forEach((hm) => e.hitModels.add(`${siteTag}:${hm}`));
      });
      pt.unifiedNegatePool.forEach((x) => {
        const k = x.query.toLowerCase();
        if (!m.nMap.has(k)) m.nMap.set(k, { ...x, spends: 0, clicks: 0, orders: 0, hitModels: new Set() });
        const e = m.nMap.get(k); e.spends += x.spends * mul; e.clicks += x.clicks; e.orders += x.orders;
        (x.hitModels || []).forEach((hm) => e.hitModels.add(`${siteTag}:${hm}`));
      });
      pt.unifiedHarvestPool.forEach((x) => {
        const k = x.query.toLowerCase();
        if (!m.hMap.has(k)) m.hMap.set(k, { ...x, orders: 0, hitModels: new Set() });
        const e = m.hMap.get(k); e.orders += x.orders;
        (x.hitModels || []).forEach((hm) => e.hitModels.add(`${siteTag}:${hm}`));
      });
      pt.proactiveRoots.forEach((r) => {
        if (!m.rMap.has(r.root)) m.rMap.set(r.root, { ...r, burnedSpend: 0 });
        m.rMap.get(r.root).burnedSpend += r.burnedSpend * mul;
      });
    }
  }
  const byProductType = [...tMap.values()].map((m) => ({
    ...m,
    totalSpend: Math.round(m.totalSpend * 100) / 100,
    totalSales: Math.round(m.totalSales * 100) / 100,
    acos: m.totalSales > 0 ? Math.round((m.totalSpend / m.totalSales) * 1000) / 10 : 999,
    crossSeasonNegates: [...m.cMap.values()].map((x) => ({ ...x, spends: Math.round(x.spends * 100) / 100, hitModels: [...x.hitModels] })).sort((a, b) => b.spends - a.spends),
    proactiveRoots: [...m.rMap.values()].map((x) => ({ ...x, burnedSpend: Math.round(x.burnedSpend * 100) / 100 })).sort((a, b) => b.burnedSpend - a.burnedSpend),
    unifiedNegatePool: [...m.nMap.values()].map((x) => ({ ...x, spends: Math.round(x.spends * 100) / 100, hitModels: [...x.hitModels] })).sort((a, b) => (b.isCrossSeason ? 1 : 0) - (a.isCrossSeason ? 1 : 0) || b.spends - a.spends),
    unifiedHarvestPool: [...m.hMap.values()].map((x) => ({ ...x, hitModels: [...x.hitModels] })).sort((a, b) => b.orders - a.orders),
  })).sort((a, b) => b.totalSpend - a.totalSpend);

  const totalSales = Math.round((us.kpis.totalSales + ca.kpis.totalSales * fx) * 100) / 100;
  const totalProfit = Math.round((us.kpis.totalProfit + ca.kpis.totalProfit * fx) * 100) / 100;
  const totalSpend = Math.round((us.kpis.totalSpend + ca.kpis.totalSpend * fx) * 100) / 100;
  const totalVolume = us.kpis.totalVolume + ca.kpis.totalVolume;

  return {
    shop: { alias: 'Giga-US + Giga-CA (美加合并折算USD)', country: 'ALL', currency: 'USD' },
    sym: '$', dateRange: us.dateRange,
    kpis: {
      skuCount: us.kpis.skuCount + ca.kpis.skuCount, newSkuCount: us.kpis.newSkuCount + ca.kpis.newSkuCount,
      totalSales, totalProfit, avgMargin: totalSales > 0 ? Math.round((totalProfit / totalSales) * 1000) / 10 : 0,
      totalSpend, tacos: totalSales > 0 ? Math.round((totalSpend / totalSales) * 1000) / 10 : 0,
      totalVolume, avgCvr: Math.round(((us.kpis.avgCvr * us.kpis.totalVolume + ca.kpis.avgCvr * ca.kpis.totalVolume) / Math.max(1, totalVolume)) * 10) / 10,
      reorderUrgentCount: us.kpis.reorderUrgentCount + ca.kpis.reorderUrgentCount,
      clearanceCount: us.kpis.clearanceCount + ca.kpis.clearanceCount, starCount: us.kpis.starCount + ca.kpis.starCount,
    },
    seasonOverview: us.seasonOverview.map((s, i) => {
      const c = ca.seasonOverview[i] || {};
      return { ...s, skuCount: s.skuCount + (c.skuCount || 0), totalSales: Math.round((s.totalSales + (c.totalSales || 0) * fx) * 100) / 100, totalStock: s.totalStock + (c.totalStock || 0), urgentReorder: s.urgentReorder + (c.urgentReorder || 0), clearanceCount: s.clearanceCount + (c.clearanceCount || 0), newCount: s.newCount + (c.newCount || 0) };
    }),
    priorityFeed: [...us.priorityFeed.map((f) => ({ ...f, site: 'US' })), ...ca.priorityFeed.map((f) => ({ ...f, site: 'CA' }))].slice(0, 10),
    products,
    ads: {
      summary: {
        totalTerms: us.ads.summary.totalTerms + ca.ads.summary.totalTerms,
        totalOrders: us.ads.summary.totalOrders + ca.ads.summary.totalOrders,
        negateWastedSpend: Math.round((us.ads.summary.negateWastedSpend + ca.ads.summary.negateWastedSpend * fx) * 100) / 100,
        harvestCount: us.ads.summary.harvestCount + ca.ads.summary.harvestCount,
        crossSeasonCount: us.ads.summary.crossSeasonCount + ca.ads.summary.crossSeasonCount,
        asinCount: byAsin.length,
        adGroupCount: us.ads.summary.adGroupCount + ca.ads.summary.adGroupCount,
        outOfBudgetGroupCount: us.ads.summary.outOfBudgetGroupCount + ca.ads.summary.outOfBudgetGroupCount,
        bleedingGroupCount: us.ads.summary.bleedingGroupCount + ca.ads.summary.bleedingGroupCount,
      },
      byAsin, byProductType, terms, ngrams: us.ads.ngrams,
    },
  };
}

function render() {
  if (!state.us || !state.ca) return;
  const d = getActiveData();
  document.getElementById('headerSub').textContent =
    `${d.shop.alias} · 周期 ${d.dateRange.startDate} ~ ${d.dateRange.endDate} · 毛利口径：领星订单利润报表`;

  document.querySelectorAll('#siteSwitcher button').forEach((b) => b.classList.toggle('active', b.dataset.site === state.site));
  document.querySelectorAll('#mainTabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.tab));

  const root = document.getElementById('appRoot');
  if (state.tab === 'ads') root.innerHTML = renderAdsTab(d);
  else if (state.tab === 'products') root.innerHTML = renderProductsTab(d);
  else if (state.tab === 'overview') root.innerHTML = renderOverviewTab(d);
  else root.innerHTML = renderCalendarTab(d);
}

function renderAdsTab(d) {
  const s = d.ads.summary, sym = d.sym;
  const totSpend = d.ads.byAsin.reduce((acc, a) => acc + a.totalSpend * (state.site === 'ALL' && a.site === 'CA' ? FX_CAD_TO_USD : 1), 0);
  const totSales = d.ads.byAsin.reduce((acc, a) => acc + a.totalSales * (state.site === 'ALL' && a.site === 'CA' ? FX_CAD_TO_USD : 1), 0);
  const acos = totSales > 0 ? (totSpend / totSales * 100) : 0;

  return `
    <div class="grid grid-4 mb-4">
      <div class="card card-pad"><div class="subtext">在投鹅服 ASIN / 广告组</div><div class="kpi-val tnum">${s.asinCount} <span class="subtext">ASIN · <b class="text-teal">${s.adGroupCount}</b> 组</span></div><div class="subtext mt-2">精准归因每个产品的 SP/SB 广告组</div></div>
      <div class="card card-pad"><div class="subtext">广告花费 / 综合 ACoS</div><div class="kpi-val tnum">${fmtMoney(totSpend, sym)} <span class="badge ${acos <= 25 ? 'badge-success' : 'badge-warning'}">ACoS ${acos.toFixed(1)}%</span></div><div class="subtext mt-2">广告单 <b>${fmtInt(s.totalOrders)}</b> · 搜索词样本 ${s.totalTerms} 条</div></div>
      <div class="card card-pad" style="border-left:4px solid var(--danger)"><div class="fw-bold text-danger">🛑 急需止血 / 跨季无关词</div><div class="kpi-val tnum text-danger">${s.bleedingGroupCount} <span class="subtext">高耗组 · <b class="text-danger">${s.crossSeasonCount}</b> 跨季词</span></div><div class="subtext mt-2">待否词白花 <b class="text-danger tnum">${fmtMoney(s.negateWastedSpend, sym)}</b></div></div>
      <div class="card card-pad" style="border-left:4px solid var(--success)"><div class="fw-bold text-success">⚡ 盈利加量机会</div><div class="kpi-val tnum text-success">${s.outOfBudgetGroupCount} <span class="subtext">超预算盈利组 · <b class="text-success">${s.harvestCount}</b> 好词</span></div><div class="subtext mt-2">盈利组加预算 + 提精准词放量</div></div>
    </div>
    <div class="flex-between mb-4">
      <div class="seg-group" style="background:#fff">
        <button class="seg-btn ${state.adSubTab === 'by_asin' ? 'active' : ''}" onclick="state.adSubTab='by_asin';render()">🔍 按 ASIN 看广告组 & 诊断 (${s.asinCount})</button>
        <button class="seg-btn ${state.adSubTab === 'by_type' ? 'active' : ''}" onclick="state.adSubTab='by_type';render()">📦 按产品类型集合 · 统一投否词 (${d.ads.byProductType.length})</button>
        <button class="seg-btn ${state.adSubTab === 'terms' ? 'active' : ''}" onclick="state.adSubTab='terms';render()">🧬 N-gram & 全量搜索词 (${d.ads.terms.length})</button>
      </div>
      <div class="subtext">💡 先在「按产品类型集合」全系否掉跨季无关词，再进「按 ASIN」逐组调预算/竞价</div>
    </div>
    ${state.adSubTab === 'by_asin' ? renderAdsByAsin(d) : state.adSubTab === 'by_type' ? renderAdsByType(d) : renderAdsTerms(d)}
  `;
}

function renderAdsByAsin(d) {
  const q = state.adAsinQuery.trim().toLowerCase();
  const filtered = d.ads.byAsin.filter((a) => {
    if (state.adAsinSeason !== 'all' && a.seasonId !== state.adAsinSeason) return false;
    if (state.adAsinStatus !== 'all' && a.status !== state.adAsinStatus) return false;
    if (q && !`${a.asin} ${a.model} ${a.msku} ${a.title} ${a.seasonName}`.toLowerCase().includes(q)) return false;
    return true;
  });
  let sel = filtered.find((a) => `${a.site}:${a.asin}` === state.selectedAsinKey) || filtered[0] || null;
  if (sel) state.selectedAsinKey = `${sel.site}:${sel.asin}`;

  const sc = {}; d.ads.byAsin.forEach((a) => { sc[a.seasonId] = (sc[a.seasonId] || 0) + 1; });
  const sOpts = `<option value="all">全部产品类型 (${d.ads.byAsin.length})</option>` +
    d.seasonOverview.filter((s) => sc[s.id]).map((s) => `<option value="${s.id}" ${state.adAsinSeason === s.id ? 'selected' : ''}>${esc(s.name)} (${sc[s.id]})</option>`).join('');

  const listHtml = filtered.map((a) => {
    const k = `${a.site}:${a.asin}`;
    const sym = a.currency === 'CAD' ? 'CA$' : '$';
    return `<div class="asin-item ${sel && k === `${sel.site}:${sel.asin}` ? 'active' : ''}" onclick="state.selectedAsinKey='${k}';render()">
      ${imgTag(a.image, a.asin, 42)}
      <div style="min-width:0;flex:1">
        <div class="flex-between">
          <div class="flex-wrap">${state.site === 'ALL' ? siteBadge(a.site) : ''}<b>${esc(a.model || a.asin)}</b></div>
          <b class="tnum">${fmtMoney(a.totalSpend, sym)}</b>
        </div>
        <div class="flex-between subtext" style="margin-top:2px">
          <span>${esc(a.asin)} · ${esc(a.seasonName)}</span>
          <span class="tnum fw-bold ${a.acos > a.breakEvenAcos ? 'text-danger' : 'text-success'}">ACoS ${fmtPct(a.acos)}</span>
        </div>
        <div class="flex-between" style="margin-top:6px">
          <span class="subtext"><b>${a.adGroupCount}</b> 广告组${a.outOfBudgetCount > 0 ? ` · <b class="text-success">${a.outOfBudgetCount}超预算</b>` : ''}</span>
          ${statusBadge(a.status, a.statusLabel)}
        </div>
      </div>
    </div>`;
  }).join('') || '<div class="card-pad subtext" style="text-align:center">无匹配 ASIN</div>';

  let detail = '<div class="card card-pad subtext" style="text-align:center;padding:48px">请选择左侧 ASIN</div>';
  if (sel) {
    const a = sel, sym = a.currency === 'CAD' ? 'CA$' : '$';
    const showNeg = state.adDetailTermTab === 'negate';
    const tList = showNeg ? a.negateTerms : a.harvestTerms;
    detail = `<div class="space-y">
      <div class="card card-pad">
        <div class="flex-between" style="align-items:flex-start">
          <div style="display:flex;gap:14px;flex:1;min-width:0">
            <div style="cursor:zoom-in" onclick="openLightbox('${esc(a.image)}','${esc((a.model || a.asin) + ' · ' + a.seasonName)}')">${imgTag(a.image, a.asin, 74)}</div>
            <div style="min-width:0;flex:1">
              <div class="flex-wrap">${siteBadge(a.site)}<span style="font-size:16px;font-weight:800">${esc(a.model || a.asin)}</span><span class="badge badge-neutral">${esc(a.asin)}</span><span class="badge badge-teal">${esc(a.seasonName)}</span>${statusBadge(a.status, a.statusLabel)}</div>
              <div class="subtext mt-2">${esc(a.title)}</div>
              <div class="flex-wrap subtext mt-2 tnum"><span>售价 <b>${fmtMoney(a.price, sym)}</b></span><span>订单毛利率 <b class="text-teal">${a.grossMargin.toFixed(1)}%</b></span><span>盈亏线 ACoS <b>${a.breakEvenAcos}%</b></span><span>FBA可售 <b>${fmtInt(a.availableStock)}件</b></span></div>
            </div>
          </div>
          <div class="flex-wrap">
            <button class="btn btn-teal" onclick="openDrawer('${a.site}:${a.asin}')">📦 新品主图与返单</button>
            <a class="btn btn-soft" href="${esc(a.amazonUrl)}" target="_blank">Amazon ↗</a>
          </div>
        </div>
        <div class="grid grid-6 mt-3">
          ${miniStat('广告花费', fmtMoney(a.totalSpend, sym))}
          ${miniStat('广告销售额', fmtMoney(a.totalSales, sym))}
          ${miniStat('广告订单', `${a.totalOrders}单`)}
          ${miniStat('综合 ACoS', fmtPct(a.acos), a.acos > a.breakEvenAcos ? 'text-danger' : 'text-success')}
          ${miniStat('广告 CVR', `${a.cvr.toFixed(1)}%`)}
          ${miniStat('平均 CPC', fmtMoney(a.cpc, sym))}
        </div>
      </div>

      <div class="card card-pad">
        <div class="flex-between mb-4" style="margin-bottom:10px">
          <h3 style="margin:0;font-size:14px">⚡ 一目了然 · 该 ASIN 优先优化动作</h3>
          <button class="btn btn-soft" onclick="jumpToProductType('${a.seasonId}')">查看【${esc(a.seasonName)}】全系统一投否词 →</button>
        </div>
        <div class="space-y" style="margin-top:0">
          ${a.recommendations.map((r, i) => `<div class="rec-box rec-${r.tone}"><span class="rec-num">${i + 1}</span><div><b>[${esc(r.tag)}]</b> ${esc(r.text)}</div></div>`).join('')}
        </div>
      </div>

      <div class="card" style="overflow:hidden">
        <div class="card-head"><div><h3>📊 该 ASIN 下各个广告组明细与优化建议（${a.adGroups.length} 组）</h3><div class="subtext">对照单品盈亏线 ACoS (${a.breakEvenAcos}%) 与预算受限状态</div></div></div>
        <div class="table-wrap"><table class="clean-table">
          <thead><tr><th>广告组 / 活动 / 类型</th><th>点击 / 曝光 / CTR</th><th>花费 / CPC</th><th>订单 / 销售额 / CVR</th><th>ACoS</th><th>一目了然优化建议</th></tr></thead>
          <tbody>${a.adGroups.map((g) => `<tr>
            <td style="max-width:250px"><div class="fw-bold">${esc(g.adGroupName)}</div><div class="subtext">${esc(g.campaignName)}</div><div class="flex-wrap mt-2"><span class="badge badge-neutral">${esc(g.sponsoredType)}·${esc(g.targetingType)}</span>${g.isOutOfBudget ? '<span class="badge badge-warning">⚡ 超出预算</span>' : ''}${g.state === 'paused' ? '<span class="badge badge-neutral">已暂停</span>' : ''}</div></td>
            <td class="tnum"><b>${fmtInt(g.clicks)} 点击</b><div class="subtext">${fmtInt(g.impressions)}曝 · CTR ${g.ctr}%</div></td>
            <td class="tnum"><b>${fmtMoney(g.spends, sym)}</b><div class="subtext">CPC ${fmtMoney(g.cpc, sym)}</div></td>
            <td class="tnum"><b>${g.orders}单</b> (${fmtMoney(g.sales, sym)})<div class="subtext">CVR ${g.cvr}% · 直出${g.directOrders}</div></td>
            <td class="tnum"><b class="${g.acos > a.breakEvenAcos ? 'text-danger' : 'text-success'}">${fmtPct(g.acos)}</b><div class="subtext">盈亏 ${a.breakEvenAcos}%</div></td>
            <td style="min-width:230px"><div style="margin-bottom:4px"><span class="badge ${toneBadge(g.actionTone)}">${esc(g.actionTag)}</span></div><div>${esc(g.actionAdvice)}</div></td>
          </tr>`).join('')}</tbody>
        </table></div>
      </div>

      <div class="card" style="overflow:hidden">
        <div class="card-head">
          <div class="flex-wrap">
            <button class="btn ${showNeg ? 'btn-danger' : 'btn-outline'}" onclick="state.adDetailTermTab='negate';render()">🚫 待否词/控耗 (${a.negateTerms.length})</button>
            <button class="btn ${!showNeg ? 'btn-primary' : 'btn-outline'}" onclick="state.adDetailTermTab='harvest';render()">🎯 优质可投词 (${a.harvestTerms.length})</button>
          </div>
          <div class="flex-wrap">
            <button class="btn btn-outline" onclick="copyAsinTerms('${a.site}:${a.asin}',${showNeg})">📋 复制词表</button>
            <button class="btn btn-primary" onclick="exportAsinTermsCsv('${a.site}:${a.asin}',${showNeg})">⬇ 导出 CSV</button>
          </div>
        </div>
        <div class="table-wrap"><table class="clean-table">
          <thead><tr><th>搜索词</th><th>所在广告组</th><th>花费 / 点击</th><th>订单 / CVR</th><th>ACoS</th><th>建议</th></tr></thead>
          <tbody>${tList.length ? tList.map((t) => `<tr>
            <td><b>${esc(t.query)}</b> ${t.bucket === 'cross_season' ? `<span class="badge badge-danger">跨季·${esc(t.querySeasonName)}</span>` : ''}${t.isCoreRelevantTerm && showNeg ? '<span class="badge badge-warning">本品核心词·慎否</span>' : ''}<div class="subtext">${esc((t.reasons || [])[0] || '')}</div></td>
            <td class="subtext">${esc(t.adGroupName || t.campaignName)}</td>
            <td class="tnum fw-bold">${fmtMoney(t.spends, sym)} (${t.clicks}点)</td>
            <td class="tnum"><b>${t.orders}</b>单 · ${t.cvr}%</td>
            <td class="tnum fw-bold ${t.acos > a.breakEvenAcos ? 'text-danger' : 'text-success'}">${fmtPct(t.acos)}</td>
            <td><span class="badge ${t.bucket === 'cross_season' ? 'badge-danger' : showNeg ? (t.isCoreRelevantTerm ? 'badge-warning' : 'badge-danger') : 'badge-success'}">${esc(t.actionLabel)}</span></td>
          </tr>`).join('') : '<tr><td colspan="6" class="subtext" style="text-align:center;padding:24px">暂无记录</td></tr>'}</tbody>
        </table></div>
      </div>
    </div>`;
  }

  return `<div class="master-detail">
    <div class="card asin-list-wrap">
      <div style="padding:12px;background:var(--subtle);border-bottom:1px solid var(--border)" class="space-y">
        <input class="input-ctl" style="width:100%" value="${esc(state.adAsinQuery)}" oninput="state.adAsinQuery=this.value;render()" placeholder="搜 ASIN / 款式号(如 HM100129)..." />
        <select class="input-ctl" style="width:100%;margin-top:8px" onchange="state.adAsinSeason=this.value;render()">${sOpts}</select>
        <div class="flex-wrap" style="margin-top:8px">${[['all','全部'],['bleeding','🛑 止血'],['budget_capped','⚡ 超预算'],['optimize','🟡 降价'],['scale','🚀 扩量']].map(([k,l])=>`<button class="btn ${state.adAsinStatus===k?'btn-primary':'btn-outline'}" style="padding:3px 8px" onclick="state.adAsinStatus='${k}';render()">${l}</button>`).join('')}</div>
      </div>
      <div class="asin-list-scroll">${listHtml}</div>
    </div>
    <div>${detail}</div>
  </div>`;
}

function renderAdsByType(d) {
  const types = d.ads.byProductType;
  let sel = types.find((t) => t.seasonId === state.selectedTypeId) || types[0];
  if (sel) state.selectedTypeId = sel.seasonId;
  if (!sel) return '<div class="card card-pad subtext">暂无数据</div>';
  const sym = d.sym;
  const strictNegs = sel.unifiedNegatePool.filter((x) => !x.isCoreRelevantTerm);
  const coreBids = sel.unifiedNegatePool.filter((x) => x.isCoreRelevantTerm);
  const shownNegs = state.typePoolFilter === 'strict' ? strictNegs : state.typePoolFilter === 'core' ? coreBids : sel.unifiedNegatePool;

  return `<div class="space-y">
    <div class="flex-wrap">${types.map((t) => `<button class="type-pill ${t.seasonId === sel.seasonId ? 'active' : ''}" onclick="state.selectedTypeId='${t.seasonId}';render()">
      <div class="flex-wrap"><b>${esc(t.seasonName)}</b>${t.crossSeasonNegates.length ? `<span class="badge badge-danger" style="font-size:11px;padding:1px 6px">跨季 ${t.crossSeasonNegates.length}</span>` : ''}</div>
      <div style="font-size:11px;opacity:.85;margin-top:3px" class="tnum">${t.asinCount}款 · ${fmtMoney(t.totalSpend, sym)} · 否${t.unifiedNegatePool.length}/投${t.unifiedHarvestPool.length}</div>
    </button>`).join('')}</div>

    <div class="card card-pad">
      <div class="flex-between">
        <div>
          <h2 style="margin:0;font-size:16px">${esc(sel.seasonName)} · ASIN 集合统一投词 / 否词中心 (${sel.asinCount} 款)</h2>
          <div class="subtext mt-2 tnum">花费 <b>${fmtMoney(sel.totalSpend, sym)}</b> · 订单 <b>${sel.totalOrders}</b> · 综合 ACoS <b>${fmtPct(sel.acos)}</b>（均盈亏线 ${sel.avgBreakEvenAcos}%）</div>
        </div>
        <div class="flex-wrap">
          <button class="btn btn-danger" onclick="exportTypeNegCsv('${sel.seasonId}')">⬇ 导出本品类统一否词 CSV</button>
          <button class="btn btn-primary" onclick="exportTypeHarvCsv('${sel.seasonId}')">⬇ 导出本品类优质投词 CSV</button>
        </div>
      </div>
      <div class="flex-wrap mt-3">${sel.asins.slice(0, 24).map((x) => `<button class="btn btn-soft" style="border-radius:99px;padding:3px 10px" onclick="jumpToAsinAds('${x.site || (state.site === 'CA' ? 'CA' : 'US')}:${x.asin}')">${esc(x.model || x.asin)}</button>`).join('')}</div>
    </div>

    <div class="card card-pad" style="border-left:4px solid var(--danger)">
      <div class="flex-between mb-4" style="margin-bottom:10px">
        <div><h3 style="margin:0;color:#991B1B">🔥 跨季节「完全不相关词」一键全系否定（针对【${esc(sel.seasonName)}】全部 ASIN）</h3><div class="subtext">拦截互斥季节词（如春季款跑出 winter / christmas / halloween），并附新品前置词组否定词根</div></div>
        <div class="flex-wrap">
          ${sel.crossSeasonNegates.length ? `<button class="btn btn-danger" onclick="copyTypeCross('${sel.seasonId}')">📋 复制实测跨季词 (${sel.crossSeasonNegates.length})</button>` : ''}
          ${!sel.isEvergreen ? `<button class="btn btn-soft" onclick="copyTypeRoots('${sel.seasonId}')">📋 一键复制全系前置否定词根 (${sel.proactiveRoots.length})</button>` : ''}
        </div>
      </div>
      ${sel.crossSeasonNegates.length
        ? `<div class="table-wrap"><table class="clean-table"><thead><tr><th>已跑出跨季无关词</th><th>错配季节</th><th>命中款式</th><th>合计浪费</th><th>点/单</th><th>建议方式</th></tr></thead><tbody>${sel.crossSeasonNegates.map((x) => `<tr><td class="fw-bold text-danger">${esc(x.query)}</td><td><span class="badge badge-danger">属 ${esc(x.querySeasonName)}</span></td><td class="subtext">${esc((x.hitModels || []).join(', '))}</td><td class="tnum fw-bold text-danger">${fmtMoney(x.spends, sym)}</td><td class="tnum">${x.clicks}点/${x.orders}单</td><td><span class="badge badge-danger">${esc(x.matchTypeSuggest)}</span></td></tr>`).join('')}</tbody></table></div>`
        : `<div class="rec-box rec-success">✅ 近 ${state.days} 天暂未检测到【${esc(sel.seasonName)}】跑出明显跨季烧钱词；建议仍将下方前置跨季词根提前加入词组否定。</div>`}
      ${!sel.isEvergreen ? `<div class="mt-3"><div class="fw-bold" style="margin-bottom:6px">🛡️ 推荐全系前置「词组否定」的互斥季节词根（红底 = 近${state.days}天已实际烧钱）：</div><div class="flex-wrap">${sel.proactiveRoots.slice(0, 30).map((r) => `<span class="root-chip ${r.burnedSpend > 0 ? 'burned' : ''}">${esc(r.root)} <span style="opacity:.75">(${esc(r.fromSeasonName)}${r.burnedSpend > 0 ? `·已烧${fmtMoney(r.burnedSpend, sym)}` : ''})</span></span>`).join('')}</div></div>` : ''}
    </div>

    <div class="grid grid-2">
      <div class="card" style="overflow:hidden">
        <div class="card-head">
          <div><h3>🚫 本品类统一否词 & 控耗池 (${sel.unifiedNegatePool.length})</h3><div class="subtext">已区分「直接否词」与「本品核心词降价」</div></div>
          <div class="flex-wrap">
            <button class="btn ${state.typePoolFilter==='all'?'btn-primary':'btn-outline'}" style="padding:3px 8px" onclick="state.typePoolFilter='all';render()">全部</button>
            <button class="btn ${state.typePoolFilter==='strict'?'btn-danger':'btn-outline'}" style="padding:3px 8px" onclick="state.typePoolFilter='strict';render()">直接否词(${strictNegs.length})</button>
            <button class="btn ${state.typePoolFilter==='core'?'btn-soft':'btn-outline'}" style="padding:3px 8px" onclick="state.typePoolFilter='core';render()">核心降价(${coreBids.length})</button>
          </div>
        </div>
        <div class="table-wrap" style="max-height:440px"><table class="clean-table"><thead><tr><th>搜索词 & 归因</th><th>花费</th><th>点/单</th><th>ACoS</th><th>建议</th></tr></thead><tbody>${shownNegs.map((x) => `<tr><td><b>${esc(x.query)}</b> <span class="badge ${x.isCrossSeason ? 'badge-danger' : x.isCoreRelevantTerm ? 'badge-warning' : 'badge-neutral'}">${esc(x.category)}</span><div class="subtext">涉及：${esc((x.hitModels || []).slice(0,3).join(', '))}</div></td><td class="tnum fw-bold text-danger">${fmtMoney(x.spends, sym)}</td><td class="tnum">${x.clicks}/${x.orders}</td><td class="tnum">${fmtPct(x.acos)}</td><td><span class="badge ${x.isCoreRelevantTerm ? 'badge-warning' : 'badge-danger'}">${esc(x.matchTypeSuggest)}</span></td></tr>`).join('') || '<tr><td colspan="5" class="subtext" style="text-align:center;padding:24px">暂无</td></tr>'}</tbody></table></div>
      </div>
      <div class="card" style="overflow:hidden">
        <div class="card-head">
          <div><h3>🎯 本品类统一优质投词池 (${sel.unifiedHarvestPool.length})</h3><div class="subtext">同类型已验证好词，上新品直接复用！</div></div>
          <button class="btn btn-teal" onclick="copyTypeHarv('${sel.seasonId}')">📋 复制投词表</button>
        </div>
        <div class="table-wrap" style="max-height:440px"><table class="clean-table"><thead><tr><th>已验证优质词</th><th>订单</th><th>CVR</th><th>ACoS</th><th>建议出价</th></tr></thead><tbody>${sel.unifiedHarvestPool.map((x) => `<tr><td><b>${esc(x.query)}</b> <span class="badge ${x.alreadyExact ? 'badge-teal' : 'badge-success'}">${x.alreadyExact ? '已开精准' : '新品必投'}</span><div class="subtext">验证：${esc((x.hitModels || []).slice(0,3).join(', '))}</div></td><td class="tnum fw-bold text-success">${x.orders}单</td><td class="tnum">${x.cvr}%</td><td class="tnum fw-bold text-success">${fmtPct(x.acos)}</td><td class="tnum fw-bold text-teal">${fmtMoney(x.suggestedBid, sym)}</td></tr>`).join('') || '<tr><td colspan="5" class="subtext" style="text-align:center;padding:24px">暂无</td></tr>'}</tbody></table></div>
      </div>
    </div>
  </div>`;
}

function renderAdsTerms(d) {
  const q = state.termQuery.trim().toLowerCase();
  const bar = `<div class="card card-pad mb-4 flex-between">
    <div class="flex-wrap">${[['cross_season','🔥 跨季串词'],['negate','🚫 全部待否词'],['harvest','🎯 全部可投好词'],['ngrams','🧬 N-gram 词根'],['all','📋 全量搜索词']].map(([k,l])=>`<button class="btn ${state.termBucket===k?'btn-primary':'btn-outline'}" onclick="state.termBucket='${k}';render()">${l}</button>`).join('')}</div>
    <input class="input-ctl" value="${esc(state.termQuery)}" oninput="state.termQuery=this.value;render()" placeholder="搜词 / 广告组 / 款式号..." />
  </div>`;
  if (state.termBucket === 'ngrams') {
    const rows = d.ads.ngrams.filter((g) => !q || g.gram.includes(q));
    return bar + `<div class="card table-wrap"><table class="clean-table"><thead><tr><th>词根</th><th>类型</th><th>命中词数</th><th>花费</th><th>单/销售</th><th>CVR/ACoS</th><th>示例</th><th>诊断</th></tr></thead><tbody>${rows.map((g) => `<tr><td class="fw-bold">${esc(g.gram)}</td><td class="subtext">${esc(g.gramType)}</td><td class="tnum">${g.termCount}</td><td class="tnum fw-bold">${fmtMoney(g.spends, d.sym)}</td><td class="tnum">${g.orders}单 / ${fmtMoney(g.sales, d.sym)}</td><td class="tnum">${g.cvr}% / ${fmtPct(g.acos)}</td><td class="subtext">${esc((g.sampleQueries || []).join(' · '))}</td><td>${g.tag === 'waste' ? '<span class="badge badge-danger">高危废词根</span>' : g.tag === 'gold' ? '<span class="badge badge-success">黄金词根</span>' : '<span class="badge badge-neutral">中性</span>'}</td></tr>`).join('')}</tbody></table></div>`;
  }
  const rows = d.ads.terms.filter((t) => (state.termBucket === 'all' || t.bucket === state.termBucket) && (!q || `${t.query} ${t.adGroupName} ${t.linkedProduct?.model || ''} ${t.linkedProduct?.asin || ''}`.toLowerCase().includes(q))).slice(0, 150);
  return bar + `<div class="card table-wrap"><table class="clean-table"><thead><tr><th>搜索词</th><th>产品 / 季节</th><th>广告组</th><th>花费 / 点击</th><th>单 / CVR / ACoS</th><th>建议</th></tr></thead><tbody>${rows.map((t) => {
    const sym = t.currency === 'CAD' ? 'CA$' : '$';
    return `<tr><td>${state.site === 'ALL' ? siteBadge(t.site) : ''} <b>${esc(t.query)}</b> ${t.bucket === 'cross_season' ? `<span class="badge badge-danger">跨季:${esc(t.querySeasonName)}</span>` : ''}<div class="subtext">${esc((t.reasons || [])[0] || '')}</div></td><td>${t.linkedProduct ? `<button class="btn btn-soft" style="padding:2px 8px" onclick="jumpToAsinAds('${t.site}:${t.linkedProduct.asin}')">${esc(t.linkedProduct.model || t.linkedProduct.asin)}</button>` : '-'}<div class="subtext">${esc(t.campaignSeasonName)}</div></td><td class="subtext">${esc(t.adGroupName || t.campaignName)}</td><td class="tnum fw-bold">${fmtMoney(t.spends, sym)} (${t.clicks}点)</td><td class="tnum"><b>${t.orders}</b>单 · ${t.cvr}% · <b class="${t.acos > t.breakEvenAcos ? 'text-danger' : 'text-success'}">${fmtPct(t.acos)}</b></td><td><span class="badge ${t.bucket === 'harvest' ? 'badge-success' : t.bucket === 'cross_season' ? 'badge-danger' : 'badge-warning'}">${esc(t.actionLabel)}</span></td></tr>`;
  }).join('')}</tbody></table></div>`;
}

function renderProductsTab(d) {
  const newPool = d.products.filter((p) => p.ageDays <= state.newDays && (!state.excludeRefurb || p.metrics.reviewsCount <= 150));
  const q = state.prodQuery.trim().toLowerCase();
  const filtered = newPool.filter((p) =>
    (state.prodSeason === 'all' || p.seasonId === state.prodSeason) &&
    (state.prodQuad === 'all' || p.diagnosis.quadrant === state.prodQuad) &&
    (!q || `${p.asin} ${p.model} ${p.msku} ${p.title} ${p.seasonName}`.toLowerCase().includes(q))
  ).sort((a, b) => state.prodSort === 'gm' ? b.metrics.grossMargin - a.metrics.grossMargin : state.prodSort === 'cvr' ? b.metrics.cvr - a.metrics.cvr : state.prodSort === 'age' ? a.ageDays - b.ageDays : b.metrics.volume - a.metrics.volume);

  const qc = { star: 0, optimize_ad: 0, fix_listing: 0, sunset: 0, new_launch: 0 };
  newPool.forEach((p) => { if (qc[p.diagnosis.quadrant] !== undefined) qc[p.diagnosis.quadrant]++; });
  const sc = {}; newPool.forEach((p) => { sc[p.seasonId] = (sc[p.seasonId] || 0) + 1; });

  return `<div class="space-y">
    <div class="card card-pad flex-between">
      <div class="flex-wrap">
        <span class="badge badge-teal">🆕 严格只看新品</span>
        <div class="seg-group">${[30,60,90,120].map((dd)=>`<button class="seg-btn ${state.newDays===dd?'active':''}" onclick="state.newDays=${dd};render()">近${dd}天</button>`).join('')}</div>
        <label class="flex-wrap subtext" style="cursor:pointer"><input type="checkbox" ${state.excludeRefurb ? 'checked' : ''} onchange="state.excludeRefurb=this.checked;render()" /> 排除老品翻新(&gt;150评)</label>
      </div>
      <div class="flex-wrap">
        <select class="input-ctl" onchange="state.prodSeason=this.value;render()"><option value="all">全部新品季节 (${newPool.length})</option>${d.seasonOverview.filter((s)=>sc[s.id]).map((s)=>`<option value="${s.id}" ${state.prodSeason===s.id?'selected':''}>${esc(s.name)} (${sc[s.id]})</option>`).join('')}</select>
        <select class="input-ctl" onchange="state.prodSort=this.value;render()"><option value="vol" ${state.prodSort==='vol'?'selected':''}>按销量降序</option><option value="gm" ${state.prodSort==='gm'?'selected':''}>按订单毛利率降序</option><option value="cvr" ${state.prodSort==='cvr'?'selected':''}>按转化率降序</option><option value="age" ${state.prodSort==='age'?'selected':''}>最新上架优先</option></select>
        <input class="input-ctl" value="${esc(state.prodQuery)}" oninput="state.prodQuery=this.value;render()" placeholder="搜款式号 / ASIN..." />
        <button class="btn btn-primary" onclick="exportRestockCsv()">⬇ 导出 CSV</button>
      </div>
    </div>
    <div class="grid grid-5">${[
      ['star','🌟 爆款优质','高转高利·优先返单','#15803D'],
      ['optimize_ad','🔥 高转低利','先压广告再返单','#D97706'],
      ['fix_listing','🎨 高利低转','优化主图/埋词','#2563EB'],
      ['sunset','⚠️ 双低警戒','控投防压货','#DC2626'],
      ['new_launch','🌱 刚上新·待测款','曝光尚小继续测款','#0F766E'],
    ].map(([k,l,sub,col])=>`<button class="quad-btn ${state.prodQuad===k?'active':''}" style="border-left-color:${col}" onclick="state.prodQuad=(state.prodQuad==='${k}'?'all':'${k}');render()"><div class="flex-between"><b style="color:${col}">${l}</b><span class="kpi-val tnum" style="margin:0;color:${col}">${qc[k]}</span></div><div class="subtext mt-2">${sub}</div></button>`).join('')}</div>
    <div class="card" style="overflow:hidden">
      <div class="card-head"><span class="subtext">共 <b>${filtered.length}</b> 款新品 · 点任意款式打开含<b>实拍主图</b>的详情与海空运模拟器</span><span class="subtext">✅ 毛利直取领星【订单利润报表】（非结算利润）</span></div>
      <div class="table-wrap"><table class="clean-table">
        <thead><tr><th>新品主图 & 款式 / ASIN</th><th>季节与截单</th><th>销量 / 售价</th><th>转化率</th><th>订单毛利率</th><th>库存 / DOS</th><th>四象限</th><th>返单决策</th><th>操作</th></tr></thead>
        <tbody>${filtered.map((p) => {
          const sym = p.currency === 'CAD' ? 'CA$' : '$';
          const k = `${p.site}:${p.asin}`;
          return `<tr>
            <td><div style="display:flex;gap:10px;align-items:center"><div style="cursor:pointer" onclick="openDrawer('${k}')">${imgTag(p.image, p.asin, 46)}</div><div><div class="flex-wrap">${state.site === 'ALL' ? siteBadge(p.site) : ''}<b class="text-teal" style="cursor:pointer" onclick="openDrawer('${k}')">${esc(p.model || p.asin)}</b><span class="subtext">${esc(p.asin)}</span></div><div class="subtext">${esc(p.title.slice(0, 48))}</div><div class="subtext">上架 <b>${p.ageDays}天</b> (${esc(p.createDate)}) · ${p.metrics.reviewsCount}评</div></div></div></td>
            <td><span class="badge badge-teal">${esc(p.seasonName)}</span><div class="subtext mt-2">${esc(p.window.phaseLabel)}</div></td>
            <td class="tnum"><b>${p.metrics.volume} 件</b><div class="subtext">日均 ${p.metrics.dailyVelocity} · ${fmtMoney(p.metrics.price, sym)}</div></td>
            <td class="tnum fw-bold ${p.metrics.cvr >= 9 ? 'text-success' : 'text-warning'}">${p.metrics.cvr.toFixed(1)}%</td>
            <td class="tnum"><b class="${p.metrics.grossMargin >= 22 ? 'text-success' : p.metrics.grossMargin >= 10 ? 'text-warning' : 'text-danger'}">${p.metrics.grossMargin.toFixed(1)}%</b><div class="subtext">${p.metrics.marginDistorted ? '估算订单毛利' : '领星订单利润'}</div></td>
            <td class="tnum">可售 ${p.inventory.available} / 在途 ${p.inventory.inbound}<div class="subtext">DOS ${p.inventory.dosFba >= 999 ? '充足' : `${p.inventory.dosFba}天`}</div></td>
            <td>${quadBadge(p.diagnosis.quadrant, p.diagnosis.quadrantLabel)}</td>
            <td>${restockBadge(p.diagnosis.restockAction, p.diagnosis.restockLabel)}${p.diagnosis.recommendedQty > 0 ? `<div class="subtext fw-bold text-teal tnum">补 ${p.diagnosis.recommendedQty} 件</div>` : ''}</td>
            <td><button class="btn btn-teal" onclick="openDrawer('${k}')">主图 & 测算</button></td>
          </tr>`;
        }).join('') || '<tr><td colspan="9" class="subtext" style="text-align:center;padding:32px">暂无符合条件的新品</td></tr>'}</tbody>
      </table></div>
    </div>
  </div>`;
}

function renderOverviewTab(d) {
  const k = d.kpis, sym = d.sym, usK = state.us.kpis, caK = state.ca.kpis;
  return `<div class="space-y">
    <div class="grid grid-2">
      <div class="card card-pad" style="cursor:pointer" onclick="setSite('US')"><div class="flex-between"><b>🇺🇸 美国站 · Giga-US (USD)</b><span class="badge ${state.site === 'US' ? 'badge-teal' : 'badge-neutral'}">${state.site === 'US' ? '当前' : '点击切换'}</span></div><div class="grid grid-4 mt-3">${miniStat('销售额', fmtMoney(usK.totalSales, '$'))}${miniStat('订单毛利', fmtMoney(usK.totalProfit, '$'), 'text-success')}${miniStat('广告费', fmtMoney(usK.totalSpend, '$'))}${miniStat('订单毛利率', `${usK.avgMargin}%`)}</div></div>
      <div class="card card-pad" style="cursor:pointer" onclick="setSite('CA')"><div class="flex-between"><b>🇨🇦 加拿大站 · Giga-CA (CAD)</b><span class="badge ${state.site === 'CA' ? 'badge-teal' : 'badge-neutral'}">${state.site === 'CA' ? '当前' : '点击切换'}</span></div><div class="grid grid-4 mt-3">${miniStat('销售额', fmtMoney(caK.totalSales, 'CA$'))}${miniStat('订单毛利', fmtMoney(caK.totalProfit, 'CA$'), 'text-success')}${miniStat('广告费', fmtMoney(caK.totalSpend, 'CA$'))}${miniStat('订单毛利率', `${caK.avgMargin}%`)}</div></div>
    </div>
    <div class="grid grid-5">
      <div class="card card-pad"><div class="subtext">总销售额</div><div class="kpi-val tnum">${fmtMoney(k.totalSales, sym)}</div><div class="subtext">销量 ${fmtInt(k.totalVolume)} 件</div></div>
      <div class="card card-pad"><div class="subtext">订单总毛利 (订单利润)</div><div class="kpi-val tnum text-success">${fmtMoney(k.totalProfit, sym)}</div><div class="subtext">订单毛利率 ${k.avgMargin}%</div></div>
      <div class="card card-pad"><div class="subtext">广告花费 / TACoS</div><div class="kpi-val tnum">${fmtMoney(k.totalSpend, sym)}</div><div class="subtext">TACoS ${k.tacos}% · CVR ${k.avgCvr}%</div></div>
      <div class="card card-pad"><div class="subtext">鹅服 SKU / 新品</div><div class="kpi-val tnum">${k.skuCount} 款</div><div class="subtext text-teal">近45天新品 ${k.newSkuCount} 款</div></div>
      <div class="card card-pad"><div class="subtext">急补 / 清货款</div><div class="kpi-val tnum text-warning">${k.reorderUrgentCount} / ${k.clearanceCount}</div><div class="subtext">爆款优质 ${k.starCount} 款</div></div>
    </div>
    <div class="card"><div class="card-head"><h3>🚨 今日优先运营待办</h3></div><div>${d.priorityFeed.map((f) => `<div style="padding:12px 16px;border-bottom:1px solid #F1F0EA" class="flex-between"><div><div class="flex-wrap">${f.site ? siteBadge(f.site) : ''}<span class="badge ${toneBadge(f.type)}">${esc(f.tag)}</span><b>${esc(f.title)}</b></div><div class="subtext mt-2">${esc(f.detail)}</div></div>${f.targetAsin ? `<button class="btn btn-teal" onclick="openDrawer('${f.site || (state.site === 'CA' ? 'CA' : 'US')}:${f.targetAsin}')">看详情 →</button>` : `<button class="btn btn-soft" onclick="state.tab='ads';state.adSubTab='by_type';render()">去广告优化 →</button>`}</div>`).join('')}</div></div>
  </div>`;
}

function renderCalendarTab(d) {
  return `<div class="grid grid-3">${d.seasonOverview.map((s) => `<div class="card card-pad" style="border-top:4px solid ${s.color}">
    <div class="flex-between"><b>${esc(s.name)}</b><span class="badge badge-neutral">${esc(s.window.phaseLabel)}</span></div>
    <div class="subtext mt-2">${s.isEvergreen ? '全年常青售卖' : `窗口：${s.startMonthDay} ~ ${s.peakEndMonthDay}（截单 ${s.window.peakEndDate || '-'}）`}</div>
    <div class="grid grid-3 mt-3">${miniStat('款式/新品', `${s.skuCount}/${s.newCount}`)}${miniStat('销售额', fmtMoney(s.totalSales, d.sym))}${miniStat('FBA库存', `${fmtInt(s.totalStock)}件`)}</div>
    <div class="flex-between mt-3"><span class="subtext">急补 <b class="text-success">${s.urgentReorder}</b> · 清货 <b class="text-danger">${s.clearanceCount}</b></span><button class="btn btn-soft" onclick="jumpToProductType('${s.id}')">看品类投否词 →</button></div>
  </div>`).join('')}</div>`;
}

function findProd(key) {
  const [s, asin] = key.split(':');
  return (s === 'CA' ? state.ca.products : state.us.products).find((p) => p.asin === asin) || state.us.products.find((p) => p.asin === asin);
}
function openDrawer(key) {
  const p = findProd(key); if (!p) return;
  state.drawerKey = key;
  state.simCost = p.supply.unitPurchaseCost; state.simSea = p.supply.unitSeaFreight; state.simAir = p.supply.unitAirFreight;
  state.simProdDays = p.supply.prodDays || 12; state.simSeaDays = 28; state.simAirDays = 10;
  renderDrawer();
  document.getElementById('skuDrawer').classList.add('open');
}
function closeDrawer() { document.getElementById('skuDrawer').classList.remove('open'); }
function renderDrawer() {
  const p = findProd(state.drawerKey); if (!p) return;
  const sym = p.currency === 'CAD' ? 'CA$' : '$';
  document.getElementById('drawerTitle').textContent = `${p.model || p.asin} · ${p.seasonName} (${p.site}站)`;
  const seaLead = Number(state.simProdDays) + Number(state.simSeaDays);
  const airLead = Number(state.simProdDays) + Number(state.simAirDays);
  const fba = p.site === 'CA' ? 6.2 : 4.2;
  const adUnit = p.metrics.volume > 0 ? (p.metrics.spend / p.metrics.volume) : 0;
  const seaNet = p.metrics.price > 0 ? (p.metrics.price * 0.85 - fba - Number(state.simCost) - Number(state.simSea) - adUnit) : 0;
  const airNet = p.metrics.price > 0 ? (p.metrics.price * 0.85 - fba - Number(state.simCost) - Number(state.simAir) - adUnit) : 0;
  const seaGm = p.metrics.price > 0 ? (seaNet / p.metrics.price * 100) : 0;
  const airGm = p.metrics.price > 0 ? (airNet / p.metrics.price * 100) : 0;

  document.getElementById('drawerBody').innerHTML = `<div class="space-y">
    <div style="display:flex;gap:14px;padding:14px;background:var(--subtle);border:1px solid var(--border);border-radius:14px">
      <div style="cursor:zoom-in;text-align:center" onclick="openLightbox('${esc(p.image)}','${esc((p.model || p.asin) + ' · ' + p.title)}')">${imgTag(p.image, p.asin, 128)}<div class="subtext text-teal fw-bold mt-2">🔍 放大主图</div></div>
      <div style="flex:1;min-width:0">
        <div class="flex-wrap">${siteBadge(p.site)}<b style="font-size:16px">${esc(p.model || p.asin)}</b>${quadBadge(p.diagnosis.quadrant, p.diagnosis.quadrantLabel)}${restockBadge(p.diagnosis.restockAction, p.diagnosis.restockLabel)}</div>
        <div class="subtext mt-2">${esc(p.title)}</div>
        <div class="subtext mt-2">ASIN：<b>${esc(p.asin)}</b> · MSKU：${esc(p.msku || '-')}</div>
        <div class="subtext">上架 <b>${p.ageDays}天</b> (${esc(p.createDate)}) · ${esc(p.seasonName)} (${esc(p.window.phaseLabel)})</div>
        <div class="flex-wrap mt-3"><button class="btn btn-primary" onclick="closeDrawer();jumpToAsinAds('${p.site}:${p.asin}')">🎯 看该 ASIN 各广告组 →</button><a class="btn btn-outline" href="${esc(p.amazonUrl)}" target="_blank">Amazon ↗</a></div>
      </div>
    </div>
    <div class="grid grid-3">
      ${miniStat('售价', fmtMoney(p.metrics.price, sym))}${miniStat('销量 / 日均', `${p.metrics.volume}件 / ${p.metrics.dailyVelocity}`)}${miniStat('转化率 CVR', `${p.metrics.cvr.toFixed(1)}%`)}
      ${miniStat('订单毛利率(订单利润)', `${p.metrics.grossMargin.toFixed(1)}%`, p.metrics.grossMargin >= 22 ? 'text-success' : 'text-danger')}${miniStat('结算毛利率(仅参考)', `${p.metrics.settledMargin.toFixed(1)}%`)}${miniStat('TACoS / 盈亏线', `${p.metrics.tacos}% / ${p.metrics.breakEvenAcos}%`)}
      ${miniStat('FBA可售 / 在途', `${p.inventory.available} / ${p.inventory.inbound}`)}${miniStat('可售天数 DOS', p.inventory.dosFba >= 999 ? '充足' : `${p.inventory.dosFba}天`)}${miniStat('评分 / 退货率', `${p.metrics.avgStar || '-'}★(${p.metrics.reviewsCount}) / ${p.metrics.returnRate}%`)}
    </div>
    <div class="card card-pad" style="background:var(--subtle)"><b>📌 系统判断依据：</b>${esc(p.diagnosis.restockReason)}</div>
    <div class="card card-pad space-y">
      <div class="fw-bold">🧮 海运 vs 空运返单利润模拟器（默认已带入领星订单利润真实采购/头程）</div>
      <div class="grid grid-3">
        <label class="subtext">采购价(${sym})<input class="input-ctl" style="width:100%;margin-top:4px" type="number" step="0.1" value="${state.simCost}" oninput="state.simCost=this.value;renderDrawer()" /></label>
        <label class="subtext">海运头程(${sym})<input class="input-ctl" style="width:100%;margin-top:4px" type="number" step="0.1" value="${state.simSea}" oninput="state.simSea=this.value;renderDrawer()" /></label>
        <label class="subtext">空运头程(${sym})<input class="input-ctl" style="width:100%;margin-top:4px" type="number" step="0.1" value="${state.simAir}" oninput="state.simAir=this.value;renderDrawer()" /></label>
        <label class="subtext">生产(天)<input class="input-ctl" style="width:100%;margin-top:4px" type="number" value="${state.simProdDays}" oninput="state.simProdDays=this.value;renderDrawer()" /></label>
        <label class="subtext">海运(天)<input class="input-ctl" style="width:100%;margin-top:4px" type="number" value="${state.simSeaDays}" oninput="state.simSeaDays=this.value;renderDrawer()" /></label>
        <label class="subtext">空运(天)<input class="input-ctl" style="width:100%;margin-top:4px" type="number" value="${state.simAirDays}" oninput="state.simAirDays=this.value;renderDrawer()" /></label>
      </div>
      <div class="grid grid-2">
        ${miniStat(`🚢 海运总周期 ${seaLead}天`, `${seaGm.toFixed(1)}% (${fmtMoney(seaNet, sym)}/件)`, seaGm >= 20 ? 'text-success' : 'text-warning')}
        ${miniStat(`✈️ 空运总周期 ${airLead}天`, `${airGm.toFixed(1)}% (${fmtMoney(airNet, sym)}/件)`, airGm >= 15 ? 'text-teal' : 'text-danger')}
      </div>
    </div>
  </div>`;
}

function setSite(s) { state.site = s; state.selectedAsinKey = ''; render(); }
function jumpToAsinAds(key) {
  const [s] = key.split(':'); if (state.site !== 'ALL' && state.site !== s) state.site = s;
  state.tab = 'ads'; state.adSubTab = 'by_asin'; state.adAsinSeason = 'all'; state.adAsinStatus = 'all'; state.adAsinQuery = ''; state.selectedAsinKey = key;
  render(); window.scrollTo({ top: 0, behavior: 'smooth' });
}
function jumpToProductType(sid) { state.tab = 'ads'; state.adSubTab = 'by_type'; state.selectedTypeId = sid; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
function copyAsinTerms(key, isNeg) {
  const a = getActiveData().ads.byAsin.find((x) => `${x.site}:${x.asin}` === key); if (!a) return;
  const list = isNeg ? a.negateTerms : a.harvestTerms;
  copyText(list.map((t) => t.query).join('\n'), `${a.model || a.asin} ${isNeg ? '待否词' : '投词'} (${list.length})`);
}
function exportAsinTermsCsv(key, isNeg) {
  const a = getActiveData().ads.byAsin.find((x) => `${x.site}:${x.asin}` === key); if (!a) return;
  const list = isNeg ? a.negateTerms : a.harvestTerms;
  downloadCsv(`${a.model || a.asin}-${isNeg ? 'negate' : 'harvest'}-${a.site}.csv`, ['Site','ASIN','Model','Campaign','AdGroup','Keyword','Spends','Clicks','Orders','ACoS(%)','Action'], list.map((t) => [t.site, a.asin, a.model, t.campaignName, t.adGroupName, t.query, t.spends, t.clicks, t.orders, t.acos, t.actionLabel]));
}
function copyTypeCross(sid) { const s = getActiveData().ads.byProductType.find((t) => t.seasonId === sid); if (s) copyText(s.crossSeasonNegates.map((x) => x.query).join('\n'), `${s.seasonName} 跨季词`); }
function copyTypeRoots(sid) { const s = getActiveData().ads.byProductType.find((t) => t.seasonId === sid); if (s) copyText(s.proactiveRoots.map((r) => r.root).join('\n'), `${s.seasonName} 前置否定词根`); }
function copyTypeHarv(sid) { const s = getActiveData().ads.byProductType.find((t) => t.seasonId === sid); if (s) copyText(s.unifiedHarvestPool.map((x) => x.query).join('\n'), `${s.seasonName} 优质投词`); }
function exportTypeNegCsv(sid) {
  const s = getActiveData().ads.byProductType.find((t) => t.seasonId === sid); if (!s) return;
  downloadCsv(`goose-type-negate-${sid}-${state.site}.csv`, ['Type','Keyword','Category','Match','Models','Spends','Clicks','Orders'], s.unifiedNegatePool.filter((x) => !x.isCoreRelevantTerm).map((x) => [s.seasonName, x.query, x.category, x.matchTypeSuggest, (x.hitModels || []).join('|'), x.spends, x.clicks, x.orders]));
}
function exportTypeHarvCsv(sid) {
  const s = getActiveData().ads.byProductType.find((t) => t.seasonId === sid); if (!s) return;
  downloadCsv(`goose-type-harvest-${sid}-${state.site}.csv`, ['Type','Keyword','Orders','CVR(%)','ACoS(%)','Bid','Models'], s.unifiedHarvestPool.map((x) => [s.seasonName, x.query, x.orders, x.cvr, x.acos, x.suggestedBid, (x.hitModels || []).join('|')]));
}
function exportRestockCsv() {
  const rows = getActiveData().products.filter((p) => p.ageDays <= state.newDays && (!state.excludeRefurb || p.metrics.reviewsCount <= 150));
  downloadCsv(`goose-new-products-${state.site}.csv`, ['Site','ASIN','Model','MSKU','Season','AgeDays','Price','Vol','CVR(%)','OrderMargin(%)','FBA','Inbound','DOS','Quad','Action','Qty'], rows.map((p) => [p.site, p.asin, p.model, p.msku, p.seasonName, p.ageDays, p.metrics.price, p.metrics.volume, p.metrics.cvr, p.metrics.grossMargin, p.inventory.available, p.inventory.inbound, p.inventory.dosFba, p.diagnosis.quadrantLabel, p.diagnosis.restockLabel, p.diagnosis.recommendedQty]));
}

// Event bindings
document.querySelectorAll('#siteSwitcher button').forEach((b) => b.addEventListener('click', () => setSite(b.dataset.site)));
document.querySelectorAll('#mainTabs button').forEach((b) => b.addEventListener('click', () => { state.tab = b.dataset.tab; render(); }));
document.getElementById('daysSelect').addEventListener('change', (e) => { state.days = Number(e.target.value); loadDualSite(false); });
document.getElementById('refreshBtn').addEventListener('click', () => loadDualSite(true));
document.getElementById('closeDrawerBtn').addEventListener('click', closeDrawer);
document.getElementById('skuDrawer').addEventListener('click', (e) => { if (e.target.id === 'skuDrawer') closeDrawer(); });
document.getElementById('imgLightbox').addEventListener('click', () => document.getElementById('imgLightbox').classList.remove('open'));

loadDualSite(false);
