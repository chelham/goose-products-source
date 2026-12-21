import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/**
 * Pure-Node zero-dependency XLSX / CSV reader + intelligent Chinese performance/commission Excel parser.
 * Supports Excel & WPS .xlsx files (OOXML ZIP + XML), .csv/.tsv (UTF-8 & GB18030/GBK auto-detect).
 */

function decodeXmlEntities(str) {
  if (!str || !str.includes('&')) return str || '';
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function readZipEntries(buf) {
  const entries = new Map();
  // Find End of Central Directory (signature 0x06054b50) scanning backwards from end (up to 65KB comment)
  const minPos = Math.max(0, buf.length - 65557);
  let eocdPos = -1;
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (
      buf[i] === 0x50 &&
      buf[i + 1] === 0x4b &&
      buf[i + 2] === 0x05 &&
      buf[i + 3] === 0x06
    ) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos < 0) {
    throw new Error('无效的 .xlsx 文件（非标准 ZIP 压缩格式；如果是旧版 .xls 请先另存为 .xlsx 或 .csv）');
  }

  const cdEntries = buf.readUInt16LE(eocdPos + 10);
  const cdOffset = buf.readUInt32LE(eocdPos + 16);

  let pos = cdOffset;
  for (let i = 0; i < cdEntries && pos + 46 <= buf.length; i++) {
    const sig = buf.readUInt32LE(pos);
    if (sig !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localHeaderOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf-8');
    pos += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) continue;
    if (localHeaderOffset + 30 > buf.length) continue;
    const lNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const lExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const compData = buf.subarray(dataStart, dataStart + compSize);

    let raw;
    if (method === 0) {
      raw = compData;
    } else if (method === 8) {
      raw = zlib.inflateRawSync(compData);
    } else {
      continue;
    }
    entries.set(name.replace(/^\/+/, ''), raw);
  }
  return entries;
}

function colLettersToIndex(letters) {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function parseSharedStrings(xml) {
  const list = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/gi;
  let m;
  while ((m = siRe.exec(xml))) {
    const inner = m[1];
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/gi;
    let tm;
    let acc = '';
    while ((tm = tRe.exec(inner))) {
      acc += decodeXmlEntities(tm[1]);
    }
    list.push(acc);
  }
  return list;
}

function parseXmlAttrs(attrStr) {
  const out = {};
  const re = /([a-zA-Z0-9_:-]+)\s*=\s*"([^"]*)"/g;
  let m;
  while ((m = re.exec(attrStr))) {
    out[m[1]] = decodeXmlEntities(m[2]);
  }
  return out;
}

function parseSheetXml(xml, sharedStrings) {
  const rows = [];
  const rowRe = /<row\b([^>]*)>([\s\S]*?)<\/row>/gi;
  let rm;
  while ((rm = rowRe.exec(xml))) {
    const rowAttrs = parseXmlAttrs(rm[1]);
    const rowIdx = Number(rowAttrs.r || rows.length + 1);
    const inner = rm[2];
    const rowCells = [];
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/gi;
    let cm;
    let fallbackCol = 0;
    while ((cm = cellRe.exec(inner))) {
      const attrs = parseXmlAttrs(cm[1]);
      const cellBody = cm[2] || '';
      const ref = attrs.r || '';
      const colMatch = /^([A-Z]+)(\d+)$/i.exec(ref);
      const colIdx = colMatch ? colLettersToIndex(colMatch[1].toUpperCase()) : fallbackCol;
      fallbackCol = colIdx + 1;

      const t = attrs.t || '';
      let val = '';
      if (t === 'inlineStr') {
        const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/gi;
        let tm;
        while ((tm = tRe.exec(cellBody))) val += decodeXmlEntities(tm[1]);
      } else {
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/i.exec(cellBody);
        if (vMatch) {
          const rawV = decodeXmlEntities(vMatch[1]);
          if (t === 's') {
            val = sharedStrings[Number(rawV)] ?? '';
          } else if (t === 'b') {
            val = rawV === '1' ? 'TRUE' : 'FALSE';
          } else if (t === 'str' || t === 'e') {
            val = rawV;
          } else {
            const n = Number(rawV);
            val = Number.isFinite(n) && rawV.trim() !== '' ? n : rawV;
          }
        }
      }
      while (rowCells.length < colIdx) rowCells.push('');
      rowCells[colIdx] = val;
    }
    if (rowCells.some((c) => c !== '' && c !== null && c !== undefined)) {
      rows.push({ rowNum: rowIdx, cells: rowCells });
    }
  }
  return rows;
}

export function parseXlsxBuffer(buf) {
  // Detect old OLE2 binary .xls format
  if (
    buf.length >= 8 &&
    buf[0] === 0xd0 &&
    buf[1] === 0xcf &&
    buf[2] === 0x11 &&
    buf[3] === 0xe0
  ) {
    throw new Error('检测到旧版二进制 .xls 文件，请在 Excel/WPS 中「另存为 .xlsx」或 .csv 后再导入');
  }

  const entries = readZipEntries(buf);
  const ssRaw = entries.get('xl/sharedStrings.xml');
  const sharedStrings = ssRaw ? parseSharedStrings(ssRaw.toString('utf-8')) : [];

  const wbRaw = entries.get('xl/workbook.xml');
  const relsRaw = entries.get('xl/_rels/workbook.xml.rels');
  if (!wbRaw) throw new Error('无效的 .xlsx 文件：缺少 xl/workbook.xml');

  const relMap = new Map();
  if (relsRaw) {
    const relsXml = relsRaw.toString('utf-8');
    const relRe = /<Relationship\b([^>]*?)\/?>/gi;
    let m;
    while ((m = relRe.exec(relsXml))) {
      const a = parseXmlAttrs(m[1]);
      if (a.Id && a.Target) {
        let target = a.Target.replace(/^\/+/, '');
        if (!target.startsWith('xl/')) target = `xl/${target}`;
        target = target.replace(/^xl\/xl\//, 'xl/');
        relMap.set(a.Id, target);
      }
    }
  }

  const wbXml = wbRaw.toString('utf-8');
  const sheetRe = /<sheet\b([^>]*?)\/?>/gi;
  const sheets = [];
  let sm;
  let sheetOrder = 1;
  while ((sm = sheetRe.exec(wbXml))) {
    const a = parseXmlAttrs(sm[1]);
    const name = a.name || `Sheet${sheetOrder}`;
    const rid = a['r:id'] || a.id || '';
    const target = relMap.get(rid) || `xl/worksheets/sheet${sheetOrder}.xml`;
    sheetOrder++;
    const sRaw = entries.get(target);
    if (!sRaw) continue;
    const rows = parseSheetXml(sRaw.toString('utf-8'), sharedStrings);
    sheets.push({ name, rows });
  }
  return sheets;
}

export function parseCsvBuffer(buf, sheetName = 'CSV') {
  let text = buf.toString('utf-8');
  // Detect GBK/GB18030 if UTF-8 decoding produces replacement chars
  if (text.includes('\uFFFD')) {
    try {
      text = new TextDecoder('gb18030').decode(buf);
    } catch {
      // keep utf-8 fallback
    }
  }
  text = text.replace(/^\uFEFF/, '');
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const delim = (firstLine.match(/\t/g) || []).length > (firstLine.match(/,/g) || []).length ? '\t' : ',';

  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let rowNum = 1;

  const pushRow = () => {
    row.push(field);
    field = '';
    if (row.some((c) => String(c).trim() !== '')) {
      rows.push({
        rowNum,
        cells: row.map((c) => {
          const t = String(c).trim();
          const cleaned = t.replace(/,/g, '');
          if (cleaned !== '' && /^-?\d+(\.\d+)?$/.test(cleaned)) return Number(cleaned);
          return t;
        }),
      });
    }
    row = [];
    rowNum++;
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      pushRow();
    } else if (ch === '\n') {
      pushRow();
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) pushRow();

  return [{ name: sheetName, rows }];
}

export function parseWorkbookBuffer(buf, fileName = 'upload.xlsx') {
  const ext = path.extname(String(fileName || '')).toLowerCase();
  if (ext === '.csv' || ext === '.tsv' || ext === '.txt') {
    return parseCsvBuffer(buf, path.basename(fileName, ext));
  }
  return parseXlsxBuffer(buf);
}

export function parseWorkbookFile(filePath) {
  const buf = fs.readFileSync(filePath);
  return parseWorkbookBuffer(buf, path.basename(filePath));
}

// ==================== Intelligent Monthly Performance Extractor ====================

const EN_MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

function excelSerialToYm(n) {
  if (typeof n !== 'number' || n < 43831 || n > 55000) return null; // 2020..2050
  const ms = Math.round((n - 25569) * 86400000);
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  if (y < 2023 || y > 2030) return null;
  return `${y}-${String(m).padStart(2, '0')}`;
}

export function detectYearMonth(text, fallbackYear = 2026) {
  if (typeof text === 'number') {
    const ser = excelSerialToYm(text);
    if (ser) return ser;
    if (Number.isInteger(text) && text >= 1 && text <= 12) {
      return `${fallbackYear}-${String(text).padStart(2, '0')}`;
    }
    if (Number.isInteger(text) && text >= 202401 && text <= 203012) {
      const s = String(text);
      return `${s.slice(0, 4)}-${s.slice(4, 6)}`;
    }
    return null;
  }
  const s = String(text || '').trim();
  if (!s) return null;

  // 2026-03 / 2026.03 / 2026/3 / 2026年3月
  let m = /(202[4-9]|2030)\s*[-/.年]\s*(1[0-2]|0?[1-9])(?:\s*月)?(?!\d)/.exec(s);
  if (m) return `${m[1]}-${String(Number(m[2])).padStart(2, '0')}`;

  // 202603
  m = /(?:^|\D)(202[4-9]|2030)(0[1-9]|1[0-2])(?:\D|$)/.exec(s);
  if (m) return `${m[1]}-${m[2]}`;

  // 26年3月 / 26-03 / 26.3
  m = /(?:^|\D)(2[5-9])\s*年\s*(1[0-2]|0?[1-9])\s*月?/.exec(s);
  if (m) return `20${m[1]}-${String(Number(m[2])).padStart(2, '0')}`;

  // Mar-26 / Apr-2026
  m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s*[-/. ]?\s*(202[4-9]|2[4-9])\b/i.exec(s);
  if (m) {
    const y = m[2].length === 2 ? `20${m[2]}` : m[2];
    const mo = EN_MONTHS[m[1].toLowerCase()];
    if (mo) return `${y}-${String(mo).padStart(2, '0')}`;
  }

  // Standalone "3月" / "03月" / "3月份"
  m = /(?:^|[^\d])(1[0-2]|0?[1-9])\s*月份?(?:$|[^\d])/.exec(s);
  if (m) return `${fallbackYear}-${String(Number(m[1])).padStart(2, '0')}`;

  return null;
}

function parseMoneyVal(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const s = String(v ?? '').trim();
  if (!s || s === '/' || s === '-' || s === '--' || s === 'N/A') return null;
  const cleaned = s.replace(/[¥￥$,，\s元]/g, '');
  if (/万$/.test(cleaned)) {
    const n = Number(cleaned.replace(/万$/, ''));
    return Number.isFinite(n) ? n * 10000 : null;
  }
  if (/%$/.test(cleaned)) return null; // avoid picking percentage as money!
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function headerScore(h, patterns, antiPatterns = []) {
  const t = String(h || '').replace(/\s+/g, '').toLowerCase();
  if (!t) return 0;
  for (const ap of antiPatterns) {
    if (ap.test(t)) return 0;
  }
  for (let i = 0; i < patterns.length; i++) {
    if (patterns[i].test(t)) return patterns.length - i;
  }
  return 0;
}

function detectColumnUnits(headerText, currencyFallback = 'CNY') {
  const t = String(headerText || '');
  const isWan = /万|万元/.test(t);
  const isUsd = /usd|\$|美元|美金/i.test(t) && !/rmb|cny|人民币|元/i.test(t);
  const isCad = /cad|加元|加币/i.test(t) && !/rmb|cny|人民币|元/i.test(t);
  return {
    multiplier: isWan ? 10000 : 1,
    currency: isUsd ? 'USD' : isCad ? 'CAD' : currencyFallback,
  };
}

function isTotalLabel(txt) {
  return /^(合计|总计|汇总|小计|总和|total|sum|all)$/i.test(String(txt || '').trim());
}

function isSummaryRow(cells) {
  return cells.slice(0, 4).some((c) => isTotalLabel(c));
}

function rowContainsOwner(cells, ownerName) {
  const target = String(ownerName || '车翠婷').trim();
  return cells.some((c) => {
    const s = String(c || '').trim();
    return s.includes(target) || (target === '车翠婷' && /\bCCT\b/i.test(s));
  });
}

/**
 * Extract monthly performance records for `ownerName` from parsed sheets.
 * Supports:
 * 1) Multi-operator / multi-SKU monthly finance tables (with header detection)
 * 2) Multi-month single-person summary tables (one row per month)
 * 3) Multi-sheet workbooks (each sheet = one month, e.g., 3月, 4月...)
 * 4) Key-value summary sheets
 */
export function extractPerformanceRecords(
  sheets,
  { fileName = '', ownerName = '车翠婷', fallbackYear = 2026, usdRate = 6.7, cadRate = 4.8 } = {}
) {
  const fileYm = detectYearMonth(fileName, fallbackYear);
  const fileYearMatch = /(202[4-9]|2030)/.exec(fileName);
  const effectiveYear = fileYearMatch ? Number(fileYearMatch[1]) : fallbackYear;

  const byMonth = new Map();
  const warnings = [];
  const inspectedSheets = [];

  const toRmb = (val, unitInfo) => {
    if (val === null || val === undefined) return 0;
    let out = val * (unitInfo?.multiplier || 1);
    if (unitInfo?.currency === 'USD') out *= usdRate;
    else if (unitInfo?.currency === 'CAD') out *= cadRate;
    return out;
  };

  const addToMonth = (ym, rec) => {
    if (!ym) return;
    const prev = byMonth.get(ym);
    if (!prev) {
      byMonth.set(ym, { ...rec, ym });
    } else {
      // Merge across multiple sheets/files if additive (e.g. Giga + InGozen sheets for same month)
      prev.salesRmb += rec.salesRmb;
      prev.grossProfitRmb += rec.grossProfitRmb;
      prev.commissionRmb += rec.commissionRmb;
      prev.fbmShipRmb += rec.fbmShipRmb;
      prev.volume += rec.volume;
      prev.matchedRows += rec.matchedRows;
      prev.sheets = Array.from(new Set([...(prev.sheets || []), ...(rec.sheets || [])]));
      prev.previewRows = [...(prev.previewRows || []), ...(rec.previewRows || [])].slice(0, 8);
    }
  };

  for (const sheet of sheets) {
    const rows = sheet.rows || [];
    if (!rows.length) continue;

    // Skip obvious non-performance sheets (e.g. keyword tables, reference sheets)
    if (/词表|关键词|热力|说明|模板说明/.test(sheet.name)) continue;

    const sheetYm = detectYearMonth(sheet.name, effectiveYear);
    let defaultYm = sheetYm || fileYm;

    // Check title rows (first 3 rows) for year-month if not in sheet/filename
    if (!defaultYm) {
      for (const r of rows.slice(0, 3)) {
        const joined = r.cells.map((c) => String(c || '')).join(' ');
        const found = detectYearMonth(joined, effectiveYear);
        if (found) {
          defaultYm = found;
          break;
        }
      }
    }

    // 1. Find best header row in first 15 rows
    let bestHeaderIdx = -1;
    let bestCols = null;
    let bestHeaderScore = 0;

    for (let i = 0; i < Math.min(15, rows.length); i++) {
      const cells = rows[i].cells;
      const cols = {
        owner: -1, ownerScore: 0,
        month: -1, monthScore: 0,
        sales: -1, salesScore: 0, salesHeader: '',
        profit: -1, profitScore: 0, profitHeader: '',
        commission: -1, commScore: 0, commHeader: '',
        fbm: -1, fbmScore: 0, fbmHeader: '',
        volume: -1, volScore: 0,
      };

      for (let c = 0; c < cells.length; c++) {
        const h = String(cells[c] ?? '').trim();
        if (!h || h.length > 40) continue;

        const scOwner = headerScore(h, [/^(运营|负责人|运营人员|姓名|业务员|销售员|责任人|员工)$/, /(运营|负责人|业务员|姓名)/], [/店铺|组|部门/]);
        if (scOwner > cols.ownerScore) { cols.owner = c; cols.ownerScore = scOwner; }

        const scMonth = headerScore(h, [/^(月份|年月|核算月|日期|周期|月份\/日期)$/, /(月份|年月|核算月)/], [/目标|发货|创建|更新/]);
        if (scMonth > cols.monthScore) { cols.month = c; cols.monthScore = scMonth; }

        const scSales = headerScore(
          h,
          [
            /(实际|实发|核算|总|净|折合.*rmb|人民币).*销售(额|金额)/,
            /销售(额|金额).*(rmb|cny|人民币|元|万)/,
            /^(销售额|销售金额|总销售额|净销售额|实际销售额|营收|业绩|销售业绩|销售额\(万\)|销售额\(元\)|销售\(rmb\))$/,
            /(销售额|销售金额|营收|gmv|总业绩|业绩金额)/,
            /^销售$/,
          ],
          [/目标|占比|率|数量|件数|排名|单价|广告|退货|退款|去年|同比|环比|预估所需/]
        );
        if (scSales > cols.salesScore) { cols.sales = c; cols.salesScore = scSales; cols.salesHeader = h; }

        const scProfit = headerScore(
          h,
          [
            /(实际|实发|核算|净|最终|扣.*运费).*毛利(额)?/,
            /毛利(额)?.*(rmb|cny|人民币|元|万)/,
            /^(毛利额|净毛利|净毛利额|净利润|实际毛利|核算毛利|订单毛利|毛利|利润额|利润|毛利\(万\)|毛利\(元\))$/,
            /(毛利额|净毛利|净利润|实发毛利|核算毛利|订单毛利|利润额|毛利|利润)/,
          ],
          [/率|%|目标|占比|单均|均款|平均|同比|环比|需毛利/]
        );
        if (scProfit > cols.profitScore) { cols.profit = c; cols.profitScore = scProfit; cols.profitHeader = h; }

        const scComm = headerScore(h, [/(实发提成|提成金额|应发提成|提成|绩效奖金|奖金)/], [/率|%|比例|系数|基数/]);
        if (scComm > cols.commScore) { cols.commission = c; cols.commScore = scComm; cols.commHeader = h; }

        const scFbm = headerScore(h, [/(fbm运费|自发货运费|直发运费|fbm物流|快递运费|运费成本|物流运费)/], [/率|%|占比|收入|买家/]);
        if (scFbm > cols.fbmScore) { cols.fbm = c; cols.fbmScore = scFbm; cols.fbmHeader = h; }

        const scVol = headerScore(h, [/^(销量|销售数量|件数|订单量|总销量|出单量)$/, /(销量|销售数量|总件数)/], [/均|单价|率|目标|预估/]);
        if (scVol > cols.volScore) { cols.volume = c; cols.volScore = scVol; }
      }

      const totalScore =
        (cols.sales >= 0 ? 5 + cols.salesScore : 0) +
        (cols.profit >= 0 ? 5 + cols.profitScore : 0) +
        (cols.owner >= 0 ? 3 : 0) +
        (cols.month >= 0 ? 3 : 0) +
        (cols.commission >= 0 ? 2 : 0);

      if ((cols.sales >= 0 || cols.profit >= 0) && totalScore > bestHeaderScore) {
        bestHeaderScore = totalScore;
        bestHeaderIdx = i;
        bestCols = cols;
      }
    }

    if (bestHeaderIdx >= 0 && bestCols) {
      const dataRows = rows.slice(bestHeaderIdx + 1);
      const salesUnit = detectColumnUnits(bestCols.salesHeader);
      const profitUnit = detectColumnUnits(bestCols.profitHeader);
      const commUnit = detectColumnUnits(bestCols.commHeader);
      const fbmUnit = detectColumnUnits(bestCols.fbmHeader);

      // Check if sheet is multi-operator (contains ownerName in owner col or anywhere)
      const ownerMatches = dataRows.filter((r) =>
        bestCols.owner >= 0
          ? String(r.cells[bestCols.owner] ?? '').includes(ownerName)
          : rowContainsOwner(r.cells, ownerName)
      );
      const hasOtherOwners =
        bestCols.owner >= 0 &&
        dataRows.some((r) => {
          const v = String(r.cells[bestCols.owner] ?? '').trim();
          return v && !v.includes(ownerName) && !isTotalLabel(v) && v.length <= 12;
        });

      let targetRows = [];
      let filterMode = 'all';

      if (ownerMatches.length > 0) {
        // Multi-operator sheet or tagged personal rows: use ONLY rows belonging to ownerName
        // Avoid double-counting if there's both detail rows AND a subtotal row labeled ownerName+小计
        const nonSub = ownerMatches.filter((r) => !isSummaryRow(r.cells) && !/小计|合计|汇总/.test(r.cells.join(' ')));
        targetRows = nonSub.length > 0 ? nonSub : ownerMatches;
        filterMode = 'owner_filtered';
      } else if (hasOtherOwners) {
        // Sheet explicitly lists other operators and NOT ownerName -> skip this sheet
        inspectedSheets.push({ sheet: sheet.name, status: 'skipped_other_owner' });
        continue;
      } else {
        // Personal sheet without owner column (e.g., SKU detail list or monthly table)
        if (bestCols.month >= 0) {
          // Multi-month personal table -> keep non-summary rows that have a valid month
          targetRows = dataRows.filter((r) => !isSummaryRow(r.cells) && detectYearMonth(r.cells[bestCols.month], effectiveYear));
          filterMode = 'multi_month_rows';
        } else {
          // Single-month SKU detail sheet -> prefer explicit 合计/总计 row if present, else sum all numeric detail rows
          const totalRows = dataRows.filter((r) => isSummaryRow(r.cells));
          const validTotal = totalRows.find(
            (r) =>
              (bestCols.sales >= 0 && parseMoneyVal(r.cells[bestCols.sales]) !== null) ||
              (bestCols.profit >= 0 && parseMoneyVal(r.cells[bestCols.profit]) !== null)
          );
          if (validTotal) {
            targetRows = [validTotal];
            filterMode = 'summary_row';
          } else {
            targetRows = dataRows.filter((r) => !isSummaryRow(r.cells));
            filterMode = 'sum_detail_rows';
          }
        }
      }

      // Group targetRows by month
      const localByYm = new Map();
      for (const r of targetRows) {
        const sRaw = bestCols.sales >= 0 ? parseMoneyVal(r.cells[bestCols.sales]) : null;
        const pRaw = bestCols.profit >= 0 ? parseMoneyVal(r.cells[bestCols.profit]) : null;
        const cRaw = bestCols.commission >= 0 ? parseMoneyVal(r.cells[bestCols.commission]) : null;
        const fRaw = bestCols.fbm >= 0 ? parseMoneyVal(r.cells[bestCols.fbm]) : null;
        const vRaw = bestCols.volume >= 0 ? parseMoneyVal(r.cells[bestCols.volume]) : null;
        if (sRaw === null && pRaw === null) continue;

        const rowYm =
          (bestCols.month >= 0 ? detectYearMonth(r.cells[bestCols.month], effectiveYear) : null) ||
          defaultYm;
        if (!rowYm) continue;

        const salesRmb = toRmb(sRaw || 0, salesUnit);
        const grossProfitRmb = toRmb(pRaw || 0, profitUnit);
        const commissionRmb = toRmb(cRaw || 0, commUnit);
        const fbmShipRmb = Math.abs(toRmb(fRaw || 0, fbmUnit));
        const volume = Math.round(vRaw || 0);

        if (!localByYm.has(rowYm)) {
          localByYm.set(rowYm, {
            ym: rowYm,
            salesRmb: 0,
            grossProfitRmb: 0,
            commissionRmb: 0,
            fbmShipRmb: 0,
            volume: 0,
            matchedRows: 0,
            sheets: [sheet.name],
            fileName,
            filterMode,
            detectedCols: {
              sales: bestCols.salesHeader || '',
              profit: bestCols.profitHeader || '',
              commission: bestCols.commHeader || '',
              fbm: bestCols.fbmHeader || '',
            },
            previewRows: [],
          });
        }
        const bucket = localByYm.get(rowYm);
        bucket.salesRmb += salesRmb;
        bucket.grossProfitRmb += grossProfitRmb;
        bucket.commissionRmb += commissionRmb;
        bucket.fbmShipRmb += fbmShipRmb;
        bucket.volume += volume;
        bucket.matchedRows += 1;
        if (bucket.previewRows.length < 5) {
          bucket.previewRows.push({
            rowNum: r.rowNum,
            label: r.cells.slice(0, 3).map((x) => String(x ?? '').trim()).filter(Boolean).join(' / ').slice(0, 60),
            salesRmb: Math.round(salesRmb * 100) / 100,
            grossProfitRmb: Math.round(grossProfitRmb * 100) / 100,
          });
        }
      }

      for (const [ym, rec] of localByYm.entries()) {
        addToMonth(ym, rec);
      }
      inspectedSheets.push({
        sheet: sheet.name,
        status: localByYm.size > 0 ? 'matched' : 'no_rows_or_no_month',
        months: Array.from(localByYm.keys()),
        filterMode,
        cols: { sales: bestCols.salesHeader, profit: bestCols.profitHeader, comm: bestCols.commHeader },
      });
      continue;
    }

    // 2. Fallback: Key-Value vertical layout (Col A = label like 销售额/毛利额, Col B = value)
    if (defaultYm) {
      let kvSales = null;
      let kvProfit = null;
      let kvComm = null;
      let kvFbm = null;
      for (const r of rows.slice(0, 40)) {
        const k = String(r.cells[0] ?? '').trim();
        const v = parseMoneyVal(r.cells[1]);
        if (!k || v === null) continue;
        const unit = detectColumnUnits(k);
        if (kvSales === null && /(销售额|销售金额|总业绩|实际销售)/.test(k) && !/目标|率/.test(k)) {
          kvSales = toRmb(v, unit);
        } else if (kvProfit === null && /(毛利额|净毛利|净利润|实际毛利|订单毛利)/.test(k) && !/目标|率/.test(k)) {
          kvProfit = toRmb(v, unit);
        } else if (kvComm === null && /(实发提成|提成金额|提成)/.test(k) && !/率/.test(k)) {
          kvComm = toRmb(v, unit);
        } else if (kvFbm === null && /(fbm运费|自发货运费|运费成本)/.test(k) && !/率/.test(k)) {
          kvFbm = Math.abs(toRmb(v, unit));
        }
      }
      if (kvSales !== null || kvProfit !== null) {
        addToMonth(defaultYm, {
          ym: defaultYm,
          salesRmb: kvSales || 0,
          grossProfitRmb: kvProfit || 0,
          commissionRmb: kvComm || 0,
          fbmShipRmb: kvFbm || 0,
          volume: 0,
          matchedRows: 1,
          sheets: [sheet.name],
          fileName,
          filterMode: 'key_value',
          detectedCols: { sales: 'KV:销售额', profit: 'KV:毛利额', commission: kvComm !== null ? 'KV:提成' : '', fbm: kvFbm !== null ? 'KV:运费' : '' },
          previewRows: [{ rowNum: 1, label: sheet.name, salesRmb: kvSales || 0, grossProfitRmb: kvProfit || 0 }],
        });
        inspectedSheets.push({ sheet: sheet.name, status: 'matched_kv', months: [defaultYm] });
        continue;
      }
    }

    inspectedSheets.push({ sheet: sheet.name, status: 'unrecognized' });
  }

  const records = Array.from(byMonth.values())
    .sort((a, b) => a.ym.localeCompare(b.ym))
    .map((r) => ({
      ...r,
      salesRmb: Math.round(r.salesRmb * 100) / 100,
      grossProfitRmb: Math.round(r.grossProfitRmb * 100) / 100,
      commissionRmb: Math.round(r.commissionRmb * 100) / 100,
      fbmShipRmb: Math.round(r.fbmShipRmb * 100) / 100,
      salesWan: Math.round((r.salesRmb / 10000) * 10000) / 10000,
      grossProfitWan: Math.round((r.grossProfitRmb / 10000) * 10000) / 10000,
    }));

  if (!records.length) {
    warnings.push(
      `未能从「${fileName || '上传文件'}」自动识别出包含月份与销售额/毛利额的表格（可在下方手动指定月份或直接录入当月数据）`
    );
  }

  return { records, warnings, inspectedSheets, detectedFileYm: fileYm };
}
