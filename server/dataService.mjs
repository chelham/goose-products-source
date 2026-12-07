import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from './env.mjs';
import { LingxingMcpClient } from './mcpClient.mjs';
import { loadConfig } from './configStore.mjs';
import { analyzeProducts, analyzeSearchTerms, computeSeasonWindow } from './gooseEngine.mjs';

const DATA_DIR = path.join(ROOT_DIR, 'data');
const CACHE_PATH = path.join(DATA_DIR, 'cache.json');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readCacheFile() {
  ensureDataDir();
  if (!fs.existsSync(CACHE_PATH)) return { shops: null, snapshots: {} };
  try {
    return JSON.parse(fs.readFileSync(CACHE_PATH, 'utf-8'));
  } catch {
    return { shops: null, snapshots: {} };
  }
}

function writeCacheFile(cache) {
  ensureDataDir();
  fs.writeFileSync(CACHE_PATH, JSON.stringify(cache), 'utf-8');
}

function formatDateUtc(d) {
  return d.toISOString().slice(0, 10);
}

function getDateRange(days = 30) {
  const end = new Date();
  const start = new Date(end.getTime() - days * 86400000);
  return {
    startDate: formatDateUtc(start),
    endDate: formatDateUtc(end),
    reportDate: `${formatDateUtc(start)} - ${formatDateUtc(end)}`,
  };
}

export class GooseDataService {
  constructor() {
    this.client = new LingxingMcpClient();
    this.cache = readCacheFile();
    this.inflight = new Map();
  }

  getStatus() {
    return {
      configured: this.client.isConfigured(),
      endpoint: this.client.url,
      readOnly: true,
      shops: this.cache.shops || [],
      cachedKeys: Object.keys(this.cache.snapshots || {}),
    };
  }

  async getShops(forceRefresh = false) {
    if (!forceRefresh && Array.isArray(this.cache.shops) && this.cache.shops.length) {
      return this.cache.shops;
    }
    const rawShops = await this.client.getAuthShops();
    // Sort US first
    const shops = rawShops
      .map((s) => ({
        sid: String(s.sid),
        profileId: String(s.profile_id),
        alias: s.alias || `Shop-${s.sid}`,
        country: s.country || 'US',
        currency: s.country === 'CA' ? 'CAD' : 'USD',
      }))
      .sort((a, b) => (a.country === 'US' ? -1 : b.country === 'US' ? 1 : 0));

    this.cache.shops = shops;
    writeCacheFile(this.cache);
    return shops;
  }

  async fetchRawSnapshot({ sid, profileId, currency = 'USD', days = 30, forceRefresh = false }) {
    const cacheKey = `${sid}_${days}_v3`;
    const existing = this.cache.snapshots?.[cacheKey];
    // Cache valid for 6 hours unless forceRefresh
    if (!forceRefresh && existing && Date.now() - existing.fetchedAtMs < 6 * 3600 * 1000) {
      return { ...existing, fromCache: true };
    }

    if (this.inflight.has(cacheKey)) {
      return this.inflight.get(cacheKey);
    }

    const promise = (async () => {
      const { startDate, endDate, reportDate } = getDateRange(days);

      // Run independent Lingxing MCP read queries concurrently
      const [perfList, fbaList, orderProfitList, profitList, adProductRows, adGroupRows, searchTermRows] = await Promise.all([
        this.fetchAllProductPerformance({ sid, startDate, endDate, currency }),
        this.fetchAllFbaValid(),
        this.fetchOrderProfitList({ sid, startDate, endDate, currency }),
        this.fetchProfitMsku({ startDate, endDate }),
        this.fetchAdProductReport({ profileId, reportDate }),
        this.fetchAdGroupReport({ profileId, reportDate }),
        this.fetchSearchTerms({ profileId, reportDate }),
      ]);

      const snapshot = {
        sid: String(sid),
        profileId: String(profileId),
        currency,
        days,
        startDate,
        endDate,
        fetchedAt: new Date().toISOString(),
        fetchedAtMs: Date.now(),
        raw: {
          perfList,
          fbaList,
          orderProfitList,
          profitList,
          adProductRows,
          adGroupRows,
          searchTermRows,
        },
      };

      if (!this.cache.snapshots) this.cache.snapshots = {};
      this.cache.snapshots[cacheKey] = snapshot;
      writeCacheFile(this.cache);
      return { ...snapshot, fromCache: false };
    })();

    this.inflight.set(cacheKey, promise);
    try {
      return await promise;
    } finally {
      this.inflight.delete(cacheKey);
    }
  }

  async fetchOrderProfitList({ sid, startDate, endDate, currency = 'USD' }) {
    const all = [];
    let offset = 0;
    const length = 200;
    for (let page = 0; page < 4; page++) {
      try {
        const res = await this.client.action('query_order_profit_list', {
          start_date: startDate,
          end_date: endDate,
          currency_type: currency || 'USD',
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
        const list = Array.isArray(res?.list) ? res.list : [];
        all.push(...list);
        if (list.length < length) break;
        offset += length;
      } catch (err) {
        console.warn(`[fetchOrderProfitList] page ${page} failed:`, err.message);
        break;
      }
    }
    return all.filter((r) => Array.isArray(r.sids) && r.sids.map(String).includes(String(sid)));
  }

  async fetchAllProductPerformance({ sid, startDate, endDate, currency = 'USD' }) {
    const all = [];
    let offset = 0;
    const length = 200;
    for (let page = 0; page < 5; page++) {
      const res = await this.client.action('query_product_performance_asin_lists', {
        offset,
        length,
        sids: String(sid),
        start_date: startDate,
        end_date: endDate,
        summary_field: 'asin',
        currency_code: currency || 'USD',
        sort_field: 'volume',
        sort_type: 'desc',
      });
      const list = Array.isArray(res?.list) ? res.list : [];
      all.push(...list);
      if (list.length < length) break;
      offset += length;
    }
    return all;
  }

  async fetchAllFbaValid() {
    const all = [];
    let offset = 0;
    const length = 200;
    for (let page = 0; page < 3; page++) {
      try {
        const res = await this.client.action('query_fba_valid_list', {
          offset,
          length,
          dataType: 1,
          restockStatus: [0, 1],
        });
        const list = Array.isArray(res?.list) ? res.list : [];
        all.push(...list);
        if (list.length < length) break;
        offset += length;
      } catch {
        break;
      }
    }
    return all;
  }

  async fetchProfitMsku({ startDate, endDate }) {
    try {
      const res = await this.client.action('get_profit_report_msku', {
        startDate,
        endDate,
        offset: 0,
        length: 1000,
        isMonthly: false,
      });
      return Array.isArray(res?.records) ? res.records : [];
    } catch {
      return [];
    }
  }

  async fetchAdProductReport({ profileId, reportDate }) {
    const all = [];
    let offset = 0;
    const length = 500;
    const intPid = Number(profileId);
    for (let page = 0; page < 2; page++) {
      try {
        const res = await this.client.action('ad_campaign_product_report', {
          report_date: reportDate,
          profile_id: intPid,
          offset,
          length,
          sort_field: 'spends',
          sort_type: 'desc',
        });
        const list = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
        const clean = list.filter((r) => r && r.asin);
        all.push(...clean);
        if (clean.length < length || Number(clean[clean.length - 1]?.spends || 0) === 0) break;
        offset += length;
      } catch (err) {
        console.warn(`[fetchAdProductReport] page ${page} failed:`, err.message);
        break;
      }
    }
    return all;
  }

  async fetchAdGroupReport({ profileId, reportDate }) {
    try {
      const res = await this.client.action('ad_campaign_group_report', {
        report_date: reportDate,
        profile_ids: [String(profileId)],
        with_ring: 0,
        offset: 0,
        length: 200,
        sort_field: 'spends',
        sort_type: 'desc',
      });
      const list = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
      return list.filter((r) => r && r.ad_group_id && r.spends_percent !== '100%');
    } catch (err) {
      console.warn('[fetchAdGroupReport] failed:', err.message);
      return [];
    }
  }

  async fetchSearchTerms({ profileId, reportDate }) {
    const byKey = new Map();
    const queries = [
      { page: 1, length: 200, sort_field: 'spends', sort_type: 'desc' },
      { page: 2, length: 200, sort_field: 'spends', sort_type: 'desc' },
      { page: 3, length: 200, sort_field: 'spends', sort_type: 'desc' },
      { page: 4, length: 200, sort_field: 'spends', sort_type: 'desc' },
      { page: 1, length: 200, sort_field: 'clicks', sort_type: 'desc' },
      { page: 1, length: 200, sort_field: 'orders', sort_type: 'desc' },
    ];

    for (const q of queries) {
      try {
        const pageRes = await this.client.action('ad_campaign_search_term_report', {
          profile_ids: [String(profileId)],
          report_date: reportDate,
          ...q,
        });
        const list = Array.isArray(pageRes) ? pageRes : (Array.isArray(pageRes?.data) ? pageRes.data : []);
        for (const row of list) {
          if (!row?.query) continue;
          const k = row.st_md5 || row.record_id || `${row.campaign_id}_${row.ad_group_id}_${row.query}`;
          if (!byKey.has(k)) byKey.set(k, row);
        }
      } catch (err) {
        console.warn(`[fetchSearchTerms] ${q.sort_field} p${q.page} failed:`, err.message);
      }
    }
    return [...byKey.values()];
  }

  async getWorkbenchData({ sid, days = 30, forceRefresh = false, gooseOnly = true }) {
    const shops = await this.getShops(forceRefresh);
    const shop = shops.find((s) => String(s.sid) === String(sid)) || shops[0];
    if (!shop) {
      throw new Error('未在领星 MCP 中找到已授权的亚马逊店铺');
    }

    const snapshot = await this.fetchRawSnapshot({
      sid: shop.sid,
      profileId: shop.profileId,
      currency: shop.currency,
      days: Number(days) || 30,
      forceRefresh,
    });

    const config = loadConfig();
    const today = new Date();

    const allProducts = analyzeProducts({
      perfList: snapshot.raw.perfList,
      fbaList: snapshot.raw.fbaList,
      orderProfitList: snapshot.raw.orderProfitList || [],
      profitList: snapshot.raw.profitList,
      config,
      today,
      site: shop.country,
      currency: shop.currency,
    });

    const products = gooseOnly ? allProducts.filter((p) => p.isGoose) : allProducts;

    const ads = analyzeSearchTerms({
      rawRows: snapshot.raw.searchTermRows,
      adProductRows: snapshot.raw.adProductRows || [],
      adGroupRows: snapshot.raw.adGroupRows || [],
      products: allProducts,
      config,
      site: shop.country,
      currency: shop.currency,
    });

    // Build Seasonal Calendar Overview
    const seasonOverview = config.seasons.map((s) => {
      const win = computeSeasonWindow(s, today);
      const items = products.filter((p) => p.seasonId === s.id);
      const totalSales = items.reduce((sum, p) => sum + p.metrics.amount, 0);
      const totalProfit = items.reduce((sum, p) => sum + p.metrics.grossProfit, 0);
      const totalVolume = items.reduce((sum, p) => sum + p.metrics.volume, 0);
      const totalStock = items.reduce((sum, p) => sum + p.inventory.available, 0);
      const urgentReorder = items.filter((p) => ['reorder_sea', 'reorder_air'].includes(p.diagnosis.restockAction)).length;
      const clearanceCount = items.filter((p) => p.diagnosis.restockAction === 'clearance').length;
      const newCount = items.filter((p) => p.isNew).length;
      return {
        ...s,
        window: win,
        skuCount: items.length,
        totalSales: Math.round(totalSales * 100) / 100,
        totalProfit: Math.round(totalProfit * 100) / 100,
        totalVolume,
        totalStock,
        urgentReorder,
        clearanceCount,
        newCount,
      };
    });

    // KPIs
    const totalSales = products.reduce((s, p) => s + p.metrics.amount, 0);
    const totalProfit = products.reduce((s, p) => s + p.metrics.grossProfit, 0);
    const totalSpend = products.reduce((s, p) => s + p.metrics.spend, 0);
    const totalVolume = products.reduce((s, p) => s + p.metrics.volume, 0);
    const totalSessions = products.reduce((s, p) => s + p.metrics.sessions, 0);

    const kpis = {
      skuCount: products.length,
      allSkuCount: allProducts.length,
      newSkuCount: products.filter((p) => p.isNew).length,
      totalSales: Math.round(totalSales * 100) / 100,
      totalProfit: Math.round(totalProfit * 100) / 100,
      avgMargin: totalSales > 0 ? Math.round((totalProfit / totalSales) * 1000) / 10 : 0,
      totalSpend: Math.round(totalSpend * 100) / 100,
      tacos: totalSales > 0 ? Math.round((totalSpend / totalSales) * 1000) / 10 : 0,
      totalVolume,
      avgCvr: totalSessions > 0 ? Math.round((totalVolume / totalSessions) * 1000) / 10 : 0,
      reorderUrgentCount: products.filter((p) => ['reorder_sea', 'reorder_air'].includes(p.diagnosis.restockAction)).length,
      clearanceCount: products.filter((p) => p.diagnosis.restockAction === 'clearance').length,
      cutoffCount: products.filter((p) => p.diagnosis.restockAction === 'cutoff_stop' && p.metrics.volume > 0).length,
      starCount: products.filter((p) => p.diagnosis.quadrant === 'star').length,
    };

    // Priority Action Feed (top urgent real insights)
    const priorityFeed = buildPriorityFeed({ products, ads });

    return {
      shop,
      shops,
      days: snapshot.days,
      dateRange: { startDate: snapshot.startDate, endDate: snapshot.endDate },
      fetchedAt: snapshot.fetchedAt,
      fromCache: snapshot.fromCache,
      gooseOnly,
      config,
      kpis,
      seasonOverview,
      priorityFeed,
      products,
      ads,
    };
  }
}

function buildPriorityFeed({ products, ads }) {
  const feed = [];

  // 1) Urgent stockout / air-freight / cutoff warnings on top-selling seasonal stars
  const hotSeasonalAlerts = products
    .filter((p) => p.metrics.dailyVelocity >= 3 && (p.inventory.dosFba <= 10 || ['reorder_air', 'cutoff_stop'].includes(p.diagnosis.restockAction)))
    .sort((a, b) => b.metrics.grossProfit - a.metrics.grossProfit)
    .slice(0, 4);

  for (const p of hotSeasonalAlerts) {
    feed.push({
      type: p.diagnosis.restockAction === 'cutoff_stop' ? 'danger' : 'warning',
      tag: p.diagnosis.restockLabel,
      title: `${p.model || p.asin} · ${p.seasonName} (${p.metrics.grossMargin}%毛利)`,
      detail: `日均 ${p.metrics.dailyVelocity} 件，FBA 可售仅 ${p.inventory.available} 件（${p.inventory.dosFba}天）。${p.diagnosis.restockReason}`,
      targetTab: 'products',
      targetAsin: p.asin,
    });
  }

  // 2) Ad waste summary
  if (ads.summary.negateCount > 0) {
    feed.push({
      type: 'danger',
      tag: '广告止血',
      title: `${ads.summary.negateCount} 个待否定搜索词累计花费 $${ads.summary.negateWastedSpend}`,
      detail: `包含 0 转化高耗词、远超盈亏线词及鹅服高危废词根命中项，一键勾选可导出 Amazon 批量否定表。`,
      targetTab: 'ads',
      targetSubTab: 'negate',
    });
  }

  // 3) Cross-season routing opportunity
  if (ads.summary.crossSeasonCount > 0) {
    feed.push({
      type: 'info',
      tag: '节日串词',
      title: `发现 ${ads.summary.crossSeasonCount} 条跨节日串词流量`,
      detail: `不同节日的搜索词跑进了错误款式的广告活动，可同时执行「原活动否词 + 目标节日投词」。`,
      targetTab: 'ads',
      targetSubTab: 'cross_season',
    });
  }

  // 4) Harvest winners
  if (ads.summary.harvestCount > 0) {
    feed.push({
      type: 'success',
      tag: '精准扩量',
      title: `${ads.summary.harvestCount} 个高转化盈利词可提词放量`,
      detail: `转化率与 ACoS 均优于单品盈亏线，可导出精准投放表抢占旺季前排流量。`,
      targetTab: 'ads',
      targetSubTab: 'harvest',
    });
  }

  // 5) Clearance alerts
  const topClearance = products
    .filter((p) => p.diagnosis.restockAction === 'clearance' && p.inventory.available >= 30)
    .sort((a, b) => b.inventory.available - a.inventory.available)
    .slice(0, 2);

  for (const p of topClearance) {
    feed.push({
      type: 'warning',
      tag: '防压货清仓',
      title: `${p.model || p.asin} · ${p.seasonName} 剩余 ${p.inventory.available} 件待清`,
      detail: p.diagnosis.restockReason,
      targetTab: 'products',
      targetAsin: p.asin,
    });
  }

  return feed;
}
