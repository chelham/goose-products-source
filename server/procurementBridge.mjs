import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from './env.mjs';
import { loadConfig, saveConfig } from './configStore.mjs';

let DatabaseSync = null;
try {
  const mod = await import('node:sqlite');
  DatabaseSync = mod.DatabaseSync || null;
} catch {
  DatabaseSync = null;
}

const SNAPSHOT_TTL_MS = 20 * 1000;
const FETCH_TIMEOUT_MS = 10000;

let cachedSnapshot = null;
let cachedAtMs = 0;
let cachedCookie = '';
let cachedCookieUrl = '';
let cachedCookieRole = '';

function cleanUrl(u) {
  return String(u || '').trim().replace(/\/+$/, '');
}

export function getProcurementBoardConfig() {
  const cfg = loadConfig();
  const pb = cfg.procurementBoard || {};
  const url = cleanUrl(pb.url || process.env.PROCUREMENT_BOARD_URL || 'http://localhost:3500') || 'http://localhost:3500';
  const passcode = String(pb.passcode !== undefined ? pb.passcode : (process.env.PROCUREMENT_BOARD_PASSCODE || 'cg2026'));
  const autoSync = pb.autoSync !== false;
  return { url, passcode, autoSync };
}

export function updateProcurementBoardConfig({ url, passcode, autoSync } = {}) {
  const cfg = loadConfig();
  const prev = getProcurementBoardConfig();
  const nextUrl = url !== undefined ? (cleanUrl(url) || 'http://localhost:3500') : prev.url;
  const nextPass = (passcode !== undefined && passcode !== '') ? String(passcode).trim() : prev.passcode;
  const nextAuto = autoSync !== undefined ? Boolean(autoSync) : prev.autoSync;
  cfg.procurementBoard = {
    url: nextUrl,
    passcode: nextPass,
    autoSync: nextAuto,
  };
  saveConfig(cfg);
  cachedSnapshot = null;
  cachedAtMs = 0;
  cachedCookie = '';
  cachedCookieUrl = '';
  cachedCookieRole = '';
  return cfg.procurementBoard;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function extractCookieHeader(res) {
  const raw = typeof res.headers?.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : (res.headers?.get('set-cookie') ? [res.headers.get('set-cookie')] : []);
  return raw
    .map((line) => String(line || '').split(';')[0].trim())
    .filter(Boolean)
    .join('; ');
}

async function loginBoard(url, passcode, allowViewerFallback = true) {
  if (!passcode) return { cookie: '', role: '' };
  const modes = allowViewerFallback ? ['buyer', 'viewer'] : ['buyer'];
  for (const type of modes) {
    try {
      const res = await fetchWithTimeout(`${url}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, passcode }),
      });
      if (!res.ok) continue;
      const json = await res.json().catch(() => ({}));
      if (!json.ok) continue;
      const cookie = extractCookieHeader(res);
      if (cookie) {
        cachedCookie = cookie;
        cachedCookieUrl = url;
        cachedCookieRole = json.role || type;
        return { cookie, role: cachedCookieRole };
      }
    } catch {
      // try next mode
    }
  }
  return { cookie: '', role: '' };
}

function normalizeBoardOrdersToTrackMap(orders = []) {
  const trackByKey = {};
  let trackedCount = 0;
  for (const o of orders) {
    if (!o || !o.sn || !o.sku) continue;
    const key = String(o.key || `${String(o.sn).trim()}_${String(o.sku).trim().toUpperCase()}`);
    const entry = {
      sn: String(o.sn || ''),
      sku: String(o.sku || ''),
      supplier: String(o.supplier || ''),
      supplierInherited: Boolean(o.supplierInherited),
      stage: String(o.stage || 'ordered'),
      eta: String(o.eta || ''),
      arrivedAt: String(o.arrivedAt || ''),
      arrivedTimeFull: String(o.arrivedTimeFull || ''),
      arrivedAtSource: String(o.arrivedAtSource || ''),
      lxArrivedAt: String(o.lxArrivedAt || ''),
      lxArrivedTimeFull: String(o.lxArrivedTimeFull || ''),
      recentLxArrived: Boolean(o.recentLxArrived),
      note: String(o.note || ''),
      updatedBy: String(o.updatedBy || ''),
      updatedAt: String(o.updatedAt || ''),
      closeReason: String(o.closeReason || ''),
      closeType: String(o.closeType || ''),
      isFinished: Boolean(o.isFinished),
      arrived: Number(o.arrived || 0),
      qty: Number(o.qty || 0),
      wait: Number(o.wait || 0),
      fromBoard: true,
    };
    trackByKey[key] = entry;
    if (entry.stage !== 'ordered' || entry.eta || entry.note || entry.arrivedAt || entry.updatedAt || entry.supplier) {
      trackedCount++;
    }
  }
  return { trackByKey, trackedCount };
}

function loadRawDbFromFile(filePath) {
  if (!fs.existsSync(filePath)) return null;
  if (filePath.endsWith('.sqlite')) {
    if (!DatabaseSync) return null;
    let conn = null;
    try {
      conn = new DatabaseSync(filePath, { readOnly: true });
      const orders = conn.prepare('SELECT body FROM orders').all().map((r) => JSON.parse(r.body));
      const poTrack = {};
      for (const r of conn.prepare('SELECT id, body FROM poTrack').all()) {
        poTrack[r.id] = JSON.parse(r.body);
      }
      let poFetchedAtMs = 0;
      let poReceiveBySn = {};
      const metaRow = conn.prepare("SELECT body FROM meta WHERE id='settings'").get();
      if (metaRow && metaRow.body) {
        const meta = JSON.parse(metaRow.body);
        poFetchedAtMs = Number(meta?.cache?.poFetchedAtMs || meta?.poFetchedAtMs || 0);
        poReceiveBySn = (meta?.cache?.poReceiveBySn && typeof meta.cache.poReceiveBySn === 'object')
          ? meta.cache.poReceiveBySn
          : (meta?.poReceiveBySn && typeof meta.poReceiveBySn === 'object' ? meta.poReceiveBySn : {});
      }
      return {
        version: 'v2-sqlite',
        cache: { orders, poFetchedAtMs, poReceiveBySn },
        poTrack,
      };
    } catch {
      return null;
    } finally {
      try { if (conn) conn.close(); } catch {}
    }
  }
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  return { ...parsed, version: 'v1-json' };
}

function tryReadLocalSiblingBoardDb() {
  const siblingDirs = [
    'goose-procurement-board-v2',
    'goose-procurement-board',
    'goose-procurement-board-codex-board-v2-mobile-cloud',
    '采购物流跟进看板v2',
    '采购物流跟进看板',
    '采购看板v2',
  ];
  const candidates = [process.env.PROCUREMENT_BOARD_DB_PATH];
  for (const dir of siblingDirs) {
    candidates.push(path.resolve(ROOT_DIR, '..', dir, 'data', 'board.sqlite'));
  }
  for (const dir of siblingDirs) {
    candidates.push(path.resolve(ROOT_DIR, '..', dir, 'data', 'board-db.json'));
  }

  for (const p of candidates.filter(Boolean)) {
    try {
      const db = loadRawDbFromFile(p);
      if (!db) continue;
      const orders = Array.isArray(db?.cache?.orders) ? db.cache.orders : [];
      const poTrack = db?.poTrack && typeof db.poTrack === 'object' ? db.poTrack : {};
      const poReceiveBySn = db?.cache?.poReceiveBySn && typeof db.cache.poReceiveBySn === 'object' ? db.cache.poReceiveBySn : {};
      const orderByKey = new Map(orders.map((o) => [o.key, o]));
      const extractCode = (sku = '') => {
        const m = String(sku || '').toUpperCase().match(/(HM\d{4,6}|IG\d{4,6})/);
        return m ? m[1] : '';
      };
      const supplierBySn = new Map();
      const supplierBySkuHist = new Map();
      const supplierByCodeHist = new Map();
      for (const [k, tr] of Object.entries(poTrack)) {
        const sup = String(tr?.supplier || '').trim();
        if (!sup) continue;
        const oo = orderByKey.get(k) || {};
        const snPart = String(oo.sn || k.split('_')[0] || '').trim().toUpperCase();
        const skuPart = String(oo.sku || k.split('_').slice(1).join('_') || '').trim().toUpperCase();
        const codePart = String(oo.code || extractCode(skuPart) || '').trim().toUpperCase();
        const orderDate = String(oo.orderDate || '').slice(0, 10);
        const updatedAt = String(tr?.updatedAt || '');
        if (snPart) {
          const prev = supplierBySn.get(snPart);
          if (!prev || updatedAt > prev.updatedAt) supplierBySn.set(snPart, { supplier: sup, updatedAt });
        }
        if (skuPart) {
          if (!supplierBySkuHist.has(skuPart)) supplierBySkuHist.set(skuPart, []);
          supplierBySkuHist.get(skuPart).push({ supplier: sup, orderDate, updatedAt });
        }
        if (codePart) {
          if (!supplierByCodeHist.has(codePart)) supplierByCodeHist.set(codePart, []);
          supplierByCodeHist.get(codePart).push({ supplier: sup, orderDate, updatedAt });
        }
      }
      const pickHist = (list, targetDate) => {
        if (!list || !list.length) return '';
        const cmpDesc = (a, b) => (b.orderDate || '').localeCompare(a.orderDate || '')
          || (b.updatedAt || '').localeCompare(a.updatedAt || '');
        if (targetDate) {
          const prior = list.filter((x) => x.orderDate && x.orderDate <= targetDate).sort(cmpDesc);
          if (prior.length) return prior[0].supplier;
        }
        return [...list].sort(cmpDesc)[0].supplier;
      };

      const trackByKey = {};
      let trackedCount = 0;
      const allKeys = new Set([...orders.map((o) => o.key), ...Object.keys(poTrack)]);

      for (const key of allKeys) {
        const o = orderByKey.get(key) || {};
        const tr = poTrack[key] || {};
        const wait = Number(o.wait || 0);
        const arrived = Number(o.arrived || 0);
        const isFullArrived = wait === 0 && arrived >= 5;
        const stage = isFullArrived ? 'closed' : (tr.stage || (arrived > 0 ? 'arrived' : 'ordered'));
        const rec = arrived > 0 && Array.isArray(poReceiveBySn[o.sn]) && poReceiveBySn[o.sn].length
          ? String(poReceiveBySn[o.sn][poReceiveBySn[o.sn].length - 1] || '')
          : '';
        const arrivedAt = tr.arrivedAt || (rec ? rec.slice(0, 10) : '');
        const arrivedTimeFull = tr.arrivedTimeFull || (rec ? rec.slice(0, 16) : arrivedAt);
        const snStr = String(o.sn || key.split('_')[0] || '');
        const skuStr = String(o.sku || key.split('_').slice(1).join('_') || '');
        const targetDate = String(o.orderDate || '').slice(0, 10);
        const explicitSup = String(tr.supplier || '').trim();
        const sibSup = supplierBySn.get(snStr.trim().toUpperCase())?.supplier || '';
        const skuSup = pickHist(supplierBySkuHist.get(skuStr.trim().toUpperCase()), targetDate);
        const codeSup = pickHist(supplierByCodeHist.get(String(o.code || extractCode(skuStr)).toUpperCase()), targetDate);
        const supplier = explicitSup || sibSup || skuSup || codeSup || String(o.erpSupplier || '');
        const supplierInherited = Boolean(!explicitSup && (sibSup || skuSup || codeSup));
        const entry = {
          sn: snStr,
          sku: skuStr,
          supplier,
          supplierInherited,
          stage,
          eta: tr.eta != null ? String(tr.eta) : String(o.erpEta || ''),
          arrivedAt,
          arrivedTimeFull,
          arrivedAtSource: tr.arrivedAtSource || (rec ? '领星入库记录' : ''),
          lxArrivedAt: rec ? rec.slice(0, 10) : (arrived > 0 ? arrivedAt : ''),
          lxArrivedTimeFull: rec ? rec.slice(0, 16) : (arrived > 0 ? arrivedTimeFull : ''),
          recentLxArrived: false,
          note: String(tr.note || ''),
          updatedBy: String(tr.updatedBy || ''),
          updatedAt: String(tr.updatedAt || ''),
          closeReason: isFullArrived ? '全部已到货' : '',
          closeType: isFullArrived ? 'full_arrived' : '',
          isFinished: Number(o.status) === 9,
          arrived,
          qty: Number(o.qty || 0),
          wait,
          fromBoard: true,
        };
        trackByKey[key] = entry;
        if (entry.stage !== 'ordered' || entry.eta || entry.note || entry.arrivedAt || entry.updatedAt || entry.supplier) {
          trackedCount++;
        }
      }

      return {
        ok: true,
        filePath: p,
        version: db.version || 'local',
        boardLastSyncAt: db?.cache?.poFetchedAtMs ? new Date(db.cache.poFetchedAtMs).toISOString() : '',
        totalOrders: orders.length,
        trackedCount,
        trackByKey,
      };
    } catch {
      // try next path
    }
  }
  return null;
}

export async function fetchProcurementBoardSnapshot({ force = false } = {}) {
  const cfg = getProcurementBoardConfig();
  if (!force && cachedSnapshot && (Date.now() - cachedAtMs) < SNAPSHOT_TTL_MS) {
    return cachedSnapshot;
  }

  let httpError = '';
  if (cfg.url) {
    try {
      const headers = {};
      if (cachedCookie && cachedCookieUrl === cfg.url) {
        headers.Cookie = cachedCookie;
      }
      let res = await fetchWithTimeout(`${cfg.url}/api/board`, { headers });
      let json = res.ok ? await res.json().catch(() => null) : null;

      // If board requires login (e.g. v2 cloud mode or VIEW_PASSCODE set), authenticate with saved passcode (buyer -> viewer fallback)
      if ((res.status === 401 || res.status === 403 || (json && json.locked)) && cfg.passcode) {
        const auth = await loginBoard(cfg.url, cfg.passcode, true);
        if (auth.cookie) {
          res = await fetchWithTimeout(`${cfg.url}/api/board`, { headers: { Cookie: auth.cookie } });
          json = res.ok ? await res.json().catch(() => null) : null;
        }
      }

      if (res.ok && json && !json.locked && Array.isArray(json.orders)) {
        const { trackByKey, trackedCount } = normalizeBoardOrdersToTrackMap(json.orders);
        const role = json.session?.role || cachedCookieRole || '';
        cachedSnapshot = {
          status: {
            connected: true,
            mode: 'http',
            url: cfg.url,
            role,
            hasPasscode: Boolean(cfg.passcode),
            autoSync: cfg.autoSync,
            lastFetchedAt: new Date().toISOString(),
            boardLastSyncAt: json.lastSyncAt || '',
            boardVersion: json.appVersion || '',
            totalOrders: json.orders.length,
            trackedCount,
            error: '',
          },
          trackByKey,
        };
        cachedAtMs = Date.now();
        return cachedSnapshot;
      }
      httpError = json?.locked ? '采购看板 v2 需要口令登录，请点「⚙️ 联动配置」填写采购/查阅口令' : `HTTP ${res.status}`;
    } catch (err) {
      httpError = err?.name === 'AbortError' ? '连接超时（看板未启动或地址不可达）' : (err?.message || '无法连接采购看板');
    }
  }

  // Fallback: read local sibling v2 board.sqlite (or v1 board-db.json) if present on same machine
  const localDb = tryReadLocalSiblingBoardDb();
  if (localDb) {
    cachedSnapshot = {
      status: {
        connected: true,
        mode: 'local_file',
        url: cfg.url,
        role: '',
        hasPasscode: Boolean(cfg.passcode),
        autoSync: cfg.autoSync,
        lastFetchedAt: new Date().toISOString(),
        boardLastSyncAt: localDb.boardLastSyncAt,
        boardVersion: localDb.version || 'local',
        totalOrders: localDb.totalOrders,
        trackedCount: localDb.trackedCount,
        error: httpError ? `看板服务未启动（已自动读取本机数据文件）` : '',
      },
      trackByKey: localDb.trackByKey,
    };
    cachedAtMs = Date.now();
    return cachedSnapshot;
  }

  cachedSnapshot = {
    status: {
      connected: false,
      mode: 'offline',
      url: cfg.url,
      role: '',
      hasPasscode: Boolean(cfg.passcode),
      autoSync: cfg.autoSync,
      lastFetchedAt: new Date().toISOString(),
      boardLastSyncAt: '',
      boardVersion: '',
      totalOrders: 0,
      trackedCount: 0,
      error: httpError || '采购看板未启动',
    },
    trackByKey: {},
  };
  cachedAtMs = Date.now();
  return cachedSnapshot;
}

export async function pushPoUpdateToBoard({ sn, sku, supplier, stage, eta, arrivedAt, note } = {}) {
  const cfg = getProcurementBoardConfig();
  if (!cfg.url) {
    return { ok: false, offline: true, detail: '未配置采购看板地址' };
  }
  const payload = { sn, sku };
  if (supplier !== undefined) payload.supplier = supplier;
  if (stage !== undefined) payload.stage = stage;
  if (eta !== undefined) payload.eta = eta;
  if (arrivedAt !== undefined) payload.arrivedAt = arrivedAt;
  if (note !== undefined) payload.note = note;

  async function attempt(cookie) {
    return fetchWithTimeout(`${cfg.url}/api/po/update`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: JSON.stringify(payload),
    });
  }

  try {
    let cookie = (cachedCookieUrl === cfg.url && cachedCookieRole === 'buyer' && cachedCookie)
      ? cachedCookie
      : (await loginBoard(cfg.url, cfg.passcode, false)).cookie;

    let res = await attempt(cookie);
    if (res.status === 401 || res.status === 403) {
      const auth = await loginBoard(cfg.url, cfg.passcode, false);
      if (auth.cookie) res = await attempt(auth.cookie);
    }

    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.ok) {
      const readonlyHint = (res.status === 401 || res.status === 403)
        ? '当前联动口令非采购编辑口令，请在「⚙️ 联动配置」中填入 v2 的采购编辑口令'
        : (json.error || `看板返回 HTTP ${res.status}`);
      return {
        ok: false,
        offline: false,
        detail: readonlyHint,
      };
    }

    // Update in-memory snapshot immediately so subsequent reads stay fresh
    cachedAtMs = 0;
    if (cachedSnapshot && cachedSnapshot.trackByKey) {
      const k = `${String(sn || '').trim()}_${String(sku || '').trim().toUpperCase()}`;
      cachedSnapshot.trackByKey[k] = {
        ...(cachedSnapshot.trackByKey[k] || { sn, sku }),
        ...(supplier !== undefined ? { supplier } : {}),
        ...(stage !== undefined ? { stage } : {}),
        ...(eta !== undefined ? { eta } : {}),
        ...(arrivedAt !== undefined ? { arrivedAt } : {}),
        ...(note !== undefined ? { note } : {}),
        updatedAt: json.record?.updatedAt || new Date().toISOString(),
        updatedBy: json.record?.updatedBy || 'GooseOps同步',
        fromBoard: true,
      };
    }
    return { ok: true, synced: true, record: json.record || null };
  } catch (err) {
    return {
      ok: false,
      offline: true,
      detail: err?.name === 'AbortError' ? '采购看板连接超时' : (err?.message || '采购看板未启动'),
    };
  }
}
