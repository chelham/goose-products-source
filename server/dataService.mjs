import { replace } from './safeJson.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from './env.mjs';
import { LingxingMcpClient } from './mcpClient.mjs';
import { loadConfig, saveConfig } from './configStore.mjs';
import { loadOpsStore } from './opsStore.mjs';
import { analyzeProducts, analyzeSearchTerms, computeSeasonWindow, classifyProductSeason } from './gooseEngine.mjs';
import {
  enrichProductsFull,
  analyzeCampaignsMultiWindow,
  buildRootNegatorAndExpansion,
  buildSkuLinkedAds,
  computeFutureWindowInfo,
  computeNewProductGrade,
  resolvePrincipal,
  indexShipmentsByAsin,
} from './opsEngine.mjs';
import { loadFreightTracks, syncYuntuoByFbaIds, loadYtConfig } from './freightTracker.mjs';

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

function syncError(message) {
  return Object.assign(new Error(message), {code:'SYNC_INCOMPLETE'});
}

function reportRows(value) {
  const rows = [value, value?.list, value?.data].find(Array.isArray);
  if (!rows || value?.success === false || value?.error || rows.some(r => !r || typeof r !== 'object' || Array.isArray(r)))
    throw syncError('领星报表格式异常');
  return rows;
}

function checkShops(previous, shops) {
  const ids = new Set(shops.map(s => s.sid));
  if (!ids.size || ids.size !== shops.length || shops.some(s => !/^\d+$/.test(s.sid) || Number(s.sid) <= 0))
    throw syncError('店铺列表为空或编号异常');
  if (previous?.some(s => !ids.has(String(s.sid)))) throw syncError('店铺数量减少，请核对领星授权范围');
}

function checkListings(previous, rows, sids) {
  if (!rows.length) throw syncError('商品清单为空');
  for (const sid of sids) {
    const count = list => list.filter(r => r._sid === String(sid)).length;
    const before = count(previous), after = count(rows);
    if ((before && !after) || (before >= 20 && after * 2 < before))
      throw syncError('店铺 ' + sid + ' 商品条数异常（' + before + ' → ' + after + '）');
  }
}

function writeCacheFile(cache) {
  ensureDataDir();
  replace(CACHE_PATH, Buffer.from(JSON.stringify(cache)));
}

function formatDateUsSite(d) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

function getDateRange(days = 30) {
  const n = Math.max(1, Math.round(Number(days) || 30));
  const endYmd = formatDateUsSite(new Date());
  const endUtc = new Date(`${endYmd}T12:00:00Z`);
  const startUtc = new Date(endUtc.getTime() - (n - 1) * 86400000);
  const startYmd = startUtc.toISOString().slice(0, 10);
  return {
    startDate: startYmd,
    endDate: endYmd,
    reportDate: `${startYmd} - ${endYmd}`,
  };
}

export class GooseDataService {
  constructor() {
    this.client = new LingxingMcpClient();
    this.cache = readCacheFile();
    this.inflight = new Map();
    this.v4BundleCache = null;
    this.v4SyncPromise = null;
    this.autoSyncTimer = null;

    const cfg = loadConfig();
    const envMin = Number(process.env.AUTO_SYNC_MINUTES);
    const savedEnabled = cfg.autoSync?.enabled !== false;
    const savedMin = Number(cfg.autoSync?.intervalMinutes || (Number.isFinite(envMin) && envMin > 0 ? envMin : 30));
    const clampedMin = Math.max(10, Math.min(240, Number.isFinite(savedMin) ? Math.round(savedMin) : 30));
    const latestCacheMs = this.getLatestCacheMs();

    this.v4Sync = {
      enabled: Number.isFinite(envMin) && envMin === 0 ? false : savedEnabled,
      intervalMinutes: clampedMin,
      version: latestCacheMs > 0 ? 1 : 0,
      syncing: false,
      step: '',
      progressPct: 0,
      lastSyncAtMs: latestCacheMs,
      lastSyncDurationSec: 0,
      lastSyncSource: latestCacheMs > 0 ? 'cache' : '',
      lastSyncError: '',
      nextSyncAtMs: 0,
    };
  }

  getLatestCacheMs() {
    const c = this.cache || {};
    const times = [
      Number(c.listingsCache?.fetchedAtMs || 0),
      Number(c.shipmentsCache?.fetchedAtMs || 0),
      Number(c.purchaseOrdersCache?.fetchedAtMs || 0),
      Number(c.localStockCache?.fetchedAtMs || 0),
    ];
    if (c.snapshots && typeof c.snapshots === 'object') {
      for (const v of Object.values(c.snapshots)) {
        times.push(Number(v?.fetchedAtMs || 0));
      }
    }
    return Math.max(0, ...times);
  }

  getSyncStatus() {
    const s = this.v4Sync;
    return {
      configured: this.client.isConfigured(),
      enabled: Boolean(s.enabled),
      intervalMinutes: Number(s.intervalMinutes || 30),
      version: Number(s.version || 0),
      syncing: Boolean(s.syncing),
      step: s.step || '',
      progressPct: Number(s.progressPct || 0),
      lastSyncAtMs: Number(s.lastSyncAtMs || 0),
      lastSyncAt: s.lastSyncAtMs ? new Date(s.lastSyncAtMs).toISOString() : '',
      lastSyncDurationSec: Number(s.lastSyncDurationSec || 0),
      lastSyncSource: s.lastSyncSource || '',
      warnings: s.warnings || [],
      lastSyncError: s.lastSyncError || '',
      nextSyncAtMs: Number(s.nextSyncAtMs || 0),
      nextSyncAt: s.nextSyncAtMs ? new Date(s.nextSyncAtMs).toISOString() : '',
      hasBundle: Boolean(this.v4BundleCache || this.getLatestCacheMs() > 0),
    };
  }

  isCacheUsable(fetchedAtMs, ttlMs) {
    if (this._preferDiskCache && Number(fetchedAtMs || 0) > 0) return true;
    return Boolean(fetchedAtMs && Date.now() - fetchedAtMs < ttlMs);
  }

  hasCompleteDiskCache() {
    const c = this.cache || {};
    return Boolean(Array.isArray(c.shops) && c.shops.length > 0 && c.snapshots && Object.keys(c.snapshots).length > 0);
  }

  initAutoSync() {
    if (this.autoSyncTimer) {
      clearTimeout(this.autoSyncTimer);
      this.autoSyncTimer = null;
    }
    // Pre-warm RAM bundle immediately from disk cache (takes ~30ms, zero network wait!)
    if (!this.v4BundleCache && this.hasCompleteDiskCache()) {
      this.getV4Bundle({ forceRefresh: false }).catch(() => {});
    }
    if (!this.v4Sync.enabled || !this.client.isConfigured()) {
      this.v4Sync.nextSyncAtMs = 0;
      return;
    }
    const intervalMs = this.v4Sync.intervalMinutes * 60 * 1000;
    const ageMs = this.v4Sync.lastSyncAtMs > 0 ? (Date.now() - this.v4Sync.lastSyncAtMs) : Infinity;
    // If cache is already >= intervalMinutes old (or empty), catch up quietly 3s after server boot
    const delayMs = ageMs >= intervalMs ? 3000 : Math.max(5000, intervalMs - ageMs);
    this.scheduleNextAutoSync(delayMs, ageMs >= intervalMs ? 'startup' : 'auto');
  }

  scheduleNextAutoSync(delayMs, source = 'auto') {
    if (this.autoSyncTimer) {
      clearTimeout(this.autoSyncTimer);
      this.autoSyncTimer = null;
    }
    if (!this.v4Sync.enabled || !this.client.isConfigured()) {
      this.v4Sync.nextSyncAtMs = 0;
      return;
    }
    const safeDelay = Math.max(2000, Number(delayMs || this.v4Sync.intervalMinutes * 60 * 1000));
    this.v4Sync.nextSyncAtMs = Date.now() + safeDelay;
    this.autoSyncTimer = setTimeout(() => {
      this.autoSyncTimer = null;
      this.triggerBackgroundSync({ source, forceAll: false }).catch((err) => {
        console.warn('[GooseOps AutoSync] background tick error:', err?.message || err);
      });
    }, safeDelay);
    if (typeof this.autoSyncTimer.unref === 'function') this.autoSyncTimer.unref();
  }

  updateAutoSyncConfig({ enabled, intervalMinutes } = {}) {
    const cfg = loadConfig();
    const nextEnabled = enabled !== undefined ? Boolean(enabled) : Boolean(this.v4Sync.enabled);
    const parsedMin = intervalMinutes !== undefined ? Number(intervalMinutes) : this.v4Sync.intervalMinutes;
    const nextMin = Math.max(10, Math.min(240, Number.isFinite(parsedMin) ? Math.round(parsedMin) : 30));

    this.v4Sync.enabled = nextEnabled;
    this.v4Sync.intervalMinutes = nextMin;
    cfg.autoSync = { enabled: nextEnabled, intervalMinutes: nextMin };
    saveConfig(cfg);

    if (!nextEnabled) {
      if (this.autoSyncTimer) { clearTimeout(this.autoSyncTimer); this.autoSyncTimer = null; }
      this.v4Sync.nextSyncAtMs = 0;
    } else if (!this.v4Sync.syncing) {
      const intervalMs = nextMin * 60 * 1000;
      const ageMs = this.v4Sync.lastSyncAtMs > 0 ? (Date.now() - this.v4Sync.lastSyncAtMs) : Infinity;
      const delayMs = ageMs >= intervalMs ? 3000 : Math.max(5000, intervalMs - ageMs);
      this.scheduleNextAutoSync(delayMs, 'auto');
    }
    return this.getSyncStatus();
  }

  getActiveYtFbaIds() {
    const list = this.cache?.shipmentsCache?.list || [];
    const existingTracks = loadFreightTracks().tracks || {};
    const ACTIVE_STATUSES = new Set(['IN_TRANSIT', 'SHIPPED', 'WORKING', 'RECEIVING', 'DELIVERED']);
    const EXCLUDE_STATUSES = new Set(['CANCELLED', 'DELETED']);
    const ids = new Set();
    for (const sh of list) {
      if (!sh) continue;
      const stU = String(sh.shipment_status || '').toUpperCase();
      if (EXCLUDE_STATUSES.has(stU)) continue;
      const name = String(sh.local_sta_name || sh.shipment_name || '');
      const id = String(sh.shipment_id || sh.id || '').trim().toUpperCase();
      if (!id || !/^YT/i.test(name)) continue;
      const isClosed = String(sh.is_closed) === '1' || stU === 'CLOSED';
      if (!isClosed && ACTIVE_STATUSES.has(stU)) {
        ids.add(id);
      } else if (isClosed) {
        // Backfill closed historical YT shipments ONCE (until cached with deliveredDate & service) for channel avg arrival stats
        const prev = existingTracks[id];
        if (!prev || (!prev.isDeliveredByCarrier && !prev.deliveredDate) || !prev.service) {
          ids.add(id);
        }
      }
    }
    return [...ids];
  }

  triggerBackgroundSync({ source = 'manual', forceAll = false } = {}) {
    if (!this.client.isConfigured()) {
      this.v4Sync.lastSyncError = '未配置 LINGXING_MCP_KEY';
      return Promise.resolve({ ok: false, error: this.v4Sync.lastSyncError, status: this.getSyncStatus() });
    }
    if (this.v4SyncPromise) {
      return Promise.resolve({ ok: true, alreadySyncing: true, status: this.getSyncStatus() });
    }

    const startedAt = Date.now();
    this.v4Sync.syncing = true;
    this.v4Sync.step = '连接领星 OpenMCP...';
    this.v4Sync.progressPct = 5;
    this.v4Sync.lastSyncError = '';

    const run = (async () => {
      try {
        console.log(`[GooseOps Sync] Start (${source}, forceAll=${forceAll}) at ${new Date(startedAt).toLocaleTimeString('zh-CN', { hour12: false })}`);
        if (loadYtConfig().configured) {
          const ytIds = this.getActiveYtFbaIds();
          if (ytIds.length) {
            this.v4Sync.step = `同步云驼 YT 物流轨迹 (${ytIds.length}票)...`;
            this.v4Sync.progressPct = 10;
            try {
              const ytRes = await syncYuntuoByFbaIds(ytIds);
              if (ytRes.ok) console.log(`[GooseOps YT Sync] Matched ${ytRes.matched}/${ytRes.queried} shipments`);
            } catch (ytErr) {
              console.warn(`[GooseOps YT Sync] Skipped: ${ytErr?.message || ytErr}`);
            }
          }
        }
        const bundle = await this.getV4Bundle({
          forceRefresh: true,
          syncMode: forceAll ? 'manual' : 'auto',
          onProgress: (step, pct) => {
            this.v4Sync.step = step;
            this.v4Sync.progressPct = pct;
          },
        });
        const elapsedSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
        this.v4Sync.lastSyncAtMs = Date.now();
        this.v4Sync.lastSyncDurationSec = elapsedSec;
        this.v4Sync.lastSyncSource = source;
        this.v4Sync.lastSyncError = '';
        this.v4Sync.version = (this.v4Sync.version || 0) + 1;
        this.v4Sync.step = '';
        this.v4Sync.progressPct = 100;
        this.v4BundleCache = {
          ...bundle,
          generatedAt: new Date(this.v4Sync.lastSyncAtMs).toISOString(),
          fromCache: false,
        };
        console.log(`[GooseOps Sync] Done (${source}) in ${elapsedSec}s -> v${this.v4Sync.version}`);
        return { ok: true, status: this.getSyncStatus() };
      } catch (err) {
        const msg = err?.message || String(err);
        this.v4Sync.lastSyncError = msg;
        this.v4Sync.step = '';
        console.error(`[GooseOps Sync] Failed (${source}):`, msg);
        return { ok: false, error: msg, status: this.getSyncStatus() };
      } finally {
        this.v4Sync.syncing = false;
        this.v4SyncPromise = null;
        if (this.v4Sync.enabled && this.client.isConfigured()) {
          this.scheduleNextAutoSync(this.v4Sync.intervalMinutes * 60 * 1000, 'auto');
        }
      }
    })();

    this.v4SyncPromise = run;
    return run;
  }

  getStatus() {
    return {
      configured: this.client.isConfigured(),
      endpoint: this.client.url,
      readOnly: true,
      shops: this.cache.shops || [],
      cachedKeys: Object.keys(this.cache.snapshots || {}),
      sync: this.getSyncStatus(),
    };
  }

  async getShops(forceRefresh = false) {
    if (this._stageShops) return this._stageShops;
    const fresh = this.isCacheUsable(this.cache.shopsFetchedAtMs, 6 * 3600 * 1000);
    if (!forceRefresh && fresh && Array.isArray(this.cache.shops) && this.cache.shops.length) {
      return this.cache.shops;
    }
    const rawShops = await this.client.getAuthShops();
    if (!Array.isArray(rawShops)) throw syncError('店铺列表异常');
    const shops = rawShops
      .map((s) => ({
        sid: String(s.sid),
        profileId: String(s.profile_id),
        alias: s.alias || `Shop-${s.sid}`,
        country: s.country || 'US',
        currency: s.country === 'CA' ? 'CAD' : 'USD',
      }))
      .sort((a, b) => (a.country === 'US' ? -1 : b.country === 'US' ? 1 : 0));

    checkShops(this.cache.shops, shops);
    this.cache.shops = shops;
    this.cache.shopsFetchedAtMs = Date.now();
    this._saveCache();
    return shops;
  }

  async fetchOpenShipments(forceRefresh = false, sidsList = null) {
    const shops = sidsList ? null : await this.getShops(false);
    const sidsStr = sidsList
      ? sidsList.join(',')
      : (shops?.length ? shops.map((s) => s.sid).join(',') : '5845,5846,7204,7205');
    const existing = this.cache.shipmentsCache;
    if (!forceRefresh && existing && existing.sidsKey === sidsStr && this.isCacheUsable(existing.fetchedAtMs, 6 * 3600 * 1000)) {
      return existing.list || [];
    }
    const { startDate, endDate } = getDateRange(180);
    const all = [];
    let offset = 0;
    const length = 200;
    for (let page = 0; page < 3; page++) {
      try {
        const res = await this.client.action('get_fba_shipment_list', {
          search_field_time: 'create_date',
          start_date: startDate,
          end_date: endDate,
          sids: sidsStr,
          mids: '',
          is_sta: '',
          is_closed: '',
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
        const list = reportRows(res);
        all.push(...list);
        if (list.length < length) break;
        offset += length;
      } catch (err) {
        throw syncError('货件读取失败');
      }
    }
    this.cache.shipmentsCache = { fetchedAtMs: Date.now(), sidsKey: sidsStr, list: all };
    this._saveCache();
    return all;
  }

  async fetchAllListings(sids = ['5845', '5846', '7204', '7205'], forceRefresh = false) {
    const sidsKey = sids.join(',');
    const existing = this.cache.listingsCache;
    if (!forceRefresh && existing && existing.sidsKey === sidsKey && this.isCacheUsable(existing.fetchedAtMs, 6 * 3600 * 1000) && Array.isArray(existing.list) && existing.list.length > 0) {
      return existing.list;
    }
    const all = [];
    for (const sid of sids) {
      let offset = 0;
      for (let page = 0; ; page++) {
        if (page >= 50) throw syncError('商品分页超过安全上限，请核对商品数量');
        try {
          const res = await this.client.action('erp_listing', {
            sids: String(sid),
            offset,
            length: 200,
            pvi_ids: '',
          });
          const list = reportRows(res);
          for (const r of list) all.push({ ...r, _sid: String(sid) });
          if (list.length < 200) break;
          offset += 200;
        } catch (err) {
          throw syncError('商品清单读取失败');
        }
      }
    }
    checkListings(existing?.list || [], all, sids);
    this.cache.listingsCache = { fetchedAtMs: Date.now(), sidsKey, list: all };
    this._saveCache();
    return all;
  }

  async fetchLocalProducts(forceRefresh = false) {
    const existing = this.cache.localProductsCache;
    if (!forceRefresh && existing && this.isCacheUsable(existing.fetchedAtMs, 12 * 3600 * 1000) && Array.isArray(existing.list) && existing.list.length > 0) {
      return existing.list;
    }
    const bySku = new Map();
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    for (const prefix of ['HM', 'IG100']) {
      for (let offset = 0; offset < 1200; offset += 200) {
        let list = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            if (offset > 0 || attempt > 0) await wait(350);
            const res = await this.client.action('products_list', {
              is_aux: 0,
              offset,
              length: 200,
              product_type: [1, 2],
              search_field: 'sku',
              search_value: prefix,
            });
            list = reportRows(res);
            break;
          } catch (err) {
            console.warn(`[fetchLocalProducts] prefix=${prefix} offset=${offset} attempt=${attempt + 1} failed:`, err.message);
            if (attempt === 1) throw syncError('本地产品读取失败');
          }
        }
        if (!list || !list.length) break;
        for (const x of list) {
          if (!x?.sku) continue;
          bySku.set(String(x.sku).trim().toUpperCase(), x);
        }
        if (list.length < 200) break;
      }
    }
    const all = [...bySku.values()];
    if (all.length > 0) {
      this.cache.localProductsCache = { fetchedAtMs: Date.now(), list: all };
      this._saveCache();
      return all;
    }
    return Array.isArray(existing?.list) ? existing.list : [];
  }

  async fetchPurchaseReport(forceRefresh = false) {
    const existing = this.cache.purchaseReportCache;
    if (!forceRefresh && existing && this.isCacheUsable(existing.fetchedAtMs, 6 * 3600 * 1000) && Array.isArray(existing.list) && existing.list.length > 0) {
      return existing.list;
    }
    const endDate = new Date().toISOString().slice(0, 10);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const all = [];
    for (const prefix of ['HM', 'IG100']) {
      for (let offset = 0; offset < 1000; offset += 200) {
        let list = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            if (offset > 0 || attempt > 0) await wait(350);
            const res = await this.client.action('analytics_show_product_list', {
              time_type: 1,
              start_date: '2024-01-01',
              end_date: endDate,
              offset,
              length: 200,
              search_field: 'sku',
              search_value: prefix,
            });
            list = reportRows(res);
            break;
          } catch (err) {
            console.warn(`[fetchPurchaseReport] prefix=${prefix} offset=${offset} attempt=${attempt + 1} failed:`, err.message);
            if (attempt === 1) throw syncError('采购报表读取失败');
          }
        }
        if (!list || !list.length) break;
        for (const r of list) all.push(r);
        if (list.length < 200) break;
      }
    }
    if (all.length > 0) {
      this.cache.purchaseReportCache = { fetchedAtMs: Date.now(), list: all };
      this._saveCache();
      return all;
    }
    return Array.isArray(existing?.list) ? existing.list : [];
  }

  async fetchLocalWarehouseStock(forceRefresh = false) {
    const existing = this.cache.localStockCache;
    if (!forceRefresh && existing && this.isCacheUsable(existing.fetchedAtMs, 6 * 3600 * 1000) && Array.isArray(existing.list) && existing.list.length > 0) {
      return existing.list;
    }
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const all = [];
    for (const prefix of ['HM', 'IG100']) {
      for (let offset = 0; offset < 1000; offset += 200) {
        let list = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            if (offset > 0 || attempt > 0) await wait(350);
            const res = await this.client.action('inventory_detail_list', {
              offset,
              length: 200,
              search_field: 'sku',
              search_value: prefix,
            });
            list = reportRows(res);
            break;
          } catch (err) {
            console.warn(`[fetchLocalWarehouseStock] prefix=${prefix} offset=${offset} attempt=${attempt + 1} failed:`, err.message);
            if (attempt === 1) throw syncError('国内仓库存读取失败');
          }
        }
        if (!list || !list.length) break;
        for (const r of list) all.push(r);
        if (list.length < 200) break;
      }
    }
    if (all.length > 0) {
      this.cache.localStockCache = { fetchedAtMs: Date.now(), list: all };
      this._saveCache();
      return all;
    }
    return Array.isArray(existing?.list) ? existing.list : [];
  }

  async fetchPurchaseOrders(forceRefresh = false) {
    const existing = this.cache.purchaseOrdersCache;
    if (!forceRefresh && existing && this.isCacheUsable(existing.fetchedAtMs, 4 * 3600 * 1000) && Array.isArray(existing.list) && existing.list.length > 0) {
      return existing.list;
    }
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const bySn = new Map();
    for (const prefix of ['HM', 'IG100']) {
      for (let offset = 0; offset < 1200; offset += 200) {
        let list = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            if (offset > 0 || attempt > 0) await wait(350);
            const res = await this.client.action('purchase_order_page_list', {
              offset,
              length: 200,
              status: '',
              search_field: 'sku',
              search_value: prefix,
              sort_field: 'create_time',
              sort_type: 'desc',
            });
            list = reportRows(res);
            break;
          } catch (err) {
            console.warn(`[fetchPurchaseOrders] prefix=${prefix} offset=${offset} attempt=${attempt + 1} failed:`, err.message);
            if (attempt === 1) throw syncError('采购单读取失败');
          }
        }
        if (!list || !list.length) break;
        for (const po of list) {
          if (!po || !po.order_sn || Number(po.status) === -1) continue;
          const items = Array.isArray(po.item_list) ? po.item_list : [];
          if (!bySn.has(po.order_sn)) {
            bySn.set(po.order_sn, { ...po, item_list: [...items] });
          } else {
            const existingPo = bySn.get(po.order_sn);
            const seenSkus = new Set((existingPo.item_list || []).map((it) => String(it?.sku || '').trim().toUpperCase()));
            for (const it of items) {
              const su = String(it?.sku || '').trim().toUpperCase();
              if (su && !seenSkus.has(su)) {
                seenSkus.add(su);
                existingPo.item_list.push(it);
              }
            }
          }
        }
        if (list.length < 200) break;
      }
    }
    // Lingxing purchase_order_page_list hard-truncates item_list to 5 items per PO,
    // and purchase_order_detail silently drops payloads under concurrency — expand sequentially with retry.
    const truncatedPos = [...bySn.values()].filter((po) => {
      const len = Array.isArray(po.item_list) ? po.item_list.length : 0;
      const itemNum = Number(po.item_num || 0);
      return (itemNum > len) || (itemNum === 0 && len >= 5);
    });
    for (const po of truncatedPos) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          await wait(attempt === 0 ? 120 : 500);
          const det = await this.client.action('purchase_order_detail', { order_sn: po.order_sn });
          const detItems = Array.isArray(det?.item_list)
            ? det.item_list
            : (Array.isArray(det?.list) ? det.list : (Array.isArray(det?.items) ? det.items : []));
          if (detItems.length > (po.item_list?.length || 0)) {
            po.item_list = detItems;
            break;
          }
          if (detItems.length > 0 && detItems.length >= Number(po.item_num || 0)) break;
        } catch (err) {
          if (attempt === 1) throw syncError('采购明细读取失败');
        }
      }
    }
    const all = [...bySn.values()];
    if (all.length > 0) {
      this.cache.purchaseOrdersCache = { fetchedAtMs: Date.now(), list: all };
      this._saveCache();
      return all;
    }
    return Array.isArray(existing?.list) ? existing.list : [];
  }

  async fetchCumulativeSales(shops = [], forceRefresh = false) {
    const existing = this.cache.cumSalesCache;
    if (!forceRefresh && existing && this.isCacheUsable(existing.fetchedAtMs, 12 * 3600 * 1000) && existing.bySidAsin && existing.bySiteModel) {
      return existing;
    }
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const fmt = (d) => d.toISOString().slice(0, 10);
    // Build non-overlapping <=365-day windows from 2025-01-01 to today
    const windows = [];
    let endD = new Date();
    const minD = new Date('2025-01-01T00:00:00Z');
    while (endD >= minD) {
      const startD = new Date(endD.getTime() - 364 * 86400 * 1000);
      const clamped = startD < minD ? minD : startD;
      windows.push({ startDate: fmt(clamped), endDate: fmt(endD) });
      endD = new Date(clamped.getTime() - 86400 * 1000);
    }

    const bySidAsin = {};
    const bySiteModel = {};
    let fetchedRows = 0;

    for (const shop of shops) {
      if (!shop || !shop.sid) continue;
      const sid = String(shop.sid);
      const site = shop.country === 'CA' ? 'CA' : 'US';
      const currency = shop.currency || (site === 'CA' ? 'CAD' : 'USD');
      for (const w of windows) {
        await wait(250);
        const rows = await this.fetchAllProductPerformance({
          sid,
          startDate: w.startDate,
          endDate: w.endDate,
          currency,
        });
        fetchedRows += rows.length;
        for (const r of rows) {
          const vol = Math.round(Number(r.volume || 0));
          if (vol <= 0) continue;
          const asin = String(
            r.asin
            || (Array.isArray(r.asins) && (r.asins[0]?.asin || r.asins[0]))
            || (Array.isArray(r.asin_list) && r.asin_list[0])
            || ''
          ).trim();
          if (asin) {
            const k = `${sid}_${asin}`;
            bySidAsin[k] = (bySidAsin[k] || 0) + vol;
          }
          const mskuStr = String(r.msku_sid_str || '');
          const modelArr = Array.isArray(r.model) ? r.model.join(' ') : String(r.model || '');
          const m = `${mskuStr} ${modelArr}`.toUpperCase().match(/(HM\d{4,6}|IG\d{4,6})/);
          if (m) {
            const mk = `${site}_${m[1]}`;
            bySiteModel[mk] = (bySiteModel[mk] || 0) + vol;
          }
        }
      }
    }

    if (fetchedRows > 0) {
      const payload = { fetchedAtMs: Date.now(), bySidAsin, bySiteModel };
      this.cache.cumSalesCache = payload;
      this._saveCache();
      return payload;
    }
    return existing || { fetchedAtMs: 0, bySidAsin: {}, bySiteModel: {} };
  }

  /**
   * Fetch real historical Lingxing FBM shipping charges (`cgOtherCostsTotal` / `fbmSalesQuantity`)
   * from `get_profit_report_msku` over the last 3 calendar months (12h cache).
   */
  async fetchFbmHistFreight(shops = [], forceRefresh = false) {
    const sidecarPath = path.join(DATA_DIR, 'fbm-hist-freight.json');
    const writeSidecar = (payload) => {
      if (this._staging) { this._pendingSidecar = payload; return; }
      try {
        ensureDataDir();
        fs.writeFileSync(sidecarPath, JSON.stringify(payload, null, 2), 'utf-8');
      } catch {}
    };
    const existing = this.cache.fbmHistFreightCache;
    const hasData = Boolean(existing?.bySiteAsin && Object.keys(existing.bySiteAsin).length > 0);
    if (!forceRefresh && hasData && this.isCacheUsable(existing.fetchedAtMs, 12 * 3600 * 1000)) {
      if (!fs.existsSync(sidecarPath)) writeSidecar(existing);
      return existing;
    }
    const sids = (shops || []).map((s) => Number(s.sid)).filter((n) => Number.isFinite(n) && n > 0);
    if (!sids.length) {
      return existing || { fetchedAtMs: 0, months: [], bySiteAsin: {}, bySiteSku: {}, bySiteModel: {}, siteAvg: { US: { unitRmb: 37.16, qty: 0 }, CA: { unitRmb: 32.17, qty: 0 } } };
    }
    const today = new Date();
    const curY = today.getUTCFullYear();
    const curM = today.getUTCMonth() + 1;
    const todayYmd = today.toISOString().slice(0, 10);
    const ranges = [];
    for (let delta = 2; delta >= 0; delta--) {
      const d = new Date(Date.UTC(curY, curM - 1 - delta, 1));
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth() + 1;
      const ym = `${y}-${String(m).padStart(2, '0')}`;
      const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const startDate = `${ym}-01`;
      const monthEnd = `${ym}-${String(lastDay).padStart(2, '0')}`;
      ranges.push({ ym, startDate, endDate: monthEnd > todayYmd ? todayYmd : monthEnd });
    }

    const accAsin = new Map();
    const accSku = new Map();
    const accModel = new Map();
    const accSite = { US: { q: 0, cost: 0 }, CA: { q: 0, cost: 0 } };
    let fetchedRows = 0;

    try {
      for (const rg of ranges) {
        for (let offset = 0; offset < 800; offset += 200) {
          const res = await this.client.action('get_profit_report_msku', {
            sids,
            startDate: rg.startDate,
            endDate: rg.endDate,
            currencyCode: 'CNY',
            offset,
            length: 200,
          });
          const recs = reportRows(res?.records ?? res?.data?.records ?? res?.data?.list);
          fetchedRows += recs.length;
          for (const r of recs) {
            const fbmQ = Number(r.fbmSalesQuantity || 0);
            const otherCost = Math.abs(Number(r.cgOtherCostsTotal || 0));
            if (!(fbmQ > 0 && otherCost > 0)) continue;
            const site = String(r.countryCode || '').toUpperCase() === 'CA' || /CA/i.test(String(r.storeName || '')) ? 'CA' : 'US';
            accSite[site].q += fbmQ;
            accSite[site].cost += otherCost;
            const bump = (map, key) => {
              if (!key) return;
              const prev = map.get(key) || { q: 0, cost: 0 };
              prev.q += fbmQ;
              prev.cost += otherCost;
              map.set(key, prev);
            };
            const asin = String(r.asin || '').trim();
            const lsku = String(r.localSku || '').trim().toUpperCase();
            const mod = String(r.model || '').trim().toUpperCase();
            if (asin) bump(accAsin, `${site}:${asin}`);
            if (lsku) bump(accSku, `${site}:${lsku}`);
            if (mod) bump(accModel, `${site}:${mod}`);
          }
          if (recs.length < 200) break;
        }
      }
    } catch (err) {
      this._warnings?.add('历史运费读取失败，沿用缓存或默认估值');
      fetchedRows = 0;
    }

    const toObj = (map) => {
      const o = {};
      for (const [k, v] of map.entries()) {
        if (v.q > 0 && v.cost > 0) {
          o[k] = { unitRmb: Math.round((v.cost / v.q) * 100) / 100, qty: v.q, costRmb: Math.round(v.cost * 100) / 100 };
        }
      }
      return o;
    };

    if (fetchedRows > 0 && (accSite.US.q > 0 || accSite.CA.q > 0)) {
      const payload = {
        fetchedAtMs: Date.now(),
        months: ranges.map((x) => x.ym),
        bySiteAsin: toObj(accAsin),
        bySiteSku: toObj(accSku),
        bySiteModel: toObj(accModel),
        siteAvg: {
          US: { unitRmb: accSite.US.q > 0 ? Math.round((accSite.US.cost / accSite.US.q) * 100) / 100 : 37.16, qty: accSite.US.q },
          CA: { unitRmb: accSite.CA.q > 0 ? Math.round((accSite.CA.cost / accSite.CA.q) * 100) / 100 : 32.17, qty: accSite.CA.q },
        },
      };
      this.cache.fbmHistFreightCache = payload;
      this._saveCache();
      writeSidecar(payload);
      return payload;
    }
    return existing || {
      fetchedAtMs: 0,
      months: ranges.map((x) => x.ym),
      bySiteAsin: {},
      bySiteSku: {},
      bySiteModel: {},
      siteAvg: { US: { unitRmb: 37.16, qty: 0 }, CA: { unitRmb: 32.17, qty: 0 } },
    };
  }

  async fetchRawSnapshot({ sid, profileId, currency = 'USD', days = 30, forceRefresh = false }) {
    const cacheKey = `${sid}_${days}_v4`;
    const existing = this.cache.snapshots?.[cacheKey];
    if (!forceRefresh && existing && this.isCacheUsable(existing.fetchedAtMs, 6 * 3600 * 1000)) {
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
        searchTermRows14, searchTermRows7,
      ] = await runBatch([
        () => this.fetchAllProductPerformance({ sid, startDate: dr30.startDate, endDate: dr30.endDate, currency }),
        () => this.fetchOrderProfitList({ sid, startDate: dr30.startDate, endDate: dr30.endDate, currency }),
        () => this.fetchAllProductPerformance({ sid, startDate: dr14.startDate, endDate: dr14.endDate, currency }),
        () => this.fetchOrderProfitList({ sid, startDate: dr14.startDate, endDate: dr14.endDate, currency }),
        () => this.fetchAllProductPerformance({ sid, startDate: dr7.startDate, endDate: dr7.endDate, currency }),
        () => this.fetchOrderProfitList({ sid, startDate: dr7.startDate, endDate: dr7.endDate, currency }),
        () => this.fetchAllFbaValid(),
        () => this._stageShipments ?? this.fetchOpenShipments(forceRefresh),
        () => this.fetchCampaignReport({ profileId, reportDate: dr30.reportDate }),
        () => this.fetchAdProductReport({ profileId, reportDate: drSel.reportDate }),
        () => this.fetchCampaignReport({ profileId, reportDate: dr14.reportDate }),
        () => this.fetchAdGroupReport({ profileId, reportDate: drSel.reportDate }),
        () => this.fetchCampaignReport({ profileId, reportDate: dr7.reportDate }),
        () => this.fetchSearchTerms({ profileId, reportDate: drSel.reportDate }),
        () => this.fetchSearchTerms({ profileId, reportDate: dr14.reportDate, compact: true }),
        () => this.fetchSearchTerms({ profileId, reportDate: dr7.reportDate, compact: true }),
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
          perf14: perf14,
          perf7: perf7,
          orderProfitList: op30,
          op14: op14,
          op7: op7,
          fbaList: fbaList,
          rawShipments: rawShipments,
          camp30: camp30,
          camp14: camp14,
          camp7: camp7,
          adProductRows: adProductRows,
          adGroupRows: adGroupRows,
          searchTermRows: searchTermRows,
          searchTermRows14: searchTermRows14,
          searchTermRows7: searchTermRows7,
        },
      };

      if (!this.cache.snapshots) this.cache.snapshots = {};
      this.cache.snapshots[cacheKey] = snapshot;
      this._saveCache();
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
    const queryPages = async (sDate, eDate) => {
      const rows = [];
      let offset = 0;
      const length = 200;
      for (let page = 0; page < 3; page++) {
        const res = await this.client.action('query_order_profit_list', {
          start_date: sDate,
          end_date: eDate,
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
        const list = reportRows(res);
        rows.push(...list);
        if (list.length < length) break;
        offset += length;
      }
      return rows;
    };

    let all = [];
    try {
      all = await queryPages(startDate, endDate);
    } catch (err) {
      // Fallback: if Lingxing's real-time today partition throws internal error, retry ending yesterday
      const prevEnd = new Date(new Date(`${endDate}T00:00:00Z`).getTime() - 86400000).toISOString().slice(0, 10);
      if (prevEnd > startDate) {
        try {
          console.warn(`[fetchOrderProfitList] ${endDate} failed (${err.message}), retrying with end_date=${prevEnd}...`);
          all = await queryPages(startDate, prevEnd);
          this._warnings?.add('订单利润仅更新至昨天');
        } catch (err2) {
          throw syncError('订单利润读取失败');
        }
      } else {
        throw syncError('订单利润读取失败');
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
        const list = reportRows(res);
        all.push(...list);
        if (list.length < length) break;
        offset += length;
      } catch (err) {
        throw syncError('商品表现读取失败');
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
        const list = reportRows(res);
        all.push(...list);
        if (list.length < length) break;
        offset += length;
      } catch {
        throw syncError('FBA 库存读取失败');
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
      const list = reportRows(res);
      return list.filter((r) => r && r.campaign_id && r.spends_percent !== '100%');
    } catch (err) {
      throw syncError('广告活动读取失败');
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
        const list = reportRows(res);
        const clean = list.filter((r) => r && r.asin);
        all.push(...clean);
        if (clean.length < length || Number(clean[clean.length - 1]?.spends || 0) === 0) break;
        offset += length;
      } catch (err) {
        throw syncError('广告商品读取失败');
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
      const list = reportRows(res);
      return list.filter((r) => r && r.ad_group_id && r.spends_percent !== '100%');
    } catch (err) {
      throw syncError('广告组读取失败');
    }
  }

  async fetchSearchTerms({ profileId, reportDate, compact = false }) {
    const byKey = new Map();
    const queries = compact
      ? [
          { page: 1, length: 200, sort_field: 'spends', sort_type: 'desc' },
          { page: 2, length: 200, sort_field: 'spends', sort_type: 'desc' },
          { page: 1, length: 200, sort_field: 'orders', sort_type: 'desc' },
        ]
      : [
          { page: 1, length: 200, sort_field: 'spends', sort_type: 'desc' },
          { page: 2, length: 200, sort_field: 'spends', sort_type: 'desc' },
          { page: 3, length: 200, sort_field: 'spends', sort_type: 'desc' },
          { page: 1, length: 200, sort_field: 'clicks', sort_type: 'desc' },
          { page: 1, length: 200, sort_field: 'orders', sort_type: 'desc' },
          { page: 1, length: 200, sort_field: 'impressions', sort_type: 'desc' },
        ];

    for (const q of queries) {
      let list = [];
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const pageRes = await this.client.action('ad_campaign_search_term_report', {
            profile_ids: [String(profileId)],
            report_date: reportDate,
            ...q,
          });
          list = reportRows(pageRes);
          break;
        } catch (err) {
          if (attempt === 1) throw syncError('搜索词读取失败');
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 600));
            continue;
          }
        }
      }
      for (const row of list) {
        if (!row?.query || row.spends_percent === '100%') continue;
        const k = row.st_md5 || row.record_id || `${row.campaign_id}_${row.ad_group_id}_${row.query}`;
        if (!byKey.has(k)) byKey.set(k, row);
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
      campaigns: [
        ...(snapshot.raw.camp30 || []),
        ...(snapshot.raw.camp14 || []),
        ...(snapshot.raw.camp7 || []),
      ],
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

  async fetchStorePerfWindows({ sid, currency = 'USD', forceRefresh = false } = {}) {
    if (!sid) return null;
    const key = `${sid}_${currency}`;
    if (!this.cache.igPerfCache) this.cache.igPerfCache = {};
    const existing = this.cache.igPerfCache[key];
    if (!forceRefresh && existing && this.isCacheUsable(existing.fetchedAtMs, 6 * 3600 * 1000)) {
      return existing;
    }
    const dr7 = getDateRange(7);
    const dr14 = getDateRange(14);
    const dr30 = getDateRange(30);
    const [perf30, op30] = await Promise.all([
      this.fetchAllProductPerformance({ sid, startDate: dr30.startDate, endDate: dr30.endDate, currency }),
      this.fetchOrderProfitList({ sid, startDate: dr30.startDate, endDate: dr30.endDate, currency }),
    ]);
    const [perf14, op14] = await Promise.all([
      this.fetchAllProductPerformance({ sid, startDate: dr14.startDate, endDate: dr14.endDate, currency }),
      this.fetchOrderProfitList({ sid, startDate: dr14.startDate, endDate: dr14.endDate, currency }),
    ]);
    const [perf7, op7] = await Promise.all([
      this.fetchAllProductPerformance({ sid, startDate: dr7.startDate, endDate: dr7.endDate, currency }),
      this.fetchOrderProfitList({ sid, startDate: dr7.startDate, endDate: dr7.endDate, currency }),
    ]);
    const rec = {
      sid: String(sid),
      fetchedAtMs: Date.now(),
      perf30: perf30,
      perf14: perf14,
      perf7: perf7,
      op30: op30,
      op14: op14,
      op7: op7,
    };
    this.cache.igPerfCache[key] = rec;
    this._saveCache();
    return rec;
  }

  async fetchStoreAdSnapshot({ profileId, currency = 'USD', forceRefresh = false } = {}) {
    if (!profileId || profileId === 'undefined') return null;
    const key = `${profileId}_${currency}`;
    if (!this.cache.igAdsCache) this.cache.igAdsCache = {};
    const existing = this.cache.igAdsCache[key];
    if (!forceRefresh && existing && this.isCacheUsable(existing.fetchedAtMs, 6 * 3600 * 1000)) {
      return existing;
    }
    const dr7 = getDateRange(7);
    const dr14 = getDateRange(14);
    const dr30 = getDateRange(30);
    const [camp30, adProductRows] = await Promise.all([
      this.fetchCampaignReport({ profileId, reportDate: dr30.reportDate }),
      this.fetchAdProductReport({ profileId, reportDate: dr30.reportDate }),
    ]);
    // Skip extra 14d/7d/term calls if store has zero campaigns at all (e.g. InGozen-CA)
    if (!camp30.length && !adProductRows.length) {
      const emptyRec = { profileId: String(profileId), fetchedAtMs: Date.now(), camp30: [], camp14: [], camp7: [], adProductRows: [], searchTermRows: [], searchTermRows14: [], searchTermRows7: [] };
      this.cache.igAdsCache[key] = emptyRec;
      this._saveCache();
      return emptyRec;
    }
    const [camp14, camp7] = await Promise.all([
      this.fetchCampaignReport({ profileId, reportDate: dr14.reportDate }),
      this.fetchCampaignReport({ profileId, reportDate: dr7.reportDate }),
    ]);
    const searchTermRows = await this.fetchSearchTerms({ profileId, reportDate: dr30.reportDate });
    const [searchTermRows14, searchTermRows7] = await Promise.all([
      this.fetchSearchTerms({ profileId, reportDate: dr14.reportDate, compact: true }),
      this.fetchSearchTerms({ profileId, reportDate: dr7.reportDate, compact: true }),
    ]);
    const rec = {
      profileId: String(profileId),
      fetchedAtMs: Date.now(),
      camp30: camp30,
      camp14: camp14,
      camp7: camp7,
      adProductRows: adProductRows,
      searchTermRows: searchTermRows,
      searchTermRows14: searchTermRows14,
      searchTermRows7: searchTermRows7,
    };
    this.cache.igAdsCache[key] = rec;
    this._saveCache();
    return rec;
  }

  _saveCache() {
    if (this._staging) this._dirty = true;
    else writeCacheFile(this.cache);
  }

  async getV4Bundle(options = {}) {
    if (!options.forceRefresh && this.v4BundleCache)
      return { ...this.v4BundleCache, syncMeta: this.getSyncStatus() };
    if (this._building) {
      if (!options.forceRefresh || this._buildingLive) return this._building;
      await this._building.catch(() => {});
      return this.getV4Bundle(options);
    }
    this._buildingLive = Boolean(options.forceRefresh);
    this._building = this._publishBundle(options);
    try { return await this._building; }
    finally { this._building = null; }
  }

  async _publishBundle(options) {
    // Keep all writes isolated, including unfinished siblings of a rejected Promise.all.
    const stage = Object.assign(Object.create(this), {
      cache: structuredClone(this.cache), inflight: new Map(), v4Sync: {...this.v4Sync},
      _staging: true, _warnings: new Set(), v4BundleCache: null,
    });
    try {
      await stage._buildV4Bundle(options);
      if (!options.forceRefresh) {
        for (const warning of stage.cache.syncWarnings || []) stage._warnings.add(warning);
      }
      stage.cache.syncWarnings = [...stage._warnings];
      if (stage._dirty) writeCacheFile(stage.cache);
      this.cache = stage.cache;
      this.v4BundleCache = stage.v4BundleCache;
      if (stage._pendingSidecar) {
        try { replace(path.join(DATA_DIR,'fbm-hist-freight.json'),Buffer.from(JSON.stringify(stage._pendingSidecar))); }
        catch { stage._warnings.add('历史运费副本写入失败'); }
      }
      this.v4Sync.lastSyncAtMs = options.forceRefresh ? Date.now() : stage.v4Sync.lastSyncAtMs;
      this.v4Sync.version = stage.v4Sync.version;
      if (options.forceRefresh || !this.v4BundleCache.fromCache) this.v4Sync.lastSyncError = '';
      this.v4Sync.warnings = [...stage._warnings];
      return { ...this.v4BundleCache, syncMeta: this.getSyncStatus() };
    } catch (err) {
      const failure = err.code === 'SYNC_INCOMPLETE' ? err : syncError('同步未完成，请检查领星连接和本机存储');
      this.v4Sync.lastSyncError = failure.message;
      throw failure;
    }
  }

  async _buildV4Bundle({ forceRefresh = false, syncMode = 'auto', onProgress = null } = {}) {
    if (!forceRefresh && this.v4BundleCache) {
      return { ...this.v4BundleCache, syncMeta: this.getSyncStatus() };
    }
    const report = (step, pct) => {
      if (typeof onProgress === 'function') {
        try { onProgress(step, pct); } catch {}
      }
    };
    // Stale-while-revalidate: if disk cache already exists and caller did not request forceRefresh,
    // serve instantly from disk cache (~30ms) while the 30-min background scheduler catches up asynchronously!
    const useStaleDiskNow = Boolean(!forceRefresh && this.hasCompleteDiskCache());
    const prevPrefer = this._preferDiskCache;
    if (useStaleDiskNow) this._preferDiskCache = true;

    let shops, gigaUs, gigaCa, igUs, igCa, allSids;
    let allListings, allShipments, localProducts, purchaseReport, localStock, purchaseOrders, cumSales, fbmHist;
    let usRaw, caRaw, igUsPerf, igCaPerf, igUsAds, igCaAds;
    try {
      // During 30-min background auto-sync, keep slow static catalogs (shops/localProducts/cumSales) on their 6h/12h TTL
      // while refreshing all live stock, shipments, orders, profit & ad metrics to stay fast and under MCP rate limits.
      const refreshStatic = Boolean(forceRefresh && syncMode === 'manual');
      const refreshLive = Boolean(forceRefresh);

      report('拉取店铺与FBA在库清单...', 10);
      shops = await this.getShops(refreshStatic);
      this._stageShops = shops;
      gigaUs = shops.find((s) => s.country === 'US' && /giga/i.test(s.alias)) || shops.find((s) => s.country === 'US');
      gigaCa = shops.find((s) => s.country === 'CA' && /giga/i.test(s.alias)) || shops.find((s) => s.country === 'CA');
      igUs = shops.find((s) => s.country === 'US' && /ingozen/i.test(s.alias)) || null;
      igCa = shops.find((s) => s.country === 'CA' && /ingozen/i.test(s.alias)) || null;
      allSids = shops.map((s) => String(s.sid));

      // Fetch sequentially to stay safely below Lingxing MCP per-endpoint rate limits
      allListings = await this.fetchAllListings(allSids, refreshLive);
      report('拉取FBA在途货件与国内仓采购...', 24);
      allShipments = await this.fetchOpenShipments(refreshLive, allSids);
      this._stageShipments = allShipments;
      localProducts = await this.fetchLocalProducts(refreshStatic);
      purchaseReport = await this.fetchPurchaseReport(refreshLive);
      localStock = await this.fetchLocalWarehouseStock(refreshLive);
      purchaseOrders = await this.fetchPurchaseOrders(refreshLive);
      cumSales = await this.fetchCumulativeSales(shops, refreshStatic);
      fbmHist = await this.fetchFbmHistFreight(shops, refreshStatic);
      report('拉取 Giga US 7/14/30天利润与广告...', 45);
      usRaw = gigaUs ? await this.getWorkbenchData({ sid: gigaUs.sid, days: 30, forceRefresh: refreshLive }) : null;
      report('拉取 Giga CA 7/14/30天利润与广告...', 66);
      caRaw = gigaCa ? await this.getWorkbenchData({ sid: gigaCa.sid, days: 30, forceRefresh: refreshLive }) : null;
      report('拉取 InGozen 店铺业绩与广告...', 82);
      igUsPerf = igUs ? await this.fetchStorePerfWindows({ sid: igUs.sid, currency: 'USD', forceRefresh: refreshLive }) : null;
      igCaPerf = igCa ? await this.fetchStorePerfWindows({ sid: igCa.sid, currency: 'CAD', forceRefresh: refreshLive }) : null;
      igUsAds = igUs ? await this.fetchStoreAdSnapshot({ profileId: igUs.profileId, currency: 'USD', forceRefresh: refreshLive }) : null;
      igCaAds = igCa ? await this.fetchStoreAdSnapshot({ profileId: igCa.profileId, currency: 'CAD', forceRefresh: refreshLive }) : null;
      report('汇总计算工作台指标...', 94);
    } finally {
      this._preferDiskCache = prevPrefer;
    }

    const cfg = loadConfig();
    const today = new Date();
    const baseDate = today.toISOString().slice(0, 10);

    // Aggregate exact real-time FBA inventory & real FBA fee per sid + asin across all listings of that ASIN
    const listAgg = new Map();
    for (const r of allListings) {
      const mskuStr = String(r.msku || '').trim();
      const isCctGky = /^(CCT|GKY|IG\d+)/i.test(mskuStr);
      const isGooseHm = /^HM\d+/i.test(mskuStr) && /goose|porch/i.test(String(r.item_name || ''));
      if (!isCctGky && !isGooseHm) continue;
      const k = `${r._sid}_${r.asin}`;
      const imgUrl = String(r.small_image_url || '').trim();
      const hasImg = Boolean(imgUrl);
      const fulfillable = Number(r.afn_fulfillable_quantity || 0);
      const fcRes = Number(r.reserved_fc_transfers || 0) + Number(r.reserved_fc_processing || 0);
      const totVol = Number(r.total_volume || 0);
      const fbaFee = Math.max(Number(r.fba_fee || 0), Number(r.report_fba_fee || 0));
      if (!listAgg.has(k)) {
        listAgg.set(k, { r, hasImg, imgUrl, avail: fulfillable, fcRes, totVol, fbaFee });
      } else {
        const e = listAgg.get(k);
        e.avail += fulfillable;
        e.fcRes += fcRes;
        e.totVol += totVol;
        if (fbaFee > e.fbaFee) e.fbaFee = fbaFee;
        if (hasImg && !e.hasImg) { e.hasImg = true; e.imgUrl = imgUrl; }
        if (/-FBM$/i.test(String(e.r.msku || '')) && !/-FBM$/i.test(String(r.msku || ''))) e.r = r;
      }
    }

    const extractModelNum = (msku = '', model = '') => {
      const s = String(msku || model || '').toUpperCase();
      const mHM = s.match(/HM(\d{4,6})/);
      if (mHM) return Number(mHM[1]);
      const mIG = s.match(/IG(\d{4,6})/);
      if (mIG) return 300000 + Number(mIG[1]);
      const any = s.match(/(\d{3,6})/);
      return any ? Number(any[1]) : 999999;
    };
    const extractModelCode = (msku = '', fallback = '') => {
      const s = String(msku || '').toUpperCase();
      const m = s.match(/(HM\d{4,6}|IG\d{4,6})/);
      return m ? m[1] : (fallback || s.slice(0, 10));
    };
    const extractLetterCode = (msku = '') => {
      const s = String(msku || '').toUpperCase().replace(/-IG$/i, '').replace(/-FBM$/i, '').replace(/-\d+$/, '');
      const m = s.match(/(?:HM|IG)\d+[_-]([A-Z]+)/i);
      if (!m) return 'OTHER';
      const raw = m[1].toUpperCase();
      return raw === 'ZHUHE' ? 'ZUHE' : raw;
    };
    const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
    const r1 = (n) => Math.round(Number(n || 0) * 10) / 10;
    const packWin = (w, fbm = null) => {
      const obj = {
        vol: w?.vol || 0, amt: r2(w?.amt), op: r2(w?.orderProfit), om: r1(w?.orderMargin),
        preM: r1(w?.preAdMargin), uPre: r2(w?.unitPreAd),
        cvr: r1(w?.cvr), tacos: r1(w?.tacos), vel: r2(w?.dailyVel),
        ctr: r2(w?.ctr), nat: r1(w?.natRate), prc: r2(w?.price), impr: w?.impressions || 0,
        sess: w?.sessions || 0, cl: w?.clicks || 0, spn: r2(w?.spend),
      };
      if (fbm) obj.fbm = fbm;
      return obj;
    };

    // Build SKU/Model gross weight map (in grams) for exact FBM shipping cost calculation
    const weightBySku = new Map();
    const weightByModel = new Map();
    for (const lp of (this.cache?.localProductsCache?.list || [])) {
      let wt = Number(lp.cg_product_gross_weight || 0);
      if (String(lp.cg_product_gross_weight_unit || 'g').toLowerCase() === 'kg') wt *= 1000;
      if (!(wt > 0)) continue;
      wt = Math.round(wt);
      const skuU = String(lp.sku || '').trim().toUpperCase();
      const modU = String(lp.model || '').trim().toUpperCase();
      if (skuU) weightBySku.set(skuU, wt);
      if (modU) weightByModel.set(modU, Math.max(wt, weightByModel.get(modU) || 0));
    }
    const lookupWeightG = (localSku = '', msku = '', model = '') => {
      const tryKeys = [
        String(localSku || '').trim().toUpperCase(),
        String(msku || '').trim().toUpperCase().replace(/^(CCT|GKY)[_-]/, '').replace(/-IG$|-FBM$|-\d+$/g, ''),
      ].filter(Boolean);
      for (const k of tryKeys) {
        if (weightBySku.has(k)) return { weightG: weightBySku.get(k), weightSrc: 'sku' };
      }
      const modU = String(model || extractModelCode(msku) || '').trim().toUpperCase();
      if (modU && weightByModel.has(modU)) return { weightG: weightByModel.get(modU), weightSrc: 'model' };
      return { weightG: 140, weightSrc: 'default' };
    };

    const lookupFbmHistRmb = (site = 'US', asin = '', localSku = '', msku = '', model = '') => {
      const s = site === 'CA' ? 'CA' : 'US';
      const byA = fbmHist?.bySiteAsin || {};
      const byS = fbmHist?.bySiteSku || {};
      const byM = fbmHist?.bySiteModel || {};
      if (asin && byA[`${s}:${asin}`]) {
        const hit = byA[`${s}:${asin}`];
        return { unitRmb: hit.unitRmb, qty: hit.qty, src: 'asin' };
      }
      const trySkus = [
        String(localSku || '').trim().toUpperCase(),
        String(msku || '').trim().toUpperCase().replace(/^(CCT|GKY)[_-]/, '').replace(/-IG$|-FBM$|-\d+$/g, ''),
      ].filter(Boolean);
      for (const sk of trySkus) {
        if (byS[`${s}:${sk}`]) {
          const hit = byS[`${s}:${sk}`];
          return { unitRmb: hit.unitRmb, qty: hit.qty, src: 'sku' };
        }
      }
      const modU = String(model || extractModelCode(msku) || '').trim().toUpperCase();
      if (modU && byM[`${s}:${modU}`]) {
        const hit = byM[`${s}:${modU}`];
        return { unitRmb: hit.unitRmb, qty: hit.qty, src: 'model' };
      }
      return { unitRmb: 0, qty: 0, src: '' };
    };

    // Index raw orderProfit rows by ASIN and extract exact FBM metrics (only populated when mfn_volume > 0)
    const indexOpByAsin = (arr) => {
      const m = new Map();
      for (const row of arr || []) {
        const a = (Array.isArray(row.asin_list) && row.asin_list[0]) || (Array.isArray(row.asins) && row.asins[0]?.asin) || row.asin || row.relation_key;
        if (a) m.set(a, row);
      }
      return m;
    };
    // Build exact per-ASIN -FBM SKU / FBM-campaign ad spend across 7d / 14d / 30d (eliminating FBA ad dilution!)
    const buildFbmAdMap = (adProductRows = [], camp7 = [], camp14 = [], camp30 = []) => {
      const c7 = new Map((camp7 || []).map((x) => [String(x.campaign_id || ''), Number(x.spends || x.cost || 0)]));
      const c14 = new Map((camp14 || []).map((x) => [String(x.campaign_id || ''), Number(x.spends || x.cost || 0)]));
      const c30 = new Map((camp30 || []).map((x) => [String(x.campaign_id || ''), Number(x.spends || x.cost || 0)]));
      const campTot = new Map();
      for (const r of adProductRows || []) {
        const cid = String(r.campaign_id || '');
        if (!cid) continue;
        campTot.set(cid, (campTot.get(cid) || 0) + Number(r.spends || r.cost || 0));
      }
      const out = new Map();
      for (const r of adProductRows || []) {
        const sku = String(r.sku || r.seller_sku || '');
        const cname = String(r.campaign_name || '');
        const isFbmAd = /-FBM\b|[-_]FBM/i.test(sku) || /\bFBM\b|[-_]FBM|FBM[-_]/i.test(cname);
        if (!isFbmAd) continue;
        const asin = String(r.asin || '');
        const cid = String(r.campaign_id || '');
        if (!asin) continue;
        const sp30 = Number(r.spends || r.cost || 0);
        const ct = campTot.get(cid) || 0;
        const shareInCamp = ct > 0 ? Math.min(1, sp30 / ct) : 0;
        if (!out.has(asin)) out.set(asin, { d7: 0, d14: 0, d30: 0, ord30: 0, camps: new Set(), hasAny: false });
        const e = out.get(asin);
        e.hasAny = true;
        e.d30 += sp30;
        e.d14 += (c14.get(cid) || 0) * shareInCamp;
        e.d7 += (c7.get(cid) || 0) * shareInCamp;
        e.ord30 += Number(r.orders || 0);
        if (sp30 > 0 || (c30.get(cid) || 0) > 0) e.camps.add(cid);
      }
      const fin = new Map();
      for (const [asin, e] of out.entries()) {
        fin.set(asin, {
          d7: r2(e.d7), d14: r2(e.d14), d30: r2(e.d30),
          ord30: e.ord30, camps: e.camps.size, hasAny: e.hasAny,
        });
      }
      return fin;
    };

    const extractFbmWin = (op, fbmAd = null, wk = 'd30') => {
      if (!op) return null;
      const mfnV = Number(op.mfn_volume || 0);
      if (!(mfnV > 0)) return null;
      const afnV = Number(op.afn_volume || 0);
      const pure = afnV === 0;
      const mfnAmt = r2(op.mfn_amount || 0);
      const mfnShipRev = r2(op.mfn_shipping_cost || 0);
      const fbmRev = r2(mfnAmt + mfnShipRev);
      const totNet = r2(Number(op.net_amount || 0) || (Number(op.amount || 0) + Number(op.shipping_cost || 0)));
      const share = pure ? 1 : (totNet > 0 ? Math.min(1, fbmRev / totNet) : (mfnV / Math.max(1, mfnV + afnV)));
      const mfnPur = r2(Math.abs(Number(op.mfn_purchase_costs || 0)) || (mfnV * Math.abs(Number(op.avg_purchase_costs || 0))));
      const mfnLog = r2(Math.abs(Number(op.mfn_logistics_costs || 0)));
      const totSpend = r2(Math.abs(Number(op.spend || 0)) || (Math.abs(Number(op.ads_sp_cost || 0)) + Math.abs(Number(op.ads_sd_cost || 0)) + Math.abs(Number(op.ads_sb_cost || 0)) + Math.abs(Number(op.shared_cost_of_advertising || 0))));
      const proRatedSpend = r2(pure ? totSpend : totSpend * share);
      const realSkuSpend = fbmAd ? r2(fbmAd[wk] || 0) : 0;
      // Pure FBM: all ASIN ad spend is FBM spend; Mixed FBA+FBM: use exact -FBM SKU campaign spend (zero FBA dilution!)
      const realFbmSpend = pure ? Math.max(totSpend, realSkuSpend) : realSkuSpend;
      const hasRealFbmAd = Boolean(fbmAd && fbmAd.hasAny);
      const fbmAdCamps = fbmAd ? fbmAd.camps : 0;
      const fbmAdOrd30 = fbmAd ? fbmAd.ord30 : 0;
      const sellFeeAbs = Math.abs(Number(op.selling_fee || 0));
      const sellFeeRate = totNet > 0 && sellFeeAbs > 0 ? Math.min(0.24, Math.max(0.10, sellFeeAbs / totNet)) : 0.15;
      const fbmComm = r2(pure && sellFeeAbs > 0 ? sellFeeAbs : fbmRev * sellFeeRate);
      const totRef = Math.abs(Number(op.refund_amount || 0)) + Math.abs(Number(op.promotion_discount || 0)) + Math.abs(Number(op.promotion_fee || 0));
      const fbmRef = r2(pure ? totRef : totRef * share);
      const lxGp = r2(Number(op.gross_profit || 0));
      const lxOm = r1(Number(op.net_gross_margin || op.gross_margin || 0) * 100);
      const localSku = (Array.isArray(op.local_infos) && op.local_infos[0]?.local_sku)
        || (Array.isArray(op.price_list) && op.price_list[0]?.local_sku)
        || '';
      return {
        mfnV, afnV, pure, mfnAmt, mfnShipRev, fbmRev,
        mfnPur, mfnLog, sellFeeRate: Math.round(sellFeeRate * 1000) / 1000,
        fbmComm, fbmRef,
        fbmSpend: realFbmSpend,
        realFbmSpend, proRatedSpend, hasRealFbmAd, fbmAdCamps, fbmAdOrd30,
        lxGp, lxOm, totSpend, totNet,
        share: Math.round(share * 1000) / 1000,
        localSku,
      };
    };

    const classifyExtra = (title) => {
      const t = String(title || '').toLowerCase();
      if (/mardi gras|carnival/.test(t)) return cfg.seasons.find((s) => s.id === 'spring') || cfg.seasons[0];
      return classifyProductSeason({ item_name: title, categories: [] }, cfg.seasons, null);
    };

    const freightTracks = loadFreightTracks().tracks || {};

    const packSite = (d, gigaSid, igSid, igPerf = null, igAds = null) => {
      if (!d) {
        const emptyTp = { actionTerms: [], asinTerms: [], convTerms: [], exactNegPool: [], wordCloud: { queries: [], roots: [] }, alreadyNegHiddenCnt: 0 };
        return { shop: { alias: '未授权', country: 'US', currency: 'USD' }, sym: '$', dr: {}, seasons: [], products: [], shipments: [], ads: { campaigns: [], byAsin: [], roots: [], exp: { head: [], lt: [] }, actionTerms: [], asinTerms: [], convTerms: [], exactNegPool: [], seasonNegPresets: {}, wordCloud: { queries: [], roots: [] }, stockBrake: [], alreadyNegHiddenCnt: 0, termsByWin: { d7: emptyTp, d14: emptyTp, d30: emptyTp } } };
      }
      const sym = d.shop.currency === 'CAD' ? 'CA$' : '$';
      const site = d.shop.country;
      const domain = site === 'CA' ? 'amazon.ca' : 'amazon.com';
      const gigaShipIdx = indexShipmentsByAsin({ rawShipments: allShipments, sid: gigaSid, freightTracks, today });
      const igShipIdx = igSid ? indexShipmentsByAsin({ rawShipments: allShipments, sid: igSid, freightTracks, today }) : { byAsin: new Map(), flatShipments: [] };

      // Raw Giga 7/14/30d orderProfit & exact -FBM SKU ad spend maps
      const gigaSnap = this.cache?.snapshots?.[`${gigaSid}_30_v4`]
        || Object.values(this.cache?.snapshots || {}).find((s) => String(s?.sid) === String(gigaSid));
      const gOp7M = indexOpByAsin(gigaSnap?.raw?.op7 || []);
      const gOp14M = indexOpByAsin(gigaSnap?.raw?.op14 || []);
      const gOp30M = indexOpByAsin(gigaSnap?.raw?.orderProfitList || []);
      const gFbmAdM = buildFbmAdMap(gigaSnap?.raw?.adProductRows || [], gigaSnap?.raw?.camp7 || [], gigaSnap?.raw?.camp14 || [], gigaSnap?.raw?.camp30 || []);

      // Deduct real Lingxing historical FBM shipping from a window copy strictly for accurate New-Product Grading
      const adjustWinForGrade = (win, fbm, siteCode, weightG, fhInfo) => {
        if (!win || !fbm || !(fbm.mfnV > 0)) return win;
        const isCa = siteCode === 'CA';
        const fx = isCa ? 4.8 : 6.7;
        const formulaRmb = Math.round((((Number(weightG) || 140) / 1000) * (isCa ? 105 : 90) + (isCa ? 20 : 18) + 2) * 100) / 100;
        const siteFloor = Number(isCa ? (fbmHist?.siteAvg?.CA?.unitRmb || 32.17) : (fbmHist?.siteAvg?.US?.unitRmb || 37.16));
        const unitRmb = Number(fhInfo?.unitRmb || 0) > 0 ? Number(fhInfo.unitRmb) : Math.max(formulaRmb, siteFloor);
        const unitCur = Math.round((unitRmb / fx) * 100) / 100;
        const shipDeductCur = Math.round((unitCur * fbm.mfnV) * 100) / 100;
        const adjOp = r2(Number(win.orderProfit || 0) - shipDeductCur);
        const revDenom = Number(fbm.totNet || 0) > 0 ? Number(fbm.totNet) : (Number(win.amt || 0) + Number(fbm.mfnShipRev || 0));
        const adjOm = revDenom > 0 ? r1((adjOp / revDenom) * 100) : win.orderMargin;
        const adjPreAd = r2(Number(win.preAdProfit || 0) - shipDeductCur);
        const adjPreAdM = revDenom > 0 ? r1((adjPreAd / revDenom) * 100) : win.preAdMargin;
        const opVol = Number(win.vol || 0) || Number(fbm.mfnV + (fbm.afnV || 0));
        const adjUnitPre = opVol > 0 ? r2(adjPreAd / opVol) : win.unitPreAd;
        return {
          ...win,
          orderProfit: adjOp,
          orderMargin: adjOm,
          preAdProfit: adjPreAd,
          preAdMargin: adjPreAdM,
          unitPreAd: adjUnitPre,
        };
      };

      const products = d.products.map((p) => {
        const lm = listAgg.get(`${gigaSid}_${p.asin}`);
        const hasMainImg = lm ? lm.hasImg : Boolean(p.image);
        const imgUrl = (lm && lm.imgUrl) || p.image || '';
        const cumVol = Number(cumSales?.bySidAsin?.[`${gigaSid}_${p.asin}`] || 0);
        const totVol = Math.max(cumVol, lm ? lm.totVol : 0, p.windows?.d30?.vol || 0);
        const avail = lm ? lm.avail : 0;
        const fcRes = lm ? lm.fcRes : 0;
        const shArr = gigaShipIdx.byAsin.get(p.asin) || [];
        const inb = shArr.reduce((s, x) => s + x.qtyInTransit, 0);
        const etaD = shArr.length ? Math.min(...shArr.map((x) => x.daysUntilEta)) : null;
        const firstShip = avail === 0 && inb > 0 && totVol === 0;
        const seasonObj = cfg.seasons.find((s) => s.id === p.seasonId);
        const sw = seasonObj ? computeSeasonWindow(seasonObj, today) : { daysToPeakEnd: 999 };
        const realPur = r2(p.windows?.d30?.avgCost || p.windows?.d14?.avgCost || p.supply?.purchaseCost || 0);
        const realLog = r2(p.windows?.d30?.avgLog || p.windows?.d14?.avgLog || p.supply?.seaFreight || 0);
        const realFba = r2(Math.max(lm ? lm.fbaFee : 0, p.supply?.estFbaFee || 0));
        const gAd = gFbmAdM.get(p.asin) || null;
        const fbm7 = extractFbmWin(gOp7M.get(p.asin), gAd, 'd7');
        const fbm14 = extractFbmWin(gOp14M.get(p.asin), gAd, 'd14');
        const fbm30 = extractFbmWin(gOp30M.get(p.asin), gAd, 'd30');
        const locSkuHint = (fbm30?.localSku || fbm14?.localSku || fbm7?.localSku || lm?.r?.local_sku || '');
        const modCode = extractModelCode(p.msku, p.model);
        const wtInfo = lookupWeightG(locSkuHint, p.msku, modCode);
        const fhInfo = lookupFbmHistRmb(site, p.asin, locSkuHint, p.msku, modCode);
        let finalGrade = p.newGrade || { code: 'B', label: '🌱 B级·观察测款', tone: 'info', score: 0, bd: null, seedAlert: '', seedText: '', gate30: 'NEW', advice: '' };
        if ((fbm7?.mfnV > 0) || (fbm14?.mfnV > 0) || (fbm30?.mfnV > 0)) {
          const gd7 = adjustWinForGrade(p.windows?.d7, fbm7, site, wtInfo.weightG, fhInfo);
          const gd14 = adjustWinForGrade(p.windows?.d14, fbm14, site, wtInfo.weightG, fhInfo);
          const gd30 = adjustWinForGrade(p.windows?.d30, fbm30, site, wtInfo.weightG, fhInfo);
          finalGrade = computeNewProductGrade({
            d7: gd7, d14: gd14, d30: gd30, site,
            priceFallback: p.metrics?.price || 0,
            supply: p.supply,
            orderMargin: gd30?.hasOp ? gd30.orderMargin : (gd14?.hasOp ? gd14.orderMargin : (p.metrics?.grossMargin || 0)),
            velTrend7vs30: p.velTrend7vs30 || 0,
            shippedNoStock: Boolean(p.shippedNoStock),
            ageDays: p.ageDays,
            monthsToPeak: p.futureWindow?.monthsToPeak ?? 0,
            isEvergreen: Boolean(p.isEvergreen),
          });
        }
        return {
          asin: p.asin, store: 'Giga', site, currency: p.currency, sym, img: imgUrl,
          msku: p.msku, model: modCode, mNum: extractModelNum(p.msku, p.model),
          letterCode: extractLetterCode(p.msku),
          weightG: wtInfo.weightG, weightSrc: wtInfo.weightSrc,
          fbmHistUnitRmb: fhInfo.unitRmb, fbmHistQty: fhInfo.qty, fbmHistSrc: fhInfo.src,
          principal: p.principal, title: (p.title || '').slice(0, 72), amazonUrl: p.amazonUrl,
          seasonId: p.seasonId, seasonName: p.seasonName, seasonColor: p.seasonColor,
          isEvergreen: Boolean(p.isEvergreen), daysToPeakEnd: p.isEvergreen ? 999 : (sw.daysToPeakEnd ?? 999),
          hasMainImg, firstShip, totalVol: totVol, ageDays: p.ageDays,
          fw: { m: p.futureWindow?.monthsToPeak ?? 0, f27: Boolean(p.futureWindow?.isFuture2to7m), tag: p.futureWindow?.windowTag || '' },
          w: { d7: packWin(p.windows?.d7, fbm7), d14: packWin(p.windows?.d14, fbm14), d30: packWin(p.windows?.d30, fbm30) },
          vel: r2(p.weightedVel), avail, fcRes, inb,
          price: r2(p.metrics?.price), spend: r2(p.metrics?.spend), cvr: r1(p.metrics?.cvr), gm: r1(p.metrics?.grossMargin),
          cost: realPur || 3.5, sea: realLog || 0.6, air: r2(p.supply?.airFreight ?? 5.5),
          unitPur: realPur, unitLog: realLog, unitFba: realFba,
          grade: finalGrade,
          lp: { stage: hasMainImg ? (p.listingStatus?.stage || 'not_started') : 'not_started', mainImgOk: hasMainImg, galleryOk: Boolean(p.listingStatus?.galleryOk), aplusOk: Boolean(p.listingStatus?.aplusOk), videoOk: Boolean(p.listingStatus?.videoOk), seoOk: Boolean(p.listingStatus?.seoOk), note: p.listingStatus?.note || '' },
          pc: { etaD, lbl: '', ships: shArr.map((sh) => ({ id: sh.shipmentId, qty: sh.qtyInTransit, td: sh.transitDays || 30, dEta: sh.daysUntilEta })) },
        };
      });

      const gigaAsinSet = new Set(products.map((p) => p.asin));
      for (const [k, info] of listAgg.entries()) {
        if (!k.startsWith(`${gigaSid}_`)) continue;
        const r = info.r;
        if (gigaAsinSet.has(r.asin)) continue;
        const shArr = gigaShipIdx.byAsin.get(r.asin) || [];
        const inb = shArr.reduce((s, x) => s + x.qtyInTransit, 0);
        const seasonObj = classifyExtra(r.item_name);
        const fw = computeFutureWindowInfo(seasonObj, today);
        const gAd = gFbmAdM.get(r.asin) || null;
        const fbm7 = extractFbmWin(gOp7M.get(r.asin), gAd, 'd7');
        const fbm14 = extractFbmWin(gOp14M.get(r.asin), gAd, 'd14');
        const fbm30 = extractFbmWin(gOp30M.get(r.asin), gAd, 'd30');
        if (info.hasImg && inb === 0 && info.avail === 0 && !fw.isFuture2to7m && !fbm30 && !fbm14 && !fbm7) continue;
        const sw = computeSeasonWindow(seasonObj, today);
        const modCode = extractModelCode(r.msku);
        const locHint2 = fbm30?.localSku || fbm14?.localSku || r.local_sku || '';
        const wtInfo = lookupWeightG(locHint2, r.msku, modCode);
        const fhInfo = lookupFbmHistRmb(site, r.asin, locHint2, r.msku, modCode);
        products.push({
          asin: r.asin, store: 'Giga', site, currency: d.shop.currency, sym, img: info.imgUrl || '',
          msku: r.msku, model: modCode, mNum: extractModelNum(r.msku),
          letterCode: extractLetterCode(r.msku),
          weightG: wtInfo.weightG, weightSrc: wtInfo.weightSrc,
          fbmHistUnitRmb: fhInfo.unitRmb, fbmHistQty: fhInfo.qty, fbmHistSrc: fhInfo.src,
          principal: resolvePrincipal(r.principal_realname, r.msku),
          title: String(r.item_name || r.msku).slice(0, 72), amazonUrl: `https://www.${domain}/dp/${r.asin}`,
          seasonId: seasonObj.id, seasonName: seasonObj.name, seasonColor: seasonObj.color,
          isEvergreen: Boolean(seasonObj.isEvergreen), daysToPeakEnd: seasonObj.isEvergreen ? 999 : sw.daysToPeakEnd,
          hasMainImg: info.hasImg, firstShip: info.avail === 0 && inb > 0 && info.totVol === 0, totalVol: info.totVol, ageDays: 5,
          fw: { m: fw.monthsToPeak, f27: fw.isFuture2to7m, tag: fw.windowTag },
          w: { d7: packWin(null, fbm7), d14: packWin(null, fbm14), d30: packWin(null, fbm30) },
          vel: 0, avail: info.avail, fcRes: info.fcRes, inb, price: r2(r.price), spend: 0, cvr: 0, gm: 0,
          cost: 3.5, sea: 0.6, air: 5.5, unitPur: 0, unitLog: 0, unitFba: r2(info.fbaFee || 0),
          grade: { code: 'PREP', label: '📦 筹备新品', tone: 'teal', score: null, bd: null, seedAlert: '', seedText: '', gate30: 'PREP', advice: '无主图/在途新品，优先完成主图与Listing，抢占节前100天窗口。' },
          lp: { stage: info.hasImg ? 'images_done' : 'not_started', mainImgOk: info.hasImg, galleryOk: false, aplusOk: false, videoOk: false, seoOk: false, note: '' },
          pc: { etaD: shArr.length ? Math.min(...shArr.map((x) => x.daysUntilEta)) : null, lbl: '', ships: shArr.map((sh) => ({ id: sh.shipmentId, qty: sh.qtyInTransit, td: sh.transitDays || 30, dEta: sh.daysUntilEta })) },
        });
      }

      if (igSid) {
        const idxByAsin = indexOpByAsin;
        const p30M = idxByAsin(igPerf?.perf30), p14M = idxByAsin(igPerf?.perf14), p7M = idxByAsin(igPerf?.perf7);
        const o30M = idxByAsin(igPerf?.op30), o14M = idxByAsin(igPerf?.op14), o7M = idxByAsin(igPerf?.op7);
        const igFbmAdM = buildFbmAdMap(igAds?.adProductRows || [], igAds?.camp7 || [], igAds?.camp14 || [], igAds?.camp30 || []);
        const mkIgWin = (asin, days, pMap, oMap, fbPrice) => {
          const pf = pMap.get(asin), op = oMap.get(asin);
          const vol = Number(pf?.volume || 0) || Number(op?.volume || 0);
          const amt = r2(Number(pf?.amount || 0) || Number(op?.amount || 0));
          const sessions = Number(pf?.sessions_total || pf?.sessions || 0);
          const spend = r2(Number(pf?.spend || 0) || (Number(pf?.ads_sp_cost || 0) + Number(pf?.ads_sd_cost || 0)) || Math.abs(Number(op?.spend || 0)));
          const clicks = Number(pf?.clicks || 0), impressions = Number(pf?.impressions || 0);
          const ctr = impressions > 0 ? r2((clicks / impressions) * 100) : r2(Number(pf?.ctr || 0) * 100);
          const adOrders = Number(pf?.ad_order_quantity || pf?.ad_order_quantity_sp || 0);
          const natOrders = (pf && pf.nature_order_items !== null && pf.nature_order_items !== undefined) ? Number(pf.nature_order_items) : Math.max(0, vol - adOrders);
          const natRate = vol > 0 ? r1(Math.max(0, Math.min(100, (natOrders / vol) * 100))) : 0;
          const cvr = sessions > 0 ? r2((vol / sessions) * 100) : r2(Number(pf?.cvr || 0) * 100);
          const tacos = amt > 0 ? r1((spend / amt) * 100) : 0;
          const hasOp = Boolean(op && (Number(op.volume || 0) > 0 || Number(op.gross_profit || 0) !== 0));
          const orderProfit = hasOp ? r2(op.gross_profit) : 0;
          const orderMargin = hasOp ? r1(Number(op.gross_margin || 0) * 100) : 0;
          const opAd = hasOp ? (Math.abs(Number(op.spend || 0)) || (Math.abs(Number(op.ads_sp_cost || 0)) + Math.abs(Number(op.ads_sd_cost || 0)) + Math.abs(Number(op.shared_cost_of_advertising || 0)))) : 0;
          const preAdProfit = hasOp ? r2(orderProfit + (opAd > 0 ? opAd : spend)) : 0;
          const opAmt = hasOp ? (Number(op.amount || 0) || amt) : amt;
          const opVol = hasOp ? (Number(op.volume || 0) || vol) : vol;
          const preAdMargin = (hasOp && opAmt > 0) ? r1((preAdProfit / opAmt) * 100) : 0;
          const unitPreAd = (hasOp && opVol > 0) ? r2(preAdProfit / opVol) : 0;
          const avgCost = hasOp ? r2(Math.abs(Number(op.avg_purchase_costs || 0))) : 0;
          const avgLog = hasOp ? r2(Math.abs(Number(op.avg_logistics_costs || 0))) : 0;
          const dailyVel = r2(vol / days);
          const price = vol > 0 ? r2(amt / vol) : (Number(pf?.avg_landed_price || pf?.avg_custom_price || 0) || fbPrice);
          const wkKey = days === 7 ? 'd7' : days === 14 ? 'd14' : 'd30';
          return { days, vol, amt, sessions, spend, clicks, impressions, ctr, adOrders, natOrders, natRate, cvr, tacos, orderProfit, orderMargin, preAdProfit, preAdMargin, unitPreAd, hasOp, avgCost, avgLog, dailyVel, price, fbm: extractFbmWin(op, igFbmAdM.get(asin) || null, wkKey) };
        };

        for (const [k, info] of listAgg.entries()) {
          if (!k.startsWith(`${igSid}_`)) continue;
          const r = info.r;
          const seasonObj = classifyExtra(r.item_name);
          const fw = computeFutureWindowInfo(seasonObj, today);
          const sw = computeSeasonWindow(seasonObj, today);
          const shArr = igShipIdx.byAsin.get(r.asin) || [];
          const inb = shArr.reduce((s, x) => s + x.qtyInTransit, 0);
          const etaD = shArr.length ? Math.min(...shArr.map((x) => x.daysUntilEta)) : null;
          const fbPrice = r2(r.price);
          const d7 = mkIgWin(r.asin, 7, p7M, o7M, fbPrice);
          const d14 = mkIgWin(r.asin, 14, p14M, o14M, fbPrice);
          const d30 = mkIgWin(r.asin, 30, p30M, o30M, fbPrice);
          const vel = r2(d7.dailyVel * 0.5 + d14.dailyVel * 0.3 + d30.dailyVel * 0.2);
          const shippedNoStock = info.avail <= 0 && inb > 0;
          const realPur = r2(d30.avgCost || d14.avgCost || 0);
          const realLog = r2(d30.avgLog || d14.avgLog || 0);
          const realFba = r2(info.fbaFee || 0);
          const modCode = extractModelCode(r.msku);
          const locHint3 = d30.fbm?.localSku || d14.fbm?.localSku || d7.fbm?.localSku || r.local_sku || '';
          const wtInfo = lookupWeightG(locHint3, r.msku, modCode);
          const fhInfo = lookupFbmHistRmb(site, r.asin, locHint3, r.msku, modCode);
          const igD7 = adjustWinForGrade(d7, d7.fbm, site, wtInfo.weightG, fhInfo);
          const igD14 = adjustWinForGrade(d14, d14.fbm, site, wtInfo.weightG, fhInfo);
          const igD30 = adjustWinForGrade(d30, d30.fbm, site, wtInfo.weightG, fhInfo);
          const igGrade = (d30.vol > 0 || d14.vol > 0 || d7.vol > 0)
            ? computeNewProductGrade({
                d7: igD7, d14: igD14, d30: igD30, site, priceFallback: fbPrice,
                supply: { purchaseCost: realPur || 3.5, seaFreight: realLog || 0.6, estFbaFee: realFba || (site === 'CA' ? 6.2 : 4.2) },
                orderMargin: igD30.hasOp ? igD30.orderMargin : igD14.orderMargin,
                shippedNoStock, ageDays: 14, monthsToPeak: fw.monthsToPeak, isEvergreen: Boolean(seasonObj.isEvergreen),
              })
            : { code: 'PREP', label: '📦 InGozen新品', tone: 'teal', score: null, bd: null, seedAlert: '', seedText: '', gate30: 'PREP', preAdM: 0, unitPre: 0, promoPhase: false, promoTag: '', advice: 'InGozen 新店未来窗口新品，抢在到仓前做好主图/A+。' };

          products.push({
            asin: r.asin, store: 'InGozen', site, currency: d.shop.currency, sym, img: info.imgUrl || '',
            msku: r.msku, model: modCode, mNum: extractModelNum(r.msku),
            letterCode: extractLetterCode(r.msku),
            weightG: wtInfo.weightG, weightSrc: wtInfo.weightSrc,
            fbmHistUnitRmb: fhInfo.unitRmb, fbmHistQty: fhInfo.qty, fbmHistSrc: fhInfo.src,
            principal: resolvePrincipal(r.principal_realname, r.msku),
            title: String(r.item_name || r.msku).slice(0, 72), amazonUrl: `https://www.${domain}/dp/${r.asin}`,
            seasonId: seasonObj.id, seasonName: seasonObj.name, seasonColor: seasonObj.color,
            isEvergreen: Boolean(seasonObj.isEvergreen), daysToPeakEnd: seasonObj.isEvergreen ? 999 : sw.daysToPeakEnd,
            hasMainImg: info.hasImg, firstShip: info.avail === 0 && inb > 0 && Math.max(info.totVol, d30.vol) === 0, totalVol: Math.max(info.totVol, d30.vol), ageDays: d30.vol > 0 ? 15 : 5,
            fw: { m: fw.monthsToPeak, f27: fw.isFuture2to7m, tag: fw.windowTag },
            w: { d7: packWin(d7, d7.fbm), d14: packWin(d14, d14.fbm), d30: packWin(d30, d30.fbm) },
            vel, avail: info.avail, fcRes: info.fcRes, inb, price: d30.price || fbPrice, spend: d30.spend, cvr: r1(d30.cvr), gm: r1(igD30.orderMargin),
            cost: realPur || 3.5, sea: realLog || 0.6, air: 5.5, unitPur: realPur, unitLog: realLog, unitFba: realFba,
            grade: igGrade,
            lp: { stage: info.hasImg ? 'images_done' : 'not_started', mainImgOk: info.hasImg, galleryOk: false, aplusOk: false, videoOk: false, seoOk: false, note: '' },
            pc: { etaD, lbl: '', ships: shArr.map((sh) => ({ id: sh.shipmentId, qty: sh.qtyInTransit, td: sh.transitDays || 30, dEta: sh.daysUntilEta })) },
          });
        }
      }

      // Compute Per-Letter-Code Max Product Cost Benchmarks (同产品系列/字母后缀，产品成本取最高!)
      const letterMap = new Map();
      for (const p of products) {
        if (p.unitPur <= 0 && p.unitLog <= 0 && p.unitFba <= 0) continue;
        const code = p.letterCode || 'OTHER';
        if (!letterMap.has(code)) {
          letterMap.set(code, {
            code, count: 0,
            maxPur: 0, maxPurMsku: '',
            maxLog: 0, maxLogMsku: '',
            maxFba: 0, maxFbaMsku: '',
            maxTotalCost: 0, maxTotalMsku: '',
            minPrice: 9999, maxPrice: 0, priceSum: 0, priceCnt: 0,
            items: [],
          });
        }
        const g = letterMap.get(code);
        g.count += 1;
        if (p.unitPur > g.maxPur) { g.maxPur = p.unitPur; g.maxPurMsku = p.msku; }
        if (p.unitLog > g.maxLog) { g.maxLog = p.unitLog; g.maxLogMsku = p.msku; }
        if (p.unitFba > g.maxFba) { g.maxFba = p.unitFba; g.maxFbaMsku = p.msku; }
        const tot = r2(p.unitPur + p.unitLog);
        if (tot > g.maxTotalCost) { g.maxTotalCost = tot; g.maxTotalMsku = p.msku; }
        if (p.price > 5) {
          if (p.price < g.minPrice) g.minPrice = p.price;
          if (p.price > g.maxPrice) g.maxPrice = p.price;
          g.priceSum += p.price;
          g.priceCnt += 1;
        }
        g.items.push({
          msku: p.msku, asin: p.asin, seasonName: p.seasonName,
          pur: p.unitPur, log: p.unitLog, fba: p.unitFba,
          price: p.price, om30: p.w.d30.om,
        });
      }
      const costByLetter = [...letterMap.values()]
        .map((g) => ({
          code: g.code,
          count: g.count,
          maxPur: r2(g.maxPur),
          maxPurMsku: g.maxPurMsku,
          maxLog: r2(g.maxLog),
          maxLogMsku: g.maxLogMsku,
          maxFba: r2(g.maxFba || (site === 'CA' ? 6.5 : 4.8)),
          maxFbaMsku: g.maxFbaMsku,
          maxTotalCost: r2(g.maxTotalCost),
          maxTotalMsku: g.maxTotalMsku,
          minPrice: g.priceCnt > 0 ? r2(g.minPrice) : 0,
          maxPrice: g.priceCnt > 0 ? r2(g.maxPrice) : 0,
          avgPrice: g.priceCnt > 0 ? r2(g.priceSum / g.priceCnt) : 0,
          items: g.items.sort((a, b) => (b.pur + b.log) - (a.pur + a.log)).slice(0, 20),
        }))
        .sort((a, b) => b.count - a.count || b.maxPur - a.maxPur);

      const prodOwnerByAsin = new Map(products.map((p) => [p.asin, p.principal]));
      const packShip = (sh, storeLabel) => ({
        id: sh.shipmentId, store: storeLabel, name: (sh.localStaName || '').slice(0, 48), site,
        msku: sh.msku, asin: sh.asin, model: extractModelCode(sh.msku),
        owner: prodOwnerByAsin.get(sh.asin) || resolvePrincipal('', sh.msku) || '未分配',
        carrier: sh.carrier || 'OTHER', destWh: sh.destWh || '',
        st: sh.status, mode: sh.mode, cr: sh.createDate, sh: sh.qtyShipped, rc: sh.qtyReceived,
        qty: sh.qtyInTransit, td: sh.transitDays || 30, dEta: sh.daysUntilEta,
        etaDate: sh.etaDate || '', etaSource: sh.etaSource || 'default_30d',
        isTodayEta: Boolean(sh.isTodayEta), isOverdue: Boolean(sh.isOverdue),
        isArriving3: Boolean(sh.isArriving3), isRecentShip15d: Boolean(sh.isRecentShip15d), isDeliveredByCarrier: Boolean(sh.isDeliveredByCarrier),
        hasFreightTrack: Boolean(sh.hasFreightTrack),
        waybillNo: sh.waybillNo || '', fService: sh.fService || '', cabinetNo: sh.cabinetNo || '', destCity: sh.destCity || '', fStatus: sh.fStatus || '',
        latestTrack: sh.latestTrack || '', latestTrackTime: sh.latestTrackTime || '',
        orderDate: sh.orderDate || '', sailDate: sh.sailDate || '', portEta: sh.portEta || '', railEta: sh.railEta || '', edd: sh.edd || '',
        appointmentTime: sh.appointmentTime || '', pods: Array.isArray(sh.pods) ? sh.pods : [], fUpdatedAt: sh.fUpdatedAt || '',
      });
      const shipments = gigaShipIdx.flatShipments.map((sh) => packShip(sh, 'Giga'))
        .concat(igShipIdx.flatShipments.map((sh) => packShip(sh, 'InGozen')))
        .sort((a, b) => a.dEta - b.dEta);

      // Separate read-only history shipments (RECEIVING / DELIVERED / recent 150d CLOSED) ONLY for Logistics Tracking tab (never enters 50d pacing!)
      const parseBjTimeMs = (str) => {
        const s = String(str || '').trim();
        if (!s) return 0;
        const m = s.match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2})(?::(\d{2}))?)?/);
        if (!m) return 0;
        const iso = `${m[1]}T${m[2] || '00:00'}:${m[3] || '00'}+08:00`;
        const ms = Date.parse(iso);
        return Number.isFinite(ms) ? ms : 0;
      };
      const histCutoff = new Date(today.getTime() - 150 * 86400000).toISOString().slice(0, 10);
      const historyShipments = [];
      for (const sh of allShipments) {
        if (!sh) continue;
        const sidMatch = String(sh.sid) === String(gigaSid) ? 'Giga' : (igSid && String(sh.sid) === String(igSid) ? 'InGozen' : '');
        if (!sidMatch) continue;
        const stU = String(sh.shipment_status || '').toUpperCase();
        if (stU === 'IN_TRANSIT' || stU === 'SHIPPED' || stU === 'WORKING' || stU === 'CANCELLED' || stU === 'DELETED') continue;
        const cr = String(sh.gmt_create || sh.create_time || '').slice(0, 10);
        if (stU === 'CLOSED' && cr && cr < histCutoff) continue;
        const id = String(sh.shipment_id || sh.id || '').trim().toUpperCase();
        if (!id) continue;
        const name = String(sh.local_sta_name || sh.shipment_name || id);
        const fr = freightTracks[id] || null;
        const carrier = /^YT/i.test(name) ? 'YT' : (/^NZ/i.test(name) ? 'NZ' : (fr?.carrier || 'OTHER'));
        const items = Array.isArray(sh.item_list) ? sh.item_list : [];
        const skus = [];
        let totSh = 0; let totRc = 0;
        for (const it of items) {
          const qs = Number(it.quantity_shipped || 0);
          const qr = Number(it.quantity_received || 0);
          totSh += qs; totRc += qr;
          if (it.msku || it.asin) skus.push({ msku: it.msku || '', model: extractModelCode(it.msku || ''), qty: qs, rc: qr, asin: it.asin || '' });
        }
        const dateInfo = Array.isArray(sh.date_info) ? sh.date_info : [];
        const findDi = (nm) => {
          const hit = dateInfo.find((x) => String(x?.status_name || '').toUpperCase() === nm && String(x?.status_time || '').trim());
          return hit ? String(hit.status_time).trim() : '';
        };
        const receivingAt = findDi('RECEIVING') || findDi('CHECKED_IN') || findDi('DELIVERED') || (stU === 'CLOSED' ? findDi('CLOSED') : '');
        const closedAt = findDi('CLOSED');
        const gmtModified = String(sh.gmt_modified || sh.sync_time || '').trim();
        historyShipments.push({
          id, store: sidMatch, name: name.slice(0, 48), site, carrier,
          destWh: String(fr?.destWh || sh.destination_fulfillment_center_id || '').trim().toUpperCase(),
          st: stU, mode: String(sh.sta_transportation_mode || fr?.service || '海运'), cr,
          totalQty: totSh, totalRecv: totRc, skus, isHistory: true,
          receivingAt, receivingAtMs: parseBjTimeMs(receivingAt),
          closedAt, closedAtMs: parseBjTimeMs(closedAt),
          gmtModified, gmtModifiedMs: parseBjTimeMs(gmtModified),
          hasFreightTrack: Boolean(fr),
          waybillNo: fr?.waybillNo || '', fService: fr?.service || '', cabinetNo: fr?.cabinetNo || '', destCity: fr?.destCity || '',
          fStatus: fr?.status || (stU === 'RECEIVING' ? '亚马逊接收中' : (stU === 'DELIVERED' ? '已送达' : '已关闭')),
          latestTrack: fr?.latestTrack || '', latestTrackTime: fr?.latestTrackTime || '',
          orderDate: fr?.orderDate || '', sailDate: fr?.sailDate || '', portEta: fr?.portEta || '', railEta: fr?.railEta || '',
          edd: fr?.edd || '', etaDate: fr?.edd || '', etaSource: fr?.edd ? 'freight_edd' : 'history',
          appointmentTime: fr?.appointmentTime || '', pods: Array.isArray(fr?.pods) ? fr.pods : [], fUpdatedAt: fr?.updatedAt || '',
          isDeliveredByCarrier: true, isTodayEta: false, isOverdue: false, isArriving3: false, dEta: 999,
        });
      }
      historyShipments.sort((a, b) => (b.receivingAtMs || 0) - (a.receivingAtMs || 0) || (b.cr || '').localeCompare(a.cr || '') || a.id.localeCompare(b.id));

      // Merge InGozen live ad campaigns & search terms if present!
      const igProdLookup = products
        .filter((p) => p.store === 'InGozen')
        .map((p) => ({
          asin: p.asin,
          msku: p.msku,
          model: p.model,
          principal: p.principal,
          seasonId: p.seasonId,
          seasonName: p.seasonName,
          isEvergreen: p.isEvergreen,
          isGoose: true,
          image: p.img,
          seasonTiming: { daysToPeakEnd: p.daysToPeakEnd },
          inventory: { available: p.avail || 0, inbound: p.inb || 0 },
          metrics: { breakEvenAcos: p.be || 28, grossMargin: p.w?.d30?.om || 25, price: p.price || 18 },
        }));

      let igCampaignsRaw = [];
      let igTermsRaw = [];
      let igTermsRaw14 = [];
      let igTermsRaw7 = [];
      if (igAds && (igAds.camp30?.length || igAds.searchTermRows?.length)) {
        igCampaignsRaw = analyzeCampaignsMultiWindow({
          camp30: igAds.camp30 || [],
          camp14: igAds.camp14 || [],
          camp7: igAds.camp7 || [],
          adProductRows: igAds.adProductRows || [],
          products: igProdLookup,
          config: cfg,
          site,
          currency: d.shop.currency,
        }).map((c) => ({ ...c, _store: 'InGozen' }));

        const igAllCamps = [...(igAds.camp30 || []), ...(igAds.camp14 || []), ...(igAds.camp7 || [])];
        const runIgTerms = (rows) => {
          if (!rows?.length) return [];
          const res = analyzeSearchTerms({
            rawRows: rows,
            adGroupRows: [],
            adProductRows: igAds.adProductRows || [],
            campaigns: igAllCamps,
            products: igProdLookup,
            config: cfg,
            site,
            currency: d.shop.currency,
          });
          return (res?.terms || []).map((t) => ({ ...t, _store: 'InGozen' }));
        };
        igTermsRaw = runIgTerms(igAds.searchTermRows || []);
        igTermsRaw14 = igAds.searchTermRows14?.length ? runIgTerms(igAds.searchTermRows14) : igTermsRaw;
        igTermsRaw7 = igAds.searchTermRows7?.length ? runIgTerms(igAds.searchTermRows7) : igTermsRaw14;
      }

      // Also analyze Giga 7d & 14d search term windows with live campaign states (fallback to 30d if cache predates multi-window sync)
      const gigaAllCamps = [...(gigaSnap?.raw?.camp30 || []), ...(gigaSnap?.raw?.camp14 || []), ...(gigaSnap?.raw?.camp7 || [])];
      const runGigaTerms = (rows) => {
        if (!rows?.length) return null;
        const res = analyzeSearchTerms({
          rawRows: rows,
          adGroupRows: gigaSnap?.raw?.adGroupRows || [],
          adProductRows: gigaSnap?.raw?.adProductRows || [],
          campaigns: gigaAllCamps,
          products: d.products || [],
          config: cfg,
          site,
          currency: d.shop.currency,
        });
        return (res?.terms || []).map((t) => ({ ...t, _store: 'Giga' }));
      };
      const gigaTerms30 = (d.ads.terms || []).map((t) => ({ ...t, _store: 'Giga' }));
      const gigaTerms14 = runGigaTerms(gigaSnap?.raw?.searchTermRows14) || gigaTerms30;
      const gigaTerms7 = runGigaTerms(gigaSnap?.raw?.searchTermRows7) || gigaTerms14;

      const packCamp = (c, storeLabel) => {
        const asins = (c.linkedAsins || []).map((x) => x.asin).filter(Boolean);
        const linked = (c.linkedAsins || [])[0] || null;
        const pw = (x) => ({
          spends: r2(x?.spends), sales: r2(x?.sales), orders: x?.orders || 0,
          dirOrd: x?.directOrders || 0, indOrd: x?.indirectOrders || 0,
          clicks: x?.clicks || 0, acos: r1(x?.acos), cvr: r1(x?.cvr), cpc: r2(x?.cpc),
        });
        return {
          id: c.campaignId, store: storeLabel, state: c.state || 'enabled', site: c.site, sym: c.sym || sym,
          startDate: c.startDate || '',
          name: (c.name || '').slice(0, 64), owner: c.principal, sid: c.seasonId, sName: c.seasonName,
          sp: c.sponsoredType, tt: c.targetingType, bud: r2(c.dailyBudget), oob: Boolean(c.isOutOfBudget),
          be: r1(c.breakEvenAcos), stage: c.stage || 'ramp', tAcos: r1(c.targetAcos || c.breakEvenAcos),
          topShare: r2(c.topShare), pTop: c.placementTop || 0, tibPct: c.timeInBudgetPct ?? null,
          oobHrs: r1(c.avgOobTime), sugBud: r2(c.sugBudget), haloPct: c.haloPct || 0,
          asin: linked?.asin || '', msku: linked?.msku || linked?.model || '', asins, delta: r1(c.acosDelta7vs30),
          w: { d7: pw(c.w?.d7), d14: pw(c.w?.d14), d30: pw(c.w?.d30) }, dg: c.diag,
        };
      };

      const allCampaignsFull = [
        ...(d.ads.campaigns || []).map((c) => packCamp(c, 'Giga')),
        ...igCampaignsRaw.map((c) => packCamp(c, 'InGozen')),
      ]
        .sort((a, b) => (a.state === 'enabled' ? 0 : 1) - (b.state === 'enabled' ? 0 : 1) || b.w.d7.spends - a.w.d7.spends || b.w.d30.spends - a.w.d30.spends);

      // Enrich every product with adStartDate / adDaysActive / launchStage (for 7d/14d New Product Reaction Restock Advisor)
      const adStartByKey = new Map();
      for (const c of allCampaignsFull) {
        if (!c.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(c.startDate)) continue;
        if (c.state !== 'enabled' && (c.w.d30.spends || 0) <= 0 && (c.w.d30.clicks || 0) <= 0) continue;
        for (const a of (c.asins || [])) {
          const k = `${c.store}:${a}`;
          const prev = adStartByKey.get(k);
          if (!prev || c.startDate < prev) adStartByKey.set(k, c.startDate);
        }
      }
      const todayUtcMs = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
      for (const p of products) {
        const sd = adStartByKey.get(`${p.store}:${p.asin}`) || '';
        const rawDays = sd ? Math.max(1, Math.round((todayUtcMs - Date.parse(`${sd}T00:00:00Z`)) / 86400000) + 1) : null;
        const w7 = p.w?.d7 || {};
        const w14 = p.w?.d14 || {};
        const w30 = p.w?.d30 || {};
        const hasSignal = (w30.impr || 0) > 0 || (w30.vol || 0) > 0 || (w30.sess || 0) > 0;
        const r7 = (w30.impr || 0) > 0 ? (w7.impr || 0) / w30.impr : ((w30.vol || 0) > 0 ? (w7.vol || 0) / w30.vol : 0);
        const r14 = (w30.impr || 0) > 0 ? (w14.impr || 0) / w30.impr : ((w30.vol || 0) > 0 ? (w14.vol || 0) / w30.vol : 0);
        let launchStage = 'prep';
        let adDaysActive = rawDays;
        let launchSrc = sd ? 'campaign' : 'ratio';
        if (!hasSignal) {
          launchStage = 'prep';
        } else if (((w30.impr || 0) > 0 && r7 >= 0.90) || ((w30.impr || 0) === 0 && (w30.vol || 0) > 0 && w7.vol === w30.vol) || (rawDays !== null && rawDays <= 7)) {
          launchStage = 'd7';
          adDaysActive = rawDays !== null && rawDays <= 10 ? rawDays : 7;
          launchSrc = sd && rawDays !== null && rawDays <= 10 ? 'campaign' : (sd && rawDays > 35 ? 'relaunch' : 'data_start');
        } else if (r14 >= 0.80 || (rawDays !== null && rawDays <= 14)) {
          launchStage = 'd14';
          adDaysActive = rawDays !== null && rawDays <= 16 ? rawDays : 14;
          launchSrc = sd && rawDays !== null && rawDays <= 16 ? 'campaign' : (sd && rawDays > 35 ? 'relaunch' : 'data_start');
        } else if (r14 >= 0.56 || (rawDays !== null && rawDays <= 35) || ((p.totalVol || 0) > 0 && (p.totalVol || 0) <= Math.max((w30.vol || 0) * 1.35, 180))) {
          launchStage = 'd30';
          adDaysActive = rawDays || 22;
        } else {
          launchStage = 'mature';
          adDaysActive = rawDays || 45;
        }
        p.adStartDate = sd;
        p.adDaysActive = adDaysActive;
        p.launchStage = launchStage;
        p.launchSrc = launchSrc;
        p.imprR7 = Math.round(r7 * 100);
        p.imprR14 = Math.round(r14 * 100);
      }

      const campaigns = allCampaignsFull.slice(0, 220);

      const abnByAsin = {};
      for (const c of campaigns) {
        if (c.state !== 'enabled') continue;
        if (c.dg?.d7?.status === 'inefficient' || c.dg?.d7?.status === 'budget_capped' || (c.delta >= 8 && c.w.d7.spends >= 10)) {
          for (const a of c.asins) abnByAsin[a] = (abnByAsin[a] || 0) + 1;
        }
      }

      // Stock-Brake Alerts: Enabled campaigns currently spending on SKUs with avail <= 10!
      const prodByStoreAsin = new Map(products.map((p) => [`${p.store}:${p.asin}`, p]));
      const prodByAsinAny = new Map(products.map((p) => [p.asin, p]));
      const stockBrake = [];
      for (const c of campaigns) {
        if (c.state !== 'enabled') continue;
        if ((c.w.d7.spends || 0) < 3 && (c.w.d30.spends || 0) < 15) continue;
        if (!c.asins.length) continue;
        const matchedProds = c.asins.map((a) => prodByStoreAsin.get(`${c.store}:${a}`) || prodByAsinAny.get(a)).filter(Boolean);
        if (!matchedProds.length) continue;
        // Trigger brake if ALL linked SKUs in this campaign have avail <= 10 (avoid false alarm on multi-SKU campaigns with healthy stock)
        const maxAvail = Math.max(...matchedProds.map((p) => p.avail || 0));
        if (maxAvail > 10) continue;
        const p0 = matchedProds[0];
        const nextShip = (p0.ships || [])[0] || null;
        stockBrake.push({
          cid: c.id, store: c.store, cn: c.name, sp: c.sp, bud: c.bud,
          d7Sp: c.w.d7.spends, d7Ord: c.w.d7.orders, d7Acos: c.w.d7.acos,
          d30Sp: c.w.d30.spends, asin: p0.asin, msku: p0.msku, sName: p0.seasonName,
          owner: c.owner, avail: maxAvail, inb: p0.inb || 0,
          nextEta: nextShip ? nextShip.dEta : null, vel: p0.vel || 0,
          reason: maxAvail === 0
            ? (p0.inb > 0 ? `可售0件（在途${p0.inb}件，${nextShip ? 'D+' + nextShip.dEta + '到仓' : '未入仓'}），立即暂停/保底预算防空烧` : '已断货且无在途，立即暂停活动')
            : `仅剩${maxAvail}件可售（日销${p0.vel || 0}${p0.inb > 0 ? `，在途${p0.inb}件` : ''}），建议降预算50%或控速防断货`,
        });
      }
      stockBrake.sort((a, b) => b.d7Sp - a.d7Sp || b.d30Sp - a.d30Sp);

      // Merge Giga + InGozen terms for Action Desk, Competitor ASIN Attack/Defense, Converting Word Cloud, and Exact Negation!
      const allTerms = [
        ...(d.ads.terms || []).map((t) => ({ ...t, _store: 'Giga' })),
        ...igTermsRaw,
      ];

      const campOwnerById = new Map(allCampaignsFull.map((c) => [String(c.id), c.owner]));
      const resolveTermOwner = (t) => {
        const linkedAsin = t.linkedProduct?.asin || (t.attributedAsins || [])[0] || '';
        const pHit = (linkedAsin && (prodByStoreAsin.get(`${t._store || 'Giga'}:${linkedAsin}`) || prodByAsinAny.get(linkedAsin))) || null;
        if (pHit?.principal && pHit.principal !== '未分配') return pHit.principal;
        const cOwn = campOwnerById.get(String(t.campaignId || ''));
        if (cOwn && cOwn !== '未分配') return cOwn;
        return resolvePrincipal('', t.linkedProduct?.msku || t.campaignName || '') || '未分配';
      };

      // Pre-defined Thematic Exact Negation Dictionaries (matches user's Spring G-精准否定 examples:
      // disney / hanukkah / mrs claus / sewing patterns / dr seuss + cross-season + category mismatch)
      const THEME_IP_WORDS = [
        'disney', 'dr seuss', 'seuss', 'grinch', 'mickey', 'minnie', 'snoopy', 'peanuts', 'charlie brown',
        'barbie', 'harry potter', 'hogwarts', 'star wars', 'yoda', 'darth vader', 'marvel', 'spiderman',
        'batman', 'superman', 'pokemon', 'pikachu', 'hello kitty', 'taylor swift', 'bluey', 'spongebob',
        'frozen', 'elsa', 'mario', 'luigi', 'garfield', 'scooby', 'shrek', 'minions', 'wednesday',
        'beetlejuice', 'jack skellington', 'nightmare before christmas', 'hocus pocus', 'winnie the pooh',
        'sesame street', 'elmo', 'lorax', 'cat in the hat', 'stitch', 'lilo', 'care bears',
        'nfl', 'nba', 'mlb', 'ncaa', 'lsu', 'eagles', 'chiefs', 'cowboys', 'steelers', 'packers', 'yankees',
      ];
      const THEME_DIY_WORDS = [
        'sewing pattern', 'sewing patterns', 'sewing', 'pattern', 'patterns', 'crochet', 'knit', 'knitting',
        'template', 'templates', 'diy', 'tutorial', 'pdf', 'printable', 'svg', 'how to make', 'fabric',
      ];
      const THEME_RELIGION_OTHER = [
        'hanukkah', 'chanukah', 'menorah', 'kwanzaa', 'diwali', 'passover', 'ramadan', 'eid',
        'oktoberfest', 'juneteenth', 'cinco de mayo', 'purim', 'rosh hashanah', 'dia de los muertos',
      ];
      const THEME_MISMATCH_WORDS = [
        'concrete goose', 'cement goose', 'plastic goose', 'goose statue', 'lawn statue', 'statue only',
        '7 inch', '17 inch', 'desk goose', 'mini goose', 'baby', 'toddler', 'dog', 'cat', 'pet',
        'plush', 'doll', 'american girl', 'build a bear', 't-shirt', 'tshirt', 'sweatshirt', 'hoodie',
        'pajamas', 'socks', 'mug', 'tumbler', 'sticker', 'decal', 'doormat', 'pillow', 'blanket', 'ornament',
      ];
      const SEASON_OWN_WORDS = {
        christmas: ['christmas', 'xmas', 'santa', 'mrs claus', 'claus', 'reindeer', 'elf', 'snowman', 'frosty', 'nutcracker', 'gingerbread', 'nativity', 'grinch', 'holiday', 'winter', 'snowflake', 'scarf', 'ugly sweater'],
        winter: ['winter', 'snow', 'snowman', 'snowflake', 'scarf', 'beanie', 'coat', 'sweater', 'christmas', 'santa', 'mrs claus', 'polar', 'ice'],
        halloween: ['halloween', 'witch', 'vampire', 'skeleton', 'ghost', 'zombie', 'spooky', 'scary', 'trick or treat', 'pumpkin', 'bat', 'mummy', 'frankenstein', 'dracula'],
        thanksgiving: ['thanksgiving', 'pilgrim', 'turkey', 'harvest', 'pumpkin', 'autumn', 'fall', 'scarecrow', 'cornucopia'],
        fall: ['fall', 'autumn', 'pumpkin', 'scarecrow', 'harvest', 'maple', 'leaf', 'leaves', 'thanksgiving', 'pilgrim', 'turkey', 'flannel'],
        valentine: ['valentine', 'valentines', 'cupid', 'heart', 'hearts', 'love', 'rose', 'kiss', 'galentine', 'be mine'],
        st_patrick: ['st patrick', 'st patricks', 'saint patrick', 'shamrock', 'leprechaun', 'irish', 'clover', 'lucky', 'green'],
        easter: ['easter', 'bunny', 'rabbit', 'egg', 'eggs', 'pastel', 'chick', 'peep', 'he is risen'],
        spring: ['spring', 'floral', 'flower', 'garden', 'gardener', 'bee', 'butterfly', 'rain', 'raincoat', 'frog', 'duck', 'daisy', 'tulip', 'picnic', 'pastel', 'mardi gras'],
        patriotic: ['patriotic', '4th of july', 'fourth of july', 'july 4', 'independence', 'uncle sam', 'americana', 'usa', 'american flag', 'memorial', 'veterans', 'red white blue'],
        summer: ['summer', 'beach', 'hawaiian', 'luau', 'bikini', 'swimsuit', 'mermaid', 'flamingo', 'pineapple', 'tropical', 'pool', 'sun', 'sunglasses', 'watermelon', 'lemon', 'surfing', 'sailor', 'nautical'],
        graduation: ['graduation', 'grad', 'graduate', 'class of', 'diploma', 'cap and gown', 'congrats'],
        evergreen: [],
      };
      const ALL_SEASON_CONFLICT_BANK = Object.entries(SEASON_OWN_WORDS);
      const buildSeasonNegPreset = (seasonId) => {
        const sid = String(seasonId || 'spring');
        const own = new Set(SEASON_OWN_WORDS[sid] || []);
        const cross = [];
        for (const [otherId, words] of ALL_SEASON_CONFLICT_BANK) {
          if (otherId === sid || otherId === 'evergreen') continue;
          // Allow natural adjacent pairs where overlap is expected
          if ((sid === 'christmas' && otherId === 'winter') || (sid === 'winter' && otherId === 'christmas')) continue;
          if ((sid === 'fall' && otherId === 'thanksgiving') || (sid === 'thanksgiving' && otherId === 'fall')) continue;
          for (const w of words) {
            if (!own.has(w) && !cross.includes(w)) cross.push(w);
          }
        }
        return {
          ip: THEME_IP_WORDS,
          diy: THEME_DIY_WORDS,
          religion: THEME_RELIGION_OTHER,
          crossSeason: cross,
          mismatch: THEME_MISMATCH_WORDS,
        };
      };
      const seasonNegPresets = {};
      for (const s of cfg.seasons || []) {
        seasonNegPresets[s.id] = {
          id: s.id,
          name: s.name,
          ...buildSeasonNegPreset(s.id),
        };
      }
      if (!seasonNegPresets.spring) {
        seasonNegPresets.spring = { id: 'spring', name: '春季', ...buildSeasonNegPreset('spring') };
      }

      const wordMatch = (qLower, phrase) => {
        const p = String(phrase || '').toLowerCase().trim();
        if (!p) return false;
        const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(qLower);
      };

      const STATUE_MISMATCH_GUARD = new Set(['concrete goose', 'cement goose', 'plastic goose', 'goose statue', 'lawn statue']);
      const evalThemeConflict = (query, seasonId) => {
        const ql = String(query || '').toLowerCase().trim();
        const hasOutfitIntent = /\b(outfit|outfits|clothes|clothing|costume|costumes|dress|dresses|hat|sweater|wear)\b/i.test(ql);
        const preset = seasonNegPresets[seasonId] || buildSeasonNegPreset(seasonId);
        const hits = [];
        let cat = '';
        for (const w of preset.ip || THEME_IP_WORDS) {
          if (wordMatch(ql, w)) { hits.push(w); if (!cat) cat = 'ip'; }
        }
        for (const w of preset.diy || THEME_DIY_WORDS) {
          if (wordMatch(ql, w)) { hits.push(w); if (!cat) cat = 'diy'; }
        }
        for (const w of preset.religion || THEME_RELIGION_OTHER) {
          if (wordMatch(ql, w)) { hits.push(w); if (!cat) cat = 'season'; }
        }
        if (seasonId && seasonId !== 'evergreen' && seasonId !== 'unclassified') {
          for (const w of preset.crossSeason || []) {
            if (wordMatch(ql, w)) { hits.push(w); if (!cat) cat = 'season'; }
          }
        }
        for (const w of preset.mismatch || THEME_MISMATCH_WORDS) {
          if (hasOutfitIntent && STATUE_MISMATCH_GUARD.has(w)) continue;
          if (wordMatch(ql, w)) { hits.push(w); if (!cat) cat = 'mismatch'; }
        }
        return { conflict: hits.length > 0, cat, hits: [...new Set(hits)].slice(0, 4) };
      };

      const prodByAsinMap = new Map();
      const prodSeasonByAsin = new Map();
      for (const p of products) {
        if (p.asin) {
          prodByAsinMap.set(p.asin, p);
          if (p.seasonId) prodSeasonByAsin.set(p.asin, p.seasonId);
        }
      }

      const WC_GENERIC = new Set([
        'porch', 'goose', 'geese', 'outfit', 'outfits', 'clothes', 'costume', 'costumes', 'clothing',
        'for', 'the', 'and', 'with', 'inch', 'inches', '23', '23in', '23"', 'large', 'cement', 'concrete',
        'statue', 'lawn', 'yard', 'outdoor', 'decor', 'decoration', 'decorations', 'accessory', 'accessories',
        'set', 'sets', 'day', 'gift', 'gifts', 'funny', 'cute', 'dress', 'dresses', 'hat',
      ]);

      const buildTermWindowPack = (winTerms) => {
        let alreadyNegHiddenCnt = 0;
        const actionTerms = [];
        const exactNegPool = [];
        const convTerms = [];

        for (const t of winTerms) {
          const owner = resolveTermOwner(t);
          const impr = Number(t.impressions || 0);
          const ctr = r2(t.ctr ?? (impr > 0 ? (t.clicks / impr) * 100 : 0));
          const asin = t.linkedProduct?.asin || (t.attributedAsins || [])[0] || '';
          const pInfo = asin ? prodByAsinMap.get(asin) : null;
          const model = pInfo?.model || t.linkedProduct?.model || extractModelCode(t.linkedProduct?.msku || t.campaignName || '');
          const msku = pInfo?.msku || t.linkedProduct?.msku || model || '';
          const asinsArr = [...new Set([asin, ...(t.attributedAsins || [])].filter(Boolean))];
          // Sync post-FBM accurate break-even/target ACoS when FBM-adjusted preAdM exists
          const adjPreM = Number(pInfo?.grade?.preAdM || 0);
          const effectiveTAcos = (adjPreM > 5 && adjPreM < 65)
            ? r1(Math.max(15, Math.min(45, t.adStage === 'promo' ? adjPreM * 1.05 : t.adStage === 'harvest' ? adjPreM * 0.68 : adjPreM * 0.85)))
            : r1(t.targetAcos || t.breakEvenAcos);

          const isNegCandidate = t.bucket === 'negate' || t.bucket === 'cross_season' || (t.orders === 0 && t.spends >= 4);
          if (isNegCandidate && t.alreadyNeg) alreadyNegHiddenCnt++;
          if (isNegCandidate || t.isAsinQuery || t.bucket === 'harvest' || t.orders >= 2) {
            actionTerms.push({
              q: t.query, isAsin: Boolean(t.isAsinQuery), store: t._store || 'Giga', owner,
              cid: t.campaignId, cn: (t.campaignName || '').slice(0, 52),
              agid: t.adGroupId, gn: (t.adGroupName || '').slice(0, 44),
              cState: t.campaignState || 'enabled', alreadyNeg: Boolean(t.alreadyNeg),
              impr, ctr, spn: r2(t.spends), cl: t.clicks, ord: t.orders,
              dirOrd: t.directOrders || 0, indOrd: t.indirectOrders || 0, haloPct: t.haloPct || 0, isHalo: Boolean(t.isHaloHero),
              sales: r2(t.sales), acos: r1(t.acos), cvr: r1(t.cvr), cpc: r2(t.cpc),
              sugBid: r2(t.suggestedBid), tAcos: effectiveTAcos,
              b: t.bucket, qs: t.querySeasonName || '', act: t.actionLabel,
              asin, asins: asinsArr, msku, model,
              sid: t.campaignSeasonId || 'evergreen', sName: t.campaignSeasonName || '',
              alreadyExact: Boolean(t.alreadyExact),
            });
          }

          if (!t.isAsinQuery) {
            const skuSidsSet = new Set();
            if (t.linkedProduct?.seasonId && t.linkedProduct.seasonId !== 'unclassified') {
              skuSidsSet.add(t.linkedProduct.seasonId);
            }
            for (const a of (t.attributedAsins || [])) {
              const ps = prodSeasonByAsin.get(a);
              if (ps && ps !== 'unclassified') skuSidsSet.add(ps);
            }
            if (!skuSidsSet.size && t.campaignSeasonId && t.campaignSeasonId !== 'unclassified') {
              skuSidsSet.add(t.campaignSeasonId);
            }
            const sids = [...skuSidsSet];
            const primarySid = sids[0] || t.campaignSeasonId || 'unclassified';
            const tc = evalThemeConflict(t.query, primarySid);
            if (tc.conflict || t.clicks >= 1 || t.spends > 0 || ctr >= 12) {
              exactNegPool.push({
                q: t.query, store: t._store || 'Giga', site, sym, owner,
                cid: t.campaignId, cn: (t.campaignName || '').slice(0, 52),
                agid: t.adGroupId, gn: (t.adGroupName || '').slice(0, 44),
                cState: t.campaignState || 'enabled', alreadyNeg: Boolean(t.alreadyNeg),
                impr, cl: t.clicks, ctr, spn: r2(t.spends), ord: t.orders,
                sales: r2(t.sales), cvr: r1(t.cvr), acos: r1(t.acos), cpc: r2(t.cpc),
                asin, asins: asinsArr, msku, model,
                sid: primarySid, sids, sName: t.campaignSeasonName || '未分类',
                tc: tc.conflict, tcCat: tc.cat, tcHits: tc.hits,
              });
            }
            if ((t.orders || 0) > 0) {
              convTerms.push({
                q: String(t.query || '').trim(), store: t._store || 'Giga', owner,
                ord: t.orders, dirOrd: t.directOrders || 0, indOrd: t.indirectOrders || 0,
                sales: r2(t.sales), spn: r2(t.spends), cl: t.clicks, impr, ctr,
                sid: t.campaignSeasonId || 'evergreen', sName: t.campaignSeasonName || '',
                asin, asins: asinsArr, msku, model, alreadyExact: Boolean(t.alreadyExact),
              });
            }
          }
        }
        actionTerms.sort((a, b) => (a.alreadyNeg ? 1 : 0) - (b.alreadyNeg ? 1 : 0) || b.spn - a.spn || b.ord - a.ord);
        exactNegPool.sort((a, b) => (a.alreadyNeg ? 1 : 0) - (b.alreadyNeg ? 1 : 0) || (b.tc ? 1 : 0) - (a.tc ? 1 : 0) || b.spn - a.spn || b.cl - a.cl);

        const wcQueryMap = new Map();
        const wcRootMap = new Map();
        for (const t of convTerms) {
          const ql = String(t.q || '').toLowerCase().trim();
          if (!ql) continue;
          if (!wcQueryMap.has(ql)) {
            wcQueryMap.set(ql, {
              q: t.q, ord: 0, dirOrd: 0, indOrd: 0, sales: 0, spn: 0, cl: 0,
              sids: new Set(), sName: t.sName || '', models: new Set(), asins: new Set(), owners: new Set(), alreadyExact: false,
            });
          }
          const qe = wcQueryMap.get(ql);
          qe.ord += t.ord; qe.dirOrd += (t.dirOrd || 0); qe.indOrd += (t.indOrd || 0);
          qe.sales += t.sales; qe.spn += t.spn; qe.cl += t.cl;
          if (t.sid) qe.sids.add(t.sid);
          if (t.model) qe.models.add(t.model);
          if (t.asin) qe.asins.add(t.asin);
          if (t.owner) qe.owners.add(t.owner);
          if (t.alreadyExact) qe.alreadyExact = true;

          const toks = ql.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 2 && !WC_GENERIC.has(w));
          const seenRoots = new Set(toks);
          for (const rt of seenRoots) {
            if (!wcRootMap.has(rt)) {
              wcRootMap.set(rt, {
                q: rt, ord: 0, dirOrd: 0, indOrd: 0, sales: 0, spn: 0, cl: 0,
                termCnt: 0, sampleQ: [], sids: new Set(), sName: t.sName || '', models: new Set(), asins: new Set(), owners: new Set(),
              });
            }
            const re = wcRootMap.get(rt);
            re.ord += t.ord; re.dirOrd += (t.dirOrd || 0); re.indOrd += (t.indOrd || 0);
            re.sales += t.sales; re.spn += t.spn; re.cl += t.cl; re.termCnt += 1;
            if (re.sampleQ.length < 4 && !re.sampleQ.includes(t.q)) re.sampleQ.push(t.q);
            if (t.sid) re.sids.add(t.sid);
            if (t.model) re.models.add(t.model);
            if (t.asin) re.asins.add(t.asin);
            if (t.owner) re.owners.add(t.owner);
          }
        }
        const finalizeWc = (entries, limit) => entries
          .map((e) => {
            const acos = e.sales > 0 ? r1((e.spn / e.sales) * 100) : 0;
            const cvr = e.cl > 0 ? r1((e.ord / e.cl) * 100) : 0;
            const cpc = e.cl > 0 ? r2(e.spn / e.cl) : 0;
            const haloPct = e.ord > 0 ? Math.round((e.indOrd / e.ord) * 100) : 0;
            const up = e.ord > 0 && e.sales > 0 ? (e.sales / e.ord) : 18;
            const sugBid = e.cl > 0 ? r2(Math.max(0.2, Math.min(Math.max(2.2, cpc * 1.4), 0.28 * up * (e.ord / e.cl)))) : r2(cpc);
            return {
              q: e.q, ord: e.ord, dirOrd: e.dirOrd, indOrd: e.indOrd, haloPct,
              sales: r2(e.sales), spn: r2(e.spn), cl: e.cl, acos, cvr, cpc, sugBid,
              sids: [...e.sids], sName: e.sName, models: [...e.models].slice(0, 8), asins: [...e.asins].slice(0, 8), owners: [...(e.owners || [])],
              alreadyExact: Boolean(e.alreadyExact), termCnt: e.termCnt || 1, sampleQ: e.sampleQ || [],
            };
          })
          .sort((a, b) => b.ord - a.ord || b.sales - a.sales)
          .slice(0, limit);

        return {
          actionTerms: actionTerms.filter((t) => !t.isAsin).slice(0, 260),
          asinTerms: actionTerms.filter((t) => t.isAsin).slice(0, 60),
          convTerms: convTerms.slice(0, 500),
          exactNegPool: exactNegPool.slice(0, 2000),
          wordCloud: {
            queries: finalizeWc([...wcQueryMap.values()], 90),
            roots: finalizeWc([...wcRootMap.values()], 65),
          },
          alreadyNegHiddenCnt,
        };
      };

      const tp30 = buildTermWindowPack(allTerms);
      const tp14 = buildTermWindowPack([...gigaTerms14, ...igTermsRaw14]);
      const tp7 = buildTermWindowPack([...gigaTerms7, ...igTermsRaw7]);
      const actionTerms = tp30.actionTerms;
      const asinTerms = tp30.asinTerms;
      const convTerms = tp30.convTerms;
      const exactNegPool = tp30.exactNegPool;
      const wordCloud = tp30.wordCloud;
      const alreadyNegHiddenCnt = tp30.alreadyNegHiddenCnt;
      const termsByWin = { d7: tp7, d14: tp14, d30: tp30 };

      // ==================== AD STRUCTURE AUDIT (v5.6): Mix + Over-Budget Profitable Winners + Per-SKU Exact/PT/SB/SD Gap Check ====================
      const classifyCampBucket = (c) => {
        const nm = String(c.name || '');
        const sp = String(c.sp || '').toUpperCase();
        if (sp === 'SB' || sp === 'SBV' || /^SB[-_\s]/i.test(nm)) return 'sb';
        if (sp === 'SD' || /^SD[-_\s]/i.test(nm)) return 'sd';
        if (c.tt === '自动' || /自动|auto|\-AT\-|\-AT\b/i.test(nm)) return 'auto';
        if (/asin|定投|定位|竞品|防守|关联|\-PT\b/i.test(nm)) return 'asinPt';
        if (/精准|精确|exact|\-EX\-|\-EX\b/i.test(nm)) return 'exact';
        if (/词组|phrase|\-PH\-|\-PH\b|\sPH$/i.test(nm)) return 'phrase';
        return 'broad';
      };

      const mixBuckets = {
        broad: { id: 'broad', label: 'SP 广泛', target: '35~50%', spend: 0, sales: 0, orders: 0, count: 0, enabled: 0 },
        auto: { id: 'auto', label: 'SP 自动', target: '15~25%', spend: 0, sales: 0, orders: 0, count: 0, enabled: 0 },
        exact: { id: 'exact', label: 'SP 精准', target: '15~25%', spend: 0, sales: 0, orders: 0, count: 0, enabled: 0 },
        phrase: { id: 'phrase', label: 'SP 词组', target: '5~10%', spend: 0, sales: 0, orders: 0, count: 0, enabled: 0 },
        asinPt: { id: 'asinPt', label: 'ASIN 定投', target: '8~15%', spend: 0, sales: 0, orders: 0, count: 0, enabled: 0 },
        sb: { id: 'sb', label: 'SB 品牌/视频', target: '10~15%', spend: 0, sales: 0, orders: 0, count: 0, enabled: 0 },
        sd: { id: 'sd', label: 'SD 老客再营销', target: '3~8%', spend: 0, sales: 0, orders: 0, count: 0, enabled: 0 },
      };

      let totalMixSpend30 = 0;
      const campsByAsin = new Map();
      const sbActiveSeasons = new Map(); // seasonId -> [campaign names]
      const sbActiveAsins = new Set();
      let enabledSdCount = 0;
      let enabledSbCount = 0;
      let totalOverBudgetActive = 0;
      let totalOverBudgetSpend30 = 0;

      for (const c of allCampaignsFull) {
        const bId = classifyCampBucket(c);
        const mb = mixBuckets[bId];
        const sp30 = Number(c.w?.d30?.spends || 0);
        const sa30 = Number(c.w?.d30?.sales || 0);
        const ord30 = Number(c.w?.d30?.orders || 0);
        mb.count++;
        if (c.state === 'enabled') mb.enabled++;
        mb.spend += sp30;
        mb.sales += sa30;
        mb.orders += ord30;
        totalMixSpend30 += sp30;

        if (c.state === 'enabled') {
          if (bId === 'sd') enabledSdCount++;
          if (bId === 'sb') {
            enabledSbCount++;
            if (c.sid) {
              if (!sbActiveSeasons.has(c.sid)) sbActiveSeasons.set(c.sid, []);
              sbActiveSeasons.get(c.sid).push(c.name);
            }
            for (const a of (c.asins || [])) sbActiveAsins.add(a);
          }
          if (c.oob || c.oobHrs >= 1 || (c.tibPct !== null && c.tibPct < 88)) {
            totalOverBudgetActive++;
            totalOverBudgetSpend30 += sp30;
          }
        }
        for (const a of (c.asins || [])) {
          if (!campsByAsin.has(a)) campsByAsin.set(a, []);
          campsByAsin.get(a).push({ ...c, _bucket: bId });
        }
      }

      const mixList = Object.values(mixBuckets).map((m) => ({
        ...m,
        spend: r2(m.spend),
        sales: r2(m.sales),
        pct: totalMixSpend30 > 0 ? r1((m.spend / totalMixSpend30) * 100) : 0,
        acos: m.sales > 0 ? r1((m.spend / m.sales) * 100) : 0,
      }));
      const mixMap = Object.fromEntries(mixList.map((m) => [m.id, m]));

      // 1. Over-Budget Profitable Campaigns (with stock-safety check & estimated missed daily orders!)
      const overBudgetWinners = [];
      const cappedAsinSet = new Set();
      for (const c of allCampaignsFull) {
        if (c.state !== 'enabled') continue;
        const isTight = Boolean(c.oob || c.oobHrs >= 1 || (c.tibPct !== null && c.tibPct < 88));
        if (!isTight) continue;
        const d7 = c.w?.d7 || {};
        const d30 = c.w?.d30 || {};
        const target = Number(c.tAcos || c.be || 28);
        const prof7 = (d7.orders || 0) >= 2 && (d7.acos || 999) <= target * 1.08;
        const prof30 = (d30.orders || 0) >= 6 && (d30.acos || 999) <= target * 1.05 && (d7.spends || 0) > 0;
        if (!prof7 && !prof30) continue;

        const linkedProds = (c.asins || []).map((a) => prodByStoreAsin.get(`${c.store}:${a}`) || prodByAsinAny.get(a)).filter(Boolean);
        const maxAvail = linkedProds.length ? Math.max(...linkedProds.map((p) => Number(p.avail || 0))) : null;
        const maxInb = linkedProds.length ? Math.max(...linkedProds.map((p) => Number(p.inb || 0))) : 0;
        const minDos = linkedProds.length ? Math.min(...linkedProds.map((p) => Number(p.pc?.dos ?? 99))) : null;
        const stockWarn = Boolean(maxAvail !== null && (maxAvail <= 15 || (minDos !== null && minDos < 14 && maxInb === 0)));

        const oobH = Math.max(c.oobHrs || 0, c.tibPct !== null && c.tibPct < 88 ? r1(((100 - c.tibPct) / 100) * 24) : (c.oob ? 3 : 1));
        const ordPerDay = (d7.orders || 0) > 0 ? (d7.orders / 7) : ((d30.orders || 0) / 30);
        const onlineH = Math.max(4, 24 - Math.min(20, oobH));
        const estLostDailyOrd = r1(Math.min(ordPerDay * 1.5, ordPerDay * (oobH / onlineH) * 0.65));

        const baseBud = Math.max(2, Number(c.bud || 10));
        const rawSug = Math.max(Math.round(baseBud * (oobH >= 10 ? 1.5 : 1.35)), Math.round(Number(c.sugBud || 0)));
        const sugBud = stockWarn ? baseBud : Math.min(Math.round(baseBud * 2.2), Math.max(baseBud + 3, rawSug));

        for (const a of (c.asins || [])) cappedAsinSet.add(a);
        overBudgetWinners.push({
          cid: c.id, store: c.store, name: c.name, owner: c.owner, sid: c.sid, sName: c.sName,
          asin: c.asin, msku: c.msku, stage: c.stage, tAcos: target,
          bud: baseBud, sugBud, oobHrs: oobH, tibPct: c.tibPct, topShare: c.topShare, pTop: c.pTop,
          d7Ord: d7.orders || 0, d7Sp: r2(d7.spends), d7Acos: r1(d7.acos), d7Cvr: r1(d7.cvr),
          d30Ord: d30.orders || 0, d30Sp: r2(d30.spends), d30Acos: r1(d30.acos),
          estLostDailyOrd,
          avail: maxAvail, inb: maxInb, dos: minDos, stockWarn,
          advice: stockWarn
            ? `虽盈利超预算(断${oobH}h/天)，但关联SKU仅剩${maxAvail}件，先控速补货再放量`
            : `盈利撞顶(日均断预算${oobH}h，预计日漏~${estLostDailyOrd}单)，建议日预算 ${sym}${baseBud} → ${sym}${sugBud}`,
        });
      }
      overBudgetWinners.sort((a, b) => (a.stockWarn ? 1 : 0) - (b.stockWarn ? 1 : 0) || b.oobHrs - a.oobHrs || b.d7Ord - a.d7Ord);

      // Index converting search terms per ASIN & per season for Exact-match recommendations
      const convTermsByAsin = new Map();
      const convTermsBySeason = new Map();
      const exactHitAsins = new Set();
      for (const t of allTerms) {
        if (t.isAsinQuery || (t.orders || 0) <= 0) continue;
        const q = String(t.query || '').trim();
        if (!q) continue;
        const item = {
          q, ord: t.orders || 0, spn: r2(t.spends), sales: r2(t.sales),
          acos: r1(t.acos), cvr: r1(t.cvr), cpc: r2(t.cpc), sugBid: r2(t.suggestedBid || t.cpc || 0.45),
          alreadyExact: Boolean(t.alreadyExact),
        };
        const asinsHit = [t.linkedProduct?.asin, ...(t.attributedAsins || [])].filter(Boolean);
        for (const a of new Set(asinsHit)) {
          if (t.alreadyExact) exactHitAsins.add(a);
          if (!convTermsByAsin.has(a)) convTermsByAsin.set(a, new Map());
          const qm = convTermsByAsin.get(a);
          const prev = qm.get(q.toLowerCase());
          if (!prev || item.ord > prev.ord) qm.set(q.toLowerCase(), item);
        }
        const sid = t.campaignSeasonId || 'evergreen';
        if (!convTermsBySeason.has(sid)) convTermsBySeason.set(sid, new Map());
        const sm = convTermsBySeason.get(sid);
        const sprev = sm.get(q.toLowerCase());
        if (!sprev || item.ord > sprev.ord) sm.set(q.toLowerCase(), item);
      }

      // Top own-store traffic heroes for internal ASIN cross-targeting (defense & new-product cold start!)
      const ownTrafficHeroes = products
        .filter((p) => p.store === 'Giga' && Number(p.w?.d30?.vol || 0) >= 8 && p.asin)
        .sort((a, b) => Number(b.w?.d30?.vol || 0) - Number(a.w?.d30?.vol || 0))
        .slice(0, 10)
        .map((p) => ({ asin: p.asin, model: p.model || p.msku, msku: p.msku, sName: p.seasonName, ord30: Number(p.w?.d30?.vol || 0) }));

      // 2. Per-SKU 4-Pillar Structural Gap Audit (S/A heroes + Future Window active SKUs; in-stock & upcoming first!)
      const UPCOMING_SD_SEASONS = new Set(['valentine', 'st_patrick', 'easter', 'spring', 'patriotic', 'summer']);
      const skuGaps = [];
      const candidateProds = products
        .filter((p) => {
          if (!p.asin) return false;
          const ord30 = Number(p.w?.d30?.vol || 0);
          const avail = Number(p.avail || 0);
          const inb = Number(p.inb || 0);
          // Skip dead out-of-stock ending-season items with zero inbound
          if (avail === 0 && inb === 0 && !p.isEvergreen && (p.daysToPeakEnd ?? 999) <= 25) return false;
          const gr = String(p.grade?.code || '');
          const isSA = gr === 'S' || gr === 'A';
          const isActiveNew = Boolean((UPCOMING_SD_SEASONS.has(p.seasonId) || p.fw) && (avail > 0 || inb > 0 || ord30 >= 2));
          return isSA || ord30 >= 8 || isActiveNew;
        })
        .sort((a, b) => {
          const score = (x) => {
            const gr = String(x.grade?.code || '');
            const inStock = Number(x.avail || 0) > 0 ? 0 : 10;
            const up = UPCOMING_SD_SEASONS.has(x.seasonId) ? 0 : (x.isEvergreen ? 2 : 5);
            const gRank = gr === 'S' ? 0 : gr === 'A' ? 1 : 3;
            return inStock + up + gRank;
          };
          return score(a) - score(b) || Number(b.w?.d30?.vol || 0) - Number(a.w?.d30?.vol || 0);
        })
        .slice(0, 55);

      for (const p of candidateProds) {
        const linkedCamps = (campsByAsin.get(p.asin) || []).filter((c) => c.state === 'enabled');
        const hasExactCamp = linkedCamps.some((c) => c._bucket === 'exact');
        const hasExact = hasExactCamp || exactHitAsins.has(p.asin);
        const hasAsinPt = linkedCamps.some((c) => c._bucket === 'asinPt');
        const hasSb = sbActiveAsins.has(p.asin) || sbActiveSeasons.has(p.seasonId);
        const hasSd = enabledSdCount > 0;
        const isBudgetCapped = cappedAsinSet.has(p.asin);

        const ownTerms = convTermsByAsin.has(p.asin) ? [...convTermsByAsin.get(p.asin).values()] : [];
        const seaTerms = convTermsBySeason.has(p.seasonId) ? [...convTermsBySeason.get(p.seasonId).values()] : [];
        const termPool = (ownTerms.length ? ownTerms : seaTerms)
          .filter((t) => !t.alreadyExact && t.ord >= 1)
          .sort((a, b) => b.ord - a.ord || b.cvr - a.cvr)
          .slice(0, 3);

        const recDefenseAsins = ownTrafficHeroes
          .filter((h) => h.asin !== p.asin)
          .slice(0, 3);

        const missing = [];
        if (!hasExact) missing.push('缺精准词');
        if (!hasAsinPt) missing.push('缺ASIN互投');
        if (!hasSb) missing.push('缺SB横幅');
        if (!hasSd) missing.push('缺SD老客');
        if (isBudgetCapped) missing.push('盈利撞预算');

        const asinAdRec = (d.ads.byAsin || []).find((a) => a.asin === p.asin);
        skuGaps.push({
          asin: p.asin, store: p.store, msku: p.msku, model: p.model || extractModelCode(p.msku),
          img: p.img || '', owner: p.principal, sid: p.seasonId, sName: p.seasonName,
          grade: String(p.grade?.code || '-'), isFutureWindow: Boolean(p.fw),
          ord30: Number(p.w?.d30?.vol || 0), ord7: Number(p.w?.d7?.vol || 0), avail: Number(p.avail || 0), inb: Number(p.inb || 0),
          acos30: r1(asinAdRec?.acos || p.w?.d30?.tacos || 0), adSp30: r2(asinAdRec?.totalSpend || p.spend || 0),
          activeCampCnt: linkedCamps.length,
          hasExact, hasAsinPt, hasSb, hasSd, isBudgetCapped,
          gapCount: (!hasExact ? 1 : 0) + (!hasAsinPt ? 1 : 0) + (!hasSb ? 1 : 0) + (!hasSd ? 1 : 0),
          missing,
          recExactTerms: termPool,
          recDefenseAsins,
        });
      }

      // 3. Seasonal SB 3-Pack Bundle Recommendations (Upcoming & Active Seasons)
      const sbSeasonIds = ['valentine', 'st_patrick', 'easter', 'spring', 'summer', 'christmas', 'winter', 'evergreen'];
      const sbGroups = [];
      for (const sid of sbSeasonIds) {
        const seaProds = products
          .filter((p) => p.store === 'Giga' && p.seasonId === sid && (Number(p.avail || 0) > 0 || Number(p.w?.d30?.vol || 0) >= 3) && p.asin)
          .sort((a, b) => Number(b.w?.d30?.vol || 0) - Number(a.w?.d30?.vol || 0) || Number(b.avail || 0) - Number(a.avail || 0));
        if (seaProds.length < 2) continue;
        const top3 = seaProds.slice(0, 3).map((p) => ({
          asin: p.asin, model: p.model || p.msku, msku: p.msku, img: p.img || '',
          ord30: Number(p.w?.d30?.vol || 0), avail: Number(p.avail || 0), grade: String(p.grade?.code || '-'),
        }));
        const activeSbNames = sbActiveSeasons.get(sid) || [];
        const recKws = (convTermsBySeason.has(sid) ? [...convTermsBySeason.get(sid).values()] : [])
          .sort((a, b) => b.ord - a.ord)
          .slice(0, 3)
          .map((t) => t.q);
        sbGroups.push({
          sid, sName: seaProds[0].seasonName, isFutureWindow: Boolean(seaProds[0].fw),
          hasActiveSb: activeSbNames.length > 0, activeSbNames: activeSbNames.slice(0, 2),
          skuPoolCnt: seaProds.length, top3, recKws,
        });
      }

      // 4. SD Cross-Season Past-Purchaser Remarketing Playbook
      const pastBuyerOrders = products
        .filter((p) => ['christmas', 'winter', 'halloween', 'thanksgiving', 'fall'].includes(p.seasonId))
        .reduce((s, p) => s + Number(p.w?.d30?.vol || 0), 0);
      const sdPromoteTargets = products
        .filter((p) => p.store === 'Giga' && UPCOMING_SD_SEASONS.has(p.seasonId) && Number(p.avail || 0) > 0 && p.asin)
        .sort((a, b) => Number(b.w?.d30?.vol || 0) - Number(a.w?.d30?.vol || 0) || Number(b.avail || 0) - Number(a.avail || 0))
        .slice(0, 5)
        .map((p) => ({ asin: p.asin, model: p.model || p.msku, msku: p.msku, sName: p.seasonName, ord30: Number(p.w?.d30?.vol || 0), avail: Number(p.avail || 0) }));

      const structureAlerts = [];
      const broadAutoPct = r1((mixMap.broad?.pct || 0) + (mixMap.auto?.pct || 0));
      if (broadAutoPct >= 80 && (mixMap.exact?.pct || 0) < 8) {
        structureAlerts.push({ tone: 'danger', text: `广泛+自动占比 ${broadAutoPct}%，精准词仅 ${mixMap.exact?.pct || 0}%（建议 S/A 款补精准+TOS加价）` });
      }
      if ((mixMap.asinPt?.pct || 0) < 5) {
        structureAlerts.push({ tone: 'warning', text: `ASIN 商品定投仅占 ${mixMap.asinPt?.pct || 0}%（缺自家爆款互投闭环 & 鹅本体 ASIN 截流）` });
      }
      if ((mixMap.sb?.pct || 0) < 6) {
        structureAlerts.push({ tone: 'warning', text: `SB 品牌/视频广告仅占 ${mixMap.sb?.pct || 0}%（建议按节日 3 款打包建 SB 横幅）` });
      }
      if (enabledSdCount === 0) {
        structureAlerts.push({ tone: 'warning', text: `SD 展示广告为 0（近30天秋冬已购老客 ${pastBuyerOrders} 单可直接做跨季再营销）` });
      }
      if (overBudgetWinners.length > 0) {
        const lostSum = r1(overBudgetWinners.filter((x) => !x.stockWarn).reduce((s, x) => s + x.estLostDailyOrd, 0));
        structureAlerts.push({ tone: 'ok', text: `${overBudgetWinners.length} 个盈利活动撞预算上限（预计每日白白漏掉 ~${lostSum} 单）` });
      }

      const structureAudit = {
        totalSpend30: r2(totalMixSpend30),
        totalOverBudgetActive,
        totalOverBudgetSpend30: r2(totalOverBudgetSpend30),
        broadAutoPct,
        mix: mixList,
        alerts: structureAlerts,
        overBudgetWinners: overBudgetWinners.slice(0, 45),
        skuGaps,
        sbGroups,
        sdPlaybook: {
          hasSd: enabledSdCount > 0,
          enabledSdCount,
          pastBuyerOrders30: pastBuyerOrders,
          promoteTargets: sdPromoteTargets,
        },
        ownTrafficHeroes: ownTrafficHeroes.slice(0, 5),
      };

      // Per-SKU Linked Root Negator (zero-threshold attribute/season mismatch) + High-CVR Expansion
      const skuLinkedMap = buildSkuLinkedAds({
        terms: d.ads.terms || [],
        products: d.products || [],
        config: cfg,
        site,
        currency: d.shop.currency,
      });

      const byAsin = (d.ads.byAsin || []).map((a) => {
        const lk = skuLinkedMap.get(a.asin) || { negRoots: [], presetConflictRoots: [], expHead: [], expLt: [] };
        return {
          asin: a.asin, store: 'Giga', site: a.site, sym, img: a.image || '', msku: a.msku, model: extractModelCode(a.msku, a.model), mNum: extractModelNum(a.msku, a.model),
          owner: a.principal, sid: a.seasonId, sName: a.seasonName, gm: r1(a.grossMargin), be: r1(a.breakEvenAcos),
          spend: r2(a.totalSpend), acos: r1(a.acos), agCnt: a.adGroupCount, abnCamps: abnByAsin[a.asin] || 0,
          negRoots: lk.negRoots,
          presetRoots: lk.presetConflictRoots,
          expHead: lk.expHead,
          expLt: lk.expLt,
          recs: (a.recommendations || []).slice(0, 4).map((r) => ({ tone: r.tone, tag: r.tag, text: r.text })),
          groups: (a.adGroups || []).slice(0, 12).map((g) => ({
            cid: g.campaignId || '', agid: g.adGroupId || '',
            gn: (g.adGroupName || '').slice(0, 52), cn: (g.campaignName || '').slice(0, 44),
            sp: g.sponsoredType, tt: g.targetingType, oob: Boolean(g.isOutOfBudget),
            cl: g.clicks, spn: r2(g.spends), cpc: r2(g.cpc), ord: g.orders, cvr: r1(g.cvr), acos: r1(g.acos),
            tone: g.actionTone, tag: g.actionTag, adv: g.actionAdvice,
          })),
          negs: (a.negateTerms || []).slice(0, 20).map((t) => ({
            q: t.query, isAsin: Boolean(t.isAsinQuery), cid: t.campaignId || '', agid: t.adGroupId || '',
            cn: (t.campaignName || '').slice(0, 40), gn: (t.adGroupName || '').slice(0, 32),
            alreadyNeg: Boolean(t.alreadyNeg), spn: r2(t.spends), cl: t.clicks, ord: t.orders,
            dirOrd: t.directOrders || 0, indOrd: t.indirectOrders || 0, haloPct: t.haloPct || 0,
            cpc: r2(t.cpc), sugBid: r2(t.suggestedBid), acos: r1(t.acos), b: t.bucket, qs: t.querySeasonName || '', act: t.actionLabel,
          })),
          harvs: (a.harvestTerms || []).slice(0, 20).map((t) => ({
            q: t.query, isAsin: Boolean(t.isAsinQuery), cid: t.campaignId || '', agid: t.adGroupId || '',
            cn: (t.campaignName || '').slice(0, 40), gn: (t.adGroupName || '').slice(0, 32),
            alreadyExact: Boolean(t.alreadyExact), spn: r2(t.spends), cl: t.clicks, ord: t.orders,
            dirOrd: t.directOrders || 0, indOrd: t.indirectOrders || 0, haloPct: t.haloPct || 0,
            cpc: r2(t.cpc), sugBid: r2(t.suggestedBid), acos: r1(t.acos), b: t.bucket, qs: t.querySeasonName || '', act: t.actionLabel,
          })),
        };
      });

      const roots = (d.ads.rootNegateByType || []).map((r) => ({
        seasonId: r.seasonId, seasonName: r.seasonName, seasonColor: r.seasonColor, isEvergreen: Boolean(r.isEvergreen), totalRootWaste: r2(r.totalRootWaste),
        irrelevantRoots: (r.irrelevantRoots || []).slice(0, 24).map((x) => ({ root: x.root, reasonType: x.reasonType, priority: x.priority, termCount: x.termCount, spends: r2(x.spends), clicks: x.clicks, orders: x.orders, sampleQueries: (x.sampleQueries || []).slice(0, 3) })),
        presetConflictRoots: (r.presetConflictRoots || []).map((x) => ({ root: x.root, fromSeason: x.fromSeason, burnedSpend: r2(x.burnedSpend) })),
      }));

      const packExp = (arr) => (arr || []).slice(0, 80).map((t) => ({
        query: t.query, wordCount: t.wordCount, site: t.site, currency: t.currency, seasonId: t.seasonId, seasonName: t.seasonName, principal: t.principal,
        alreadyExact: Boolean(t.alreadyExact), orders: t.orders, sales: r2(t.sales), cvr: r1(t.cvr), acos: r1(t.acos), cpc: r2(t.cpc), suggestedBid: r2(t.suggestedBid), hitModels: (t.hitModels || []).slice(0, 3),
      }));

      return {
        shop: { ...d.shop, alias: `${site} (Giga${igSid ? ' + InGozen' : ''})` }, sym, dr: d.dateRange,
        seasons: d.seasonOverview.map((s) => ({ id: s.id, name: s.name })),
        products, shipments, historyShipments, costByLetter,
        ads: {
          campaigns, byAsin, roots,
          exp: { head: packExp(d.ads.expansionPool?.headTerms), lt: packExp(d.ads.expansionPool?.longTailTerms) },
          actionTerms,
          asinTerms,
          convTerms,
          exactNegPool,
          seasonNegPresets,
          wordCloud,
          stockBrake: stockBrake.slice(0, 60),
          structureAudit,
          alreadyNegHiddenCnt,
          termsByWin,
        },
      };
    };

    const usPack = packSite(usRaw, gigaUs?.sid || '5845', igUs?.sid || null, igUsPerf, igUsAds);
    const caPack = packSite(caRaw, gigaCa?.sid || '5846', igCa?.sid || null, igCaPerf, igCaAds);

    // Build Numeric-Model Pricing Catalog from Lingxing Local Products (products_list):
    // Group by numeric product ID (HM100001..HM300001, IG100001..IG100006), sort ascending by number.
    // When a model number has multiple suffixes (e.g. HM100116_ZUHE / _GR / _HY), take the highest cg_price suffix (preferring _ZUHE / combo)!
    const usByModel = new Map();
    for (const p of usPack.products || []) {
      const m = String(p.model || '').toUpperCase();
      if (!m) continue;
      const cur = usByModel.get(m);
      // Prefer Giga or higher-priced/ZUHE listing for reference price/FBA
      if (!cur || (p.store === 'Giga' && cur.store !== 'Giga') || (/ZUHE/i.test(p.msku) && !/ZUHE/i.test(cur.msku)) || (p.price > cur.price && p.store === cur.store)) {
        usByModel.set(m, p);
      }
    }
    const caByModel = new Map();
    for (const p of caPack.products || []) {
      const m = String(p.model || '').toUpperCase();
      if (!m) continue;
      const cur = caByModel.get(m);
      if (!cur || (p.store === 'Giga' && cur.store !== 'Giga') || (/ZUHE/i.test(p.msku) && !/ZUHE/i.test(cur.msku)) || (p.price > cur.price && p.store === cur.store)) {
        caByModel.set(m, p);
      }
    }

    const detectCnSeason = (cn = '') => {
      if (/圣诞|雪人|麋鹿|姜饼/.test(cn)) return '圣诞节';
      if (/冬季|冬款|毛绒|棉袄|围巾/.test(cn)) return '冬季';
      if (/情人|爱心|玫瑰/.test(cn)) return '情人节';
      if (/圣帕|三叶草|爱尔兰|绿帽/.test(cn)) return '圣帕特里克节';
      if (/复活|兔子|彩蛋/.test(cn)) return '复活节';
      if (/春季|春天|雨季|雨衣|青蛙|田园|瓢虫|碎花/.test(cn)) return '春季';
      if (/独立日|美国|国庆|爱国/.test(cn)) return '独立日/爱国';
      if (/夏季|夏天|沙滩|泳衣|海滩|夏威夷|柠檬|冰淇淋|海军/.test(cn)) return '夏季';
      if (/万圣|女巫|南瓜|幽灵/.test(cn)) return '万圣节';
      if (/感恩|火鸡/.test(cn)) return '感恩节';
      if (/秋季|秋天|枫叶/.test(cn)) return '秋季';
      if (/新年|元旦/.test(cn)) return '新年';
      return '四季/常规';
    };

    const numMap = new Map();
    for (const x of localProducts || []) {
      const rawSku = String(x.sku || '').trim();
      const up = rawSku.toUpperCase();
      const m = up.match(/(HM\d{4,6}|IG\d{4,6})/);
      if (!m) continue;
      const code = m[1];
      const prefix = code.startsWith('IG') ? 'IG' : 'HM';
      const numVal = Number(code.slice(2));
      const sortNum = prefix === 'IG' ? (400000 + numVal) : numVal;
      const shortNum = String(numVal).replace(/^100/, '') || String(numVal);
      const sufM = up.slice(up.indexOf(code) + code.length).match(/^[_-]([A-Z0-9_-]+)/);
      const suffix = sufM ? sufM[1] : 'STD';
      const isZuhe = /ZUHE|ZHUHE|ZH$/.test(suffix) || Number(x.is_combo) === 1;
      const cgPrice = r2(x.cg_price);
      const cgShip = r2(x.cg_transport_costs);
      const weightG = Math.round(Number(x.cg_product_gross_weight || 0));
      const len = r1(x.cg_package_length);
      const w = r1(x.cg_package_width);
      const h = r1(x.cg_package_height);
      const cnName = String(x.product_name || '').trim();

      if (!numMap.has(code)) {
        numMap.set(code, { code, prefix, numVal, sortNum, shortNum, variants: [] });
      }
      numMap.get(code).variants.push({
        sku: rawSku,
        suffix,
        isCombo: Number(x.is_combo) === 1,
        isZuhe,
        cgPrice,
        cgShip,
        weightG,
        len,
        w,
        h,
        cnName,
        picUrl: String(x.pic_url || '').trim(),
        status: x.status_text || '',
      });
    }

    const pricingCatalog = [...numMap.values()]
      .map((g) => {
        // Sort variants: highest cgPrice first; on tie prefer _ZUHE / combo
        g.variants.sort((a, b) => (b.cgPrice - a.cgPrice) || (b.isZuhe ? 1 : 0) - (a.isZuhe ? 1 : 0) || b.weightG - a.weightG);
        // Rule: if multiple suffixes exist and a _ZUHE suffix exists with highest (or >=95% of max) price, pick it; otherwise take strictly highest cgPrice!
        const maxCg = g.variants[0]?.cgPrice || 0;
        const zuheBest = g.variants.find((v) => v.isZuhe && v.cgPrice >= maxCg * 0.95);
        const pick = zuheBest || g.variants[0];
        const picUrl = pick.picUrl || (g.variants.find((v) => v.picUrl)?.picUrl || '');
        const usP = usByModel.get(g.code) || null;
        const caP = caByModel.get(g.code) || null;
        const seasonName = (usP && usP.seasonName) || (caP && caP.seasonName) || detectCnSeason(pick.cnName);
        return {
          code: g.code,
          prefix: g.prefix,
          numVal: g.numVal,
          sortNum: g.sortNum,
          shortNum: g.shortNum,
          pickSku: pick.sku,
          pickSuffix: pick.suffix,
          isZuhe: pick.isZuhe,
          variantCount: g.variants.length,
          cgPriceRmb: pick.cgPrice,
          cgShipRmb: pick.cgShip,
          weightG: pick.weightG || 140,
          dims: pick.len > 0 ? `${pick.len}×${pick.w}×${pick.h}` : '',
          cnName: pick.cnName,
          picUrl,
          seasonName,
          isNew: g.prefix === 'IG' || g.numVal >= 100110 || !(usP && usP.w?.d30?.vol > 0),
          us: usP ? { asin: usP.asin, msku: usP.msku, store: usP.store, price: usP.price, fba: usP.unitFba, log: usP.unitLog, om30: usP.w?.d30?.om || 0, vol30: usP.w?.d30?.vol || 0, hasImg: usP.hasMainImg } : null,
          ca: caP ? { asin: caP.asin, msku: caP.msku, store: caP.store, price: caP.price, fba: caP.unitFba, log: caP.unitLog, om30: caP.w?.d30?.om || 0, vol30: caP.w?.d30?.vol || 0, hasImg: caP.hasMainImg } : null,
          variants: g.variants.map((v) => ({ sku: v.sku, suffix: v.suffix, isZuhe: v.isZuhe, cgPrice: v.cgPrice, weightG: v.weightG, cnName: v.cnName })),
        };
      })
      .sort((a, b) => a.sortNum - b.sortNum);

    // Build Full-Chain Inventory & Procurement Ledger per Product Number:
    // 累计采购 -> 已到货 / 待到货(工厂) -> 国内仓现货 -> FBA在途 -> FBA在库(可售+调拨) -> 已销售(累计/30d/7d)
    const purBySku = new Map();
    for (const r of purchaseReport || []) {
      const sku = String(r.sku || '').trim().toUpperCase();
      if (!sku) continue;
      if (!purBySku.has(sku)) {
        purBySku.set(sku, {
          sku, purQty: 0, recvQty: 0, waitQty: 0, overdueQty: 0, retQty: 0,
          purAmtRmb: 0, waitAmtRmb: 0, cat: String(r.category_name || ''), warehouse: String(r.warehouse_name || ''), buyer: String(r.buyer_name || ''),
        });
      }
      const e = purBySku.get(sku);
      e.purQty += Math.round(Number(r.purchase_quantity || 0));
      e.recvQty += Math.round(Number(r.receive_quantity || 0));
      e.waitQty += Math.round(Number(r.wait_quantity || 0));
      e.overdueQty += Math.round(Number(r.overdue_quantity || 0));
      e.retQty += Math.round(Number(r.return_quantity || 0));
      e.purAmtRmb = r2(e.purAmtRmb + Number(r.purchase_amount || 0));
      e.waitAmtRmb = r2(e.waitAmtRmb + Number(r.wait_amount || 0));
      if (!e.cat && r.category_name) e.cat = String(r.category_name);
      if (!e.warehouse && r.warehouse_name) e.warehouse = String(r.warehouse_name);
    }

    // Index per-PO line items by exact SKU and by model code so clicking any SKU shows every order's 下单时间 / 采购单号 / 数量 / 预计到货
    const poBySku = new Map();
    const poByModel = new Map();
    for (const po of purchaseOrders || []) {
      const sn = String(po.order_sn || '').trim();
      if (!sn) continue;
      const orderDate = String(po.order_time || po.create_time || '').slice(0, 10);
      const st = Number(po.status ?? 0);
      const stTxt = String(po.status_text || (st === 2 ? '待到货' : st === 9 ? '已完成' : st === 1 ? '待下单' : '采购中'));
      const buyer = String(po.opt_realname || po.create_realname || '').trim();
      const wh = String(po.ware_house_name || '').trim();
      const overdueDays = Math.max(0, Math.round(Number(po.overdue_days || 0)));
      const poRemark = String(po.remark || '').trim();
      const items = Array.isArray(po.item_list) ? po.item_list : [];
      for (const item of items) {
        const sku = String(item.sku || '').trim();
        const skuUp = sku.toUpperCase();
        if (!skuUp) continue;
        const qty = Math.round(Number(item.quantity_real || item.quantity_plan || 0));
        const arrived = Math.round(Number(item.quantity_entry || 0));
        const wait = Math.max(0, Math.round(Number(item.quantity_receive != null ? item.quantity_receive : (qty - arrived))));
        const rec = {
          sn,
          sku,
          orderDate,
          status: st,
          statusText: stTxt,
          qty,
          arrived,
          wait,
          price: r2(item.price || item.cg_price || 0),
          eta: String(item.expect_arrive_time || '').slice(0, 10),
          buyer,
          wh: String(item.ware_house_name || wh || '国内仓'),
          overdueDays,
          remark: String(item.remark || item.item_purchase_remark || poRemark || '').slice(0, 80),
          picUrl: String(item.pic_url || '').trim(),
        };
        if (!poBySku.has(skuUp)) poBySku.set(skuUp, []);
        poBySku.get(skuUp).push(rec);
        const mm = skuUp.match(/(HM\d{4,6}|IG\d{4,6})/);
        if (mm) {
          if (!poByModel.has(mm[1])) poByModel.set(mm[1], []);
          poByModel.get(mm[1]).push(rec);
        }
      }
    }

    const locBySku = new Map();
    for (const r of localStock || []) {
      const sku = String(r.sku || '').trim().toUpperCase();
      if (!sku) continue;
      if (!locBySku.has(sku)) {
        locBySku.set(sku, { sku, good: 0, lock: 0, pending: 0, costRmb: 0, cat: String(r.category_name || '') });
      }
      const e = locBySku.get(sku);
      e.good += Math.round(Number(r.good_num || 0));
      e.lock += Math.round(Number(r.good_lock_num || 0));
      e.pending += Math.round(Number(r.pending_num || 0));
      e.costRmb = r2(e.costRmb + Number(r.stock_cost || 0));
    }

    // Aggregate US & CA Amazon metrics per model code across ALL shops (with per-store breakdown!)
    const aggSiteByModel = (pack) => {
      const map = new Map();
      for (const p of pack?.products || []) {
        const m = String(p.model || '').toUpperCase();
        if (!m) continue;
        const stName = p.store === 'InGozen' ? 'InGozen' : 'Giga';
        if (!map.has(m)) {
          map.set(m, {
            avail: 0, fcRes: 0, inb: 0, soldTotal: 0, sold30: 0, sold14: 0, sold7: 0, vel: 0,
            asin: p.asin, msku: p.msku, store: stName, stores: [], byStore: {},
            hasImg: Boolean(p.hasMainImg),
            principal: p.principal, seasonId: p.seasonId, seasonName: p.seasonName,
          });
        }
        const e = map.get(m);
        if (!e.stores.includes(stName)) e.stores.push(stName);
        if (!e.byStore[stName]) {
          e.byStore[stName] = { avail: 0, fcRes: 0, inb: 0, soldTotal: 0, sold30: 0, sold14: 0, sold7: 0, vel: 0, msku: p.msku, asin: p.asin };
        }
        const bs = e.byStore[stName];
        bs.avail += Number(p.avail || 0);
        bs.fcRes += Number(p.fcRes || 0);
        bs.inb += Number(p.inb || 0);
        bs.soldTotal += Number(p.totalVol || 0);
        bs.sold30 += Number(p.w?.d30?.vol || 0);
        bs.sold14 += Number(p.w?.d14?.vol || 0);
        bs.sold7 += Number(p.w?.d7?.vol || 0);
        bs.vel = r2(bs.vel + Number(p.vel || 0));

        e.avail += Number(p.avail || 0);
        e.fcRes += Number(p.fcRes || 0);
        e.inb += Number(p.inb || 0);
        e.soldTotal += Number(p.totalVol || 0);
        e.sold30 += Number(p.w?.d30?.vol || 0);
        e.sold14 += Number(p.w?.d14?.vol || 0);
        e.sold7 += Number(p.w?.d7?.vol || 0);
        e.vel = r2(e.vel + Number(p.vel || 0));
        if (stName === 'Giga' && e.store !== 'Giga') { e.asin = p.asin; e.msku = p.msku; e.store = stName; }
        if (p.hasMainImg && !e.hasImg) { e.hasImg = true; e.asin = p.asin; }
        if ((!e.principal || e.principal === '未分配') && p.principal && p.principal !== '未分配') e.principal = p.principal;
      }
      return map;
    };
    const usModelAgg = aggSiteByModel(usPack);
    const caModelAgg = aggSiteByModel(caPack);

    const inventoryLedger = pricingCatalog
      .filter((it) => {
        const u = usModelAgg.get(it.code);
        const ca = caModelAgg.get(it.code);
        if (u || ca || it.prefix === 'IG') return true;
        const pInfo = purBySku.get(it.pickSku.toUpperCase());
        return /鹅|goose|porch/i.test(`${it.cnName} ${pInfo?.cat || ''}`);
      })
      .map((it) => {
        const pickUp = it.pickSku.toUpperCase();
        // Use pickSku's purchase/local-stock when present; if non-combo multi-color model (no ZUHE purchase), sum its variants
        let pRow = purBySku.get(pickUp);
        let lRow = locBySku.get(pickUp);
        let purQty = 0, recvQty = 0, waitQty = 0, overdueQty = 0, retQty = 0, purAmtRmb = 0, waitAmtRmb = 0, warehouse = '', buyer = '';
        let localAvail = 0, localLock = 0, localCostRmb = 0;

        if (pRow) {
          ({ purQty, recvQty, waitQty, overdueQty, retQty, purAmtRmb, waitAmtRmb, warehouse, buyer } = pRow);
        } else if (!it.isZuhe) {
          for (const v of it.variants || []) {
            const vr = purBySku.get(v.sku.toUpperCase());
            if (!vr) continue;
            purQty += vr.purQty; recvQty += vr.recvQty; waitQty += vr.waitQty; overdueQty += vr.overdueQty; retQty += vr.retQty;
            purAmtRmb = r2(purAmtRmb + vr.purAmtRmb); waitAmtRmb = r2(waitAmtRmb + vr.waitAmtRmb);
            if (!warehouse && vr.warehouse) warehouse = vr.warehouse;
            if (!buyer && vr.buyer) buyer = vr.buyer;
          }
        }
        if (lRow) {
          localAvail = lRow.good; localLock = lRow.lock; localCostRmb = lRow.costRmb;
          if (waitQty === 0 && lRow.pending > 0) waitQty = lRow.pending;
        } else if (!it.isZuhe) {
          for (const v of it.variants || []) {
            const lr = locBySku.get(v.sku.toUpperCase());
            if (!lr) continue;
            localAvail += lr.good; localLock += lr.lock; localCostRmb = r2(localCostRmb + lr.costRmb);
          }
        }

        // Collect per-PO order lines matching pickSku (or all model lines if pickSku has none)
        const exactOrders = poBySku.get(pickUp) || [];
        const rawOrders = exactOrders.length > 0 ? exactOrders : (poByModel.get(it.code) || []);
        const orders = rawOrders
          .slice()
          .sort((a, b) => (b.wait > 0 ? 1 : 0) - (a.wait > 0 ? 1 : 0) || b.orderDate.localeCompare(a.orderDate) || b.sn.localeCompare(a.sn))
          .map(({ picUrl: _ignore, ...rest }) => rest);
        const erpPic = it.picUrl || (rawOrders.find((o) => o.picUrl)?.picUrl || '');

        const u = usModelAgg.get(it.code) || { avail: 0, fcRes: 0, inb: 0, soldTotal: 0, sold30: 0, sold14: 0, sold7: 0, vel: 0, stores: [], byStore: {} };
        const ca = caModelAgg.get(it.code) || { avail: 0, fcRes: 0, inb: 0, soldTotal: 0, sold30: 0, sold14: 0, sold7: 0, vel: 0, stores: [], byStore: {} };
        const usSoldTotal = Math.max(Number(cumSales?.bySiteModel?.[`US_${it.code}`] || 0), u.soldTotal, u.sold30);
        const caSoldTotal = Math.max(Number(cumSales?.bySiteModel?.[`CA_${it.code}`] || 0), ca.soldTotal, ca.sold30);
        const primary = usModelAgg.get(it.code) || caModelAgg.get(it.code) || null;
        const storesSet = new Set([...(u.stores || []), ...(ca.stores || [])]);
        if (!storesSet.size) storesSet.add(it.prefix === 'IG' ? 'InGozen' : 'Giga');
        const stores = [...storesSet];
        const seasonId = primary?.seasonId || (
          /圣诞/.test(it.seasonName) ? 'christmas' : /冬季/.test(it.seasonName) ? 'winter' :
          /情人/.test(it.seasonName) ? 'valentine' : /圣帕/.test(it.seasonName) ? 'st_patrick' :
          /复活/.test(it.seasonName) ? 'easter' : /春季/.test(it.seasonName) ? 'spring' :
          /爱国|独立日/.test(it.seasonName) ? 'patriotic' : /夏季/.test(it.seasonName) ? 'summer' :
          /万圣/.test(it.seasonName) ? 'halloween' : /感恩/.test(it.seasonName) ? 'thanksgiving' :
          /秋季/.test(it.seasonName) ? 'fall' : /新年/.test(it.seasonName) ? 'new_year' : 'evergreen'
        );

        return {
          code: it.code,
          sortNum: it.sortNum,
          shortNum: it.shortNum,
          pickSku: it.pickSku,
          cnName: it.cnName,
          picUrl: erpPic,
          cgPriceRmb: it.cgPriceRmb,
          asin: primary?.asin || '',
          msku: primary?.msku || it.pickSku,
          store: primary?.store || (it.prefix === 'IG' ? 'InGozen' : 'Giga'),
          stores,
          hasImg: Boolean(primary?.hasImg),
          principal: primary?.principal || '未分配',
          seasonId,
          seasonName: primary?.seasonName || it.seasonName,
          warehouse: warehouse || '国内仓',
          buyer,
          // Procurement & Domestic Warehouse
          purQty, recvQty, waitQty, overdueQty, retQty, purAmtRmb, waitAmtRmb,
          localAvail, localLock, localTotal: localAvail + localLock, localCostRmb,
          orders,
          // Amazon US & CA split (total + per-store)
          us: { avail: u.avail, fcRes: u.fcRes, inb: u.inb, soldTotal: usSoldTotal, sold30: u.sold30, sold7: u.sold7, vel: u.vel },
          ca: { avail: ca.avail, fcRes: ca.fcRes, inb: ca.inb, soldTotal: caSoldTotal, sold30: ca.sold30, sold7: ca.sold7, vel: ca.vel },
          usByStore: u.byStore || {},
          caByStore: ca.byStore || {},
        };
      })
      .sort((a, b) => a.sortNum - b.sortNum);

    const latestMs = this.getLatestCacheMs() || Date.now();
    if (!this.v4Sync.lastSyncAtMs && latestMs) {
      this.v4Sync.lastSyncAtMs = latestMs;
      if (!this.v4Sync.version) this.v4Sync.version = 1;
    }
    const bundle = {
      serverVersion: '6.1.2',
      fx: 0.73,
      baseDate,
      generatedAt: new Date(forceRefresh ? Date.now() : latestMs).toISOString(),
      fromCache: Boolean(!forceRefresh && usRaw?.fromCache && caRaw?.fromCache),
      pricingCatalog,
      inventoryLedger,
      fbmHistSummary: {
        US: fbmHist?.siteAvg?.US || { unitRmb: 34.85, qty: 0 },
        CA: fbmHist?.siteAvg?.CA || { unitRmb: 32.33, qty: 0 },
        months: fbmHist?.months || [],
      },
      us: usPack,
      ca: caPack,
    };
    this.v4BundleCache = bundle;
    return {
      ...bundle,
      syncMeta: this.getSyncStatus(),
    };
  }
}
