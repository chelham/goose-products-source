const DEFAULT_BASE = 'http://localhost:3456';
const apiBaseEl = document.getElementById('apiBase');
const carrierEl = document.getElementById('carrierHint');
const statusEl = document.getElementById('statusBox');
const btnSync = document.getElementById('btnSync');
const btnPing = document.getElementById('btnPing');

function setStatus(msg, cls = '') {
  statusEl.className = 'status' + (cls ? ' ' + cls : '');
  statusEl.textContent = msg;
}

function getBase() {
  return String(apiBaseEl.value || DEFAULT_BASE).trim().replace(/\/+$/, '') || DEFAULT_BASE;
}

chrome.storage.local.get(['gooseApiBase'], (res) => {
  apiBaseEl.value = res.gooseApiBase || DEFAULT_BASE;
});

apiBaseEl.addEventListener('change', () => {
  chrome.storage.local.set({ gooseApiBase: getBase() });
});

btnPing.addEventListener('click', async () => {
  const base = getBase();
  chrome.storage.local.set({ gooseApiBase: base });
  setStatus('正在连接 ' + base + ' ...');
  try {
    const r = await fetch(base + '/api/freight/ping');
    const j = await r.json();
    if (!r.ok || !j.ok) throw new Error(j.error || ('HTTP ' + r.status));
    setStatus('✅ 已连接 ' + (j.app || 'GooseOps') + '\n当前已存轨迹：' + (j.trackedCount || 0) + ' 票\n上次同步：' + (j.lastSyncAt || '暂无'), 'ok');
  } catch (e) {
    setStatus('❌ 无法连接 GooseOps：' + e.message + '\n请确认本地 GooseOps 服务已启动（默认 http://localhost:3456）', 'err');
  }
});

// Injected directly into the active YT / NZ tab to scrape visible table text cleanly
function scrapeActivePageTables() {
  const lines = [];
  const tables = Array.from(document.querySelectorAll('table'));
  let headerAdded = false;

  for (const tb of tables) {
    const rows = Array.from(tb.querySelectorAll('tr'));
    for (const tr of rows) {
      let cells = Array.from(tr.querySelectorAll('th, td')).map((el) => {
        return (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      });
      // Drop leading empty checkbox cell (e.g. ElementUI/vxe-table selection column) consistently on header & body rows
      if (cells.length >= 4 && cells[0] === '') cells = cells.slice(1);
      if (cells.length < 3) continue;
      const joined = cells.join('\t');
      const isHead = tr.querySelectorAll('th').length >= 3 || /运单号|客户单号|EDD时间|最后路由|最新轨迹/.test(joined);
      if (isHead) {
        if (!headerAdded) { lines.push(joined); headerAdded = true; }
      } else if (/FBA[A-Z0-9]{6,15}/i.test(joined)) {
        lines.push(joined);
      }
    }
  }

  // Fallback for virtualized div-tables (ElementUI / AntD / vxe-table)
  if (lines.length <= 1) {
    const bodyText = document.body ? (document.body.innerText || '') : '';
    return { text: bodyText, rowCount: (bodyText.match(/\bFBA[A-Z0-9]{6,15}\b/gi) || []).length, title: document.title, url: location.href };
  }

  return { text: lines.join('\n'), rowCount: Math.max(0, lines.length - (headerAdded ? 1 : 0)), title: document.title, url: location.href };
}

btnSync.addEventListener('click', async () => {
  const base = getBase();
  const carrier = carrierEl.value || 'AUTO';
  chrome.storage.local.set({ gooseApiBase: base });
  btnSync.disabled = true;
  setStatus('正在抓取当前网页表格数据...');
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) throw new Error('未找到活动标签页');

    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: scrapeActivePageTables,
    });

    if (!result || !result.text || !/FBA[A-Z0-9]{6,15}/i.test(result.text)) {
      throw new Error('当前页面未检测到任何 FBA 单号（请先打开 YT 专线订单列表或 NZ 大货运单列表页）');
    }

    setStatus('已抓到约 ' + result.rowCount + ' 条含 FBA 的行，正在推送到 GooseOps...');
    const resp = await fetch(base + '/api/freight/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: result.text,
        carrier,
        source: 'chrome_ext:' + (result.title || 'portal').slice(0, 30),
      }),
    });
    const data = await resp.json();
    if (!resp.ok || !data.ok) throw new Error(data.error || ('HTTP ' + resp.status));

    setStatus(
      '✅ 同步成功！（识别为 ' + data.detectedCarrier + '）\n'
      + '本次解析：' + data.parsedCount + ' 票（新增 ' + data.added + ' · 更新 ' + data.updated + '）\n'
      + 'GooseOps 累计追踪：' + data.total + ' 票\n'
      + '请回到 GooseOps 刷新「断货控速 → 物流信息跟进」查看最新轨迹与 EDD！',
      'ok'
    );
  } catch (e) {
    setStatus('❌ 同步失败：' + e.message, 'err');
  } finally {
    btnSync.disabled = false;
  }
});
