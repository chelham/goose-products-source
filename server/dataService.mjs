import {buildWorkbenchModel} from './workbenchModel.mjs';
import { replace } from './safeJson.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from './env.mjs';
import { LingxingMcpClient } from './mcpClient.mjs';
import { loadConfig, saveConfig } from './configStore.mjs';
import { loadOpsStore } from './opsStore.mjs';
import { analyzeProducts, analyzeSearchTerms, computeSeasonWindow } from './gooseEngine.mjs';
import {
  enrichProductsFull,
  analyzeCampaignsMultiWindow,
  buildRootNegatorAndExpansion,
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

// Never include raw upstream payloads or credentials in browser diagnostics.
function adReadReason(err) {
  const msg = String(err?.message || '');
  if (/429|限流|频繁|rate limit/i.test(msg)) return '请求受限';
  if (/timeout|abort|超时|ETIMEDOUT/i.test(msg)) return '请求超时';
  if (/HTTP 40[13]|未授权|权限不足/.test(msg)) return '授权异常';
  if (/格式异常/.test(msg)) return '报表格式异常';
  if (/fetch failed|network|ECONNRESET/i.test(msg)) return '网络异常';
  if (/HTTP 5\d\d|内部错误|系统繁忙/.test(msg)) return '上游服务异常';
  return '接口异常';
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
      ] = await runBatch([
        () => this.fetchAllProductPerformance({ sid, startDate: dr30.startDate, endDate: dr30.endDate, currency }),
        () => this.fetchOrderProfitList({ sid, startDate: dr30.startDate, endDate: dr30.endDate, currency }),
        () => this.fetchAllProductPerformance({ sid, startDate: dr14.startDate, endDate: dr14.endDate, currency }),
        () => this.fetchOrderProfitList({ sid, startDate: dr14.startDate, endDate: dr14.endDate, currency }),
        () => this.fetchAllProductPerformance({ sid, startDate: dr7.startDate, endDate: dr7.endDate, currency }),
        () => this.fetchOrderProfitList({ sid, startDate: dr7.startDate, endDate: dr7.endDate, currency }),
        () => this.fetchAllFbaValid(),
        () => this._stageShipments ?? this.fetchOpenShipments(forceRefresh),
      ], 2);
      const ads = await this.fetchAdReports({
        profileId, days, selected:drSel, dr30, dr14, dr7, withGroups:true,
        previous:existing?.currency === currency && existing?.sid === String(sid) ? existing : null,
      });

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
          ...ads,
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

  // These two endpoints return multiple stores in one response. Scope reuse to
  // one build, before filtering by sid. Failed reads must remain retryable.
  async _sharedRows(tool, params) {
    const key=JSON.stringify([tool,params]);
    const memo=this._sharedReports;
    if (memo?.has(key)) return structuredClone(await memo.get(key));
    const read=this.client.action(tool,params).then(reportRows);
    memo?.set(key,read);
    try {
      const rows=await read;
      return memo ? structuredClone(rows) : rows;
    } catch(err) {
      memo?.delete(key);
      throw err;
    }
  }

  async fetchOrderProfitList({ sid, startDate, endDate, currency = 'USD' }) {
    const queryPages = async (sDate, eDate) => {
      const rows = [];
      let offset = 0;
      const length = 200;
      for (let page = 0; page < 3; page++) {
        const list = await this._sharedRows('query_order_profit_list', {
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
        const list = await this._sharedRows('query_fba_valid_list', {
          offset,
          length,
          dataType: 1,
          restockStatus: [0, 1],
        });
        all.push(...list);
        if (list.length < length) break;
        offset += length;
      } catch {
        throw syncError('FBA 库存读取失败');
      }
    }
    return all;
  }

  // Campaigns, products and groups are joined downstream. Never publish
  // partially refreshed rows from that join when one endpoint fails.
  async fetchAdReports({profileId, days, selected, dr30, dr14, dr7, withGroups, previous}) {
    const ads = {};
    let windowDays = 30;
    try {
      ads.camp30 = await this.fetchCampaignReport({profileId,reportDate:dr30.reportDate});
      windowDays = days;
      ads.adProductRows = await this.fetchAdProductReport({profileId,reportDate:selected.reportDate});
      if (!withGroups && !ads.camp30.length && !ads.adProductRows.length) {
        // Successful empty store. Do not substitute historical spend or terms.
        return {...ads,camp14:[],camp7:[],searchTermRows:[],searchTermRows14:[],searchTermRows7:[],
          adsAtMs:Date.now(),termsAtMs:Date.now()};
      }
      if (withGroups) ads.adGroupRows = await this.fetchAdGroupReport({profileId,reportDate:selected.reportDate});
      windowDays = 14;
      ads.camp14 = await this.fetchCampaignReport({profileId,reportDate:dr14.reportDate});
      windowDays = 7;
      ads.camp7 = await this.fetchCampaignReport({profileId,reportDate:dr7.reportDate});
      ads.adsAtMs = Date.now();
    } catch (err) {
      if (err.code !== 'SYNC_INCOMPLETE') throw err;
      const shop = this._stageShops?.find(s => s.profileId === String(profileId));
      const label = shop ? shop.alias + ' ' + shop.country : '广告账户';
      const detail = label + ' ' + windowDays + '天' + err.message;
      const old = withGroups ? previous?.raw : previous;
      // Older versions stamped the parent snapshot. A successful inventory
      // update must never extend the lifetime of cached advertising data.
      const adsAtMs = old?.adsAtMs ?? previous?.fetchedAtMs;
      const termsAtMs = old?.termsAtMs ?? previous?.fetchedAtMs;
      const now = Date.now();
      const fields = {camp30:'campaign_id',camp14:'campaign_id',camp7:'campaign_id',
        adProductRows:'asin',searchTermRows:'query',searchTermRows14:'query',searchTermRows7:'query'};
      if (withGroups) fields.adGroupRows = 'ad_group_id';
      const valid = this._staging && shop && /^[1-9]\d*$/.test(String(profileId)) &&
        previous?.profileId === String(profileId) &&
        [adsAtMs,termsAtMs].every(t => Number.isFinite(t) && t <= now && now-t <= 86400000) &&
        Object.entries(fields).every(([key,id]) => Array.isArray(old?.[key]) && old[key].every(row => row?.[id]));
      if (!valid) throw syncError(detail + '，无可用的同账户完整广告缓存，请稍后重试');
      const time = t => new Date(t).toLocaleString('zh-CN',{hour12:false});
      this._warnings.add(detail + '，该店广告沿用 ' + time(adsAtMs) +
        ' 缓存，搜索词时间 ' + time(termsAtMs) + '，请暂缓据此调整广告');
      return {...Object.fromEntries(Object.keys(fields).map(k=>[k,old[k]])),adsAtMs,termsAtMs};
    }
    const previousTerms = withGroups || previous?.camp30?.length || previous?.adProductRows?.length ? previous : null;
    const terms = await this.fetchTermWindows(profileId,days,selected,dr14,dr7,previousTerms);
    return {...ads,...terms};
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
      throw syncError('广告活动读取失败（第1页，' + adReadReason(err) + '）');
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
        throw syncError('广告商品读取失败（第' + (page + 1) + '页，' + adReadReason(err) + '）');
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
      throw syncError('广告组读取失败（第1页，' + adReadReason(err) + '）');
    }
  }

  // Read one window at a time. Never publish half a page set or combine
  // old and new term windows for the same advertising account.
  async fetchTermWindows(profileId, days, selected, fortnight, week, previous) {
    const shop = this._stageShops?.find(s => s.profileId === String(profileId));
    const label = shop ? shop.alias + ' ' + shop.country : '广告账户';
    let windowDays = days;
    try {
      const searchTermRows = await this.fetchSearchTerms({profileId,reportDate:selected.reportDate});
      windowDays = 14;
      const searchTermRows14 = await this.fetchSearchTerms({profileId,reportDate:fortnight.reportDate,compact:true});
      windowDays = 7;
      const searchTermRows7 = await this.fetchSearchTerms({profileId,reportDate:week.reportDate,compact:true});
      return {searchTermRows,searchTermRows14,searchTermRows7,termsAtMs:Date.now()};
    } catch (err) {
      if (err.code !== 'SYNC_INCOMPLETE') throw err;
      const detail = label + ' ' + windowDays + '天' + err.message;
      const old = previous?.raw ?? previous;
      const stamp = old?.termsAtMs ?? previous?.fetchedAtMs;
      const age = Date.now() - stamp;
      const fields = ['searchTermRows','searchTermRows14','searchTermRows7'];
      // Legacy snapshots predate termsAtMs. Never renew the original timestamp
      // on fallback, even when the rest of the snapshot has been refreshed.
      if (!this._staging || !shop || !/^[1-9]\d*$/.test(String(profileId)) ||
          previous?.profileId !== String(profileId) || !Number.isFinite(stamp) ||
          age < 0 || age > 24*3600_000 || !fields.every(k => Array.isArray(old?.[k]) &&
            old[k].every(r => r && typeof r === 'object' && r.query))) {
        throw syncError(detail + '，无可用的同账户搜索词缓存，请稍后重试');
      }
      this._warnings.add(detail + '，该店搜索词沿用 ' +
        new Date(stamp).toLocaleString('zh-CN',{hour12:false}) + ' 缓存，暂缓据此投否词');
      return {searchTermRows:old.searchTermRows,searchTermRows14:old.searchTermRows14,
        searchTermRows7:old.searchTermRows7,termsAtMs:stamp};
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

    let exhausted = false;
    for (const q of queries) {
      if (q.sort_field === 'spends' && exhausted) continue;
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
          if (attempt === 1) {
            const reason = adReadReason(err);
            const order = {spends:'花费',orders:'订单',clicks:'点击',impressions:'曝光'}[q.sort_field];
            throw syncError('搜索词读取失败（' + order + '第' + q.page + '页，' + reason + '）');
          }
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 600));
            continue;
          }
        }
      }
      if (q.sort_field === 'spends' && !list.length) exhausted = true;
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
    const ads = await this.fetchAdReports({
      profileId, days:30, selected:dr30, dr30, dr14, dr7, withGroups:false, previous:existing,
    });
    const rec = {profileId:String(profileId), fetchedAtMs:Date.now(), ...ads};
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
    const generation=this.client.generation;
    const stage = Object.assign(Object.create(this), {
      cache: structuredClone(this.cache), inflight: new Map(), v4Sync: {...this.v4Sync},
      _staging: true, _sharedReports:new Map(), _warnings: new Set(), v4BundleCache: null,
    });
    try {
      await stage._buildV4Bundle(options);
      if (generation!==this.client.generation) throw syncError('领星配置已变化，请重新同步');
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
      this._sharedReports?.clear();
      this._preferDiskCache = prevPrefer;
    }

    const {baseDate, pricingCatalog, inventoryLedger, usPack, caPack} = buildWorkbenchModel({
      cfg:loadConfig(), today:new Date(), cache:this.cache, freightTracks:loadFreightTracks().tracks || {},
      gigaUs, gigaCa, igUs, igCa, usRaw, caRaw, igUsPerf, igCaPerf, igUsAds, igCaAds,
      allListings, allShipments, localProducts, purchaseReport, localStock, purchaseOrders, cumSales, fbmHist,
    });

    const latestMs = this.getLatestCacheMs() || Date.now();
    if (!this.v4Sync.lastSyncAtMs && latestMs) {
      this.v4Sync.lastSyncAtMs = latestMs;
      if (!this.v4Sync.version) this.v4Sync.version = 1;
    }
    const bundle = {
      serverVersion: '6.4.4',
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
