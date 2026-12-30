import {createSystemPanel} from './systemPanel.mjs';
import { readOps, commitOps, backupAll } from './safeJson.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { loadEnv, ROOT_DIR, updateEnv } from './env.mjs';
import { GooseDataService } from './dataService.mjs';
import { loadConfig, saveConfig, DEFAULT_CONFIG } from './configStore.mjs';
import {
  loadOpsStore,
  upsertDailyTask,
  updateListingProgress,
  updateShipmentOverride,
} from './opsStore.mjs';
import {
  fetchProcurementBoardSnapshot,
  updateProcurementBoardConfig,
  pushPoUpdateToBoard,
} from './procurementBridge.mjs';
import {
  loadFreightTracks,
  parseFreightText,
  applyFreightRecords,
  updateFreightTrack,
  getPublicYtConfig,
  saveYtConfig,
  syncYuntuoByFbaIds,
  computeFreightChannelStats,
} from './freightTracker.mjs';
import {
  buildYearSummary,
  syncLingxingForYear,
  previewUploadedExcel,
  scanLocalPerformanceDir,
  commitSettlementRecords,
  updateSingleMonth,
  updateGoalsConfig,
} from './goalService.mjs';
import {
  buildFbmAnomaliesPayload,
  getFbmAnomalySummary,
  syncFbmAnomaliesFromLingxing,
  updateFbmAnomalyRecord,
} from './fbmAnomalyTracker.mjs';

loadEnv();

const PORT = Number(process.env.PORT || 3456);
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const dataService = new GooseDataService();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  };
  const acceptEnc = String(res.req?.headers?.['accept-encoding'] || '');
  if (body.length > 4096 && /\bgzip\b/i.test(acceptEnc)) {
    const gz = zlib.gzipSync(body, { level: 6 });
    headers['Content-Encoding'] = 'gzip';
    headers['Vary'] = 'Accept-Encoding';
    headers['Content-Length'] = gz.length;
    res.writeHead(status, headers);
    res.end(gz);
    return;
  }
  res.writeHead(status, headers);
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf-8');
  return raw ? JSON.parse(raw) : {};
}

function csvEscape(v) {
  const s = String(v ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function toCsv(headers, rows) {
  const bom = '\uFEFF';
  const lines = [headers.map(csvEscape).join(',')];
  for (const row of rows) {
    lines.push(row.map(csvEscape).join(','));
  }
  return bom + lines.join('\r\n');
}

const TUNNEL_URL_PATH = path.join(ROOT_DIR, 'data', 'tunnel-url.txt');

function getMobilePasscode() {
  return String(process.env.MOBILE_PASSCODE || '').trim();
}

function makeAuthToken(pass) {
  return crypto.createHmac('sha256', pass).update('gooseops-mobile-v1').digest('hex');
}

function isLocalDirectRequest(req) {
  if (req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.headers['x-real-ip']) {
    return false;
  }
  const ip = String(req.socket?.remoteAddress || '');
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

function isMobileAuthorized(req) {
  const pass = getMobilePasscode();
  if (!pass) return true;
  if (isLocalDirectRequest(req)) return true;
  const cookie = String(req.headers.cookie || '');
  const m = cookie.match(/(?:^|;\s*)goose_auth=([a-f0-9]+)/i);
  if (!m) return false;
  const expected = Buffer.from(makeAuthToken(pass), 'utf8');
  const actual = Buffer.from(m[1], 'utf8');
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function getMobileNetworkInfo() {
  const lanUrls = [];
  const tailscaleUrls = [];
  try {
    const ifaces = os.networkInterfaces();
    for (const [name, list] of Object.entries(ifaces || {})) {
      for (const info of list || []) {
        if (!info || info.family !== 'IPv4' || info.internal) continue;
        const addr = info.address;
        const parts = addr.split('.').map(Number);
        // Tailscale CGNAT range 100.64.0.0/10
        if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) {
          tailscaleUrls.push(`http://${addr}:${PORT}`);
        } else if (!/vEthernet|WSL|Docker|VMware|VirtualBox/i.test(name)) {
          lanUrls.push(`http://${addr}:${PORT}`);
        }
      }
    }
  } catch {}
  let tunnelUrl = '';
  let tunnelUpdatedAt = '';
  try {
    if (fs.existsSync(TUNNEL_URL_PATH)) {
      const txt = fs.readFileSync(TUNNEL_URL_PATH, 'utf-8').trim();
      const lines = txt.split(/\r?\n/);
      if (lines[0] && /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i.test(lines[0].trim()) &&
          Date.now()-fs.statSync(TUNNEL_URL_PATH).mtimeMs < 45000) {
        tunnelUrl = lines[0].trim();
        tunnelUpdatedAt = (lines[1] || '').trim();
      }
    }
  } catch {}
  return {
    ok: true,
    port: PORT,
    lanUrls,
    tailscaleUrls,
    tunnelUrl,
    tunnelUpdatedAt,
    passcodeEnabled: Boolean(getMobilePasscode()),
  };
}

function renderMobileLoginHtml() {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <title>GooseOps 手机端登录</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px; background: #F5F4F0; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif; color: #16191D; }
    .box { width: 100%; max-width: 360px; background: #fff; border: 1px solid #E6E4DD; border-radius: 16px; padding: 26px 22px; box-shadow: 0 10px 28px rgba(16,24,40,.08); }
    .logo { width: 42px; height: 42px; border-radius: 12px; background: #0D7A6F; color: #fff; font-weight: 800; font-size: 20px; display: flex; align-items: center; justify-content: center; margin-bottom: 12px; }
    h1 { margin: 0; font-size: 19px; font-weight: 800; }
    p { margin: 6px 0 18px; font-size: 13px; color: #6B7280; line-height: 1.5; }
    input { width: 100%; padding: 12px 14px; border: 1px solid #D4D1C7; border-radius: 10px; font-size: 16px; outline: none; }
    input:focus { border-color: #0D7A6F; box-shadow: 0 0 0 3px rgba(13,122,111,.12); }
    button { width: 100%; margin-top: 12px; padding: 12px; border: 0; border-radius: 10px; background: #0D7A6F; color: #fff; font-size: 15px; font-weight: 700; cursor: pointer; }
    button:active { background: #0A635A; }
    .err { margin-top: 10px; font-size: 13px; color: #D92D20; min-height: 18px; }
  </style>
</head>
<body>
  <form class="box" id="f">
    <div class="logo">G</div>
    <h1>GooseOps 5.9 手机端</h1>
    <p>外网访问已开启口令保护，验证后 30 天内免重复登录。</p>
    <input id="p" type="password" inputmode="text" autocomplete="current-password" placeholder="请输入访问口令" autofocus required />
    <button type="submit" id="btn">🔓 解锁进入工作台</button>
    <div class="err" id="err"></div>
  </form>
  <script>
    document.getElementById('f').addEventListener('submit', async function (e) {
      e.preventDefault();
      var btn = document.getElementById('btn');
      var err = document.getElementById('err');
      err.textContent = '';
      btn.disabled = true; btn.textContent = '验证中...';
      try {
        var r = await fetch('/api/mobile/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ passcode: document.getElementById('p').value })
        });
        var j = await r.json();
        if (!r.ok || !j.ok) throw new Error(j.error || '口令错误');
        location.reload();
      } catch (ex) {
        err.textContent = ex.message || '验证失败';
        btn.disabled = false; btn.textContent = '🔓 解锁进入工作台';
      }
    });
  </script>
</body>
</html>`;
}

const instance=crypto.randomUUID();
const version=JSON.parse(fs.readFileSync(path.join(ROOT_DIR,'package.json'),'utf8')).version;
const systemPanel=createSystemPanel(path.join(ROOT_DIR,'data'),version);
const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url, `http://localhost:${PORT}`);
    const pathname = urlObj.pathname;

    if (pathname === '/api/local-instance' && isLocalDirectRequest(req)) {
      return sendJson(res,200,{instance,pid:process.pid,version,protected:Boolean(getMobilePasscode())});
    }
    // Mobile remote passcode login / logout (always reachable)
    if (pathname === '/api/mobile/login' && req.method === 'POST') {
      const pass = getMobilePasscode();
      const body = await readJsonBody(req);
      const input = String(body.passcode || '').trim();
      if (pass && input !== pass) {
        return sendJson(res, 401, { ok: false, error: '口令不正确，请重试' });
      }
      const token = pass ? makeAuthToken(pass) : 'open';
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Set-Cookie': `goose_auth=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`,
      });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (pathname === '/api/mobile/logout' && req.method === 'POST') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Set-Cookie': 'goose_auth=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0',
      });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    // Remote auth guard: local direct access is always password-free; remote access requires MOBILE_PASSCODE if set
    if (!isMobileAuthorized(req)) {
      if (pathname.startsWith('/api/')) {
        return sendJson(res, 401, { ok: false, needAuth: true, error: '外网访问请先登录验证口令' });
      }
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(renderMobileLoginHtml());
      return;
    }

    if (pathname === '/api/system/status' && req.method === 'GET') {
      return sendJson(res,200,systemPanel.status(dataService.getSyncStatus(),getMobileNetworkInfo()));
    }
    if (pathname === '/api/system/backup' && req.method === 'POST') {
      const result=systemPanel.backup(req);
      return sendJson(res,result.status,result.body);
    }
    if (pathname === '/api/mobile-info' && req.method === 'GET') {
      return sendJson(res, 200, getMobileNetworkInfo());
    }

    const OPS_V4_PATH = path.join(ROOT_DIR, 'data', 'ops-v4.json');
    // API Routes
    if (pathname === '/api/status' && req.method === 'GET') {
      return sendJson(res, 200, dataService.getStatus());
    }

    if (pathname === '/api/sync/status' && req.method === 'GET') {
      return sendJson(res, 200, dataService.getSyncStatus());
    }

    if (pathname === '/api/sync/trigger' && req.method === 'POST') {
      const body = await readJsonBody(req);
      if (!dataService.client.isConfigured()) {
        return sendJson(res, 400, { ok: false, error: '请先配置领星 MCP Key', status: dataService.getSyncStatus() });
      }
      // Fire background sync without blocking the HTTP response
      dataService.triggerBackgroundSync({
        source: 'manual',
        forceAll: body.forceAll !== false,
      });
      return sendJson(res, 200, { ok: true, status: dataService.getSyncStatus() });
    }

    if (pathname === '/api/sync/config' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const status = dataService.updateAutoSyncConfig({
        enabled: body.enabled,
        intervalMinutes: body.intervalMinutes,
      });
      return sendJson(res, 200, { ok: true, status });
    }

    if (pathname === '/api/save-key' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const key = String(body.apiKey || '').trim();
      if (!key || key === 'your_lingxing_mcp_key_here') {
        return sendJson(res, 400, { error: '请填入有效的领星 MCP Key' });
      }
      const url = String(body.url || process.env.LINGXING_MCP_URL || 'https://openmcp.lingxing.com/mcp-servers/lingxing-mcp').trim();
      const autoMin = Number(process.env.AUTO_SYNC_MINUTES || dataService.v4Sync.intervalMinutes || 30);
      if (/[\r\n]/.test(url+key)) return sendJson(res,400,{error:'配置不可包含换行'});
      updateEnv({LINGXING_MCP_URL:url,LINGXING_MCP_KEY:key,PORT,AUTO_SYNC_MINUTES:autoMin});
      process.env.LINGXING_MCP_URL = url;
      process.env.LINGXING_MCP_KEY = key;
      dataService.client.url = url;
      dataService.client.apiKey = key;
      dataService.initAutoSync();
      return sendJson(res, 200, { ok: true, status: dataService.getSyncStatus() });
    }

    // CORS preflight for local Chrome extension syncing YT/NZ freight portals
    if (pathname.startsWith('/api/freight/') && req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      });
      res.end();
      return;
    }

    const freightCors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    };

    if (pathname === '/api/freight/ping' && req.method === 'GET') {
      const store = loadFreightTracks();
      return sendJson(res, 200, {
        ok: true,
        app: 'GooseOps 5.7',
        trackedCount: Object.keys(store.tracks || {}).length,
        lastSyncAt: store.lastSyncAt,
      }, freightCors);
    }

    if (pathname === '/api/freight/tracks' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, ...loadFreightTracks() }, freightCors);
    }

    if (pathname === '/api/freight/sync' && req.method === 'POST') {
      const body = await readJsonBody(req);
      let records = [];
      let detectedCarrier = String(body.carrier || 'AUTO').toUpperCase();
      let warnings = [];
      if (Array.isArray(body.records)) {
        records = body.records;
      } else if (typeof body.text === 'string' && body.text.trim()) {
        const parsed = parseFreightText(body.text, detectedCarrier);
        records = parsed.records;
        detectedCarrier = parsed.detectedCarrier;
        warnings = parsed.warnings;
      }
      if (!records.length) {
        return sendJson(res, 400, {
          ok: false,
          error: warnings[0] || '未解析到有效的 FBA 物流单号，请确认包含 FBA... 单号',
          warnings,
        }, freightCors);
      }
      const source = String(body.source || (Array.isArray(body.records) ? 'chrome_ext' : 'manual_paste'));
      const result = applyFreightRecords(records, source);
      dataService.v4BundleCache = null;
      return sendJson(res, 200, { ...result, detectedCarrier, parsedCount: records.length, warnings }, freightCors);
    }

    if (pathname === '/api/freight/update' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const result = updateFreightTrack(body);
      if (!result.ok) return sendJson(res, 400, result, freightCors);
      dataService.v4BundleCache = null;
      return sendJson(res, 200, result, freightCors);
    }

    if (pathname === '/api/freight/yt-config' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, ytConfig: getPublicYtConfig() }, freightCors);
    }

    if (pathname === '/api/freight/yt-config' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const ytConfig = saveYtConfig({
        account: body.account,
        secret: body.secret,
        baseUrl: body.baseUrl,
      });
      let syncResult = null;
      if (body.syncNow && ytConfig.configured) {
        const ids = Array.isArray(body.fbaIds) && body.fbaIds.length ? body.fbaIds : dataService.getActiveYtFbaIds();
        syncResult = await syncYuntuoByFbaIds(ids);
        if (syncResult.ok) dataService.v4BundleCache = null;
      }
      return sendJson(res, 200, { ok: true, ytConfig, syncResult }, freightCors);
    }

    if (pathname === '/api/freight/sync-yt' && req.method === 'POST') {
      const body = await readJsonBody(req);
      if (!Array.isArray(body.fbaIds) || !body.fbaIds.length) {
        const cachedList = dataService.cache?.shipmentsCache?.list || [];
        const hasClosed = cachedList.some((s) => String(s?.shipment_status || '').toUpperCase() === 'CLOSED' || String(s?.is_closed) === '1');
        if (!hasClosed && dataService.client.isConfigured()) {
          await dataService.fetchOpenShipments(true).catch(() => {});
        }
      }
      const ids = Array.isArray(body.fbaIds) && body.fbaIds.length ? body.fbaIds : dataService.getActiveYtFbaIds();
      const result = await syncYuntuoByFbaIds(ids);
      if (!result.ok) return sendJson(res, 400, result, freightCors);
      dataService.v4BundleCache = null;
      return sendJson(res, 200, { ...result, ytConfig: getPublicYtConfig() }, freightCors);
    }

    // ==================== Annual Goal Progress (车翠婷 2026/2027) ====================
    if (pathname === '/api/goals/summary' && req.method === 'GET') {
      const year = Number(urlObj.searchParams.get('year') || 2026);
      return sendJson(res, 200, buildYearSummary(year));
    }

    if (pathname === '/api/goals/sync-lingxing' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const result = await syncLingxingForYear(dataService, {
        year: Number(body.year || 2026),
        months: Array.isArray(body.months) ? body.months : null,
        onlyUnsettled: body.onlyUnsettled !== false,
      });
      return sendJson(res, 200, result);
    }

    if (pathname === '/api/goals/parse-excel' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const parsed = previewUploadedExcel({
        base64: body.base64,
        fileName: body.fileName || 'upload.xlsx',
        fallbackYear: Number(body.year || 2026),
        forceYm: body.forceYm || '',
      });
      if (body.commit && parsed.records.length) {
        const committed = commitSettlementRecords(parsed.records, Number(body.year || 2026));
        return sendJson(res, 200, { ...parsed, committed: true, savedCount: committed.savedCount, summary: committed.summary });
      }
      return sendJson(res, 200, parsed);
    }

    if (pathname === '/api/goals/scan-dir' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const scanned = scanLocalPerformanceDir({
        dirPath: body.dirPath || '',
        fallbackYear: Number(body.year || 2026),
      });
      if (body.commit && scanned.records.length) {
        const committed = commitSettlementRecords(scanned.records, Number(body.year || 2026));
        return sendJson(res, 200, { ...scanned, committed: true, savedCount: committed.savedCount, summary: committed.summary });
      }
      return sendJson(res, 200, scanned);
    }

    if (pathname === '/api/goals/commit-records' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const result = commitSettlementRecords(body.records || [], Number(body.year || 2026));
      return sendJson(res, 200, result);
    }

    if (pathname === '/api/goals/month' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const result = updateSingleMonth(body);
      return sendJson(res, 200, result);
    }

    if (pathname === '/api/goals/config' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const result = updateGoalsConfig(body);
      return sendJson(res, 200, result);
    }

    // ==================== FBM Last-Mile Logistics Anomaly Tracker ====================
    if (pathname === '/api/fbm-anomalies' && req.method === 'GET') {
      return sendJson(res, 200, buildFbmAnomaliesPayload());
    }

    if (pathname === '/api/fbm-anomalies/sync' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const result = await syncFbmAnomaliesFromLingxing(dataService.client, {
        forceDetail: Boolean(body.forceDetail),
      });
      server._wbGzipCache = null;
      if (!result.ok) {
        return sendJson(res, 400, { ok: false, error: result.error, ...buildFbmAnomaliesPayload(result.store) });
      }
      return sendJson(res, 200, result.payload);
    }

    if (pathname === '/api/fbm-anomalies/update' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const result = updateFbmAnomalyRecord(body);
      if (!result.ok) return sendJson(res, 400, result);
      server._wbGzipCache = null;
      return sendJson(res, 200, { ok: true, record: result.record, payload: result.payload });
    }

    if (pathname === '/api/workbench-v4' && req.method === 'GET') {
      const refresh = urlObj.searchParams.get('refresh') === '1';
      const [bundle, procurementBoard] = await Promise.all([
        dataService.getV4Bundle({ forceRefresh: refresh, syncMode: refresh ? 'manual' : 'auto' }),
        fetchProcurementBoardSnapshot({ force: refresh }),
      ]);
      const fStore = loadFreightTracks();
      let currentOps;
      try { currentOps = readOps(OPS_V4_PATH); }
      catch (err) {
        console.error('[GooseOps records]', err.message);
        return sendJson(res, 503, { code: 'OPS_UNREADABLE', error: '运营记录无法读取，已停止写入。请在电脑上检查文件或打开「数据备份与恢复.bat」。' });
      }
      const { ops: opsV4, revision: opsRevision } = currentOps;
      const fbmAnomalySummary = getFbmAnomalySummary();
      const etagSeed = [
        bundle.generatedAt || '',
        bundle.syncMeta?.version || 0,
        bundle.syncMeta?.lastSyncError || '',
        JSON.stringify(bundle.syncMeta?.warnings || []),
        fStore.lastSyncAt || '',
        Object.keys(fStore.tracks || {}).length,
        procurementBoard?.fetchedAt || '',
        Object.keys(procurementBoard?.byKey || {}).length,
        opsRevision,
        fbmAnomalySummary.lastSyncAt || '',
        fbmAnomalySummary.counts?.needsAction || 0,
        fbmAnomalySummary.counts?.activeTotal || 0,
      ].join('|');
      const etag = `W/"wb-${crypto.createHash('md5').update(etagSeed).digest('hex').slice(0, 16)}"`;
      if (!refresh && req.headers['if-none-match'] === etag) {
        res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' });
        res.end();
        return;
      }

      if (!server._wbGzipCache || server._wbGzipCache.etag !== etag) {
        const channelStats = computeFreightChannelStats(fStore.tracks || {}, dataService.cache?.shipmentsCache?.list || []);
        // Strip duplicate top-level d30 ad arrays (frontend re-hydrates from termsByWin.d30, saving ~1.7MB raw JSON)
        const slimSite = (s) => {
          if (!s || !s.ads || !s.ads.termsByWin || !s.ads.termsByWin.d30) return s;
          const { actionTerms, asinTerms, convTerms, exactNegPool, wordCloud, ...restAds } = s.ads;
          return { ...s, ads: { ...restAds, _dedupD30: true } };
        };
        const payload = {
          ...bundle,
          us: slimSite(bundle.us),
          ca: slimSite(bundle.ca),
          opsV4, opsRevision,
          procurementBoard,
          fbmAnomalySummary,
          fbmAnomalies: buildFbmAnomaliesPayload(),
          freightMeta: {
            trackedCount: Object.keys(fStore.tracks || {}).length,
            lastSyncAt: fStore.lastSyncAt,
            lastSyncSource: fStore.lastSyncSource,
            ytConfig: getPublicYtConfig(),
            channelStats,
            history: (fStore.history || []).slice(0, 8),
          },
        };
        const rawBuf = Buffer.from(JSON.stringify(payload), 'utf-8');
        const gzBuf = zlib.gzipSync(rawBuf, { level: 6 });
        server._wbGzipCache = { etag, rawBuf, gzBuf };
      }

      const acceptEnc = String(req.headers['accept-encoding'] || '');
      const useGz = /\bgzip\b/i.test(acceptEnc);
      const outBuf = useGz ? server._wbGzipCache.gzBuf : server._wbGzipCache.rawBuf;
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-cache',
        ETag: etag,
        Vary: 'Accept-Encoding',
        ...(useGz ? { 'Content-Encoding': 'gzip' } : {}),
        'Content-Length': outBuf.length,
      });
      res.end(outBuf);
      return;
    }

    if (pathname === '/api/procurement-board/sync' && req.method === 'GET') {
      const force = urlObj.searchParams.get('force') !== '0';
      const procurementBoard = await fetchProcurementBoardSnapshot({ force });
      return sendJson(res, 200, { ok: true, procurementBoard });
    }

    if (pathname === '/api/procurement-board/config' && req.method === 'POST') {
      const body = await readJsonBody(req);
      updateProcurementBoardConfig({
        url: body.url,
        passcode: body.passcode,
        autoSync: body.autoSync,
      });
      const procurementBoard = await fetchProcurementBoardSnapshot({ force: true });
      return sendJson(res, 200, { ok: true, procurementBoard });
    }

    if (pathname === '/api/procurement-board/update' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const sn = String(body.sn || '').trim();
      const sku = String(body.sku || '').trim();
      if (!sn || !sku) {
        return sendJson(res, 400, { ok: false, detail: '缺少采购单号或 SKU' });
      }
      const result = await pushPoUpdateToBoard({
        sn,
        sku,
        supplier: body.supplier,
        stage: body.stage,
        eta: body.eta,
        arrivedAt: body.arrivedAt,
        note: body.note,
      });
      return sendJson(res, 200, result);
    }

    if (pathname === '/api/ops-v4' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const result = commitOps(OPS_V4_PATH, body);
      return sendJson(res, result.status, result);
    }

    if (pathname === '/api/workbench' && req.method === 'GET') {
      const sid = urlObj.searchParams.get('sid') || '';
      const days = Number(urlObj.searchParams.get('days') || 30);
      const refresh = urlObj.searchParams.get('refresh') === '1';
      const includeHm1 = urlObj.searchParams.get('includeHm1') === '1';
      const payload = await dataService.getWorkbenchData({ sid, days, forceRefresh: refresh, includeHm1 });
      return sendJson(res, 200, payload);
    }

    if (pathname === '/api/ops' && req.method === 'GET') {
      return sendJson(res, 200, loadOpsStore());
    }

    if (pathname === '/api/ops/tasks' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const store = upsertDailyTask(body);
      return sendJson(res, 200, { ok: true, opsStore: store });
    }

    if (pathname === '/api/ops/listing-progress' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const store = updateListingProgress(body);
      return sendJson(res, 200, { ok: true, opsStore: store });
    }

    if (pathname === '/api/ops/shipment-override' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const store = updateShipmentOverride(body);
      dataService.v4BundleCache = null;
      return sendJson(res, 200, { ok: true, opsStore: store });
    }

    if (pathname === '/api/config' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const current = loadConfig();
      const next = {
        ...current,
        adRules: body.adRules ? { ...current.adRules, ...body.adRules } : current.adRules,
        restockRules: body.restockRules ? { ...current.restockRules, ...body.restockRules } : current.restockRules,
        seasons: Array.isArray(body.seasons) ? body.seasons : current.seasons,
        negativeRoots: Array.isArray(body.negativeRoots) ? body.negativeRoots : current.negativeRoots,
      };
      saveConfig(next);
      dataService.v4BundleCache = null;
      return sendJson(res, 200, { ok: true, config: next });
    }

    if (pathname === '/api/config/reset' && req.method === 'POST') {
      const current = loadConfig();
      const next = {
        ...structuredClone(DEFAULT_CONFIG),
        skuOverrides: current.skuOverrides,
        keywordDecisions: current.keywordDecisions,
      };
      saveConfig(next);
      dataService.v4BundleCache = null;
      return sendJson(res, 200, { ok: true, config: next });
    }

    if (pathname === '/api/sku-override' && req.method === 'POST') {
      const body = await readJsonBody(req);
      if (!body.asin) return sendJson(res, 400, { error: 'asin is required' });
      const current = loadConfig();
      if (body.reset) {
        delete current.skuOverrides[body.asin];
      } else {
        current.skuOverrides[body.asin] = {
          ...(current.skuOverrides[body.asin] || {}),
          ...body.override,
          updatedAt: new Date().toISOString(),
        };
      }
      saveConfig(current);
      dataService.v4BundleCache = null;
      return sendJson(res, 200, { ok: true, override: current.skuOverrides[body.asin] || null });
    }

    if (pathname === '/api/keyword-decision' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const keys = Array.isArray(body.keys) ? body.keys : (body.key ? [body.key] : []);
      if (!keys.length) return sendJson(res, 400, { error: 'key or keys required' });
      const current = loadConfig();
      for (const k of keys) {
        if (body.status === 'reset') {
          delete current.keywordDecisions[k];
        } else {
          current.keywordDecisions[k] = {
            status: body.status || 'done',
            action: body.action || '',
            updatedAt: new Date().toISOString(),
          };
        }
      }
      saveConfig(current);
      dataService.v4BundleCache = null;
      return sendJson(res, 200, { ok: true, count: keys.length });
    }

    if (pathname === '/api/export/csv' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const type = body.type || 'negate';
      const rows = Array.isArray(body.rows) ? body.rows : [];
      let csv = '';
      let filename = 'export.csv';

      if (type === 'negate') {
        filename = `amazon-negative-keywords-${new Date().toISOString().slice(0, 10)}.csv`;
        csv = toCsv(
          ['Product', 'Entity', 'Operation', 'Campaign Id', 'Campaign Name', 'Ad Group Id', 'Ad Group Name', 'Keyword Text', 'Match Type', 'State', 'Spends($)', 'Clicks', 'Orders', 'Reason'],
          rows.map((r) => [
            'Sponsored Products',
            r.isAsinQuery ? 'Negative Product Targeting' : 'Negative Keyword',
            'Create',
            r.campaignId,
            r.campaignName,
            r.adGroupId,
            r.adGroupName,
            r.isAsinQuery ? `asin="${r.query.toUpperCase()}"` : r.query,
            r.isAsinQuery ? '' : (r.matchTypeExport || 'negativeExact'),
            'enabled',
            r.spends,
            r.clicks,
            r.orders,
            (r.reasons || []).join('；'),
          ])
        );
      } else if (type === 'harvest') {
        filename = `amazon-harvest-keywords-${new Date().toISOString().slice(0, 10)}.csv`;
        csv = toCsv(
          ['Product', 'Entity', 'Operation', 'Source Campaign', 'Keyword Text', 'Match Type', 'Suggested Bid($)', 'Orders', 'CVR(%)', 'ACoS(%)', 'BreakEven ACoS(%)', 'Target Season'],
          rows.map((r) => [
            'Sponsored Products',
            r.isAsinQuery ? 'Product Targeting' : 'Keyword',
            'Create',
            r.campaignName,
            r.query,
            r.isAsinQuery ? 'Targeting Expression' : 'exact',
            r.suggestedBid,
            r.orders,
            r.cvr,
            r.acos,
            r.breakEvenAcos,
            r.routeTargetSeason?.name || r.campaignSeasonName || '',
          ])
        );
      } else if (type === 'restock') {
        filename = `goose-restock-plan-${new Date().toISOString().slice(0, 10)}.csv`;
        csv = toCsv(
          ['ASIN', '型号', '季节分类', '新品', '商品标题', '四象限', '返单建议', '建议运输方式', '建议返单量', '日均销量', 'FBA可售', '在途', '可售天数(DOS)', '距节日截单(天)', '转化率(%)', '真实毛利率(%)', '空运预估净利率(%)', 'TACoS(%)', '退货率(%)', '决策依据'],
          rows.map((p) => [
            p.asin,
            p.model,
            p.seasonName,
            p.isNew ? '新品' : '',
            p.title,
            p.diagnosis.quadrantLabel,
            p.diagnosis.restockLabel,
            p.diagnosis.shippingMode,
            p.diagnosis.recommendedQty,
            p.metrics.dailyVelocity,
            p.inventory.available,
            p.inventory.inbound,
            p.inventory.dosFba,
            p.isEvergreen ? '常青' : p.window.daysToPeakEnd,
            p.metrics.cvr,
            p.metrics.grossMargin,
            p.supply.airNetMargin,
            p.metrics.tacos,
            p.metrics.returnRate,
            p.diagnosis.restockReason,
          ])
        );
      } else if (type === 'fbm_anomalies') {
        filename = `fbm-logistics-anomalies-${new Date().toISOString().slice(0, 10)}.csv`;
        csv = toCsv(
          ['活跃状态', '领星状态', '智能归类场景', '紧急度', '售后状态', '店铺', '站点', '亚马逊订单号', '买家姓名', '买家邮箱', 'SKU/件数', '订单金额', '物流单号', '渠道', '尾程承运商', '尾程电话', '尾程邮箱', '滞留天数', '所在地点', '下单日', '发货日', '最新轨迹时间', '最新轨迹', '售后备注'],
          rows.map((r) => [
            r.activeInLingxing ? '活跃' : '已归档留存',
            r.lingxingStatusName || '',
            r.scenarioLabel || '',
            r.urgency || '',
            r.handleStatus || '',
            r.storeName || '',
            r.site || '',
            r.platformNo || '',
            r.buyerName || '',
            r.buyerEmail || '',
            (r.items || []).map((it) => `${it.sku || it.msku}×${it.qty || 1}`).join(' / '),
            r.orderTotalAmount ? `${r.currency || '$'}${r.orderTotalAmount}` : '',
            r.queryNo || '',
            `${r.providerName || ''} ${r.channelName || ''}`.trim(),
            r.lastMileCarrier || '',
            r.carrierPhone || '',
            r.carrierEmail || '',
            r.stayedDays ?? '',
            r.lastLocation || '',
            r.purchasedAt || '',
            r.shippedAt || '',
            r.lastEventAt || '',
            r.lastEventDesc || '',
            r.handleNote || '',
          ])
        );
      }

      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      });
      res.end(csv);
      return;
    }

    // Static file serving from public/
    const relPath = pathname === '/' ? '/index.html' : pathname;
    const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
    const fullPath = path.join(PUBLIC_DIR, safePath);
    if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    const mime = MIME_TYPES[ext] || 'application/octet-stream';
    const stat = fs.statSync(fullPath);
    const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
    const baseHeaders = { 'Content-Type': mime, 'Cache-Control': 'no-cache', ETag: etag, Vary: 'Accept-Encoding' };
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, baseHeaders);
      res.end();
      return;
    }
    const acceptEnc = String(req.headers['accept-encoding'] || '');
    if (/\.(html|js|mjs|css|json|svg)$/.test(ext) && /\bgzip\b/i.test(acceptEnc)) {
      if (!server._staticGzCache) server._staticGzCache = new Map();
      let cached = server._staticGzCache.get(fullPath);
      if (!cached || cached.etag !== etag) {
        const gzBuf = zlib.gzipSync(fs.readFileSync(fullPath), { level: 6 });
        cached = { etag, gzBuf };
        server._staticGzCache.set(fullPath, cached);
      }
      res.writeHead(200, { ...baseHeaders, 'Content-Encoding': 'gzip', 'Content-Length': cached.gzBuf.length });
      res.end(cached.gzBuf);
      return;
    }
    res.writeHead(200, { ...baseHeaders, 'Content-Length': stat.size });
    fs.createReadStream(fullPath).pipe(res);
  } catch (err) {
    if (err.code === 'SYNC_INCOMPLETE') return sendJson(res, 503, {code:err.code,error:err.message});
    console.error('[Server Error]', err);
    sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.log(`\n[GooseOps] Port ${PORT} is already running!`);
    console.log(`Please open http://localhost:${PORT} in your browser (or close the previous black window first to restart).\n`);
    process.exit(0);
  }
  console.error('[Server Fatal]', err);
  process.exit(1);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`GooseOps Workbench server running at http://localhost:${PORT}`);
  const dir=path.join(ROOT_DIR,'data');
  fs.mkdirSync(dir,{recursive:true});
  const marker=path.join(dir,'running-'+instance);
  const stop=path.join(dir,'stop-'+instance);
  fs.writeFileSync(marker,'');
  process.on('exit',()=>{ for(const f of [marker,stop]) try { fs.rmSync(f,{force:true}); } catch {} });
  const poll=setInterval(()=>{
    if (!fs.existsSync(stop)) return;
    clearInterval(poll);
    server.close(()=>process.exit(0));
  },400);
  poll.unref();
  const backup = () => {
    const { errors } = backupAll(path.join(ROOT_DIR, 'data'));
    if (errors.length) console.error('[GooseOps backup]', errors.join(' | '));
  };
  backup();
  setInterval(backup, 60 * 60 * 1000).unref();
  dataService.initAutoSync();
  const st = dataService.getSyncStatus();
  if (st.configured && st.enabled) {
    const nextTxt = st.nextSyncAt ? new Date(st.nextSyncAt).toLocaleTimeString('zh-CN', { hour12: false }) : '即将执行';
    console.log(`[GooseOps AutoSync] Enabled: every ${st.intervalMinutes} min (next sync: ${nextTxt})`);
  } else {
    console.log(`[GooseOps AutoSync] ${st.configured ? 'Paused' : 'Waiting for LINGXING_MCP_KEY'}`);
  }
});
