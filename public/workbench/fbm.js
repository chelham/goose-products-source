    // ==================== 9B. FBM LAST-MILE LOGISTICS ANOMALY TRACKER & GENTLE EMAIL TEMPLATES ====================
    async function parseJsonSafe(res) {
      const raw = await res.text();
      try { return raw ? JSON.parse(raw) : null; } catch (e) { return { ok: false, error: '服务返回非 JSON (HTTP ' + res.status + ')' }; }
    }

    async function loadFbmAnomalies(silent) {
      S.fbm.error = '';
      if (!silent) { S.fbm.loading = true; render(); }
      try {
        const res = await fetch('/api/fbm-anomalies');
        const json = await parseJsonSafe(res);
        if (!res.ok || !json || !json.ok) throw new Error((json && json.error) || ('HTTP ' + res.status));
        S.fbm.data = json;
        if (DATA) {
          DATA.fbmAnomalies = json;
          DATA.fbmAnomalySummary = { lastSyncAt: json.lastSyncAt, counts: json.counts };
        }
      } catch (err) {
        S.fbm.error = err.message || String(err);
        if (!silent) toast('加载 FBM 物流异常失败：' + S.fbm.error);
      } finally {
        S.fbm.loading = false;
        render();
      }
    }

    async function syncFbmAnomalies(forceDetail) {
      if (S.fbm.syncing) return;
      S.fbm.syncing = true;
      S.fbm.error = '';
      render();
      try {
        const res = await fetch('/api/fbm-anomalies/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ forceDetail: Boolean(forceDetail) }),
        });
        const json = await parseJsonSafe(res);
        if (!res.ok || !json || !json.ok) throw new Error((json && json.error) || ('HTTP ' + res.status));
        S.fbm.data = json;
        if (DATA) {
          DATA.fbmAnomalies = json;
          DATA.fbmAnomalySummary = { lastSyncAt: json.lastSyncAt, counts: json.counts };
        }
        const c = json.counts || {};
        toast('✅ 已同步领星 FBM 物流：活跃 ' + (c.activeTotal || 0) + ' 单（待售后 ' + (c.needsAction || 0) + ' 单 · 历史留存 ' + (c.archivedTotal || 0) + ' 单）');
      } catch (err) {
        toast('抓取领星 FBM 物流异常失败：' + (err.message || err));
      } finally {
        S.fbm.syncing = false;
        render();
      }
    }

    async function updateFbmRecord(key, patch, silentToast) {
      try {
        const res = await fetch('/api/fbm-anomalies/update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(Object.assign({ key: key }, patch)),
        });
        const json = await parseJsonSafe(res);
        if (!res.ok || !json || !json.ok) throw new Error((json && json.error) || '保存失败');
        if (json.payload) {
          S.fbm.data = json.payload;
          if (DATA) {
            DATA.fbmAnomalies = json.payload;
            DATA.fbmAnomalySummary = { lastSyncAt: json.payload.lastSyncAt, counts: json.payload.counts };
          }
        }
        if (!silentToast) toast('✅ 已保存售后进度');
        render();
        if (S.fbm.mailKey === key) rFbmMailDrawer();
      } catch (err) {
        toast('保存失败：' + (err.message || err));
      }
    }

    function fillFbmEmailClient(rec, tplId) {
      const tpls = (S.fbm.data && S.fbm.data.templates) || {};
      const tpl = tpls[tplId] || tpls[rec && rec.scenario] || tpls.general_check;
      if (!tpl) return { templateId: '', templateName: '', cnSummary: '', subject: '', body: '' };
      const fn = (rec && rec.buyerFirstName) || '';
      const greeting = fn ? ('Hi ' + fn + ',') : 'Hello,';
      const orderId = (rec && rec.platformNo) || '[Order ID]';
      const trackingNo = (rec && rec.queryNo) || '[Tracking Number]';
      const rawCarrier = (rec && rec.lastMileCarrier) || '';
      const cName = rawCarrier && !/^(递四方|4PX)/i.test(rawCarrier) ? rawCarrier : '';
      const cBits = [rec && rec.carrierPhone, rec && rec.carrierEmail].filter(Boolean);
      let carrierContact = 'the local carrier';
      if (cName && cBits.length) carrierContact = cName + ' (' + cBits.join(' / ') + ')';
      else if (cName) carrierContact = cName;
      else if (cBits.length) carrierContact = 'the local carrier (' + cBits.join(' / ') + ')';
      const loc = (rec && rec.lastLocation) ? String(rec.lastLocation).trim() : '';
      const locationPhrase = loc ? (' (' + loc + ')') : '';
      const sub = function (s) {
        return String(s || '')
          .replace(/\{\{greeting\}\}/g, greeting)
          .replace(/\{\{orderId\}\}/g, orderId)
          .replace(/\{\{trackingNo\}\}/g, trackingNo)
          .replace(/\{\{carrierContact\}\}/g, carrierContact)
          .replace(/\{\{locationPhrase\}\}/g, locationPhrase);
      };
      return {
        templateId: tpl.id,
        templateName: tpl.name,
        cnSummary: tpl.cnSummary || '',
        subject: sub(tpl.subject),
        body: sub(tpl.body),
      };
    }

    function openFbmMailDrawer(key, tplId) {
      if (!S.fbm.data) return;
      const rec = (S.fbm.data.records || []).find(function (r) { return r.key === key; });
      if (!rec) return;
      S.fbm.mailKey = key;
      const tpls = S.fbm.data.templates || {};
      S.fbm.mailTpl = tplId || (tpls[rec.scenario] ? rec.scenario : 'general_check');
      rFbmMailDrawer();
      document.getElementById('fbmMailDrawer').classList.add('open');
    }

    function closeFbmMailDrawer() {
      document.getElementById('fbmMailDrawer').classList.remove('open');
      S.fbm.mailKey = '';
    }

    function selectFbmMailTpl(tplId) {
      S.fbm.mailTpl = tplId;
      rFbmMailDrawer();
    }

    function copyFbmMailSubject() {
      const el = document.getElementById('fbmMailSubj');
      if (!el) return;
      copyTxt(el.value, '邮件标题');
    }

    function copyFbmMailBody(markEmailed) {
      const el = document.getElementById('fbmMailTxt');
      if (!el) return;
      copyTxt(el.value, '邮件正文');
      if (markEmailed && S.fbm.mailKey) {
        updateFbmRecord(S.fbm.mailKey, { markEmailed: true }, true);
        toast('✅ 已复制邮件正文，并标记为「已发邮件」');
      }
    }

    function rFbmMailDrawer() {
      const titleEl = document.getElementById('fbmMailTitle');
      const bodyEl = document.getElementById('fbmMailBody');
      if (!titleEl || !bodyEl || !S.fbm.data) return;
      const rec = (S.fbm.data.records || []).find(function (r) { return r.key === S.fbm.mailKey; });
      if (!rec) { bodyEl.innerHTML = '<div class="empty">未找到记录</div>'; return; }
      const tpls = S.fbm.data.templates || {};
      const rendered = fillFbmEmailClient(rec, S.fbm.mailTpl);
      const wordCnt = (rendered.body || '').trim().split(/\s+/).filter(Boolean).length;
      const scMeta = (S.fbm.data.scenarios && S.fbm.data.scenarios[rec.scenario]) || {};
      const skuStr = (rec.items || []).map(function (it) { return (it.sku || it.msku) + '×' + (it.qty || 1); }).join(' · ') || '—';

      titleEl.textContent = rec.platformNo + ' · ' + (rec.buyerName || '买家') + ' (' + (rec.storeName || rec.site) + ')';

      const ctxCard = '<div class="card c-pad" style="background:var(--bg);margin-bottom:12px">'
        + '<div class="row-w" style="justify-content:space-between;gap:8px;margin-bottom:8px">'
        + '<div class="row-w" style="gap:6px">'
        + '<span class="tag ' + (scMeta.tag || 'tag-wn') + '">' + esc(rec.scenarioLabel || rec.scenario) + '</span>'
        + '<span class="tag tag-n">' + esc(rec.lingxingStatusName || '') + '</span>'
        + (rec.stayedDays > 0 ? '<span class="tag ' + (rec.stayedDays >= 3 ? 'tag-dg' : 'tag-wn') + '">滞留 ' + rec.stayedDays + '天</span>' : '')
        + '</div>'
        + '<div class="row-w" style="gap:6px">'
        + '<button class="btn btn-sm" onclick="copyTxt(\'' + jsq(rec.platformNo) + '\',\'订单号\')">复制订单号</button>'
        + (rec.queryNo ? '<button class="btn btn-sm" onclick="copyTxt(\'' + jsq(rec.queryNo) + '\',\'物流单号\')">复制单号</button>' : '')
        + (rec.buyerEmail ? '<button class="btn btn-sm" onclick="copyTxt(\'' + jsq(rec.buyerEmail) + '\',\'买家邮箱\')">复制邮箱</button>' : '')
        + '</div></div>'
        + '<div class="sub" style="line-height:1.7;color:var(--ink)">'
        + '<b>商品：</b>' + esc(skuStr) + (rec.orderTotalAmount ? (' · <b>' + esc((rec.currency || '$') + rec.orderTotalAmount) + '</b>') : '')
        + '<br/><b>物流单号：</b><span style="font-family:monospace">' + esc(rec.queryNo || '—') + '</span>'
        + (rec.lastMileCarrier ? (' · <b>尾程：</b>' + esc(rec.lastMileCarrier)) : '')
        + (rec.carrierPhone ? (' · 📞 ' + esc(rec.carrierPhone)) : '')
        + (rec.carrierEmail ? (' · 📧 ' + esc(rec.carrierEmail)) : '')
        + (rec.lastLocation ? (' · 📍 ' + esc(rec.lastLocation)) : '')
        + '<br/><b>最新轨迹 (' + esc(rec.lastEventAt || '—') + ')：</b><span style="color:var(--dg)">' + esc(rec.lastEventDesc || '—') + '</span>'
        + '</div></div>';

      const tplOrder = ['no_access', 'delivery_failed_retry', 'awaiting_pickup', 'disposed_or_invalid_address', 'returned_to_sender', 'transit_delay_stalled', 'general_check'];
      const tplPills = '<div style="margin-bottom:10px"><div class="sub" style="margin-bottom:6px">选择适用场景模版（已按当前轨迹自动匹配，可随时切换）：</div><div class="pills">'
        + tplOrder.filter(function (id) { return Boolean(tpls[id]); }).map(function (id) {
          const t = tpls[id];
          const isCur = rendered.templateId === id;
          const isMatch = rec.scenario === id;
          return '<button class="pill ' + (isCur ? 'on-ac' : '') + '" onclick="selectFbmMailTpl(\'' + id + '\')">'
            + esc(t.name) + (isMatch ? ' ★' : '') + '</button>';
        }).join('') + '</div></div>';

      const hintBar = '<div class="card c-pad" style="background:#F0FDF9;border-color:#99F6E4;padding:10px 12px;margin-bottom:12px">'
        + '<div style="font-size:12.5px;color:#0F766E"><b>💬 模版意图：</b>' + esc(rendered.cnSummary) + ' <span class="sub">（约 ' + wordCnt + ' 词 · 语气缓和简短 · 符合亚马逊站内信规范）</span></div>'
        + '</div>';

      const editor = '<div class="stack" style="gap:10px">'
        + '<div><div class="row-w" style="justify-content:space-between;margin-bottom:4px"><label class="b" style="font-size:12.5px">邮件标题 (Subject)</label><button class="btn btn-sm btn-ghost" onclick="copyFbmMailSubject()">📋 复制标题</button></div>'
        + '<input id="fbmMailSubj" class="ctl" style="width:100%;font-family:inherit" value="' + esc(rendered.subject) + '" /></div>'
        + '<div><div class="row-w" style="justify-content:space-between;margin-bottom:4px"><label class="b" style="font-size:12.5px">邮件正文 (可自由微调后复制)</label><span class="sub">词数约 ' + wordCnt + ' 词</span></div>'
        + '<textarea id="fbmMailTxt" class="ctl" style="width:100%;min-height:220px;line-height:1.6;font-family:inherit;white-space:pre-wrap;padding:10px 12px">' + esc(rendered.body) + '</textarea></div>'
        + '<div class="row-w" style="justify-content:space-between;gap:8px;flex-wrap:wrap">'
        + '<div class="row-w" style="gap:6px">'
        + '<button class="btn btn-p" onclick="copyFbmMailBody(true)">✅ 复制正文并标为「已发邮件」</button>'
        + '<button class="btn" onclick="copyFbmMailBody(false)">📋 仅复制正文</button>'
        + '</div>'
        + '<div class="row-w" style="gap:6px">'
        + '<button class="btn btn-sm btn-soft" onclick="updateFbmRecord(\'' + jsq(rec.key) + '\',{handleStatus:\'reshipped\'})">📦 标为已补发</button>'
        + '<button class="btn btn-sm" onclick="updateFbmRecord(\'' + jsq(rec.key) + '\',{handleStatus:\'refunded\'})">💸 标为已退款</button>'
        + '<button class="btn btn-sm" onclick="updateFbmRecord(\'' + jsq(rec.key) + '\',{handleStatus:\'resolved\'})">✓ 已完结</button>'
        + '</div></div></div>';

      const noteBox = '<div class="card c-pad" style="margin-top:12px;background:var(--bg)">'
        + '<div class="b" style="font-size:12.5px;margin-bottom:6px">📝 售后处理备注（持久保存，领星签收后仍留档）</div>'
        + '<div class="row-w" style="gap:8px">'
        + '<input id="fbmDrawerNote" class="ctl" style="flex:1" placeholder="例：12/28已发邮件请买家核对地址 / 买家回复要求补发..." value="' + esc(rec.handleNote || '') + '" onkeydown="if(event.key===\'Enter\') updateFbmRecord(\'' + jsq(rec.key) + '\',{handleNote:this.value})" />'
        + '<button class="btn btn-sm btn-p" onclick="updateFbmRecord(\'' + jsq(rec.key) + '\',{handleNote:document.getElementById(\'fbmDrawerNote\').value})">保存备注</button>'
        + '</div>'
        + (rec.emailedAt ? ('<div class="sub" style="margin-top:6px">最近标记发邮件时间：' + esc(fmtSyncClock(rec.emailedAt)) + '</div>') : '')
        + '</div>';

      bodyEl.innerHTML = ctxCard + tplPills + hintBar + editor + noteBox;
    }

    function getFilteredFbmRecords() {
      const data = S.fbm.data;
      if (!data || !Array.isArray(data.records)) return [];
      const f = S.fbm;
      const q = (f.q || '').trim().toLowerCase();
      return data.records.filter(function (r) {
        if (f.site !== 'ALL' && r.site && r.site !== f.site) return false;
        // Scope filter
        if (f.scope === 'needs_action') {
          if (!r.activeInLingxing) return false;
          if (!r.needsAction) return false;
          if (['resolved', 'refunded', 'reshipped'].includes(r.handleStatus) && f.handle === 'all') return false;
        } else if (f.scope === 'active_all') {
          if (!r.activeInLingxing) return false;
        } else if (f.scope === 's7') {
          if (!r.activeInLingxing || r.lingxingStatus !== 7) return false;
        } else if (f.scope === 's6') {
          if (!r.activeInLingxing || r.lingxingStatus !== 6) return false;
        } else if (f.scope === 's4') {
          if (!r.activeInLingxing || r.lingxingStatus !== 4) return false;
        } else if (f.scope === 'archived') {
          if (r.activeInLingxing) return false;
        }
        if (f.shop !== 'all' && r.shopGroup !== f.shop) return false;
        if (f.scenario !== 'all' && r.scenario !== f.scenario) return false;
        if (f.handle !== 'all' && r.handleStatus !== f.handle) return false;
        if (q) {
          const skuTxt = (r.items || []).map(function (it) { return (it.sku || '') + ' ' + (it.msku || '') + ' ' + (it.asin || '') + ' ' + (it.productName || ''); }).join(' ');
          const hay = [r.platformNo, r.orderNo, r.queryNo, r.buyerName, r.buyerEmail, r.storeName, r.lastMileCarrier, r.lastLocation, r.lastEventDesc, r.scenarioLabel, r.handleNote, skuTxt].join(' ').toLowerCase();
          if (hay.indexOf(q) === -1) return false;
        }
        return true;
      });
    }

    async function exportFbmAnomaliesCsv() {
      const rows = getFilteredFbmRecords();
      if (!rows.length) { toast('当前筛选下无记录可导出'); return; }
      try {
        const res = await fetch('/api/export/csv', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'fbm_anomalies', rows: rows }),
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'fbm-logistics-anomalies-' + todayStr() + '.csv';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        toast('✅ 已导出 ' + rows.length + ' 条 FBM 物流异常记录');
      } catch (err) {
        toast('导出失败：' + (err.message || err));
      }
    }

    function rFbmAnomaly() {
      const f = S.fbm;
      if (!f.data && DATA && DATA.fbmAnomalies && DATA.fbmAnomalies.ok) {
        f.data = DATA.fbmAnomalies;
      }
      if (!f.data && !f.loading) {
        if (f.error) {
          return '<div class="card c-pad empty"><b class="td">⚠️ 加载 FBM 物流异常失败</b><div class="sub" style="margin-top:6px">' + esc(f.error) + '</div><div style="margin-top:10px"><button class="btn btn-p btn-sm" onclick="loadFbmAnomalies(false)">🔄 重新加载</button></div></div>';
        }
        setTimeout(function () { loadFbmAnomalies(false); }, 0);
        return '<div class="card c-pad empty"><b>⏳ 正在加载 FBM 尾程物流异常数据...</b></div>';
      }
      if (f.loading && !f.data) {
        return '<div class="card c-pad empty"><b>⏳ 正在读取领星 FBM 异常记录...</b></div>';
      }
      const data = f.data || { counts: {}, records: [], scenarios: {}, handleStatuses: [], templates: {}, statusTotals: {} };
      const allRecs = data.records || [];
      const siteRecs = allRecs.filter(function (r) { return f.site === 'ALL' || !r.site || r.site === f.site; });
      const siteActive = siteRecs.filter(function (r) { return r.activeInLingxing; });
      const siteArchived = siteRecs.filter(function (r) { return !r.activeInLingxing; });
      const siteNeed = siteActive.filter(function (r) { return r.needsAction && !['resolved', 'refunded', 'reshipped'].includes(r.handleStatus); });
      const cntS7 = siteActive.filter(function (r) { return r.lingxingStatus === 7; }).length;
      const cntS6 = siteActive.filter(function (r) { return r.lingxingStatus === 6; }).length;
      const cntS4 = siteActive.filter(function (r) { return r.lingxingStatus === 4; }).length;
      const cntS4Real = siteActive.filter(function (r) { return r.lingxingStatus === 4 && r.needsAction; }).length;
      const cntS4Ofd = cntS4 - cntS4Real;

      const syncTimeTxt = data.lastSyncAt ? fmtSyncClock(data.lastSyncAt) : '尚未抓取';
      const siteLabel = f.site === 'ALL' ? '美加双站' : (f.site + ' 站');

      // 1. Top KPI strip + action bar
      const kpiStrip = '<div class="card c-pad">'
        + '<div class="row-w" style="justify-content:space-between;gap:10px;margin-bottom:12px;flex-wrap:wrap">'
        + '<div><div class="b" style="font-size:15px">📮 FBM 尾程物流异常总览 <span class="tag tag-ac" style="margin-left:6px">' + esc(siteLabel) + '</span></div>'
        + '<div class="sub" style="margin-top:2px">抓取领星 FBM「物流异常 / 投递失败 / 到达待取」全量明细 + 订单 SKU/金额/买家邮箱 · 最近抓取：<b>' + esc(syncTimeTxt) + '</b>（历史异常签收后仍永久归档留存）</div></div>'
        + '<div class="row-w" style="gap:8px;flex-wrap:wrap">'
        + '<button class="btn btn-p btn-sm" ' + (f.syncing ? 'disabled' : '') + ' onclick="syncFbmAnomalies(false)">' + (f.syncing ? '⏳ 正在抓取领星轨迹...' : '⚡ 立即抓取领星最新异常') + '</button>'
        + '<button class="btn btn-sm btn-soft" onclick="S.fbm.tplGuideOpen=!S.fbm.tplGuideOpen;render()">' + (f.tplGuideOpen ? '收起邮件模版库 ▲' : '✉️ 邮件模版库 (' + Object.keys(data.templates || {}).length + ')') + '</button>'
        + '<button class="btn btn-sm" onclick="exportFbmAnomaliesCsv()">📥 导出 CSV</button>'
        + '</div></div>'
        + '<div class="brief-stats" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px">'
        + '<div class="bstat" style="border:1px solid ' + (f.scope === 'needs_action' ? '#DC2626' : 'var(--line)') + ';border-radius:10px;padding:10px 12px;background:' + (f.scope === 'needs_action' ? '#FEF2F2' : '#fff') + '" onclick="S.fbm.scope=\'needs_action\';S.fbm.scenario=\'all\';render()">'
        + '<div class="bstat-l">🔴 需售后处理</div><div class="bstat-v tnum td">' + siteNeed.length + '<span class="sub" style="margin-left:4px">单</span></div><div class="sub">已排除正常派送与已补投签收</div></div>'
        + '<div class="bstat" style="border:1px solid ' + (f.scope === 's7' ? '#D97706' : 'var(--line)') + ';border-radius:10px;padding:10px 12px;background:' + (f.scope === 's7' ? '#FFFBEB' : '#fff') + '" onclick="S.fbm.scope=\'s7\';S.fbm.scenario=\'all\';render()">'
        + '<div class="bstat-l">⚠️ 领星·物流异常 (7)</div><div class="bstat-v tnum ' + (cntS7 > 0 ? 'td' : '') + '">' + cntS7 + '<span class="sub" style="margin-left:4px">单</span></div><div class="sub">含门禁受限/退件/异常后妥投</div></div>'
        + '<div class="bstat" style="border:1px solid ' + (f.scope === 's6' ? '#DC2626' : 'var(--line)') + ';border-radius:10px;padding:10px 12px;background:' + (f.scope === 's6' ? '#FEF2F2' : '#fff') + '" onclick="S.fbm.scope=\'s6\';S.fbm.scenario=\'all\';render()">'
        + '<div class="bstat-l">❌ 领星·投递失败 (6)</div><div class="bstat-v tnum ' + (cntS6 > 0 ? 'td' : '') + '">' + cntS6 + '<span class="sub" style="margin-left:4px">单</span></div><div class="sub">地址无效/销毁/重派失败</div></div>'
        + '<div class="bstat" style="border:1px solid ' + (f.scope === 's4' ? '#0D7A6F' : 'var(--line)') + ';border-radius:10px;padding:10px 12px;background:' + (f.scope === 's4' ? '#F0FDF9' : '#fff') + ';overflow:hidden" onclick="S.fbm.scope=\'s4\';S.fbm.scenario=\'all\';render()">'
        + '<div class="bstat-l">📬 领星·到达待取 (4)</div><div class="bstat-v tnum" style="color:#D97706">' + cntS4 + '<span class="sub" style="margin-left:4px">单</span></div><div class="sub">真待取/滞留 ' + cntS4Real + ' · 派送中 ' + cntS4Ofd + '</div></div>'
        + '<div class="bstat" style="border:1px solid ' + (f.scope === 'archived' ? '#475569' : 'var(--line)') + ';border-radius:10px;padding:10px 12px;background:' + (f.scope === 'archived' ? '#F8FAFC' : '#fff') + '" onclick="S.fbm.scope=\'archived\';S.fbm.scenario=\'all\';render()">'
        + '<div class="bstat-l">🗂 历史归档留存</div><div class="bstat-v tnum tt">' + siteArchived.length + '<span class="sub" style="margin-left:4px">单</span></div><div class="sub">已签收离开异常仍保留信息</div></div>'
        + '</div></div>';

      // Optional collapsible Template Reference Guide
      let tplGuideHtml = '';
      if (f.tplGuideOpen) {
        const tpls = data.templates || {};
        const orderIds = ['no_access', 'delivery_failed_retry', 'awaiting_pickup', 'disposed_or_invalid_address', 'returned_to_sender', 'transit_delay_stalled', 'general_check'];
        tplGuideHtml = '<div class="card c-pad"><div class="c-head" style="padding:0 0 10px 0;margin-bottom:12px"><h2>✉️ FBM 尾程异常 · 温和精简售后邮件模版库 <span class="sub">(每封 55~75 词 · 语气柔和 · 在下方订单行点「✉️ 售后邮件」会自动替换姓名/订单号/单号/尾程电话)</span></h2><button class="btn btn-sm btn-ghost" onclick="S.fbm.tplGuideOpen=false;render()">收起</button></div>'
          + '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px">'
          + orderIds.filter(function (id) { return Boolean(tpls[id]); }).map(function (id) {
            const t = tpls[id];
            return '<div class="card c-pad" style="background:var(--bg);padding:12px">'
              + '<div class="row-w" style="justify-content:space-between;margin-bottom:6px"><b style="font-size:13px">' + esc(t.name) + '</b><button class="btn btn-sm" onclick="copyTxt(\'' + jsq(t.body) + '\',\'' + jsq(t.name + ' 模版') + '\')">复制原模版</button></div>'
              + '<div class="sub" style="color:#0F766E;margin-bottom:6px">' + esc(t.cnSummary || '') + '</div>'
              + '<div class="sub" style="margin-bottom:4px"><b>Subject:</b> ' + esc(t.subject) + '</div>'
              + '<pre style="margin:0;white-space:pre-wrap;font-family:inherit;font-size:12px;line-height:1.55;background:#fff;border:1px solid var(--line);border-radius:8px;padding:8px 10px;color:var(--ink)">' + esc(t.body) + '</pre>'
              + '</div>';
          }).join('') + '</div></div>';
      }

      // 2. Filter panel
      const scenarioCounts = {};
      siteActive.forEach(function (r) { scenarioCounts[r.scenario] = (scenarioCounts[r.scenario] || 0) + 1; });
      const scenOrder = ['no_access', 'delivery_failed_retry', 'disposed_or_invalid_address', 'returned_to_sender', 'awaiting_pickup', 'transit_delay_stalled', 'out_for_delivery', 'delivered_after_exception'];

      const filterBar = '<div class="filter-panel">'
        + '<div class="fp-row">'
        + '<span class="fp-lbl" style="white-space:nowrap">状态范围</span>'
        + '<div class="pills">'
        + '<button class="pill ' + (f.scope === 'needs_action' ? 'on-ac' : '') + '" onclick="S.fbm.scope=\'needs_action\';render()">🔴 需售后处理 <span class="pcnt">' + siteNeed.length + '</span></button>'
        + '<button class="pill ' + (f.scope === 'active_all' ? 'on-ac' : '') + '" onclick="S.fbm.scope=\'active_all\';render()">📋 全部活跃 <span class="pcnt">' + siteActive.length + '</span></button>'
        + '<button class="pill ' + (f.scope === 's7' ? 'on-ac' : '') + '" onclick="S.fbm.scope=\'s7\';render()">⚠️ 物流异常(7) <span class="pcnt">' + cntS7 + '</span></button>'
        + '<button class="pill ' + (f.scope === 's6' ? 'on-ac' : '') + '" onclick="S.fbm.scope=\'s6\';render()">❌ 投递失败(6) <span class="pcnt">' + cntS6 + '</span></button>'
        + '<button class="pill ' + (f.scope === 's4' ? 'on-ac' : '') + '" onclick="S.fbm.scope=\'s4\';render()">📬 到达待取(4) <span class="pcnt">' + cntS4 + '</span></button>'
        + '<button class="pill ' + (f.scope === 'archived' ? 'on-ac' : '') + '" onclick="S.fbm.scope=\'archived\';render()">🗂 历史留存 <span class="pcnt">' + siteArchived.length + '</span></button>'
        + '</div>'
        + '</div>'
        + '<div class="fp-row">'
        + '<span class="fp-lbl" style="white-space:nowrap">站点/店铺</span>'
        + '<div class="pills">'
        + '<button class="pill ' + (f.site === 'ALL' ? 'on-ac' : '') + '" onclick="S.fbm.site=\'ALL\';render()">🌐 双站</button>'
        + '<button class="pill ' + (f.site === 'US' ? 'on-ac' : '') + '" onclick="S.fbm.site=\'US\';render()">🇺🇸 US</button>'
        + '<button class="pill ' + (f.site === 'CA' ? 'on-ac' : '') + '" onclick="S.fbm.site=\'CA\';render()">🇨🇦 CA</button>'
        + '</div>'
        + '<div class="pills" style="margin-left:4px">'
        + '<button class="pill ' + (f.shop === 'all' ? 'on-ac' : '') + '" onclick="S.fbm.shop=\'all\';render()">双店</button>'
        + '<button class="pill ' + (f.shop === 'Giga' ? 'on-ac' : '') + '" onclick="S.fbm.shop=\'Giga\';render()">Giga</button>'
        + '<button class="pill ' + (f.shop === 'InGozen' ? 'on-ac' : '') + '" onclick="S.fbm.shop=\'InGozen\';render()">InGozen</button>'
        + '</div>'
        + '<select class="ctl" style="padding:5px 8px;font-size:12px;margin-left:4px" onchange="S.fbm.handle=this.value;render()">'
        + '<option value="all"' + (f.handle === 'all' ? ' selected' : '') + '>售后进度：全部</option>'
        + (data.handleStatuses || []).map(function (hs) {
          return '<option value="' + hs.id + '"' + (f.handle === hs.id ? ' selected' : '') + '>' + esc(hs.label) + '</option>';
        }).join('')
        + '</select>'
        + '<input class="ctl" data-fk="fbm_q" style="min-width:190px;flex:1;max-width:290px" placeholder="搜订单号 / 单号 / 买家 / SKU / 尾程 / 城市..." value="' + esc(f.q) + '" oncompositionstart="window._ime=true" oncompositionend="window._ime=false;S.fbm.q=this.value;render()" oninput="onSearchInp(function(){S.fbm.q=event.target.value})" />'
        + '</div>'
        + '<div class="fp-row">'
        + '<span class="fp-lbl" style="white-space:nowrap">细分场景</span>'
        + '<div class="pills">'
        + '<button class="pill ' + (f.scenario === 'all' ? 'on-ac' : '') + '" onclick="S.fbm.scenario=\'all\';render()">全部场景</button>'
        + scenOrder.map(function (sid) {
          const cnt = scenarioCounts[sid] || 0;
          if (!cnt && f.scenario !== sid) return '';
          const meta = (data.scenarios && data.scenarios[sid]) || { shortLabel: sid };
          return '<button class="pill ' + (f.scenario === sid ? 'on-ac' : '') + '" onclick="S.fbm.scenario=\'' + sid + '\';if(S.fbm.scope===\'needs_action\'&&(\'' + sid + '\'===\'out_for_delivery\'||\'' + sid + '\'===\'delivered_after_exception\')) S.fbm.scope=\'active_all\';render()">' + esc(meta.shortLabel || meta.label) + ' <span class="pcnt">' + cnt + '</span></button>';
        }).join('')
        + '</div>'
        + '</div></div>';

      // 3. Records table
      const rows = getFilteredFbmRecords();
      const handleOpts = data.handleStatuses || [
        { id: 'pending', label: '待处理', tag: 'tag-dg' },
        { id: 'contacted', label: '已发邮件', tag: 'tag-in' },
        { id: 'watching', label: '观察中', tag: 'tag-wn' },
        { id: 'reshipped', label: '已补发', tag: 'tag-ac' },
        { id: 'refunded', label: '已退款', tag: 'tag-n' },
        { id: 'resolved', label: '已完结', tag: 'tag-ok' },
      ];

      let tblHtml = '';
      if (!allRecs.length) {
        tblHtml = '<div class="card c-pad empty"><b>📭 尚未抓取过领星 FBM 物流异常单号</b><div style="margin-top:8px"><button class="btn btn-p" onclick="syncFbmAnomalies(true)">⚡ 立即从领星抓取最新异常</button></div></div>';
      } else if (!rows.length) {
        tblHtml = '<div class="card c-pad empty"><b>🎉 当前筛选条件下暂无 FBM 物流异常记录</b><div class="sub" style="margin-top:6px">可切换「全部活跃」或「🌐 双站」查看全部单号。</div></div>';
      } else {
        tblHtml = '<div class="card" style="overflow:hidden"><div class="c-head"><h2>📋 FBM 尾程异常跟进明细 <span class="sub">(共 ' + rows.length + ' 单 · 点击「✉️ 售后邮件」自动按该单场景套用温和精简英文模版)</span></h2>'
          + (f.site !== 'ALL' ? '<button class="btn btn-sm btn-ghost" onclick="S.fbm.site=\'ALL\';render()">🌐 切双站看全部 (' + allRecs.filter(function (x) { return x.activeInLingxing; }).length + ')</button>' : '')
          + '</div><div class="tw"><table class="ct" style="table-layout:fixed;width:100%"><thead><tr>'
          + '<th style="width:20%">订单 / 买家 / 商品</th>'
          + '<th style="width:18%">物流单号 / 尾程</th>'
          + '<th style="width:13%">场景 / 滞留</th>'
          + '<th style="width:25%">最新轨迹 &amp; 建议动作</th>'
          + '<th style="width:14%">售后进度 &amp; 备注</th>'
          + '<th style="width:10%">操作</th>'
          + '</tr></thead><tbody>'
          + rows.map(function (r) {
            const scMeta = (data.scenarios && data.scenarios[r.scenario]) || { tag: 'tag-wn', shortLabel: r.scenarioLabel };
            const isExp = Boolean(f.exp[r.key]);
            const isUrgRow = r.activeInLingxing && r.urgency === 'high' && !['resolved', 'refunded', 'reshipped'].includes(r.handleStatus);
            const rowStyle = isUrgRow ? 'background:#FFFBFB;border-left:3px solid #DC2626;' : (!r.activeInLingxing ? 'opacity:.78;background:#FAFAFA;' : '');
            const firstItem = (r.items && r.items[0]) || null;
            const thumb = firstItem && firstItem.picUrl
              ? '<img src="' + esc(firstItem.picUrl) + '" style="width:32px;height:32px;border-radius:6px;object-fit:cover;border:1px solid var(--line);flex-shrink:0" onerror="this.style.display=\'none\'" />'
              : '';
            const skuLines = (r.items || []).map(function (it) {
              return '<b>' + esc(it.sku || it.msku) + '</b>×' + (it.qty || 1);
            }).join(' · ');

            const statusBadgeCls = r.lingxingStatus === 6 ? 'tag-dg' : (r.lingxingStatus === 7 ? 'tag-wn' : 'tag-in');
            const detailCount = (r.trackDetail || []).length;

            let mainTr = '<tr style="' + rowStyle + '">'
              // Col 1: Order / Buyer / SKU
              + '<td style="white-space:normal;word-break:break-word">'
              + '<div class="row-w" style="gap:4px;flex-wrap:wrap">'
              + '<b style="font-family:monospace;font-size:12px;cursor:pointer" title="点击复制亚马逊订单号" onclick="copyTxt(\'' + jsq(r.platformNo) + '\',\'订单号\')">' + esc(r.platformNo) + '</b>'
              + '<span class="tag ' + (r.site === 'CA' ? 'tag-in' : 'tag-ac') + '" style="font-size:10px">' + esc(r.storeName || (r.shopGroup + '-' + r.site)) + '</span>'
              + (!r.activeInLingxing ? '<span class="tag tag-n" style="font-size:10px">已归档</span>' : '')
              + (r.isReturn ? '<span class="tag tag-dg" style="font-size:10px">已退货</span>' : '')
              + '</div>'
              + '<div class="row-w" style="gap:5px;margin-top:4px;font-size:12px;flex-wrap:wrap">'
              + '<span>👤 ' + esc(r.buyerName || '—') + '</span>'
              + (r.orderTotalAmount ? ('<b class="tnum">' + esc((r.currency || '$') + r.orderTotalAmount) + '</b>') : '')
              + (r.buyerEmail ? ('<span class="sub" style="cursor:pointer;color:var(--ac)" title="' + esc(r.buyerEmail) + '" onclick="copyTxt(\'' + jsq(r.buyerEmail) + '\',\'买家站内邮箱\')">📋邮箱</span>') : '')
              + '</div>'
              + '<div style="display:flex;align-items:center;gap:6px;margin-top:5px">' + thumb
              + '<div class="sub" style="line-height:1.4;white-space:normal">'
              + (skuLines || '<span class="sub">SKU 同步中</span>')
              + '<br/>下单 ' + esc(r.purchasedAt || '—') + ' · 发 ' + esc(r.shippedAt ? r.shippedAt.slice(5) : '—')
              + '</div></div></td>'
              // Col 2: Tracking / Carrier
              + '<td style="white-space:normal;word-break:break-word">'
              + '<div class="row-w" style="gap:4px;flex-wrap:wrap">'
              + '<span style="font-family:monospace;font-size:11.5px;font-weight:700;cursor:pointer" title="点击复制物流单号" onclick="copyTxt(\'' + jsq(r.queryNo) + '\',\'物流单号\')">' + esc(r.queryNo || '—') + '</span>'
              + (r.trackingUrl ? ('<a href="' + esc(r.trackingUrl) + '" target="_blank" rel="noopener" class="sub" style="color:var(--ac);text-decoration:none">17TRACK↗</a>') : '')
              + '</div>'
              + '<div class="sub" style="margin-top:3px">' + esc([r.providerName, r.channelName].filter(Boolean).join(' · ') || '—') + '</div>'
              + '<div style="margin-top:4px;display:flex;flex-wrap:wrap;gap:4px;align-items:center">'
              + (r.lastMileCarrier ? ('<span class="tag tag-n" style="font-size:10px">🚚 ' + esc(r.lastMileCarrier) + '</span>') : '')
              + (r.carrierPhone ? ('<span class="sub" style="cursor:pointer;color:var(--ink)" title="点击复制尾程电话" onclick="copyTxt(\'' + jsq(r.carrierPhone) + '\',\'尾程电话\')">📞 ' + esc(r.carrierPhone) + '</span>') : '')
              + '</div>'
              + (r.carrierEmail ? ('<div class="sub" style="margin-top:2px;cursor:pointer" title="点击复制尾程邮箱" onclick="copyTxt(\'' + jsq(r.carrierEmail) + '\',\'尾程邮箱\')">📧 ' + esc(r.carrierEmail) + '</div>') : '')
              + '</td>'
              // Col 3: Scenario & Stayed
              + '<td style="white-space:normal">'
              + '<div style="display:flex;flex-direction:column;gap:4px;align-items:flex-start">'
              + '<span class="tag ' + (scMeta.tag || 'tag-wn') + '">' + esc(scMeta.shortLabel || r.scenarioLabel) + '</span>'
              + '<div class="row-w" style="gap:4px;flex-wrap:wrap">'
              + '<span class="tag ' + statusBadgeCls + '" style="font-size:10px">领星:' + esc(r.lingxingStatusName || r.lingxingStatus) + '</span>'
              + '<span class="tnum ' + (r.stayedDays >= 3 ? 'td b' : 'sub') + '" style="font-size:11.5px;' + (r.stayedDays >= 1 && r.stayedDays < 3 ? 'color:#D97706;font-weight:600;' : '') + '">滞留 ' + (r.stayedDays || 0) + '天</span>'
              + '</div>'
              + (r.lastLocation ? ('<div class="sub" style="white-space:normal">📍 ' + esc(r.lastLocation) + '</div>') : '')
              + '</div></td>'
              // Col 4: Latest event + suggestion + timeline toggle
              + '<td style="white-space:normal;word-break:break-word">'
              + '<div class="sub" style="margin-bottom:2px">' + esc(r.lastEventAt || '—') + (r.lastEventSubStatus ? (' · <span style="font-family:monospace">' + esc(r.lastEventSubStatus) + '</span>') : '') + '</div>'
              + '<div style="font-size:12px;line-height:1.45;color:var(--ink);font-weight:500">' + esc(r.lastEventDesc || '—') + '</div>'
              + '<div class="sub" style="margin-top:4px;color:#0F766E;line-height:1.4">💡 ' + esc(r.suggestedAction || '') + '</div>'
              + (detailCount > 0 ? ('<div style="margin-top:5px"><button class="btn btn-sm btn-ghost" style="padding:2px 7px;font-size:11px" onclick="S.fbm.exp[\'' + jsq(r.key) + '\']=!S.fbm.exp[\'' + jsq(r.key) + '\'];render()">' + (isExp ? '收起历史轨迹 ▲' : ('📜 展开历史轨迹 (' + detailCount + '条) ▼')) + '</button></div>') : '')
              + '</td>'
              // Col 5: Handle status & note
              + '<td>'
              + '<select class="ctl" style="width:100%;padding:4px 7px;font-size:12px;margin-bottom:5px" onchange="updateFbmRecord(\'' + jsq(r.key) + '\',{handleStatus:this.value})">'
              + handleOpts.map(function (hs) {
                return '<option value="' + hs.id + '"' + (r.handleStatus === hs.id ? ' selected' : '') + '>' + esc(hs.label) + '</option>';
              }).join('')
              + '</select>'
              + '<input class="ctl" style="width:100%;padding:4px 7px;font-size:11.5px" placeholder="售后备注 (回车保存)..." value="' + esc(r.handleNote || '') + '" onkeydown="if(event.key===\'Enter\'){this.blur()}" onblur="if(this.value!==\'' + jsq(r.handleNote || '') + '\') updateFbmRecord(\'' + jsq(r.key) + '\',{handleNote:this.value})" />'
              + (r.emailedAt ? ('<div class="sub" style="margin-top:3px;color:var(--ac)">✉️ 已发邮 ' + esc(fmtSyncClock(r.emailedAt)) + '</div>') : '')
              + '</td>'
              // Col 6: Actions
              + '<td><div style="display:flex;flex-direction:column;gap:5px">'
              + '<button class="btn btn-sm ' + (r.needsAction ? 'btn-p' : 'btn-soft') + '" onclick="openFbmMailDrawer(\'' + jsq(r.key) + '\')">✉️ 售后邮件</button>'
              + (r.handleStatus !== 'resolved'
                ? '<button class="btn btn-sm btn-ghost" onclick="updateFbmRecord(\'' + jsq(r.key) + '\',{handleStatus:\'resolved\'})">✓ 标为完结</button>'
                : '<button class="btn btn-sm btn-ghost" onclick="updateFbmRecord(\'' + jsq(r.key) + '\',{handleStatus:\'pending\'})">↩ 恢复待办</button>')
              + '</div></td></tr>';

            if (isExp && detailCount > 0) {
              mainTr += '<tr style="background:#F8FAFC"><td colspan="6" style="padding:10px 14px;white-space:normal">'
                + '<div class="b" style="font-size:12px;margin-bottom:6px">📜 完整历史轨迹（保留有效节点 · ' + esc(r.queryNo) + '）</div>'
                + '<div style="max-height:220px;overflow:auto;display:flex;flex-direction:column;gap:4px;font-size:12px">'
                + (r.trackDetail || []).map(function (ev, idx) {
                  return '<div style="display:flex;gap:10px;padding:4px 8px;border-radius:6px;background:' + (idx === 0 ? '#FEF2F2' : '#fff') + ';border:1px solid var(--line)">'
                    + '<span class="tnum sub" style="min-width:132px;flex-shrink:0">' + esc(ev.time || '—') + '</span>'
                    + '<span class="sub" style="min-width:120px;flex-shrink:0">' + esc(ev.loc || '—') + '</span>'
                    + '<span style="flex:1;color:' + (idx === 0 ? '#B91C1C' : 'var(--ink)') + '">' + esc(ev.desc || '—') + (ev.sub ? (' <span class="sub" style="font-family:monospace">[' + esc(ev.sub) + ']</span>') : '') + '</span>'
                    + '</div>';
                }).join('')
                + '</div></td></tr>';
            }
            return mainTr;
          }).join('') + '</tbody></table></div></div>';
      }

      return '<div class="stack">' + kpiStrip + tplGuideHtml + filterBar + tblHtml + '</div>';
    }

