import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { loadEnv, ROOT_DIR } from './env.mjs';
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

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url, `http://localhost:${PORT}`);
    const pathname = urlObj.pathname;

    const OPS_V4_PATH = path.join(ROOT_DIR, 'data', 'ops-v4.json');
    const loadOpsV4 = () => {
      try {
        if (fs.existsSync(OPS_V4_PATH)) return JSON.parse(fs.readFileSync(OPS_V4_PATH, 'utf-8'));
      } catch {}
      return { tasks: [], lp: {}, shipTd: {}, done: {} };
    };
    const saveOpsV4 = (obj) => {
      const dir = path.dirname(OPS_V4_PATH);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(OPS_V4_PATH, JSON.stringify(obj, null, 2), 'utf-8');
    };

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
      const envContent = `LINGXING_MCP_URL=${url}\r\nLINGXING_MCP_KEY=${key}\r\nPORT=${PORT}\r\nAUTO_SYNC_MINUTES=${autoMin}\r\n`;
      fs.writeFileSync(path.join(ROOT_DIR, '.env'), envContent, 'utf-8');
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

    if (pathname === '/api/workbench-v4' && req.method === 'GET') {
      const refresh = urlObj.searchParams.get('refresh') === '1';
      const [bundle, procurementBoard] = await Promise.all([
        dataService.getV4Bundle({ forceRefresh: refresh, syncMode: refresh ? 'manual' : 'auto' }),
        fetchProcurementBoardSnapshot({ force: refresh }),
      ]);
      const fStore = loadFreightTracks();
      const channelStats = computeFreightChannelStats(fStore.tracks || {}, dataService.cache?.shipmentsCache?.list || []);
      return sendJson(res, 200, {
        ...bundle,
        opsV4: loadOpsV4(),
        procurementBoard,
        freightMeta: {
          trackedCount: Object.keys(fStore.tracks || {}).length,
          lastSyncAt: fStore.lastSyncAt,
          lastSyncSource: fStore.lastSyncSource,
          ytConfig: getPublicYtConfig(),
          channelStats,
          history: (fStore.history || []).slice(0, 8),
        },
      });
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
      const prev = loadOpsV4();
      const next = {
        tasks: Array.isArray(body.tasks) ? body.tasks : (prev.tasks || []),
        lp: body.lp && typeof body.lp === 'object' ? body.lp : (prev.lp || {}),
        shipTd: body.shipTd && typeof body.shipTd === 'object' ? body.shipTd : (prev.shipTd || {}),
        done: body.done && typeof body.done === 'object' ? body.done : (prev.done || {}),
        poTrack: body.poTrack && typeof body.poTrack === 'object' ? body.poTrack : (prev.poTrack || {}),
        adSnaps: Array.isArray(body.adSnaps) ? body.adSnaps : (prev.adSnaps || []),
      };
      saveOpsV4(next);
      return sendJson(res, 200, { ok: true });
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
    const noCache = { 'Content-Type': mime, 'Cache-Control': 'no-store, no-cache, must-revalidate' };
    const acceptEnc = String(req.headers['accept-encoding'] || '');
    if (/\.(html|js|mjs|css|json|svg)$/.test(ext) && /\bgzip\b/i.test(acceptEnc)) {
      res.writeHead(200, { ...noCache, 'Content-Encoding': 'gzip', 'Vary': 'Accept-Encoding' });
      fs.createReadStream(fullPath).pipe(zlib.createGzip({ level: 6 })).pipe(res);
      return;
    }
    res.writeHead(200, noCache);
    fs.createReadStream(fullPath).pipe(res);
  } catch (err) {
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
  dataService.initAutoSync();
  const st = dataService.getSyncStatus();
  if (st.configured && st.enabled) {
    const nextTxt = st.nextSyncAt ? new Date(st.nextSyncAt).toLocaleTimeString('zh-CN', { hour12: false }) : '即将执行';
    console.log(`[GooseOps AutoSync] Enabled: every ${st.intervalMinutes} min (next sync: ${nextTxt})`);
  } else {
    console.log(`[GooseOps AutoSync] ${st.configured ? 'Paused' : 'Waiting for LINGXING_MCP_KEY'}`);
  }
});
