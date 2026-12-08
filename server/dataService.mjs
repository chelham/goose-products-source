import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from './env.mjs';
import { LingxingMcpClient } from './mcpClient.mjs';
import { loadConfig } from './configStore.mjs';
import { loadOpsStore } from './opsStore.mjs';
import { analyzeProducts, analyzeSearchTerms, computeSeasonWindow } from './gooseEngine.mjs';
import {
  enrichProductsFull,
  analyzeCampaignsMultiWindow,
  buildRootNegatorAndExpansion,
} from './opsEngine.mjs';

const DATA_DIR = path.join(ROOT_DIR, 'data');
const CACHE_PATH = path.join(DATA_DIR, 'cache.json');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readCacheFile() {
  ensureDataDir();
  if (!fs.existsSync(CACHE_PATH)) return { shops: null, snapshots: {}, shipmentsCache: null };
  try {
    return JSON.parse(fs.readFileSync(CACHE_PATH, 'utf-8'));
  } catch {
    return { shops: null, snapshots: {}, shipmentsCache: null };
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

  async fetchOpenShipments(forceRefresh = false) {
    const existing = this.cache.shipmentsCache;
    if (!forceRefresh && existing && Date.now() - existing.fetchedAtMs < 6 * 3600 * 1000) {
      return existing.list || [];
    }
    const { startDate, endDate } = getDateRange(120);
    const all = [];
    let offset = 0;
    const length = 200;
    for (let page = 0; page < 3; page++) {
      try {
        const res = await this.client.action('get_fba_shipment_list', {
          search_field_time: 'create_date',
          start_date: startDate,
          end_date: endDate,
          sids: '5845,5846',
          mids: '',
          is_sta: '',
          is_closed: '0',
          application_diff: '',
          received_diff: '',
          application_received_diff: '',
          is_relate_packing_task_sn: '',
          has_shipto_address: '',
          is_shipto_diff: '',
          is_add_tracking: '',
          is_update_shipment_tracking_no: '',
          search_field: '',
          'shipment_status[]': '',
          is_relate_shipment: '',
          is_uploaded_box: '',
          'seniorSearchList[]': '',
          offset: String(offset),
          length: String(length),
          sort_field: 'create_date',
          sort_type: 'desc',
        });
        const list = Array.isArray(res) ? res : (Array.isArray(res?.list) ? res.list : []);
        all.push(...list);
        if (list.length < length) break;
        offset += length;
      } catch (err) {
        console.warn(`[fetchOpenShipments] page ${page} failed:`, err.message);
        break;
      }
    }
    this.cache.shipmentsCache = { fetchedAtMs: Date.now(), list: all };
    writeCacheFile(this.cache);
    return all;
  }

  async fetchRawSnapshot({ sid, profileId, currency = 'USD', days = 30, forceRefresh = false }) {
    const cacheKey = `${sid}_${days}_v4`;
    const existing = this.cache.snapshots?.[cacheKey];
    if (!forceRefresh && existing && Date.now() - existing.fetchedAtMs < 6 * 3600 * 1000) {
      return { ...existing, fromCache: true };
    }

    if (this.inflight.has(cacheKey)) {
      return this.inflight.get(cacheKey);
    }

    const promise = (async () => {
      const dr7 = getDateRange(7);
      const dr14 = getDateRange(14);
      const dr30 = getDateRange(30);
      const drSel = days === 7 ? dr7 : days === 14 ? dr14 : getDateRange(days);

      // Execute Lingxing MCP calls gently (concurrency 2) so 7d/14d/30d order-profit & perf never hit rate limits!
      const runBatch = async (fns, width = 2) => {
        const out = [];
        for (let i = 0; i < fns.length; i += width) {
          const chunk = await Promise.all(fns.slice(i, i + width).map((fn) => fn()));
          out.push(...chunk);
        }
        return out;
      };

      const [
        perf30, op30,
        perf14, op14,
        perf7, op7,
        fbaList, rawShipments,
        camp30, adProductRows,
        camp14, adGroupRows,
        camp7, searchTermRows,
      ] = await runBatch([
        () => this.fetchAllProductPerformance({ sid, startDate: dr30.startDate, endDate: dr30.endDate, currency }),
        () => this.fetchOrderProfitList({ sid, startDate: dr30.startDate, endDate: dr30.endDate, currency }),
        () => this.fetchAllProductPerformance({ sid, startDate: dr14.startDate, endDate: dr14.endDate, currency }),
        () => this.fetchOrderProfitList({ sid, startDate: dr14.startDate, endDate: dr14.endDate, currency }),
        () => this.fetchAllProductPerformance({ sid, startDate: dr7.startDate, endDate: dr7.endDate, currency }),
        () => this.fetchOrderProfitList({ sid, startDate: dr7.startDate, endDate: dr7.endDate, currency }),
        () => this.fetchAllFbaValid(),
        () => this.fetchOpenShipments(forceRefresh),
        () => this.fetchCampaignReport({ profileId, reportDate: dr30.reportDate }),
        () => this.fetchAdProductReport({ profileId, reportDate: drSel.reportDate }),
        () => this.fetchCampaignReport({ profileId, reportDate: dr14.reportDate }),
        () => this.fetchAdGroupReport({ profileId, reportDate: drSel.reportDate }),
        () => this.fetchCampaignReport({ profileId, reportDate: dr7.reportDate }),
        () => this.fetchSearchTerms({ profileId, reportDate: drSel.reportDate }),
      ], 2);

      const snapshot = {
        sid: String(sid),
        profileId: String(profileId),
        currency,
        days,
        startDate: drSel.startDate,
        endDate: drSel.endDate,
        fetchedAt: new Date().toISOString(),
        fetchedAtMs: Date.now(),
        raw: {
          perfList: perf30,
          perf14,
          perf7,
          orderProfitList: op30,
          op14,
          op7,
          fbaList,
          rawShipments,
          camp30,
          camp14,
          camp7,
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
    for (let page = 0; page < 3; page++) {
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
    for (let page = 0; page < 4; page++) {
      try {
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
      } catch (err) {
        console.warn(`[fetchAllProductPerformance] page ${page} failed:`, err.message);
        break;
      }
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

  async fetchCampaignReport({ profileId, reportDate }) {
    try {
      const res = await this.client.action('ad_campaign_report', {
        report_date: reportDate,
        profile_ids: [String(profileId)],
        page: 1,
        length: 200,
        sort_field: 'spends',
        sort_type: 'desc',
      });
      const list = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
      return list.filter((r) => r && r.campaign_id && r.spends_percent !== '100%');
    } catch (err) {
      console.warn('[fetchCampaignReport] failed:', err.message);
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

  async getWorkbenchData({ sid, days = 30, forceRefresh = false, includeHm1 = false }) {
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
    const opsStore = loadOpsStore();
    const today = new Date();

    // Step 1: Base 30d product profiling (with real Order-Profit report)
    const baseProducts = analyzeProducts({
      perfList: snapshot.raw.perfList || [],
      fbaList: snapshot.raw.fbaList || [],
      orderProfitList: snapshot.raw.orderProfitList || [],
      profitList: [],
      config,
      today,
      site: shop.country,
      currency: shop.currency,
    });

    // Step 2: Enrich with strict CCT/GKY filter, Principal owner, 7/14/30d Order-Profit, 50-Day Shipment Pacing & Listing Progress
    const { products, shipments } = enrichProductsFull({
      products: baseProducts,
      perf7: snapshot.raw.perf7 || [],
      perf14: snapshot.raw.perf14 || [],
      perf30Raw: snapshot.raw.perfList || [],
      op7: snapshot.raw.op7 || [],
      op14: snapshot.raw.op14 || [],
      op30: snapshot.raw.orderProfitList || [],
      rawShipments: snapshot.raw.rawShipments || [],
      opsStore,
      config,
      today,
      site: shop.country,
      currency: shop.currency,
      sid: shop.sid,
      includeHm1,
    });

    // Step 3: Ad Search Terms + Per-ASIN Ad Groups + Product Type Collections
    const adsBase = analyzeSearchTerms({
      rawRows: snapshot.raw.searchTermRows || [],
      adProductRows: snapshot.raw.adProductRows || [],
      adGroupRows: snapshot.raw.adGroupRows || [],
      products,
      config,
      site: shop.country,
      currency: shop.currency,
    });

    // Attach principal to ads.byAsin items
    const prodByAsin = new Map(products.map((p) => [p.asin, p]));
    adsBase.byAsin = adsBase.byAsin
      .filter((a) => prodByAsin.has(a.asin))
      .map((a) => ({
        ...a,
        principal: prodByAsin.get(a.asin)?.principal || '未分配',
        msku: prodByAsin.get(a.asin)?.msku || a.msku,
      }));

    // Step 4: Total Campaigns Panel (7/14/30d) + One-Click Root Negator + Head/Long-Tail Keyword Expansion
    const campaigns = analyzeCampaignsMultiWindow({
      camp7: snapshot.raw.camp7 || [],
      camp14: snapshot.raw.camp14 || [],
      camp30: snapshot.raw.camp30 || [],
      adProductRows: snapshot.raw.adProductRows || [],
      products,
      config,
      site: shop.country,
      currency: shop.currency,
    });

    const { rootNegateByType, expansionPool } = buildRootNegatorAndExpansion({
      terms: adsBase.terms,
      products,
      config,
      site: shop.country,
      currency: shop.currency,
    });

    const ads = {
      ...adsBase,
      campaigns,
      rootNegateByType,
      expansionPool,
    };

    // Season Overview
    const seasonOverview = config.seasons.map((s) => {
      const win = computeSeasonWindow(s, today);
      const items = products.filter((p) => p.seasonId === s.id);
      return {
        ...s,
        window: win,
        skuCount: items.length,
        totalSales: Math.round(items.reduce((sum, p) => sum + p.metrics.amount, 0) * 100) / 100,
        totalProfit: Math.round(items.reduce((sum, p) => sum + p.metrics.grossProfit, 0) * 100) / 100,
        totalVolume: items.reduce((sum, p) => sum + p.metrics.volume, 0),
        totalStock: items.reduce((sum, p) => sum + p.inventory.available, 0),
        urgentReorder: items.filter((p) => p.pacing.hasGapBeforeArrival || p.pacing.pacingStatus === 'no_inbound_risk').length,
        clearanceCount: items.filter((p) => p.diagnosis.restockAction === 'clearance').length,
        newCount: items.filter((p) => p.futureWindow.isFuture2to7m || p.shippedNoStock).length,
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
      futureNewCount: products.filter((p) => p.futureWindow.isFuture2to7m || p.shippedNoStock).length,
      shippedNoStockCount: products.filter((p) => p.shippedNoStock).length,
      pacingGapCount: products.filter((p) => p.pacing.hasGapBeforeArrival).length,
      urgentImageCount: products.filter((p) => p.urgentImageAlert).length,
      totalSales: Math.round(totalSales * 100) / 100,
      totalProfit: Math.round(totalProfit * 100) / 100,
      avgMargin: totalSales > 0 ? Math.round((totalProfit / totalSales) * 1000) / 10 : 0,
      totalSpend: Math.round(totalSpend * 100) / 100,
      tacos: totalSales > 0 ? Math.round((totalSpend / totalSales) * 1000) / 10 : 0,
      totalVolume,
      avgCvr: totalSessions > 0 ? Math.round((totalVolume / totalSessions) * 1000) / 10 : 0,
      principals: [...new Set(products.map((p) => p.principal).filter(Boolean))],
    };

    return {
      shop,
      shops,
      days: snapshot.days,
      dateRange: { startDate: snapshot.startDate, endDate: snapshot.endDate },
      fetchedAt: snapshot.fetchedAt,
      fromCache: snapshot.fromCache,
      includeHm1,
      config,
      opsStore,
      kpis,
      seasonOverview,
      products,
      shipments,
      ads,
    };
  }
}
