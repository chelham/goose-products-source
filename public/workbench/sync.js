    window._syncVersion = 0;
    window._syncMeta = null;
    window._syncPollTimer = null;
    window._pendingAutoRender = false;

    function fmtSyncClock(isoOrMs) {
      if (!isoOrMs) return '';
      try {
        const d = new Date(isoOrMs);
        if (isNaN(d.getTime())) return '';
        return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      } catch (e) { return ''; }
    }

    function updateSyncUi(st) {
      if (!st) return;
      window._syncMeta = st;
      const line = document.getElementById('syncLine');
      if (line) {
        const value = Math.min(100,Math.max(0,Number(st.progressPct)||0));
        line.style.transform = 'scaleX('+(st.syncing ? value/100 : st.lastSyncError ? 0 : 1)+')';
        line.classList.toggle('tracking',Boolean(st.syncing && line.classList.contains('running')));
        line.classList.toggle('running',Boolean(st.syncing));
      }
      window.updateSystemSync?.(st);
      const notice = document.getElementById('syncNotice');
      if (notice) {
        const retained = st.lastSyncAtMs ? '，上次同步于 ' + new Date(st.lastSyncAtMs).toLocaleString('zh-CN') : '';
        notice.textContent = st.lastSyncError ? '本次数据未更新' + retained + '。' + st.lastSyncError : (st.warnings || []).join('。');
        notice.hidden = !notice.textContent;
      }
      const badge = document.getElementById('syncBadge');
      const btn = document.getElementById('btnRefresh');
      const sel = document.getElementById('autoSyncSel');

      if (sel) {
        const targetVal = st.enabled ? String(st.intervalMinutes || 30) : '0';
        const hasOpt = Array.from(sel.options).some(function (o) { return o.value === targetVal; });
        if (hasOpt && sel.value !== targetVal) sel.value = targetVal;
      }

      if (btn) {
        btn.disabled = Boolean(st.syncing);
        btn.textContent = st.syncing ? ('后台同步 ' + (st.progressPct || 10) + '%') : '立即同步';
      }

      if (badge) {
        if (st.syncing) {
          badge.className = 'tag tag-in';
          badge.textContent = '⏳ 后台同步中：' + (st.step || '拉取4店铺数据...') + ' (' + (st.progressPct || 10) + '%)';
          badge.title = '领星数据正在后台自动拉取，页面可正常操作，完成后自动刷新';
        } else if (st.lastSyncError) {
          badge.className = 'tag tag-wn';
          const lastClk = fmtSyncClock(st.lastSyncAtMs || (DATA && DATA.generatedAt));
          badge.textContent = '⚠️ 上次同步异常' + (lastClk ? (' · 沿用 ' + lastClk + ' 缓存') : '');
          badge.title = '错误原因：' + st.lastSyncError + '（下个周期将自动重试）';
        } else if (st.warnings?.length) {
          badge.className = 'tag tag-wn';
          badge.textContent = st.enabled ? '部分数据未更新' : '自动已暂停 · 有同步提醒';
          badge.title = st.warnings.join('。');
        } else if (!st.enabled) {
          badge.className = 'tag tag-n';
          const lastClk = fmtSyncClock(st.lastSyncAtMs || (DATA && DATA.generatedAt));
          badge.textContent = '⏸ 自动已暂停' + (lastClk ? (' · ' + lastClk + ' 更新') : '');
          badge.title = '自动拉取已暂停，可在右侧下拉切换回每 30 分钟自动同步';
        } else {
          badge.className = 'tag tag-ok';
          const lastClk = fmtSyncClock(st.lastSyncAtMs || (DATA && DATA.generatedAt));
          const leftMin = st.nextSyncAtMs ? Math.max(1, Math.ceil((st.nextSyncAtMs - Date.now()) / 60000)) : (st.intervalMinutes || 30);
          badge.textContent = (lastClk ? (lastClk + ' 已同步 · ') : '') + '距下次 ' + leftMin + '分';
          badge.title = '每 ' + (st.intervalMinutes || 30) + ' 分钟后台自动拉取领星最新数据' + (st.lastSyncDurationSec ? ('（上次耗时 ' + st.lastSyncDurationSec + ' 秒）') : '');
        }
      }
    }

    function hydrateDedupAds(json) {
      if (!json) return;
      [json.us, json.ca].forEach(function (s) {
        if (!s || !s.ads || !s.ads.termsByWin || !s.ads.termsByWin.d30) return;
        const d30 = s.ads.termsByWin.d30;
        if (!s.ads.actionTerms) s.ads.actionTerms = d30.actionTerms || [];
        if (!s.ads.asinTerms) s.ads.asinTerms = d30.asinTerms || [];
        if (!s.ads.convTerms) s.ads.convTerms = d30.convTerms || [];
        if (!s.ads.exactNegPool) s.ads.exactNegPool = d30.exactNegPool || [];
        if (!s.ads.wordCloud) s.ads.wordCloud = d30.wordCloud || { queries: [], roots: [] };
      });
    }

    function openBundleIdb() {
      return new Promise(function (resolve) {
        try {
          if (!window.indexedDB) return resolve(null);
          const req = indexedDB.open('gooseops_cache_v1', 1);
          req.onupgradeneeded = function () {
            const db = req.result;
            if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
          };
          req.onsuccess = function () { resolve(req.result); };
          req.onerror = function () { resolve(null); };
        } catch (e) { resolve(null); }
      });
    }
    async function idbGetBundle() {
      const db = await openBundleIdb();
      if (!db) return null;
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction('kv', 'readonly');
          const req = tx.objectStore('kv').get('v4_bundle');
          req.onsuccess = function () { resolve(req.result || null); };
          req.onerror = function () { resolve(null); };
        } catch (e) { resolve(null); }
      });
    }
    async function idbSetBundle(json) {
      const db = await openBundleIdb();
      if (!db) return;
      try {
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(json, 'v4_bundle');
      } catch (e) {}
    }

    function applyBundlePayload(json, isAutoSwap, cached, startedAt) {
      hydrateDedupAds(json);
      DATA = json;
      [json.us, json.ca].forEach(function (s) {
        if (!s) return;
        (s.products || []).forEach(function (p) { if (p.asin && p.img && !IMG_MAP[p.asin]) IMG_MAP[p.asin] = p.img; });
        (s.ads && s.ads.byAsin || []).forEach(function (a) { if (a.asin && a.img && !IMG_MAP[a.asin]) IMG_MAP[a.asin] = a.img; });
      });
      if (!isAutoSwap) opsSaver.hydrate(json, cached, startedAt);
      if (json.procurementBoard) {
        applyProcurementBoardPayload(json.procurementBoard);
      }
      if (json.syncMeta) {
        if (json.syncMeta.version) window._syncVersion = Math.max(window._syncVersion, Number(json.syncMeta.version));
        updateSyncUi(json.syncMeta);
      }
    }

    // Silently refresh standalone Procurement Logistics Board every 60s while viewing Inventory/Logistics
    if (!window._pbAutoTimer) {
      window._pbAutoTimer = setInterval(function () {
        if (S.tab === 'inventory' && !isUserEditingInput() && !S.pb.syncing && !S.pb.cfgOpen) {
          syncProcurementBoard(true);
        }
      }, 60000);
    }

    function isUserEditingInput() {
      const ae = document.activeElement;
      if (!ae) return false;
      const tag = (ae.tagName || '').toUpperCase();
      return (tag === 'INPUT' || tag === 'TEXTAREA') && ae.type !== 'checkbox' && ae.type !== 'radio';
    }

    function scheduleSyncPoll(ms) {
      if (window._syncPollTimer) clearTimeout(window._syncPollTimer);
      window._syncPollTimer = setTimeout(pollSyncStatus, ms);
    }

    async function pollSyncStatus() {
      try {
        const res = await fetch('/api/sync/status');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const st = await res.json();
        const prevSyncing = Boolean(window._syncMeta && window._syncMeta.syncing);
        updateSyncUi(st);

        if (st.version > window._syncVersion && !st.syncing) {
          const r2 = await fetch('/api/workbench-v4');
          const json = await r2.json();
          if (r2.ok && !json.error) {
            window._syncVersion = st.version;
            applyBundlePayload(json, true);
            const clk = fmtSyncClock(st.lastSyncAtMs || json.generatedAt);
            const dur = st.lastSyncDurationSec ? (' · 耗时 ' + st.lastSyncDurationSec + 's') : '';
            const srcTxt = st.warnings?.length ? '⚠️ 部分数据未更新，请查看顶部提醒' : st.lastSyncSource === 'manual' ? '✅ 已刷新最新领星数据' : '✅ 后台已自动更新领星数据';
            if (isUserEditingInput()) {
              window._pendingAutoRender = true;
              toast(srcTxt + '（' + clk + '），输入完成后自动刷新视图');
            } else {
              render();
              toast(srcTxt + '（' + clk + dur + '）');
            }
          }
        } else if (prevSyncing && !st.syncing && st.lastSyncError) {
          toast('⚠️ 后台同步失败：' + st.lastSyncError);
        }
        scheduleSyncPoll(st.syncing ? 2500 : 15000);
      } catch (e) {
        scheduleSyncPoll(20000);
      }
    }

    document.addEventListener('focusout', function () {
      if (window._pendingAutoRender) {
        window._pendingAutoRender = false;
        setTimeout(function () { if (!isUserEditingInput()) render(); }, 120);
      }
    });

    async function triggerManualSync() {
      if (!DATA) { return loadLive(true); }
      try {
        const res = await fetch('/api/sync/trigger', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ forceAll: true }),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) {
          toast('同步启动失败：' + (json.error || res.status));
          return false;
        }
        if (json.status) updateSyncUi(json.status);
        toast('⏳ 已在后台启动领星同步，可继续操作页面，完成后自动更新');
        scheduleSyncPoll(2000);
      } catch (err) {
        toast('触发同步失败：' + (err.message || err));
        return false;
      }
    }

    async function setAutoSyncOption(val) {
      const mins = Number(val);
      const enabled = mins > 0;
      const body = enabled ? { enabled: true, intervalMinutes: mins } : { enabled: false };
      try {
        const res = await fetch('/api/sync/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error || '设置失败');
        if (json.status) updateSyncUi(json.status);
        toast(enabled ? ('✅ 已开启后台自动同步：每 ' + mins + ' 分钟拉取一次领星') : '⏸ 已暂停自动拉取（可随时点「立即同步」或重新开启）');
      } catch (err) {
        toast('保存自动同步设置失败：' + (err.message || err));
      }
    }

    async function loadLive(forceRefresh) {
      const startedAt = opsSaver.generation;
      const btn = document.getElementById('btnRefresh');
      const badge = document.getElementById('syncBadge');
      if (btn) { btn.disabled = true; btn.textContent = forceRefresh ? '正在拉取 4 家店铺' : '更新中…'; }
      if (!DATA && !forceRefresh) {
        const cached = await idbGetBundle();
        if (cached && cached.us) {
          applyBundlePayload(cached, false, true, startedAt);
          render();
          if (badge) badge.textContent = '⚡ 秒开缓存 · 校对中...';
        }
      }
      if (!DATA) {
        document.getElementById('app').innerHTML = '<div class="card c-pad empty"><b>⏳ 正在连接领星工作台数据...</b>首次加载完成后会自动缓存到本机浏览器，下次手机打开秒开。</div>';
      }
      try {
        const res = await fetch('/api/workbench-v4' + (forceRefresh ? '?refresh=1' : ''));
        const json = await res.json();
        if (json.code === 'OPS_UNREADABLE' || json.code === 'SYNC_INCOMPLETE') {
          if (badge) { badge.className = 'tag tag-dg'; badge.textContent = json.code === 'SYNC_INCOMPLETE' ? '同步未完成' : '运营记录异常'; }
          if (DATA) toast(json.error);
          else document.getElementById('app').innerHTML = '<div class="card c-pad td">' + esc(json.error) + '</div>';
          return;
        }
        if (!res.ok || json.error) throw new Error(json.error || ('HTTP ' + res.status));
        const prevGen = DATA && DATA.generatedAt;
        const previousOpsRevision = DATA && DATA.opsRevision;
        applyBundlePayload(json, false, false, startedAt);
        idbSetBundle(json);
        if (!json.syncMeta && badge) {
          const ts = json.generatedAt ? fmtSyncClock(json.generatedAt) : '';
          badge.textContent = (json.fromCache ? '本地缓存 · ' : '实时同步 · ') + ts;
        }
        if (!prevGen || prevGen !== json.generatedAt || forceRefresh || json.opsRevision !== previousOpsRevision) {
          render();
        }
        if (forceRefresh) toast('✅ 已实时刷新领星 4 店铺最新数据');
        scheduleSyncPoll(json.syncMeta && json.syncMeta.syncing ? 2500 : 12000);
      } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        if (badge) { badge.className = 'tag tag-dg'; badge.textContent = '同步失败'; }
        if (!DATA) {
          document.getElementById('app').innerHTML = '<div class="card c-pad" style="max-width:620px;margin:24px auto"><div class="b" style="font-size:16px">🔑 首次连接领星 OpenMCP（直接在这里填，无需记事本）</div><div class="sub" style="margin-top:6px">' + esc(msg) + '</div><div class="row-w" style="margin-top:14px"><input id="keyInp" type="password" class="ctl" style="flex:1;min-width:260px" placeholder="粘贴你的 LINGXING_MCP_KEY ..." /><button class="btn btn-p" onclick="saveKeyAndLoad()">保存并立刻拉取数据</button></div><div class="sub" style="margin-top:8px">Key 仅保存在你本机目录的 .env 文件中，下次启动自动读取并每 30 分钟后台自动更新。</div></div>';
        } else {
          toast('⚠️ 拉取最新数据失败，当前展示本地缓存：' + msg);
        }
      } finally {
        if (btn && !(window._syncMeta && window._syncMeta.syncing)) {
          btn.disabled = false;
          btn.textContent = '立即同步';
        }
      }
    }
    async function saveKeyAndLoad() {
      const el = document.getElementById('keyInp');
      const apiKey = (el ? el.value : '').trim();
      if (!apiKey) { toast('请先粘贴领星 MCP Key'); return; }
      const r = await fetch('/api/save-key', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiKey }) });
      const j = await r.json();
      if (!r.ok || !j.ok) { toast(j.error || '保存失败'); return; }
      toast('✅ Key 已保存到本地 .env，正在拉取领星数据...');
      loadLive(true);
    }
    loadLive(false);
