import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from './env.mjs';

const FREIGHT_PATH = path.join(ROOT_DIR, 'data', 'freight-tracks.json');

function ensureDataDir() {
  const dir = path.dirname(FREIGHT_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

export function loadFreightTracks() {
  try {
    if (fs.existsSync(FREIGHT_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(FREIGHT_PATH, 'utf-8'));
      return {
        tracks: parsed && typeof parsed.tracks === 'object' ? parsed.tracks : {},
        lastSyncAt: parsed?.lastSyncAt || null,
        lastSyncSource: parsed?.lastSyncSource || '',
        history: Array.isArray(parsed?.history) ? parsed.history.slice(0, 30) : [],
      };
    }
  } catch {}
  return { tracks: {}, lastSyncAt: null, lastSyncSource: '', history: [] };
}

export function saveFreightTracks(store) {
  ensureDataDir();
  fs.writeFileSync(FREIGHT_PATH, JSON.stringify(store, null, 2), 'utf-8');
}

function normalizeDateYmd(raw, refYear = new Date().getFullYear(), refMonth = new Date().getMonth() + 1) {
  const s = String(raw || '').trim();
  if (!s || s === '--' || s === '-') return '';

  // YYYY-MM-DD or YYYY/MM/DD (optionally followed by time)
  let m = s.match(/(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) {
    return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
  }
  // YY/MM/DD
  m = s.match(/\b(2[4-9])[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) {
    return `20${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
  }
  // MM月DD日 or MM/DD (infer year with Dec->Jan rollover)
  m = s.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日?/) || s.match(/\b(\d{1,2})[-/](\d{1,2})\b/);
  if (m) {
    const mo = Number(m[1]);
    const dy = Number(m[2]);
    if (mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31) {
      let yr = refYear;
      if (refMonth >= 10 && mo <= 3) yr = refYear + 1;
      else if (refMonth <= 2 && mo >= 10) yr = refYear - 1;
      return `${yr}-${String(mo).padStart(2, '0')}-${String(dy).padStart(2, '0')}`;
    }
  }
  return '';
}

function inferStatusFromTrack(statusRaw, trackText) {
  const s = String(statusRaw || '').trim();
  if (s && s !== '--') return s;
  const t = String(trackText || '');
  // Strip "预计..." phrases so "预计到港时间12月29日" does not falsely trigger "已到港"
  const actualPart = t.replace(/预计[^，,;。\n]*/g, '');
  if (/已签收|签收|派送完成|已入仓|已送达/.test(actualPart)) return '已签收';
  if (/预约送|预约派送|已提柜|派送中|卡派中/.test(actualPart)) return '派送中';
  if (/清关放行|已清关|查验放行/.test(actualPart)) return '已清关';
  if (/已到港|到港|已抵港|靠港|卸船/.test(actualPart)) return '已到港';
  if (/已开船|开船|已出运|已起运|离港|已发货|已出货|已出发/.test(actualPart)) return '已开船';
  if (/已装柜|装柜|报关放行|报关/.test(actualPart)) return '已装柜/报关';
  if (/已收货|收货|已入库/.test(actualPart)) return '已收货';
  return '转运中';
}

function extractRouteDates(trackText, refDateStr = '') {
  const t = String(trackText || '');
  const now = refDateStr ? new Date(`${refDateStr.slice(0, 10)}T00:00:00Z`) : new Date();
  const refYear = Number.isNaN(now.getTime()) ? new Date().getFullYear() : now.getUTCFullYear();
  const refMonth = Number.isNaN(now.getTime()) ? new Date().getMonth() + 1 : now.getUTCMonth() + 1;

  let latestTrackTime = '';
  const tsMatch = t.match(/(20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?)/);
  if (tsMatch) latestTrackTime = tsMatch[1].replace(/\//g, '-');

  let sailDate = '';
  const sailMatch = t.match(/(?:预计开船时间|实际开船时间|开船时间|开船)[:：]?\s*([0-9]{2,4}[-/.年][0-9]{1,2}(?:[-/.月][0-9]{1,2}日?)?|[0-9]{1,2}\s*月\s*[0-9]{1,2}\s*日?|[0-9]{1,2}\/[0-9]{1,2})/);
  if (sailMatch) sailDate = normalizeDateYmd(sailMatch[1], refYear, refMonth);

  let portEta = '';
  const portMatch = t.match(/(?:预计到港时间|实际到港时间|到港时间|到港|抵港)[:：]?\s*([0-9]{2,4}[-/.年][0-9]{1,2}(?:[-/.月][0-9]{1,2}日?)?|[0-9]{1,2}\s*月\s*[0-9]{1,2}\s*日?|[0-9]{1,2}\/[0-9]{1,2})/);
  if (portMatch) portEta = normalizeDateYmd(portMatch[1], refYear, refMonth);

  let edd = '';
  const eddMatch = t.match(/(?:预计到仓|预计送达|预计派送|预计签收|EDD)[:：]?\s*([0-9]{2,4}[-/.年][0-9]{1,2}(?:[-/.月][0-9]{1,2}日?)?|[0-9]{1,2}\s*月\s*[0-9]{1,2}\s*日?|[0-9]{1,2}\/[0-9]{1,2})/);
  if (eddMatch) edd = normalizeDateYmd(eddMatch[1], refYear, refMonth);

  return { latestTrackTime, sailDate, portEta, edd };
}

function splitDelimitedRow(line, sep) {
  if (sep === '\t') return line.split('\t').map((c) => c.trim());
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
      else inQ = !inQ;
    } else if (ch === sep && !inQ) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function cleanShipmentId(s) {
  const m = String(s || '').toUpperCase().match(/\b(FBA[A-Z0-9]{6,15})\b/);
  return m ? m[1] : '';
}

function cleanWhCode(s) {
  const m = String(s || '').toUpperCase().match(/\b([A-Z]{3}[0-9])\b/);
  return m ? m[1] : '';
}

/**
 * Parse pasted text or exported CSV/TSV from YT (云驼跨境) or NZ (大货运单) portals.
 */
export function parseFreightText(rawText, hintCarrier = 'AUTO') {
  const text = String(rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!text) return { records: [], detectedCarrier: hintCarrier, warnings: ['输入内容为空'] };

  // Detect delimiter (TSV from browser copy vs CSV export)
  const rawLines = text.split('\n').filter((l) => l.trim().length > 0);
  const tabLines = rawLines.filter((l) => l.includes('\t')).length;
  const sep = tabLines >= Math.max(1, Math.floor(rawLines.length * 0.25)) ? '\t' : ',';

  // Detect carrier from header or content
  let detected = String(hintCarrier || 'AUTO').toUpperCase();
  if (detected === 'AUTO' || !['YT', 'NZ'].includes(detected)) {
    if (/云驼|客户单号|EDD时间|实际开船时间|销售产品|999\d{7,}/.test(text)) detected = 'YT';
    else if (/大货运单|最后路由|预约送FBA|目的地编码|\bNZ\d{8,}/i.test(text)) detected = 'NZ';
    else detected = 'AUTO';
  }

  // Re-assemble multi-line records (especially NZ where `NZ2612121027\nFBA1B0SNX5K6` or multi-line `最后路由` split across lines)
  // First check if a recognizable header row exists
  let headerIdx = -1;
  let headers = [];
  for (let i = 0; i < Math.min(rawLines.length, 15); i++) {
    const cols = splitDelimitedRow(rawLines[i], sep);
    const joined = cols.join('|');
    if (cols.length >= 4 && /运单号|客户单号|FBA|最后路由|最新轨迹|EDD时间|仓库编码|目的地编码/.test(joined)) {
      headerIdx = i;
      headers = cols;
      break;
    }
  }

  const colIdx = (patterns) => {
    for (const p of patterns) {
      const idx = headers.findIndex((h) => p.test(h));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const records = [];
  const seen = new Set();

  const pushRecord = (rec) => {
    if (!rec || !rec.shipmentId) return;
    if (seen.has(rec.shipmentId)) return;
    seen.add(rec.shipmentId);
    records.push(rec);
  };

  if (headerIdx !== -1 && sep === ',' || (headerIdx !== -1 && sep === '\t')) {
    // Parse with header map, merging continuation lines if a line has no tab / continues a quoted/multiline cell
    const iWaybill = colIdx([/运单号/, /物流单号/]);
    const iFba = colIdx([/客户单号/, /FBA/i, /货件号/, /参考号/]);
    const iService = colIdx([/销售产品/, /^服务$/, /渠道/, /产品/]);
    const iStatus = colIdx([/^状态$/, /订单状态/, /运单状态/]);
    const iWh = colIdx([/仓库编码/, /目的地编码/, /目的仓/, /FBA仓/]);
    const iCountry = colIdx([/^国家$/, /目的地$/]);
    const iTrack = colIdx([/最新轨迹/, /最后路由/, /物流轨迹/, /路由/]);
    const iOrderDate = colIdx([/订单日期/, /下单时间/, /创建时间/]);
    const iEdd = colIdx([/EDD/i, /预计到仓/, /预计签收/, /预计送达/]);
    const iSail = colIdx([/实际开船/, /开船时间/]);
    const iArrPort = colIdx([/实际到港/]);
    const iPortEta = colIdx([/预计到港/, /到港时间/]);
    const iAppt = colIdx([/预约送FBA/, /预约/]);
    const iPieces = colIdx([/^件数$/, /箱数/]);

    // Group lines into logical rows: handle NZ's 2-line waybill+FBA cells cleanly
    const logicalRows = [];
    let pendingWaybill = '';
    for (let i = headerIdx + 1; i < rawLines.length; i++) {
      const line = rawLines[i];
      const trimmed = line.trim();
      if (/^(?:NZ\d{8,14}|999\d{7,16})$/i.test(trimmed)) {
        pendingWaybill = trimmed.toUpperCase();
        continue;
      }
      const cols = splitDelimitedRow(line, sep);
      if (cols.length >= Math.max(3, Math.floor(headers.length * 0.45))) {
        if (pendingWaybill && iWaybill >= 0 && !/^(?:NZ|999)/i.test(cols[iWaybill] || '')) {
          cols[iWaybill] = `${pendingWaybill} ${cols[iWaybill] || ''}`.trim();
          pendingWaybill = '';
        }
        logicalRows.push(cols);
      } else if (logicalRows.length > 0) {
        const prev = logicalRows[logicalRows.length - 1];
        if (cleanShipmentId(trimmed) && iWaybill >= 0 && !cleanShipmentId(prev[iWaybill] || '')) {
          prev[iWaybill] = `${prev[iWaybill] || ''} ${trimmed}`.trim();
        } else if (iTrack >= 0) {
          prev[iTrack] = `${prev[iTrack] || ''} ${trimmed}`.trim();
        } else {
          prev[prev.length - 1] = `${prev[prev.length - 1] || ''} ${trimmed}`.trim();
        }
      }
    }

    for (const cols of logicalRows) {
      const joinedRow = cols.join(' ');
      const fbaId = (iFba >= 0 ? cleanShipmentId(cols[iFba]) : '')
        || (iWaybill >= 0 ? cleanShipmentId(cols[iWaybill]) : '')
        || cleanShipmentId(joinedRow);
      if (!fbaId) continue;

      let waybillNo = iWaybill >= 0 ? String(cols[iWaybill] || '').replace(fbaId, '').trim() : '';
      if (!waybillNo) {
        const wm = joinedRow.match(/\b(NZ\d{8,14}|999\d{7,16})\b/i);
        if (wm) waybillNo = wm[1].toUpperCase();
      }
      const carrier = /^NZ/i.test(waybillNo)
        ? 'NZ'
        : (/^999/.test(waybillNo) ? 'YT' : (detected !== 'AUTO' ? detected : 'OTHER'));

      const service = iService >= 0 ? String(cols[iService] || '').trim() : '';
      const destWh = (iWh >= 0 ? cleanWhCode(cols[iWh]) : '') || cleanWhCode(joinedRow);
      const country = iCountry >= 0 ? String(cols[iCountry] || '').trim() : '';
      const latestTrack = iTrack >= 0 ? String(cols[iTrack] || '').trim() : '';
      const orderDate = iOrderDate >= 0 ? normalizeDateYmd(cols[iOrderDate]) : '';
      const routeInfo = extractRouteDates(latestTrack, orderDate);

      const sailDate = (iSail >= 0 ? normalizeDateYmd(cols[iSail]) : '') || routeInfo.sailDate;
      const actualPort = iArrPort >= 0 ? normalizeDateYmd(cols[iArrPort]) : '';
      const portEta = actualPort || (iPortEta >= 0 ? normalizeDateYmd(cols[iPortEta]) : '') || routeInfo.portEta;
      const edd = (iEdd >= 0 ? normalizeDateYmd(cols[iEdd]) : '') || routeInfo.edd;
      const appointmentTime = iAppt >= 0 ? String(cols[iAppt] || '').replace(/^--+$/, '').trim() : '';
      const pieces = iPieces >= 0 ? Number(String(cols[iPieces] || '').replace(/[^\d]/g, '')) || 0 : 0;
      const status = inferStatusFromTrack(iStatus >= 0 ? cols[iStatus] : '', latestTrack);

      pushRecord({
        shipmentId: fbaId,
        carrier,
        waybillNo,
        service,
        destWh,
        country,
        status,
        latestTrack,
        latestTrackTime: routeInfo.latestTrackTime,
        orderDate,
        sailDate,
        portEta,
        edd,
        appointmentTime,
        pieces,
      });
    }
  }

  // Fallback headerless smart block parser (handles direct copy-paste from YT / NZ web tables without headers!)
  if (records.length === 0) {
    // Split text into chunks anchored by FBA shipment IDs
    const fbaRegex = /\b(FBA[A-Z0-9]{6,15})\b/gi;
    const matches = [...text.matchAll(fbaRegex)];
    for (let idx = 0; idx < matches.length; idx++) {
      const m = matches[idx];
      const fbaId = m[1].toUpperCase();
      // Window from 60 chars before this FBA ID (captures NZ/999 waybill) up to next FBA ID (minus 30 chars)
      const start = Math.max(idx === 0 ? 0 : matches[idx - 1].index + matches[idx - 1][0].length, m.index - 80);
      const end = idx + 1 < matches.length ? Math.max(m.index + m[0].length, matches[idx + 1].index - 35) : text.length;
      const chunk = text.slice(start, end).replace(/\s+/g, ' ').trim();

      const wbMatch = chunk.match(/\b(NZ\d{8,14}|999\d{7,16})\b/i);
      const waybillNo = wbMatch ? wbMatch[1].toUpperCase() : '';
      const carrier = /^NZ/i.test(waybillNo)
        ? 'NZ'
        : (/^999/.test(waybillNo) ? 'YT' : (detected !== 'AUTO' ? detected : 'OTHER'));

      const destWh = cleanWhCode(chunk);
      const statusMatch = chunk.match(/(已签收|已清关|已到港|已起运|已出货|已收货|转运中|已开船|派送中|国内报关放行)/);
      const dates = [...chunk.matchAll(/(20\d{2}[-/.]\d{1,2}[-/.]\d{1,2})/g)].map((x) => normalizeDateYmd(x[1])).filter(Boolean);
      const routeInfo = extractRouteDates(chunk, dates[0] || '');

      let orderDate = dates[0] || '';
      let edd = routeInfo.edd || '';
      let sailDate = routeInfo.sailDate || '';
      let portEta = routeInfo.portEta || '';

      // YT column order typically: 订单日期 -> EDD时间 -> 实际开船 -> 实际到港 -> 预计到港
      if (carrier === 'YT' && dates.length >= 2) {
        orderDate = dates[0];
        if (!edd && dates[1] > dates[0]) edd = dates[1];
        if (!portEta && dates.length >= 3) portEta = dates[dates.length - 1];
      }

      // Extract human-readable track phrase
      let latestTrack = '';
      const nzRouteM = chunk.match(/(20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}\s+\d{2}:\d{2}(?::\d{2})?[^	]{4,110})/);
      if (nzRouteM) {
        latestTrack = nzRouteM[1].replace(/\b26\/\d{2}\/\d{2}.*$/, '').trim();
      } else {
        const ytTrM = chunk.match(/(国内报关放行|已开船|收货|已装柜[^	,]{0,40}|船舶已出运[^	,]{0,60}|清关完成[^	,]{0,40}|已提取[^	,]{0,40}|已签收[^	,]{0,40})/);
        if (ytTrM) latestTrack = ytTrM[1].trim();
      }

      const svcM = chunk.match(/(华南美国[^\s\t,]{0,20}|以星限时达[^\s\t,]{0,20}|纽约海航[^\s\t,]{0,20}|加拿大海运[^\s\t,]{0,20}|美西正班[^\s\t,]{0,20}|中欧铁路[^\s\t,]{0,20})/);
      const service = svcM ? svcM[1] : '';

      pushRecord({
        shipmentId: fbaId,
        carrier,
        waybillNo,
        service,
        destWh,
        country: /加拿大|YYC|YYZ|YVR|YOW|YEG/.test(chunk) ? '加拿大' : (/美国|US/.test(chunk) ? '美国' : ''),
        status: inferStatusFromTrack(statusMatch ? statusMatch[1] : '', latestTrack || chunk),
        latestTrack,
        latestTrackTime: routeInfo.latestTrackTime,
        orderDate,
        sailDate,
        portEta,
        edd,
        appointmentTime: '',
        pieces: 0,
      });
    }
  }

  return { records, detectedCarrier: detected, warnings: records.length ? [] : ['未识别到 FBA 单号（请确保复制内容包含 FBA... 客户单号）'] };
}

export function applyFreightRecords(records = [], source = 'manual_paste') {
  const store = loadFreightTracks();
  const nowIso = new Date().toISOString();
  let updated = 0;
  let added = 0;

  for (const raw of records || []) {
    const fbaId = cleanShipmentId(raw.shipmentId || raw.fbaId || raw.clientOrderNo || '');
    if (!fbaId) continue;
    const prev = store.tracks[fbaId] || null;
    if (!prev) added++;
    else updated++;

    const orderDate = normalizeDateYmd(raw.orderDate) || prev?.orderDate || '';
    const latestTrack = String(raw.latestTrack || '').trim() || prev?.latestTrack || '';
    const routeInfo = extractRouteDates(latestTrack, orderDate);

    store.tracks[fbaId] = {
      shipmentId: fbaId,
      carrier: String(raw.carrier || prev?.carrier || (/^NZ/i.test(raw.waybillNo || '') ? 'NZ' : 'YT')).toUpperCase(),
      waybillNo: String(raw.waybillNo || '').trim() || prev?.waybillNo || '',
      service: String(raw.service || '').trim() || prev?.service || '',
      destWh: cleanWhCode(raw.destWh) || prev?.destWh || '',
      country: String(raw.country || '').trim() || prev?.country || '',
      status: inferStatusFromTrack(raw.status, latestTrack) || prev?.status || '转运中',
      latestTrack,
      latestTrackTime: String(raw.latestTrackTime || '').trim() || routeInfo.latestTrackTime || prev?.latestTrackTime || '',
      orderDate,
      sailDate: normalizeDateYmd(raw.sailDate) || routeInfo.sailDate || prev?.sailDate || '',
      portEta: normalizeDateYmd(raw.portEta) || routeInfo.portEta || prev?.portEta || '',
      edd: normalizeDateYmd(raw.edd) || routeInfo.edd || prev?.edd || '',
      appointmentTime: String(raw.appointmentTime || '').trim() || prev?.appointmentTime || '',
      pieces: Number(raw.pieces || 0) || prev?.pieces || 0,
      source,
      updatedAt: nowIso,
    };
  }

  store.lastSyncAt = nowIso;
  store.lastSyncSource = source;
  store.history = [
    { at: nowIso, source, count: (records || []).length, added, updated },
    ...(store.history || []),
  ].slice(0, 30);

  saveFreightTracks(store);
  return { ok: true, total: Object.keys(store.tracks).length, added, updated, lastSyncAt: nowIso, tracks: store.tracks };
}

export function updateFreightTrack(patch = {}) {
  const fbaId = cleanShipmentId(patch.shipmentId || '');
  if (!fbaId) return { ok: false, error: '无效的 FBA 货件号' };
  const store = loadFreightTracks();
  const prev = store.tracks[fbaId] || { shipmentId: fbaId, carrier: 'OTHER' };
  const nowIso = new Date().toISOString();

  store.tracks[fbaId] = {
    ...prev,
    shipmentId: fbaId,
    carrier: patch.carrier !== undefined ? String(patch.carrier).toUpperCase() : (prev.carrier || 'OTHER'),
    waybillNo: patch.waybillNo !== undefined ? String(patch.waybillNo).trim() : (prev.waybillNo || ''),
    service: patch.service !== undefined ? String(patch.service).trim() : (prev.service || ''),
    destWh: patch.destWh !== undefined ? (cleanWhCode(patch.destWh) || String(patch.destWh).trim().toUpperCase()) : (prev.destWh || ''),
    status: patch.status !== undefined ? String(patch.status).trim() : (prev.status || '转运中'),
    latestTrack: patch.latestTrack !== undefined ? String(patch.latestTrack).trim() : (prev.latestTrack || ''),
    sailDate: patch.sailDate !== undefined ? normalizeDateYmd(patch.sailDate) : (prev.sailDate || ''),
    portEta: patch.portEta !== undefined ? normalizeDateYmd(patch.portEta) : (prev.portEta || ''),
    edd: patch.edd !== undefined ? normalizeDateYmd(patch.edd) : (prev.edd || ''),
    appointmentTime: patch.appointmentTime !== undefined ? String(patch.appointmentTime).trim() : (prev.appointmentTime || ''),
    source: 'manual_edit',
    updatedAt: nowIso,
  };
  store.lastSyncAt = nowIso;
  store.lastSyncSource = 'manual_edit';
  saveFreightTracks(store);
  return { ok: true, track: store.tracks[fbaId], tracks: store.tracks };
}
