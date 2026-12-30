import { writeStore } from './safeJson.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT_DIR } from './env.mjs';

const FREIGHT_PATH = path.join(ROOT_DIR, 'data', 'freight-tracks.json');
const FREIGHT_CONFIG_PATH = path.join(ROOT_DIR, 'data', 'freight-config.json');
const DEFAULT_YT_BASE_URL = 'https://openapi.yjztu.com';

function ensureDataDir() {
  const dir = path.dirname(FREIGHT_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

export function loadFreightTracks() {
  try {
    if (fs.existsSync(FREIGHT_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(FREIGHT_PATH, 'utf-8'));
      const rawTracks = parsed && typeof parsed.tracks === 'object' ? parsed.tracks : {};
      const tracks = {};
      for (const [k, v] of Object.entries(rawTracks)) {
        if (v && v.carrier === 'YT') {
          const resolved = resolveYtChannelName(v);
          tracks[k] = resolved && resolved !== v.service ? { ...v, service: resolved } : v;
        } else {
          tracks[k] = v;
        }
      }
      return {
        tracks,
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
  writeStore(FREIGHT_PATH, store);
}

const GENERIC_YT_BROKERS = new Set(['捷森美', '森德沃星', '连邦', '游美', '以星/合德(待定船)', '美森/EXX(待定船)', '美线快递']);
function isGenericBrokerName(s) {
  return GENERIC_YT_BROKERS.has(String(s || '').trim());
}

export function normalizeChannelName(raw) {
  const s = String(raw || '').trim();
  if (!s || s === '--' || s === '-') return '';
  // Reject raw waybill / tracking numbers accidentally parsed into channel column
  if (/^(?:999\d{7,}|NZ\d{6,}|\d{8,}|FBA[A-Z0-9]{6,})$/i.test(s)) return '';
  if (/EXX美西/i.test(s)) return 'EXX美西';
  if (/EXX美东/i.test(s)) return 'EXX美东';
  if (/EXX/i.test(s)) return 'EXX快线';
  if (/以星限时达|以星快船|以星/i.test(s)) return '以星限时达';
  if (/美森正班快递/i.test(s)) return '美森正班快递';
  if (/美森正班/i.test(s)) return '美森正班';
  if (/美森加班/i.test(s)) return '美森加班';
  if (/美森/i.test(s)) return '美森快船';
  if (/合德极速达|合德/i.test(s)) return '合德极速达';
  if (/长荣|EMC/i.test(s)) return '长荣快船';
  if (/盐田/i.test(s)) return '盐田慢船';
  if (/快铁/i.test(s)) return '加海快铁';
  if (/加海|加拿大海运/i.test(s)) return '加海';
  if (/空派|空运/i.test(s)) return '空派';
  // Generic Yuntuo prefix/suffix cleanup: strip 华南美国海运卡派/快递 + trailing A1/B1
  const cleaned = s
    .replace(/^华[南东]?(?:美国|加拿大|北美)?(?:海运|空运)?(?:卡派|快递|专线)?/, '')
    .replace(/快线(?=[A-Z]\d|$)/, '')
    .replace(/[A-Z]\d+$/i, '')
    .trim();
  return cleaned || s;
}

/**
 * Resolve Yuntuo real channel name (美森正班 / EXX美西 / EXX美东 / 以星限时达 / 合德极速达 / 美森正班快递 / 加海)
 * because Yuntuo's queryTraceoutList API only returns categoryTypeName (捷森美/森德沃星/连邦/游美),
 * whereas the real shipping route code (航线:CLX/CMA/ZEX/HDS3) & destination port (目的港:LOS ANGELES/NEW YORK)
 * live inside podInfoDTOList remarks and cabinetNo!
 */
export function resolveYtChannelName(tr) {
  if (!tr || typeof tr !== 'object') return '';
  const normSvc = normalizeChannelName(tr.service || '');
  // Preserve already-known real channel names (e.g. 加海, or manually pasted EXX美西 / 美森正班 / 以星限时达)
  if (normSvc && !isGenericBrokerName(normSvc)) return normSvc;

  const pods = Array.isArray(tr.pods) ? tr.pods : [];
  const podText = pods.map((p) => `${p?.status || ''} ${p?.remark || ''}`).join(' | ');
  const cab = String(tr.cabinetNo || tr.containerNo || '').trim().toUpperCase();
  const route = ((podText.match(/航线[:：]\s*([^,，|\s]+)/) || [])[1] || '').trim().toUpperCase();
  const port = ((podText.match(/目的港(?:\(站\))?[:：]\s*([^,，|]+)/) || [])[1] || '').trim().toUpperCase();
  const isExpress = normSvc === '连邦' || /(?:快递|UPS|FEDEX)/i.test(podText);

  // 1) Matson CLX / MAX
  if (/^CLX$/i.test(route) || /\bMATSON\b/i.test(podText) || /^MATU/.test(cab)) {
    return isExpress ? '美森正班快递' : '美森正班';
  }
  if (/^(?:CLX\+|MAX)$/i.test(route)) {
    return isExpress ? '美森加班快递' : '美森加班';
  }
  // 2) CMA CGM EXX (split 美西 vs 美东 by destination port)
  if (/^(?:CMA|EXX)/i.test(route) || /\bEXX\b/i.test(podText)) {
    const isEast = /(?:NEW\s*YORK|SAVANNAH|NORFOLK|CHARLESTON|MIAMI|BALTIMORE|BOSTON|HOUSTON)/i.test(port);
    return isEast ? 'EXX美东' : 'EXX美西';
  }
  // 3) ZIM ZEX
  if (/^(?:ZEX|ZX\d*)$/i.test(route) || /\bZIM\b/i.test(podText)) {
    return isExpress ? '以星快递' : '以星限时达';
  }
  // 4) Hede HDS / HDS3
  if (/^HDS/i.test(route) || /合德/.test(podText)) {
    return '合德极速达';
  }
  // 5) Express / General Sea fallbacks when vessel route not yet assigned
  if (normSvc === '连邦') return '美线快递';
  if (normSvc === '游美' || /^(?:SEA|AAS|AWE)/i.test(route)) return '普船海派';
  if (normSvc === '森德沃星') return '以星/合德(待定船)';
  if (normSvc === '捷森美') return '美森/EXX(待定船)';
  return normSvc;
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

function addDaysYmd(ymd, days) {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return '';
  const d = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function isPlausibleEdd(edd, originDate, isDelivered = false) {
  if (!edd || !/^\d{4}-\d{2}-\d{2}$/.test(edd)) return false;
  if (isDelivered) return true;
  if (originDate && /^\d{4}-\d{2}-\d{2}$/.test(originDate)) {
    const minValid = addDaysYmd(originDate, 5);
    if (minValid && edd <= minValid) return false;
  }
  return true;
}

/**
 * Parse pasted text or exported CSV/TSV from YT (云驼跨境) or NZ (大货运单) portals.
 */
export function parseFreightText(rawText, hintCarrier = 'AUTO') {
  // IMPORTANT: Only trim leading/trailing blank lines — NEVER strip leading '\t' from line 0
  // (ElementUI/AntD tables with a checkbox column emit a leading '\t' on BOTH header and body rows!)
  const text = String(rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/^\n+|\n+$/g, '');
  if (!text.trim()) return { records: [], detectedCarrier: hintCarrier, warnings: ['输入内容为空'] };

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

  if (headerIdx !== -1 && (sep === ',' || sep === '\t')) {
    // Normalize header leading empty checkbox column if any
    const headerHasLeadEmpty = headers.length > 0 && headers[0] === '';
    if (headerHasLeadEmpty) headers = headers.slice(1);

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

    // Group lines into logical rows: handle NZ's 2-line waybill+FBA cells & leading checkbox cell cleanly
    const logicalRows = [];
    let pendingWaybill = '';
    for (let i = headerIdx + 1; i < rawLines.length; i++) {
      const line = rawLines[i];
      const trimmed = line.trim();
      if (/^(?:NZ\d{8,14}|999\d{7,16})$/i.test(trimmed)) {
        pendingWaybill = trimmed.toUpperCase();
        continue;
      }
      let cols = splitDelimitedRow(line, sep);
      if (cols.length >= Math.max(3, Math.floor(headers.length * 0.45))) {
        // Strip leading empty checkbox column from body row so it ALWAYS aligns with normalized headers!
        if (cols[0] === '' && (headerHasLeadEmpty || cols.length > headers.length || (iWaybill === 0 && cols[1] && /(?:NZ\d{6,}|999\d{6,}|FBA[A-Z0-9]{6,})/i.test(cols[1])))) {
          cols = cols.slice(1);
        }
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

      const service = iService >= 0 ? normalizeChannelName(cols[iService]) : '';
      const destWh = (iWh >= 0 ? cleanWhCode(cols[iWh]) : '') || cleanWhCode(joinedRow);
      const country = iCountry >= 0 ? String(cols[iCountry] || '').trim() : '';
      const latestTrack = iTrack >= 0 ? String(cols[iTrack] || '').trim() : '';
      const orderDate = iOrderDate >= 0 ? normalizeDateYmd(cols[iOrderDate]) : '';
      const routeInfo = extractRouteDates(latestTrack, orderDate);

      const sailDate = (iSail >= 0 ? normalizeDateYmd(cols[iSail]) : '') || routeInfo.sailDate;
      const actualPort = iArrPort >= 0 ? normalizeDateYmd(cols[iArrPort]) : '';
      const portEta = actualPort || (iPortEta >= 0 ? normalizeDateYmd(cols[iPortEta]) : '') || routeInfo.portEta;
      const appointmentTime = iAppt >= 0 ? String(cols[iAppt] || '').replace(/^--+$/, '').trim() : '';
      const rawEdd = (iEdd >= 0 ? normalizeDateYmd(cols[iEdd]) : '') || normalizeDateYmd(appointmentTime) || routeInfo.edd;
      const status = inferStatusFromTrack(iStatus >= 0 ? cols[iStatus] : '', latestTrack);
      const isDeliveredByCarrier = /(?:已签收|签收完成|已交仓|派送完成|已送达)/.test(status) || /(?:已签收|已交仓|派送完成|已送达)/.test(latestTrack.replace(/待签收|待交仓|预计/g, ''));
      const edd = isPlausibleEdd(rawEdd, orderDate, isDeliveredByCarrier) ? rawEdd : '';
      const pieces = iPieces >= 0 ? Number(String(cols[iPieces] || '').replace(/[^\d]/g, '')) || 0 : 0;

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
        appointmentTime: isPlausibleEdd(normalizeDateYmd(appointmentTime), orderDate, isDeliveredByCarrier) ? appointmentTime : '',
        isDeliveredByCarrier,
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
  const isAuthoritative = source === 'yt_api' || String(source || '').startsWith('chrome_ext') || source === 'manual_paste';
  let updated = 0;
  let added = 0;

  for (const raw of records || []) {
    const fbaId = cleanShipmentId(raw.shipmentId || raw.fbaId || raw.clientOrderNo || '');
    if (!fbaId) continue;
    const prev = store.tracks[fbaId] || null;
    if (!prev) added++;
    else updated++;

    const orderDate = normalizeDateYmd(raw.orderDate) || (isAuthoritative ? '' : (prev?.orderDate || ''));
    const latestTrack = String(raw.latestTrack || '').trim() || (isAuthoritative ? '' : (prev?.latestTrack || ''));
    const routeInfo = extractRouteDates(latestTrack, orderDate);

    const nextDelivered = isAuthoritative
      ? Boolean(raw.isDeliveredByCarrier)
      : (raw.isDeliveredByCarrier !== undefined ? Boolean(raw.isDeliveredByCarrier) : Boolean(prev?.isDeliveredByCarrier));

    const nextSailDate = isAuthoritative
      ? (normalizeDateYmd(raw.sailDate) || routeInfo.sailDate || '')
      : (normalizeDateYmd(raw.sailDate) || routeInfo.sailDate || prev?.sailDate || '');
    const nextPortEta = isAuthoritative
      ? (normalizeDateYmd(raw.portEta) || routeInfo.portEta || '')
      : (normalizeDateYmd(raw.portEta) || routeInfo.portEta || prev?.portEta || '');
    const nextRailEta = isAuthoritative
      ? (normalizeDateYmd(raw.railEta) || '')
      : (normalizeDateYmd(raw.railEta) || prev?.railEta || '');
    const rawEddCand = isAuthoritative
      ? (normalizeDateYmd(raw.edd) || routeInfo.edd || '')
      : (normalizeDateYmd(raw.edd) || routeInfo.edd || prev?.edd || '');
    const nextEdd = isPlausibleEdd(rawEddCand, orderDate, nextDelivered) ? rawEddCand : '';
    const rawApptCand = isAuthoritative
      ? String(raw.appointmentTime || '').trim()
      : (String(raw.appointmentTime || '').trim() || prev?.appointmentTime || '');
    const apptDateNorm = normalizeDateYmd(rawApptCand);
    const nextAppt = (!apptDateNorm || isPlausibleEdd(apptDateNorm, orderDate, nextDelivered)) ? rawApptCand : '';

    const normNextSvc = normalizeChannelName(raw.service);
    const normPrevSvc = normalizeChannelName(prev?.service);
    // Preserve real Yuntuo 销售产品 short names (EXX美西/以星限时达/美森正班...) over generic broker codes (捷森美/森德沃星/连邦/游美)
    const finalService = (normNextSvc && (!isGenericBrokerName(normNextSvc) || !normPrevSvc || isGenericBrokerName(normPrevSvc)))
      ? normNextSvc
      : (normPrevSvc || normNextSvc || '');

    store.tracks[fbaId] = {
      shipmentId: fbaId,
      carrier: String(raw.carrier || prev?.carrier || (/^NZ/i.test(raw.waybillNo || '') ? 'NZ' : 'YT')).toUpperCase(),
      waybillNo: String(raw.waybillNo || '').trim() || prev?.waybillNo || '',
      service: finalService,
      cabinetNo: String(raw.cabinetNo || '').trim() || prev?.cabinetNo || '',
      destWh: cleanWhCode(raw.destWh) || prev?.destWh || '',
      destCity: String(raw.destCity || '').trim() || prev?.destCity || '',
      country: String(raw.country || '').trim() || prev?.country || '',
      status: inferStatusFromTrack(raw.status, latestTrack) || prev?.status || '转运中',
      latestTrack,
      latestTrackTime: String(raw.latestTrackTime || '').trim() || routeInfo.latestTrackTime || (isAuthoritative ? '' : (prev?.latestTrackTime || '')),
      orderDate: orderDate || prev?.orderDate || '',
      sailDate: nextSailDate,
      portEta: nextPortEta,
      railEta: nextRailEta,
      edd: nextEdd,
      deliveredDate: nextDelivered ? (normalizeDateYmd(raw.deliveredDate) || nextEdd || prev?.deliveredDate || '') : '',
      appointmentTime: nextAppt,
      isDeliveredByCarrier: nextDelivered,
      pieces: Number(raw.pieces || 0) || prev?.pieces || 0,
      pods: Array.isArray(raw.pods) && raw.pods.length ? raw.pods.slice(0, 60) : (prev?.pods || []),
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

// ==================== YUNTUO (愿景征途 TMS-OIS) OFFICIAL API CLIENT ====================
let ytTokenCache = { token: '', fetchedAtMs: 0, account: '' };

export function loadYtConfig() {
  let fileCfg = {};
  try {
    if (fs.existsSync(FREIGHT_CONFIG_PATH)) {
      fileCfg = JSON.parse(fs.readFileSync(FREIGHT_CONFIG_PATH, 'utf-8')) || {};
    }
  } catch {}
  const account = String(fileCfg.ytAccount || process.env.YT_API_ACCOUNT || '').trim();
  const secret = String(fileCfg.ytSecret || process.env.YT_API_KEY || '').trim();
  const baseUrl = String(fileCfg.ytBaseUrl || process.env.YT_API_URL || DEFAULT_YT_BASE_URL).trim().replace(/\/+$/, '');
  return { account, secret, baseUrl, configured: Boolean(account && secret) };
}

export function getPublicYtConfig() {
  const c = loadYtConfig();
  const masked = c.secret
    ? (c.secret.length > 8 ? `${c.secret.slice(0, 4)}****${c.secret.slice(-4)}` : '****')
    : '';
  return {
    configured: c.configured,
    account: c.account,
    maskedSecret: masked,
    baseUrl: c.baseUrl,
  };
}

export function saveYtConfig({ account, secret, baseUrl } = {}) {
  const prev = loadYtConfig();
  const next = {
    ytAccount: account !== undefined ? String(account).trim() : prev.account,
    ytSecret: (secret !== undefined && String(secret).trim() && !String(secret).includes('****'))
      ? String(secret).trim()
      : prev.secret,
    ytBaseUrl: (baseUrl !== undefined && String(baseUrl).trim())
      ? String(baseUrl).trim().replace(/\/+$/, '')
      : (prev.baseUrl || DEFAULT_YT_BASE_URL),
    updatedAt: new Date().toISOString(),
  };
  ensureDataDir();
  fs.writeFileSync(FREIGHT_CONFIG_PATH, JSON.stringify(next, null, 2), 'utf-8');
  ytTokenCache = { token: '', fetchedAtMs: 0, account: '' };
  return getPublicYtConfig();
}

function buildYtSignedHeaders({ rawToken, appSecret, formParams = {}, version = '1.0' }) {
  const ts = Date.now();
  const nonce = 'slnkda';
  const tokenObj = { timestamp: ts, nonce, token: rawToken };
  const tokenB64 = Buffer.from(JSON.stringify(tokenObj), 'utf8').toString('base64');
  // Official 愿景征途 TMS-OIS 2.3.4 character mask: a->-, c->#, x->^, M->$
  const maskedToken = tokenB64.replace(/a/g, '-').replace(/c/g, '#').replace(/x/g, '^').replace(/M/g, '$');

  // Official 2.2 signature: sort(formParams + raw headers) -> k=v&... -> Base64 -> MD5(b64 + appSecret).toUpperCase()
  const signMap = { ...formParams, version, timestamp: String(ts), nonce, token: rawToken };
  const str = Object.keys(signMap)
    .filter((k) => signMap[k] !== undefined && signMap[k] !== null && String(signMap[k]) !== '')
    .sort()
    .map((k) => `${k}=${signMap[k]}`)
    .join('&');
  const b64Str = Buffer.from(str, 'utf8').toString('base64');
  const sign = crypto.createHash('md5').update(b64Str + appSecret).digest('hex').toUpperCase();
  return { token: maskedToken, sign, version };
}

async function getYtAuthToken(cfg, forceRefresh = false) {
  if (!cfg.configured) throw new Error('尚未配置云驼 API 账号和密钥');
  if (!forceRefresh && ytTokenCache.token && ytTokenCache.account === cfg.account && (Date.now() - ytTokenCache.fetchedAtMs) < 25 * 60 * 1000) {
    return ytTokenCache.token;
  }
  const fd = new FormData();
  fd.append('appKey', cfg.account);
  fd.append('appSecret', cfg.secret);
  const res = await fetch(`${cfg.baseUrl}/ois/order/getAuth`, { method: 'POST', body: fd });
  if (!res.ok) throw new Error(`云驼授权 HTTP ${res.status}`);
  const json = await res.json();
  if (json?.result_code !== 0 || !json?.body?.token || String(json?.body?.ack) === 'false') {
    throw new Error(json?.message || '云驼 API 账号或密钥验证失败');
  }
  ytTokenCache = { token: json.body.token, fetchedAtMs: Date.now(), account: cfg.account };
  return ytTokenCache.token;
}

async function queryYtTraceRaw(cfg, noListArr, retryAuth = true) {
  const token = await getYtAuthToken(cfg, false);
  const body1 = JSON.stringify({ queryType: '99', noList: noListArr.join('\n') });
  const headers = buildYtSignedHeaders({ rawToken: token, appSecret: cfg.secret, formParams: { body1 } });
  const fd = new FormData();
  fd.append('body1', body1);
  const res = await fetch(`${cfg.baseUrl}/tms/expose/queryTraceoutList`, { method: 'POST', headers, body: fd });
  if (!res.ok) throw new Error(`云驼轨迹查询 HTTP ${res.status}`);
  const json = await res.json();
  if ((json?.result_code === 1003 || json?.result_code === 1005) && retryAuth) {
    await getYtAuthToken(cfg, true);
    return queryYtTraceRaw(cfg, noListArr, false);
  }
  if (json?.result_code !== 0) {
    throw new Error(json?.message || `云驼接口返回错误码 ${json?.result_code}`);
  }
  return Array.isArray(json.body) ? json.body : [];
}

function fmtCnScanTime(scanTime, tsMs) {
  if (scanTime) return String(scanTime).replace(/\//g, '-').trim();
  if (tsMs) {
    try {
      const d = new Date(Number(tsMs) + 8 * 3600 * 1000);
      if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 16).replace('T', ' ');
    } catch {}
  }
  return '';
}

function parseYtApiItemToTrack(item, fbaId) {
  const podsRaw = Array.isArray(item.podInfoDTOList) ? item.podInfoDTOList : [];
  const pods = podsRaw.slice(0, 60).map((p) => ({
    time: fmtCnScanTime(p.scanTime, p.scanDatetime),
    status: String(p.scanStatus || p.scanName || '').trim(),
    remark: String(p.remark || p.scanStatus || p.scanName || '').trim(),
  }));

  const refYear = new Date().getFullYear();
  const refMonth = new Date().getMonth() + 1;
  let sailDate = '';
  let portEta = '';
  let railEta = '';
  let appointmentTime = '';
  let edd = '';
  let deliveredDate = '';
  let orderDate = '';
  let isDeliveredByCarrier = false;

  // Pods are newest-first; scan newest-first so latest rescheduled appointment / delayed ETA wins!
  for (const p of podsRaw) {
    const st = String(p.scanStatus || p.scanName || '').trim();
    const rm = String(p.remark || '').trim();
    const textAll = `${st} ${rm}`;
    const pDate = normalizeDateYmd(p.scanTime || fmtCnScanTime('', p.scanDatetime), refYear, refMonth);
    const pYear = pDate ? Number(pDate.slice(0, 4)) : refYear;
    const pMonth = pDate ? Number(pDate.slice(5, 7)) : refMonth;

    if (/收货|入库|下单/.test(textAll) && pDate) orderDate = pDate;

    // Strip pending/future phrases like "待交仓"/"待签收"/"待派送" before checking actual sign-off or scheduled delivery
    const rmNoPending = rm.replace(/(?:待交仓|待签收|待派送|待送仓|待预约)/g, '');
    const stNoPending = st.replace(/(?:待交仓|待签收|待派送|待送仓|待预约)/g, '');
    const cleanAll = `${stNoPending} ${rmNoPending}`;

    // 1) Actual carrier sign-off / delivery ("货物已签收" / "12/14已交仓" / "派送完成")
    if (!isDeliveredByCarrier && /(?:货物已签收|已签收|已交仓|派送完成|已送达)/.test(cleanAll) && !/预计/.test(st)) {
      isDeliveredByCarrier = true;
      const mDel = rmNoPending.match(/(20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/]\d{1,2})/);
      const delDt = (mDel ? normalizeDateYmd(mDel[1], pYear, pMonth) : '') || pDate;
      if (delDt) {
        deliveredDate = delDt;
        if (!edd) edd = delDt;
      }
    }

    // 2) Confirmed scheduled delivery appointment ("计划交仓时间" / "亚马逊拒收，新约：2026-12-17" / "计划2026-12-14交仓" / "预约交仓")
    //    NEVER match "12/16已拆柜，待交仓" (already stripped 待交仓 above!)
    const isApptNode = /(?:计划交仓|预约交仓|预约送仓|交仓预约|派送预约|交仓时间)/.test(stNoPending)
      || /(?:新约|计划交仓|预约交仓|预约送仓|预计交仓|预计送仓|预计派送|预计签收|计划\s*(?:20\d{2}[-/.]|\d{1,2}[-/月]))/.test(rmNoPending);
    if (!appointmentTime && isApptNode) {
      const mAppt = rmNoPending.match(/(?:新约|当地|计划交仓|计划|预约|预计交仓|预计送仓|预计派送|预计签收)[:：，,\s]*(20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/月]\d{1,2}日?)/)
        || rmNoPending.match(/(20\d{2}[-/.]\d{1,2}[-/.]\d{1,2})/)
        || rmNoPending.match(/(\d{1,2}[-/月]\d{1,2}日?)/);
      const dt = mAppt ? normalizeDateYmd(mAppt[1], pYear, pMonth) : '';
      if (dt) {
        appointmentTime = dt;
        if (!edd) edd = dt;
      }
    }

    // 3) Rail / Overseas Warehouse arrival ETA ("12月16已发车，预计12月23到站" / "预计12/19到海外仓")
    if (!railEta && /(?:到站|到海外仓|海外仓)/.test(rm)) {
      const mRail = rm.match(/预计\s*(20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}\s*月\s*\d{1,2}\s*日?|\d{1,2}[-/.]\d{1,2})\s*(?:号|日)?\s*(?:到站|到海外仓|到达)/);
      if (mRail) railEta = normalizeDateYmd(mRail[1], pYear, pMonth);
    }

    // 4) Sail date (ETD / 实际开船 / 已开船)
    if (!sailDate && /开船|ETD|ATD/i.test(textAll)) {
      const mSail = rm.match(/(?:实际开船时间|ATD|ETD|开船时间)[:：]?\s*(20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/月]\d{1,2}日?)/i)
        || rm.match(/(\d{1,2}[-/.]\d{1,2})\s*已开船/);
      if (mSail) sailDate = normalizeDateYmd(mSail[1], pYear, pMonth);
    }

    // 5) Port ETA: prioritize UPDATED delayed ETA over original "原ETA"
    if (!portEta && /到港|ETA/i.test(textAll)) {
      const mPort = rm.match(/(?:官网更新预计到港时间|更新预计到港时间|延误预计到港时间|延误到港预计时间|延误至)[:：]?\s*(20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/月]\d{1,2}日?)/i)
        || rm.match(/(?:预计到港时间|实际到港时间)[:：]?\s*(20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/月]\d{1,2}日?)/i)
        || rm.match(/预计\s*(20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/月]\d{1,2}日?)\s*(?:号|日)?\s*到港/)
        || rm.match(/(20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2})\s*已?到港/)
        || rm.match(/(?<!原)ETA[:：]?\s*(20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/月]\d{1,2}日?)/i);
      if (mPort) portEta = normalizeDateYmd(mPort[1], pYear, pMonth);
    }
  }

  // Fallback orderDate to earliest pod scan date if no explicit "收货" node yet
  if (!orderDate && pods.length) {
    orderDate = normalizeDateYmd(pods[pods.length - 1].time, refYear, refMonth);
  }

  const latestStatus = String(item.lastScanStatusName || pods[0]?.status || '').trim() || '转运中';
  const latestRemark = String(item.lastRemark || pods[0]?.remark || latestStatus).trim();
  const latestTime = pods[0]?.time || fmtCnScanTime('', item.lastScanDatetime);

  return {
    shipmentId: fbaId,
    carrier: 'YT',
    waybillNo: String(item.jobno || '').trim(),
    service: resolveYtChannelName({
      service: item.saleProductName || item.salesProductName || item.productName || item.channelName || item.routeName || item.serviceName || item.categoryTypeName || '',
      cabinetNo: String(item.cabinetNo || '').trim(),
      pods,
    }),
    cabinetNo: String(item.cabinetNo || '').trim(),
    destCity: String(item.dest || '').trim(),
    status: latestStatus,
    latestTrack: latestRemark,
    latestTrackTime: latestTime,
    orderDate,
    sailDate,
    portEta,
    railEta,
    edd,
    deliveredDate,
    appointmentTime,
    isDeliveredByCarrier,
    pieces: Number(item.pcs || 0),
    pods,
  };
}

/**
 * Automatically query Yuntuo (云驼跨境 / 愿景征途 TMS-OIS) official API by FBA shipment IDs!
 */
export async function syncYuntuoByFbaIds(fbaIds = []) {
  const cfg = loadYtConfig();
  if (!cfg.configured) {
    return { ok: false, error: '尚未配置云驼 API 账号或密钥，请先在「配置云驼 API」中填写' };
  }
  const uniqIds = [...new Set((fbaIds || []).map((x) => cleanShipmentId(x)).filter(Boolean))];
  if (!uniqIds.length) {
    return { ok: false, error: '当前没有在途的 YT FBA 货件可查询' };
  }

  // Build reverse cache (waybillNo -> fbaId) from existing tracks so blank-referenceno items still match instantly!
  const existing = loadFreightTracks().tracks || {};
  const wbToFba = new Map();
  for (const [id, tr] of Object.entries(existing)) {
    if (tr?.waybillNo) wbToFba.set(String(tr.waybillNo).trim(), id);
  }

  const matchedMap = new Map(); // fbaId -> parsed track
  const unresolved = [];

  // Step 1: Fast batch query in chunks of 15
  for (let i = 0; i < uniqIds.length; i += 15) {
    const chunk = uniqIds.slice(i, i + 15);
    const items = await queryYtTraceRaw(cfg, chunk);
    for (const item of items) {
      const explicitFba = cleanShipmentId(item.referenceno || item.refno || '');
      const cachedFba = (!explicitFba && item.jobno) ? (wbToFba.get(String(item.jobno).trim()) || '') : '';
      const fbaId = explicitFba || cachedFba;
      if (fbaId && chunk.includes(fbaId)) {
        matchedMap.set(fbaId, parseYtApiItemToTrack(item, fbaId));
      }
    }
    for (const id of chunk) {
      if (!matchedMap.has(id)) unresolved.push(id);
    }
  }

  // Step 2: For any FBA IDs where YJZT returned empty referenceno, query 1-by-1 with concurrency 5 (100% exact mapping!)
  if (unresolved.length > 0) {
    const CONC = 5;
    for (let i = 0; i < unresolved.length; i += CONC) {
      const slice = unresolved.slice(i, i + CONC);
      await Promise.all(slice.map(async (fbaId) => {
        try {
          const items = await queryYtTraceRaw(cfg, [fbaId]);
          if (items.length > 0) {
            matchedMap.set(fbaId, parseYtApiItemToTrack(items[0], fbaId));
          }
        } catch {}
      }));
    }
  }

  const records = [...matchedMap.values()];
  if (!records.length) {
    return { ok: true, queried: uniqIds.length, matched: 0, added: 0, updated: 0, lastSyncAt: new Date().toISOString() };
  }
  const saved = applyFreightRecords(records, 'yt_api');
  return {
    ok: true,
    queried: uniqIds.length,
    matched: records.length,
    unmatched: uniqIds.length - records.length,
    added: saved.added,
    updated: saved.updated,
    total: saved.total,
    lastSyncAt: saved.lastSyncAt,
  };
}

// ==================== PER-CHANNEL AVERAGE ARRIVAL TIME ANALYTICS ====================
function diffDaysBetweenYmd(startYmd, endYmd) {
  if (!startYmd || !endYmd || !/^\d{4}-\d{2}-\d{2}$/.test(startYmd) || !/^\d{4}-\d{2}-\d{2}$/.test(endYmd)) return null;
  const a = new Date(`${startYmd}T00:00:00Z`).getTime();
  const b = new Date(`${endYmd}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86400000);
}

function summarizeDays(arr) {
  if (!arr.length) return { count: 0, avg: null, median: null, min: null, max: null };
  const sorted = [...arr].sort((a, b) => a - b);
  const sum = sorted.reduce((s, x) => s + x, 0);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 1 ? sorted[mid] : Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 10) / 10;
  return {
    count: sorted.length,
    avg: Math.round((sum / sorted.length) * 10) / 10,
    median,
    min: sorted[0],
    max: sorted[sorted.length - 1],
  };
}

/**
 * Compute Yuntuo (and other carriers) per-channel average arrival time statistics
 * from persisted freight-tracks + Lingxing FBA shipment date_info (RECEIVING / destination warehouse).
 */
export function computeFreightChannelStats(freightTracks = {}, rawShipments = []) {
  const lxById = new Map();
  for (const sh of rawShipments || []) {
    const id = String(sh?.shipment_id || sh?.id || '').trim().toUpperCase();
    if (id) lxById.set(id, sh);
  }

  const todayYmd = new Date().toISOString().slice(0, 10);
  const groups = new Map(); // channel -> bucket
  const overallDeliv = [];
  const overallRecv = [];
  const byShipment = {};

  const getBucket = (ch) => {
    if (!groups.has(ch)) {
      groups.set(ch, {
        channel: ch,
        totalCount: 0,
        inTransitCount: 0,
        deliveredCount: 0,
        delivDays: [],
        recvDays: [],
        sailToPortDays: [],
        portToDelivDays: [],
        destCounts: new Map(),
        samples: [],
      });
    }
    return groups.get(ch);
  };

  for (const [id, tr] of Object.entries(freightTracks || {})) {
    if (!tr || tr.carrier !== 'YT') continue;
    const ch = resolveYtChannelName(tr) || '未分类渠道';
    const b = getBucket(ch);
    const lx = lxById.get(id) || null;
    const stU = String(lx?.shipment_status || '').toUpperCase();
    const isClosedOrRecv = stU === 'CLOSED' || stU === 'RECEIVING' || stU === 'DELIVERED';
    const isDelivered = Boolean(tr.isDeliveredByCarrier);

    b.totalCount++;
    if (isDelivered || isClosedOrRecv) b.deliveredCount++;
    else b.inTransitCount++;

    const destWh = String(tr.destWh || lx?.destination_fulfillment_center_id || '').trim().toUpperCase();
    if (destWh) b.destCounts.set(destWh, (b.destCounts.get(destWh) || 0) + 1);

    // Start date: Yuntuo receipt date (收货) -> earliest pod -> Lingxing create date
    const startDt =
      tr.orderDate ||
      (Array.isArray(tr.pods) && tr.pods.length ? normalizeDateYmd(tr.pods[tr.pods.length - 1].time) : '') ||
      String(lx?.gmt_create || '').slice(0, 10);

    // Delivery date from Yuntuo sign-off pod
    const delivDt = isDelivered
      ? (tr.deliveredDate || tr.edd || (Array.isArray(tr.pods) && tr.pods[0] ? normalizeDateYmd(tr.pods[0].time) : ''))
      : '';

    // Amazon RECEIVING date from Lingxing date_info
    const di = Array.isArray(lx?.date_info) ? lx.date_info : [];
    const recvNode = di.find((x) => String(x?.status_name || '').toUpperCase() === 'RECEIVING');
    const recvDt = recvNode ? String(recvNode.status_time || '').slice(0, 10) : '';

    const delivDays = startDt && delivDt ? diffDaysBetweenYmd(startDt, delivDt) : null;
    const recvDays = startDt && recvDt ? diffDaysBetweenYmd(startDt, recvDt) : null;
    const sailPortDays = tr.sailDate && tr.portEta ? diffDaysBetweenYmd(tr.sailDate, tr.portEta) : null;
    const portDelivDays = tr.portEta && delivDt ? diffDaysBetweenYmd(tr.portEta, delivDt) : null;
    const elapsedDays = startDt && !isDelivered ? diffDaysBetweenYmd(startDt, todayYmd) : null;

    if (delivDays !== null && delivDays >= 3 && delivDays <= 120) {
      b.delivDays.push(delivDays);
      overallDeliv.push(delivDays);
      b.samples.push({
        id,
        destWh: destWh || tr.destCity || '',
        orderDate: startDt,
        deliveredDate: delivDt,
        recvDate: recvDt,
        days: delivDays,
        recvDays: recvDays !== null && recvDays >= 3 && recvDays <= 120 ? recvDays : null,
      });
    }
    if (recvDays !== null && recvDays >= 3 && recvDays <= 120) {
      b.recvDays.push(recvDays);
      overallRecv.push(recvDays);
    }
    if (sailPortDays !== null && sailPortDays >= 3 && sailPortDays <= 60) {
      b.sailToPortDays.push(sailPortDays);
    }
    if (portDelivDays !== null && portDelivDays >= 1 && portDelivDays <= 60) {
      b.portToDelivDays.push(portDelivDays);
    }

    byShipment[id] = {
      channel: ch,
      orderDate: startDt,
      deliveredDate: delivDt,
      recvDate: recvDt,
      actualTransitDays: delivDays !== null && delivDays >= 3 && delivDays <= 120 ? delivDays : null,
      actualRecvDays: recvDays !== null && recvDays >= 3 && recvDays <= 120 ? recvDays : null,
      elapsedDays: elapsedDays !== null && elapsedDays >= 0 ? elapsedDays : null,
    };
  }

  const channels = [...groups.values()]
    .map((b) => {
      const del = summarizeDays(b.delivDays);
      const rec = summarizeDays(b.recvDays);
      const sp = summarizeDays(b.sailToPortDays);
      const pd = summarizeDays(b.portToDelivDays);
      const topDests = [...b.destCounts.entries()]
        .sort((a, c) => c[1] - a[1])
        .slice(0, 5)
        .map(([wh, cnt]) => `${wh}(${cnt})`);
      return {
        channel: b.channel,
        totalCount: b.totalCount,
        inTransitCount: b.inTransitCount,
        deliveredCount: b.deliveredCount,
        sampleCount: del.count,
        avgDeliveryDays: del.avg,
        medianDeliveryDays: del.median,
        minDeliveryDays: del.min,
        maxDeliveryDays: del.max,
        recvSampleCount: rec.count,
        avgReceivingDays: rec.avg,
        avgSailToPortDays: sp.avg,
        avgPortToDelivDays: pd.avg,
        topDests,
        recentSamples: b.samples.sort((a, c) => (c.deliveredDate || '').localeCompare(a.deliveredDate || '')).slice(0, 5),
      };
    })
    .sort((a, b) => b.totalCount - a.totalCount || (a.avgDeliveryDays || 999) - (b.avgDeliveryDays || 999));

  // Attach channelAvgDays back onto each shipment entry
  const avgByChannel = new Map(channels.map((c) => [c.channel, c.avgDeliveryDays]));
  for (const s of Object.values(byShipment)) {
    s.channelAvgDays = avgByChannel.get(s.channel) ?? null;
  }

  const overallDel = summarizeDays(overallDeliv);
  const overallRec = summarizeDays(overallRecv);

  return {
    overall: {
      totalYtTracks: Object.values(freightTracks || {}).filter((t) => t?.carrier === 'YT').length,
      channelCount: channels.length,
      sampleCount: overallDel.count,
      avgDeliveryDays: overallDel.avg,
      medianDeliveryDays: overallDel.median,
      minDeliveryDays: overallDel.min,
      maxDeliveryDays: overallDel.max,
      recvSampleCount: overallRec.count,
      avgReceivingDays: overallRec.avg,
    },
    channels,
    byShipment,
  };
}


