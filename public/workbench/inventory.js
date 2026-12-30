    // ==================== 3B. FULL-CHAIN INVENTORY & PROCUREMENT LEDGER (联动独立采购物流看板 · 双向实时同步) ====================
    function poTrackKey(sn, sku) { return String(sn || '').trim() + '_' + String(sku || '').trim().toUpperCase(); }
    function poStageInfo(id) {
      return PO_STAGES.find(function (s) { return s[0] === id; }) || PO_STAGES[0];
    }
    function fmtBoardShortTime(iso) {
      if (!iso) return '';
      if (/^\d{4}-\d{2}-\d{2}/.test(iso) && iso.indexOf('T') === -1) return iso.slice(5, 16);
      try {
        const d = new Date(iso);
        if (isNaN(d.getTime())) return '';
        const cn = new Date(d.getTime() + 8 * 3600 * 1000).toISOString();
        return cn.slice(5, 10) + ' ' + cn.slice(11, 16);
      } catch (e) { return ''; }
    }
    function applyProcurementBoardPayload(pb) {
      if (!pb || typeof pb !== 'object') return;
      S.pb.status = pb.status || null;
      S.pb.trackByKey = pb.trackByKey && typeof pb.trackByKey === 'object' ? pb.trackByKey : {};
    }
    async function syncProcurementBoard(silent) {
      if (S.pb.syncing) return;
      S.pb.syncing = true;
      if (!silent) render();
      try {
        const res = await fetch('/api/procurement-board/sync?force=1');
        const json = await res.json();
        if (res.ok && json.ok && json.procurementBoard) {
          applyProcurementBoardPayload(json.procurementBoard);
          if (!silent) {
            const st = S.pb.status || {};
            if (st.connected && st.mode === 'http') {
              toast('✅ 已实时拉取采购看板最新进度（' + (st.trackedCount || 0) + ' 笔已跟进）');
            } else if (st.connected && st.mode === 'local_file') {
              toast('🟡 看板服务未启动，已自动读取本机看板数据（' + (st.trackedCount || 0) + ' 笔）');
            } else {
              toast('⚠️ 未连上采购看板：' + (st.error || '请检查看板是否已启动'));
            }
          }
        }
      } catch (err) {
        if (!silent) toast('同步采购看板失败：' + err.message);
      } finally {
        S.pb.syncing = false;
        rPoDrawer();
        if (!isUserEditingInput()) render();
      }
    }
    async function saveProcurementBoardCfg() {
      const urlInp = document.getElementById('pbUrlInp');
      const passInp = document.getElementById('pbPassInp');
      const url = urlInp ? urlInp.value.trim() : '';
      const passcode = passInp ? passInp.value.trim() : '';
      S.pb.syncing = true;
      render();
      try {
        const res = await fetch('/api/procurement-board/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: url, passcode: passcode }),
        });
        const json = await res.json();
        if (res.ok && json.ok && json.procurementBoard) {
          applyProcurementBoardPayload(json.procurementBoard);
          const st = S.pb.status || {};
          if (st.connected && st.mode === 'http') {
            S.pb.cfgOpen = false;
            toast('✅ 采购看板连接成功！已联动 ' + (st.totalOrders || 0) + ' 笔订单');
          } else {
            toast('⚠️ 已保存地址，但暂未连上：' + (st.error || '请确认看板已启动'));
          }
        }
      } catch (err) {
        toast('保存失败：' + err.message);
      } finally {
        S.pb.syncing = false;
        render();
      }
    }
    function getPoTrack(o) {
      const key = poTrackKey(o.sn, o.sku);
      const board = (S.pb && S.pb.trackByKey && S.pb.trackByKey[key]) || null;
      const localMap = (S.ops && S.ops.poTrack) || {};
      const local = localMap[key] || null;

      // Prefer standalone Procurement Logistics Board when connected & present;
      // fall back to local edit only if board has no entry or local edit is strictly newer offline.
      const boardMs = board && board.updatedAt ? Date.parse(board.updatedAt) : 0;
      const localMs = local && local.updatedAtIso ? Date.parse(local.updatedAtIso) : 0;
      const useLocalOverBoard = Boolean(local && (!board || (localMs > boardMs && !(S.pb && S.pb.status && S.pb.status.mode === 'http'))));
      const primary = useLocalOverBoard ? local : (board || local || null);
      const secondary = useLocalOverBoard ? board : local;

      const wait = Number(o.wait || 0);
      const arrived = Number(o.arrived || 0);
      const isFullArr = wait <= 0 && arrived >= 5;
      const defStage = (isFullArr || Number(o.status) === 9) ? 'closed' : (arrived > 0 ? 'arrived' : 'ordered');

      const stage = (primary && primary.stage)
        ? primary.stage
        : ((secondary && secondary.stage) ? secondary.stage : defStage);
      const eta = (primary && primary.eta !== undefined && primary.eta !== null)
        ? primary.eta
        : ((secondary && secondary.eta !== undefined && secondary.eta !== null) ? secondary.eta : (o.eta || ''));
      const note = (primary && primary.note !== undefined && primary.note !== null && primary.note !== '')
        ? primary.note
        : ((secondary && secondary.note) ? secondary.note : '');

      let supplier = (primary && primary.supplier)
        ? primary.supplier
        : ((secondary && secondary.supplier) ? secondary.supplier : ((board && board.supplier) || ''));
      let supplierInherited = Boolean(board && board.supplierInherited && !(local && local.supplier));
      if (!supplier && o && o.sku) {
        const skuUp = String(o.sku || '').trim().toUpperCase();
        const mCode = (skuUp.match(/(HM\d{4,6}|IG\d{4,6})/) || [])[1] || '';
        let bestSup = '', bestTs = '';
        const scanMap = function (mp) {
          Object.keys(mp || {}).forEach(function (k) {
            const it = mp[k];
            if (!it || !it.supplier) return;
            const kSku = String(it.sku || k.split('_').slice(1).join('_') || '').trim().toUpperCase();
            const kCode = (kSku.match(/(HM\d{4,6}|IG\d{4,6})/) || [])[1] || '';
            if (kSku !== skuUp && (!mCode || kCode !== mCode)) return;
            const ts = String(it.updatedAt || it.updatedAtIso || '');
            if (!bestSup || (kSku === skuUp && ts >= bestTs) || ts > bestTs) { bestSup = it.supplier; bestTs = ts; }
          });
        };
        scanMap(S.pb && S.pb.trackByKey);
        scanMap(localMap);
        if (bestSup) { supplier = bestSup; supplierInherited = true; }
      }

      return {
        supplier: supplier,
        supplierInherited: supplierInherited,
        stage: stage,
        eta: eta,
        note: note,
        arrivedAt: (board && board.arrivedAt) || '',
        arrivedTimeFull: (board && board.arrivedTimeFull) || '',
        arrivedAtSource: (board && board.arrivedAtSource) || '',
        lxArrivedAt: (board && board.lxArrivedAt) || '',
        lxArrivedTimeFull: (board && board.lxArrivedTimeFull) || '',
        closeReason: (board && board.closeReason) || (isFullArr ? '全部已到货' : ''),
        updatedBy: (primary && primary.updatedBy) || (board && board.updatedBy) || '',
        updatedAt: (primary && (primary.updatedAt || primary.updatedAtIso)) || (board && board.updatedAt) || '',
        fromBoard: Boolean(board && !useLocalOverBoard),
        isManual: Boolean(primary && (primary.stage || primary.eta || primary.note)),
      };
    }
    async function updPoTrack(sn, sku, patch) {
      const k = poTrackKey(sn, sku);
      const nowIso = new Date().toISOString();
      if (!S.ops.poTrack) S.ops.poTrack = {};
      const curLocal = S.ops.poTrack[k] || {};
      S.ops.poTrack[k] = Object.assign({}, curLocal, patch, { updatedAt: todayStr(), updatedAtIso: nowIso, updatedBy: 'GooseOps' });
      // Optimistically update board cache so UI reflects immediately without flashing
      if (!S.pb.trackByKey) S.pb.trackByKey = {};
      S.pb.trackByKey[k] = Object.assign({}, S.pb.trackByKey[k] || { sn: sn, sku: sku }, patch, { updatedAt: nowIso, updatedBy: 'GooseOps同步', fromBoard: true });

      saveOps();
      const prevTw = document.getElementById('gooseLogTblWrap');
      const prevTop = prevTw ? prevTw.scrollTop : 0;
      const prevWinY = window.scrollY || 0;
      rPoDrawer();
      render();
      const newTw = document.getElementById('gooseLogTblWrap');
      if (newTw && prevTop > 0) newTw.scrollTop = prevTop;
      if (prevWinY > 0) window.scrollTo(0, prevWinY);

      // Write-through to standalone Procurement Logistics Board in real time!
      try {
        const res = await fetch('/api/procurement-board/update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(Object.assign({ sn: sn, sku: sku }, patch)),
        });
        const json = await res.json();
        if (res.ok && json.ok && json.synced) {
          if (json.record) {
            S.pb.trackByKey[k] = Object.assign({}, S.pb.trackByKey[k], json.record, { fromBoard: true });
          }
          toast('✅ 独立采购看板已接收：' + sn);
        } else {
          toast('独立看板未同步（' + (json.detail || '离线') + '）');
        }
      } catch (e) {
        toast('独立采购看板暂未连接');
      }
    }
    function setPoEtaOffset(sn, sku, days) {
      updPoTrack(sn, sku, { eta: days == null ? '' : addDaysYMD(days) });
    }
    function buildProcurementLinkBar() {
      const st = S.pb.status || { connected: false, mode: 'offline', url: 'http://localhost:3500', trackedCount: 0, totalOrders: 0, error: '' };
      const boardUrl = st.url || 'http://localhost:3500';
      const isV2 = String(st.boardVersion || '').startsWith('2') || String(st.boardVersion || '').indexOf('v2') !== -1;
      const verLbl = st.boardVersion ? (' v' + String(st.boardVersion).replace(/^v/i, '')) : '';
      const roleLbl = st.role === 'viewer' ? ' · 只读' : (st.role === 'buyer' ? ' · 读写' : '');
      const openUrl = (isV2 && window.innerWidth <= 960) ? (boardUrl.replace(/\/+$/, '') + '/mobile.html') : boardUrl;
      let badgeHtml = '';
      if (st.connected && st.mode === 'http') {
        const clk = fmtBoardShortTime(st.lastFetchedAt);
        badgeHtml = '<span class="tag tag-ok" title="已与独立采购物流看板实时联动">🔗 已联动采购看板' + esc(verLbl + roleLbl) + ' · ' + esc(boardUrl.replace(/^https?:\/\//, '')) + '</span>'
          + '<span class="sub tnum">已同步 <b>' + (st.trackedCount || 0) + '</b> 笔进度' + (clk ? (' · ' + clk) : '') + '</span>';
      } else if (st.connected && st.mode === 'local_file') {
        badgeHtml = '<span class="tag tag-wn" title="独立采购看板服务未启动，当前自动读取本机数据文件（启动看板后可双向实时写入）">🟡 已读本机看板数据' + esc(verLbl) + '（服务未启）</span>'
          + '<span class="sub tnum">已加载 <b>' + (st.trackedCount || 0) + '</b> 笔进度</span>';
      } else {
        badgeHtml = '<span class="tag tag-n" title="' + esc(st.error || '独立采购看板未连接') + '">⚪ 独立采购看板未连接</span>'
          + '<span class="sub">' + esc(st.error || '启动 v2 看板或点「⚙️ 联动配置」填写云端地址与口令') + '</span>';
      }

      const cfgPanel = S.pb.cfgOpen
        ? ('<div class="row-w" style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--line);gap:8px;flex-wrap:wrap">'
          + '<span class="sub b">采购看板 v2 地址：</span>'
          + '<input id="pbUrlInp" class="ctl" style="width:260px;padding:4px 8px;font-size:12px" value="' + esc(boardUrl) + '" placeholder="http://localhost:3500 或 https://云端域名" />'
          + '<span class="sub b">登录口令：</span>'
          + '<input id="pbPassInp" type="password" class="ctl" style="width:140px;padding:4px 8px;font-size:12px" placeholder="' + (st.hasPasscode ? '已保存(留空不变)' : '采购口令或查阅口令') + '" />'
          + '<button class="btn btn-sm btn-p" onclick="saveProcurementBoardCfg()">💾 保存并测试联动</button>'
          + '<button class="btn btn-sm btn-ghost" onclick="S.pb.cfgOpen=false;render()">收起</button>'
          + '<span class="sub">支持 v2 本机 (http://localhost:3500)、局域网 IP 或云端 HTTPS 地址；填采购口令可双向回写，填查阅口令可只读同步</span></div>')
        : '';

      return '<div class="card" style="padding:8px 12px;background:' + (st.connected && st.mode === 'http' ? '#F5FBF8' : 'var(--surface)') + ';border-color:' + (st.connected && st.mode === 'http' ? '#ABEFC6' : 'var(--line)') + '">'
        + '<div class="row-b" style="gap:8px;flex-wrap:wrap">'
        + '<div class="row-w" style="gap:8px">' + badgeHtml + '</div>'
        + '<div class="row-w" style="gap:6px">'
        + '<button class="btn btn-sm btn-soft" ' + (S.pb.syncing ? 'disabled' : '') + ' onclick="syncProcurementBoard(false)">' + (S.pb.syncing ? '⏳ 同步中...' : '🔄 同步采购看板') + '</button>'
        + '<button class="btn btn-sm btn-ghost" onclick="S.pb.cfgOpen=!S.pb.cfgOpen;render()">⚙️ 联动配置</button>'
        + '<a class="btn btn-sm btn-ghost" href="' + esc(openUrl) + '" target="_blank" rel="noopener" style="text-decoration:none">↗ 打开独立看板</a>'
        + '</div></div>' + cfgPanel + '</div>';
    }
    function openPoDrawer(code) {
      if (!code || !DATA) return;
      S.inv.poCode = code;
      S.inv.poFilter = 'all';
      rPoDrawer();
      const el = document.getElementById('poDrawer');
      if (el) el.classList.add('open');
    }
    function closePoDrawer() {
      const el = document.getElementById('poDrawer');
      if (el) el.classList.remove('open');
    }
    function rPoDrawer() {
      const code = S.inv.poCode;
      const body = document.getElementById('poBody');
      if (!code || !body || !DATA) return;
      const x = (DATA.inventoryLedger || []).find(function (it) { return it.code === code; });
      if (!x) return;
      const titleEl = document.getElementById('poTitle');
      if (titleEl) titleEl.textContent = x.code + ' · ' + x.pickSku + ' · ' + x.seasonName;

      const allOrders = x.orders || [];
      const pendOrders = allOrders.filter(function (o) { return o.wait > 0; });
      const shown = S.inv.poFilter === 'pending' ? pendOrders : allOrders;
      const u = x.us || { avail: 0, fcRes: 0, inb: 0, soldTotal: 0, sold30: 0 };
      const ca = x.ca || { avail: 0, fcRes: 0, inb: 0, soldTotal: 0, sold30: 0 };
      const fbaAvail = u.avail + ca.avail;
      const fbaInb = u.inb + ca.inb;
      const soldAll = u.soldTotal + ca.soldTotal;

      const head = '<div class="row-w" style="align-items:flex-start;gap:14px">'
        + skuImgT(x.asin, x.picUrl, 86, x.shortNum, x.code + ' · ' + (x.cnName || x.seasonName))
        + '<div style="flex:1;min-width:0">'
        + '<div class="b" style="font-size:15.5px">' + esc(x.code) + ' <span class="sub" style="font-weight:500">' + esc(x.pickSku) + '</span> <span class="tag tag-ac">' + esc(x.seasonName) + '</span></div>'
        + '<div class="sub" style="margin-top:4px;line-height:1.5">' + esc(x.cnName || x.msku) + '</div>'
        + '<div class="sub" style="margin-top:4px">负责人 <b>' + esc(x.principal) + '</b> · 采购价 <b>¥' + Number(x.cgPriceRmb || 0).toFixed(2) + '</b> · 仓库 ' + esc(x.warehouse || '国内仓') + '</div>'
        + '<div class="row-w" style="margin-top:8px;gap:6px">'
        + (x.asin ? '<button class="btn btn-sm" onclick="closePoDrawer();openDrawer(\'' + x.store + ':' + (S.site === 'CA' ? 'CA' : 'US') + ':' + x.asin + '\')">📋 SKU 360°档案</button>' : '')
        + '<button class="btn btn-sm" onclick="closePoDrawer();S.tab=\'pricing\';selectPricingModel(\'' + jsq(x.code) + '\')">🧮 定价测算</button>'
        + '</div></div></div>';

      const miniKpi = '<div style="display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:7px">'
        + '<div class="stat-box"><div class="l">累计采购</div><div class="v tnum" style="font-size:14.5px">' + x.purQty + '</div></div>'
        + '<div class="stat-box"><div class="l">已到货</div><div class="v tnum tok" style="font-size:14.5px">' + x.recvQty + '</div></div>'
        + '<div class="stat-box"><div class="l">工厂待到货</div><div class="v tnum tw" style="font-size:14.5px">' + x.waitQty + '</div></div>'
        + '<div class="stat-box"><div class="l">国内仓现货</div><div class="v tnum tt" style="font-size:14.5px">' + x.localTotal + '</div></div>'
        + '<div class="stat-box"><div class="l">FBA在途/可售</div><div class="v tnum" style="font-size:14.5px">' + fbaInb + '/' + fbaAvail + '</div></div>'
        + '<div class="stat-box"><div class="l">美+加累计售</div><div class="v tnum" style="font-size:14.5px">' + soldAll + '</div></div>'
        + '</div>';

      const filterBar = '<div class="row-b"><div class="pills">'
        + '<button class="pill ' + (S.inv.poFilter === 'all' ? 'on-ac' : '') + '" onclick="S.inv.poFilter=\'all\';rPoDrawer()">全部采购单 (' + allOrders.length + ')</button>'
        + '<button class="pill ' + (S.inv.poFilter === 'pending' ? 'on-ac' : '') + '" onclick="S.inv.poFilter=\'pending\';rPoDrawer()">🏭 仅看待到货 (' + pendOrders.length + ')</button>'
        + '</div><span class="sub">修改状态/预计到货日自动保存并实时回写独立采购看板</span></div>';

      const cards = shown.map(function (o) {
        const tr = getPoTrack(o);
        const stInfo = poStageInfo(tr.stage);
        const dLeft = diffDaysYMD(tr.eta);
        const etaBadge = tr.eta
          ? (dLeft < 0 ? ('<span class="tag tag-dg">已超期 ' + Math.abs(dLeft) + ' 天</span>') : dLeft === 0 ? '<span class="tag tag-wn">预计今日到</span>' : ('<span class="tag tag-ac">距到货 ' + dLeft + ' 天</span>'))
          : (o.wait > 0 ? '<span class="tag tag-n">未设预计到货</span>' : '');
        const arrBadge = tr.arrivedAt
          ? ('<span class="tag tag-ok">📦 入库 ' + esc(tr.arrivedTimeFull || tr.arrivedAt) + (tr.arrivedAtSource ? (' · ' + esc(tr.arrivedAtSource)) : '') + '</span>')
          : '';
        const srcBadge = tr.fromBoard
          ? ('<span class="tag tag-in" style="font-size:10.5px">🔗 看板同步' + (tr.updatedAt ? (' ' + esc(fmtBoardShortTime(tr.updatedAt))) : '') + (tr.updatedBy ? (' · ' + esc(tr.updatedBy)) : '') + '</span>')
          : '';
        const pctArr = o.qty > 0 ? Math.min(100, Math.round(o.arrived / o.qty * 100)) : 0;
        const borderCol = o.wait > 0 ? '#E8C48B' : 'var(--line)';
        const bgCol = o.wait > 0 ? '#FFFDF8' : 'var(--surface)';

        return '<div class="card c-pad" style="border-color:' + borderCol + ';background:' + bgCol + '">'
          + '<div class="row-b" style="gap:8px;margin-bottom:8px">'
          + '<div class="row-w" style="gap:7px">'
          + '<span class="b" style="font-size:14px;color:var(--ink)">📅 下单 ' + esc(o.orderDate || '未知日期') + '</span>'
          + '<span class="tag tag-n" style="font-family:monospace">' + esc(o.sn) + '</span>'
          + '<span class="tag ' + stInfo[2] + '">' + stInfo[1] + '</span>'
          + etaBadge
          + arrBadge
          + srcBadge
          + (o.overdueDays > 0 && o.wait > 0 ? ('<span class="tag tag-dg">领星逾期 ' + o.overdueDays + '天</span>') : '')
          + '</div>'
          + '<span class="sub">领星状态：<b>' + esc(o.statusText) + '</b> · ' + esc(o.wh) + (o.buyer ? (' · ' + esc(o.buyer)) : '') + '</span>'
          + '</div>'
          + '<div class="row-b" style="gap:10px;padding:7px 10px;border-radius:8px;background:var(--subtle);margin-bottom:10px">'
          + '<div class="row-w tnum" style="gap:14px;font-size:12.5px">'
          + '<span>SKU: <b>' + esc(o.sku) + '</b></span>'
          + '<span>采购: <b>' + o.qty + '</b> 件</span>'
          + '<span>已到: <b class="tok">' + o.arrived + '</b> 件</span>'
          + '<span>待到: <b class="' + (o.wait > 0 ? 'tw' : 'sub') + '">' + o.wait + '</b> 件</span>'
          + (o.price > 0 ? ('<span class="sub">单价 ¥' + Number(o.price).toFixed(2) + '</span>') : '')
          + '</div>'
          + '<div class="row-w" style="gap:6px"><div class="pbar" style="width:76px"><div class="pbar-f" style="width:' + pctArr + '%"></div></div><span class="sub tnum">' + pctArr + '%</span></div>'
          + '</div>'
          + '<div style="margin-bottom:9px"><div class="sub b" style="margin-bottom:5px">1. 手动跟进状态（点选即同步采购看板）：</div>'
          + '<div class="pills" style="gap:5px">'
          + PO_STAGES.map(function (st) {
            const on = tr.stage === st[0];
            return '<button class="pill ' + (on ? 'on-ac' : '') + '" style="padding:3px 9px;font-size:11.5px" onclick="updPoTrack(\'' + jsq(o.sn) + '\',\'' + jsq(o.sku) + '\',{stage:\'' + st[0] + '\'})">' + st[1] + '</button>';
          }).join('')
          + '</div></div>'
          + '<div class="row-b" style="gap:10px;flex-wrap:wrap">'
          + '<div class="row-w" style="gap:6px"><span class="sub b">2. 预计到货日：</span>'
          + '<input type="date" class="ctl tnum" style="padding:4px 8px;font-size:12px" value="' + esc(tr.eta) + '" onchange="updPoTrack(\'' + jsq(o.sn) + '\',\'' + jsq(o.sku) + '\',{eta:this.value})" />'
          + '<button class="btn btn-sm btn-ghost" onclick="setPoEtaOffset(\'' + jsq(o.sn) + '\',\'' + jsq(o.sku) + '\',7)">+7天</button>'
          + '<button class="btn btn-sm btn-ghost" onclick="setPoEtaOffset(\'' + jsq(o.sn) + '\',\'' + jsq(o.sku) + '\',15)">+15天</button>'
          + '<button class="btn btn-sm btn-ghost" onclick="setPoEtaOffset(\'' + jsq(o.sn) + '\',\'' + jsq(o.sku) + '\',25)">+25天</button>'
          + (tr.eta ? ('<button class="btn btn-sm btn-ghost" onclick="setPoEtaOffset(\'' + jsq(o.sn) + '\',\'' + jsq(o.sku) + '\',null)">清空</button>') : '')
          + '</div>'
          + '<input class="ctl" style="flex:1;min-width:180px;padding:4px 8px;font-size:12px" value="' + esc(tr.note) + '" placeholder="跟单备注（如：工厂排单周五出货 / 走美西海运），失焦或回车保存" onchange="updPoTrack(\'' + jsq(o.sn) + '\',\'' + jsq(o.sku) + '\',{note:this.value})" />'
          + '</div>'
          + (o.remark ? ('<div class="sub" style="margin-top:6px">领星单据备注：' + esc(o.remark) + '</div>') : '')
          + '</div>';
      }).join('') || '<div class="card c-pad empty"><b>暂无匹配的采购单记录</b>' + (allOrders.length === 0 ? '该款在领星暂无已下单采购记录（可能为历史老单或筹备新品）。' : '当前仅筛选待到货单据，可切换到「全部采购单」查看历史已完成订单。') + '</div>';

      body.innerHTML = '<div class="stack">' + head + miniKpi + filterBar + cards + '</div>';
    }

    function nextPoStage(sn, sku, curStage) {
      const idx = PO_STAGES.findIndex(function (s) { return s[0] === curStage; });
      const nxt = PO_STAGES[Math.min(PO_STAGES.length - 1, Math.max(0, idx) + 1)];
      if (nxt) updPoTrack(sn, sku, { stage: nxt[0] });
    }
    function expLogisticsCsv() {
      const rows = window._logExportRows || [];
      dlCsv('goose-logistics-tracking-' + todayStr() + '.csv',
        ['下单日期', '已等天数', '采购单号', '编号', 'SKU', '中文品名', '季节', '仓库', '采购员', '原采购数', '已到货', '待到货', '跟进状态', '预计到货日', '实际入库时间', '距到货天数', '发货/物流信息', '最近更新'],
        rows.map(function (r) {
          const stLbl = r.stInfo[1].replace(/^[^\u4e00-\u9fa5]+/, '');
          return [r.o.orderDate, r.waitDays == null ? '' : r.waitDays, r.o.sn, r.x.code, r.o.sku, r.x.cnName, r.x.seasonName, r.o.wh, r.o.buyer, r.o.qty, r.o.arrived, r.o.wait, stLbl, r.tr.eta, r.tr.arrivedTimeFull || r.tr.arrivedAt || '', r.dLeft == null ? '' : r.dLeft, r.tr.note || r.o.remark, r.tr.updatedAt ? (fmtBoardShortTime(r.tr.updatedAt) + ' ' + (r.tr.updatedBy || '')) : ''];
        })
      );
    }
    function rInvLogistics(d, led, viewBar) {
      const allPoRows = [];
      (led || []).forEach(function (x) {
        if (S.owner !== 'all' && x.principal !== S.owner) return;
        (x.orders || []).forEach(function (o) {
          const tr = getPoTrack(o);
          const wait = Number(o.wait || 0);
          const arrived = Number(o.arrived || 0);
          const isClosed = tr.stage === 'closed' || (wait <= 0 && arrived >= 5) || (wait > 0 && wait < 5 && arrived > 0);
          if (wait <= 0 && !isClosed) return;
          const effStage = isClosed ? 'closed' : tr.stage;
          const stInfo = poStageInfo(effStage);
          const ageRaw = diffDaysYMD(o.orderDate);
          const waitDays = ageRaw == null ? null : Math.max(0, -ageRaw);
          const isOver90 = waitDays != null && waitDays > 90;
          const dLeft = diffDaysYMD(tr.eta);
          const isTail = o.qty > 0 && wait <= 10 && wait > 0 && (arrived / o.qty) >= 0.9;
          const isOverdueEta = Boolean(!isClosed && tr.eta && dLeft != null && dLeft < 0);
          allPoRows.push({ x: x, o: o, tr: Object.assign({}, tr, { stage: effStage }), stInfo: stInfo, waitDays: waitDays, isOver90: isOver90, dLeft: dLeft, isTail: isTail, isOverdueEta: isOverdueEta, isClosed: isClosed });
        });
      });

      const pendingAll = allPoRows.filter(function (r) { return !r.isClosed; });
      const closedAll = allPoRows.filter(function (r) { return r.isClosed; });
      const over90Cnt = pendingAll.filter(function (r) { return r.isOver90; }).length;
      const tailCnt = pendingAll.filter(function (r) { return (S.inv.logShowOver90 || !r.isOver90) && r.isTail; }).length;

      const basePending = pendingAll.filter(function (r) {
        if (!S.inv.logShowOver90 && r.isOver90) return false;
        if (S.inv.logHideTail && r.isTail) return false;
        return true;
      });
      const isClosedView = S.inv.logStage === 'closed';
      const sourceRows = isClosedView ? closedAll : basePending;

      const SUP_PRESETS = [
        { name: 'YM（米）', bg: '#FFEDD5', fg: '#9A3412', bd: '#FDBA74' },
        { name: 'FK（康）', bg: '#E0F2FE', fg: '#0369A1', bd: '#7DD3FC' },
        { name: 'SW（吾）', bg: '#FEF3C7', fg: '#92400E', bd: '#FCD34D' },
        { name: 'XHS（鑫）', bg: '#CCFBF1', fg: '#0F766E', bd: '#5EEAD4' },
        { name: 'YM（云美）', bg: '#FFE4E6', fg: '#BE123C', bd: '#FDA4AF' },
        { name: 'YF（梵）', bg: '#F3E8FF', fg: '#6B21A8', bd: '#D8B4FE' },
        { name: 'YBH（伊）', bg: '#DCFCE7', fg: '#166534', bd: '#86EFAC' },
      ];
      const getSupSt = function (n) { return SUP_PRESETS.find(function (p) { return p.name === n; }) || { bg: '#EFECE4', fg: '#343A46', bd: '#D2CEC2' }; };
      const allSupNames = SUP_PRESETS.map(function (p) { return p.name; });
      sourceRows.forEach(function (r) { if (r.tr.supplier && allSupNames.indexOf(r.tr.supplier) === -1) allSupNames.push(r.tr.supplier); });
      const curSup = S.inv.logSup || 'all';
      const matchSup = function (r) { return curSup === 'all' ? true : curSup === '__unset__' ? !r.tr.supplier : r.tr.supplier === curSup; };

      const supCnt = {};
      let supUnsetCnt = 0;
      sourceRows.forEach(function (r) {
        if (S.inv.logSea !== 'all' && r.x.seasonId !== S.inv.logSea) return;
        if (!isClosedView) {
          if (S.inv.logStage === 'need_eta') { if (r.tr.eta && !r.isOverdueEta) return; }
          else if (S.inv.logStage !== 'all' && r.tr.stage !== S.inv.logStage) return;
        }
        if (r.tr.supplier) supCnt[r.tr.supplier] = (supCnt[r.tr.supplier] || 0) + 1;
        else supUnsetCnt++;
      });
      const supTotalCnt = Object.keys(supCnt).reduce(function (s, k) { return s + supCnt[k]; }, 0) + supUnsetCnt;
      const supBar = '<div class="filter-row"><span class="filter-lbl">🏭 工厂：</span><div class="pills">'
        + '<button class="pill ' + (curSup === 'all' ? 'on-ac' : '') + '" onclick="S.inv.logSup=\'all\';render()">全部工厂 (' + supTotalCnt + ')</button>'
        + allSupNames.map(function (sp) {
          const cnt = supCnt[sp] || 0;
          const on = curSup === sp;
          const st = getSupSt(sp);
          const sty = on ? ('background:' + st.fg + ';border-color:' + st.fg + ';color:#FFF') : ('background:' + st.bg + ';border-color:' + st.bd + ';color:' + st.fg + (cnt === 0 ? ';opacity:.5' : ''));
          return '<button class="pill" style="' + sty + '" onclick="S.inv.logSup=(S.inv.logSup===\'' + jsq(sp) + '\'?\'all\':\'' + jsq(sp) + '\');render()">' + esc(sp) + ' <span class="pcnt">' + cnt + '</span></button>';
        }).join('')
        + (supUnsetCnt > 0 || curSup === '__unset__' ? ('<button class="pill ' + (curSup === '__unset__' ? 'on' : '') + '" style="' + (curSup === '__unset__' ? '' : 'border-style:dashed;color:var(--ink3)') + '" onclick="S.inv.logSup=(S.inv.logSup===\'__unset__\'?\'all\':\'__unset__\');render()">未标注 <span class="pcnt">' + supUnsetCnt + '</span></button>') : '')
        + '</div></div>';

      const sCnt = {};
      sourceRows.forEach(function (r) { if (matchSup(r)) sCnt[r.x.seasonId] = (sCnt[r.x.seasonId] || 0) + 1; });
      const seaSupTotal = sourceRows.filter(matchSup).length;
      const seaBar = '<div class="filter-row"><span class="filter-lbl">🌸 节日/季节：</span><div class="pills">'
        + '<button class="pill ' + (S.inv.logSea === 'all' ? 'on' : '') + '" onclick="S.inv.logSea=\'all\';render()">全部季节 (' + seaSupTotal + '单)</button>'
        + d.seasons.filter(function (s) { return sCnt[s.id]; }).map(function (s) {
          return '<button class="pill ' + (S.inv.logSea === s.id ? 'on-ac' : '') + '" onclick="S.inv.logSea=\'' + s.id + '\';render()">' + esc(s.name) + ' <span class="pcnt">' + sCnt[s.id] + '</span></button>';
        }).join('') + '</div></div>';

      const stCnt = {};
      PO_STAGES.forEach(function (s) { stCnt[s[0]] = 0; });
      let needEtaCnt = 0;
      basePending.forEach(function (r) {
        if (S.inv.logSea !== 'all' && r.x.seasonId !== S.inv.logSea) return;
        if (!matchSup(r)) return;
        stCnt[r.tr.stage] = (stCnt[r.tr.stage] || 0) + 1;
        if (!r.tr.eta || r.isOverdueEta) needEtaCnt++;
      });
      const seaPendingCnt = basePending.filter(function (r) { return (S.inv.logSea === 'all' || r.x.seasonId === S.inv.logSea) && matchSup(r); }).length;
      const seaClosedCnt = closedAll.filter(function (r) { return (S.inv.logSea === 'all' || r.x.seasonId === S.inv.logSea) && matchSup(r); }).length;

      const q = (S.inv.logQ || '').trim().toLowerCase();
      const fil = sourceRows.filter(function (r) {
        if (S.inv.logSea !== 'all' && r.x.seasonId !== S.inv.logSea) return false;
        if (!matchSup(r)) return false;
        if (!isClosedView) {
          if (S.inv.logStage === 'need_eta') { if (r.tr.eta && !r.isOverdueEta) return false; }
          else if (S.inv.logStage !== 'all' && r.tr.stage !== S.inv.logStage) return false;
        }
        return !q || (r.o.orderDate + ' ' + (r.tr.arrivedAt || '') + ' ' + (r.tr.supplier || '') + ' ' + r.o.sn + ' ' + r.o.sku + ' ' + r.x.code + ' ' + r.x.shortNum + ' ' + r.x.cnName + ' ' + r.x.seasonName + ' ' + r.o.wh + ' ' + r.o.buyer + ' ' + r.tr.note + ' ' + r.o.remark).toLowerCase().indexOf(q) !== -1;
      }).sort(function (a, b) {
        if (S.inv.logSort === 'arrived_desc') return String(b.tr.arrivedTimeFull || b.tr.arrivedAt || '').localeCompare(String(a.tr.arrivedTimeFull || a.tr.arrivedAt || '')) || (b.o.orderDate || '').localeCompare(a.o.orderDate || '');
        if (S.inv.logSort === 'date_desc') return (b.o.orderDate || '').localeCompare(a.o.orderDate || '') || b.o.sn.localeCompare(a.o.sn);
        if (S.inv.logSort === 'eta_asc') return (a.tr.eta || '9999-99-99').localeCompare(b.tr.eta || '9999-99-99') || (a.o.orderDate || '').localeCompare(b.o.orderDate || '');
        if (S.inv.logSort === 'wait_desc') return b.o.wait - a.o.wait || (a.o.orderDate || '').localeCompare(b.o.orderDate || '');
        if (S.inv.logSort === 'num_asc') return a.x.sortNum - b.x.sortNum || (a.o.orderDate || '').localeCompare(b.o.orderDate || '');
        return (a.o.orderDate || '9999-99-99').localeCompare(b.o.orderDate || '9999-99-99') || a.o.sn.localeCompare(b.o.sn);
      });
      window._logExportRows = fil;

      let tWaitQty = 0, tPurQty = 0, tArrQty = 0, over15Cnt = 0, readyOrShippedCnt = 0, etaSetCnt = 0, etaOverCnt = 0;
      const skuSet = new Set();
      fil.forEach(function (r) {
        skuSet.add(r.x.code);
        tWaitQty += r.o.wait; tPurQty += r.o.qty; tArrQty += r.o.arrived;
        if (!r.isClosed && r.waitDays != null && r.waitDays >= 15) over15Cnt++;
        if (r.tr.stage === 'ready_ship' || r.tr.stage === 'shipped_cn') readyOrShippedCnt++;
        if (r.tr.eta) etaSetCnt++;
        if (r.isOverdueEta) etaOverCnt++;
      });

      const kpiBar = '<div style="display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px">'
        + '<div class="stat-box" style="background:var(--surface);border:1px solid var(--line);padding:10px 12px"><div class="l">' + (isClosedView ? '🏁 已结单归档' : '📋 未到货采购单') + '</div><div class="v tnum" style="font-size:18px">' + fil.length + '<span class="sub"> 单</span></div><div class="sub" style="margin-top:2px">涉及 ' + skuSet.size + ' 款产品</div></div>'
        + '<div class="stat-box" style="background:var(--surface);border:1px solid var(--line);padding:10px 12px"><div class="l">' + (isClosedView ? '✅ 累计已到货件数' : '🏭 待到货总件数') + '</div><div class="v tnum ' + (isClosedView ? 'tok' : 'tw') + '" style="font-size:18px">' + (isClosedView ? tArrQty : tWaitQty).toLocaleString('en-US') + '<span class="sub"> 件</span></div><div class="sub" style="margin-top:2px">已到 ' + tArrQty.toLocaleString('en-US') + ' / 采购 ' + tPurQty.toLocaleString('en-US') + '</div></div>'
        + '<div class="stat-box" style="background:var(--surface);border:1px solid var(--line);padding:10px 12px"><div class="l">⏱️ 下单超 15 天未到</div><div class="v tnum ' + (over15Cnt > 0 ? 'td' : 'tok') + '" style="font-size:18px">' + over15Cnt + '<span class="sub"> 单</span></div><div class="sub" style="margin-top:2px">优先催促工厂交期</div></div>'
        + '<div class="stat-box" style="background:var(--surface);border:1px solid var(--line);padding:10px 12px"><div class="l">🚚 待发货 / 已发国内仓</div><div class="v tnum tt" style="font-size:18px">' + readyOrShippedCnt + '<span class="sub"> 单</span></div><div class="sub" style="margin-top:2px">即将入库可准备发FBA</div></div>'
        + '<div class="stat-box" style="background:var(--surface);border:1px solid var(--line);padding:10px 12px"><div class="l">📅 预计到货排期</div><div class="v tnum" style="font-size:18px"><span class="tok">' + etaSetCnt + '</span><span class="sub"> 已设</span>' + (etaOverCnt > 0 ? (' / <span class="td">' + etaOverCnt + '超期</span>') : '') + '</div><div class="sub" style="margin-top:2px">未设ETA ' + (fil.length - etaSetCnt) + ' 单</div></div>'
        + '</div>';

      const stageBar = '<div class="filter-row"><span class="filter-lbl">📋 状态：</span><div class="pills">'
        + '<button class="pill ' + (S.inv.logStage === 'all' ? 'on-ac' : '') + '" onclick="S.inv.logStage=\'all\';render()">全部未到货 (' + seaPendingCnt + ')</button>'
        + PO_STAGES.filter(function (s) { return s[0] !== 'closed' && (s[0] !== 'arrived' || stCnt[s[0]] > 0); }).map(function (s) {
          return '<button class="pill ' + (S.inv.logStage === s[0] ? 'on-ac' : '') + '" onclick="S.inv.logStage=\'' + s[0] + '\';render()">' + s[1] + ' <span class="pcnt">' + (stCnt[s[0]] || 0) + '</span></button>';
        }).join('')
        + '<button class="pill ' + (S.inv.logStage === 'closed' ? 'on' : '') + '" style="' + (S.inv.logStage === 'closed' ? '' : 'border-style:dashed;color:var(--ink2)') + '" onclick="S.inv.logStage=(S.inv.logStage===\'closed\'?\'all\':\'closed\');if(S.inv.logStage===\'closed\')S.inv.logSort=\'arrived_desc\';else if(S.inv.logSort===\'arrived_desc\')S.inv.logSort=\'date_asc\';render()">🏁 已结单 <span class="pcnt">' + seaClosedCnt + '</span></button>'
        + '<button class="pill ' + (S.inv.logStage === 'need_eta' ? 'on-dg' : '') + '" onclick="S.inv.logStage=\'need_eta\';render()">⚠️ 未设ETA/超期 (' + needEtaCnt + ')</button>'
        + '</div></div>';
      const ctrlBar = '<div class="row-b" style="padding-top:6px;border-top:1px dashed var(--line);gap:8px">'
        + '<div class="row-w" style="gap:10px">'
        + '<label style="font-size:12px;color:var(--ink2);display:inline-flex;align-items:center;gap:4px;cursor:pointer;user-select:none" title="默认隐藏下单超过 90 天的老单"><input type="checkbox" ' + (S.inv.logShowOver90 ? 'checked' : '') + ' onchange="S.inv.logShowOver90=this.checked;render()"/>含&gt;3月老单(' + over90Cnt + ')</label>'
        + '<label style="font-size:12px;color:var(--ink2);display:inline-flex;align-items:center;gap:4px;cursor:pointer;user-select:none" title="隐藏待到≤10件且已到≥90%的尾差单"><input type="checkbox" ' + (S.inv.logHideTail ? 'checked' : '') + ' onchange="S.inv.logHideTail=this.checked;render()"/>隐藏尾差单(' + tailCnt + ')</label>'
        + '</div><div class="row-w" style="gap:6px">'
        + '<select class="ctl" style="padding:4px 8px" onchange="S.inv.logSort=this.value;render()">'
        + '<option value="date_asc"' + (S.inv.logSort === 'date_asc' ? ' selected' : '') + '>📅 下单时间从早到晚 (默认)</option>'
        + '<option value="arrived_desc"' + (S.inv.logSort === 'arrived_desc' ? ' selected' : '') + '>📦 实际入库时间最新</option>'
        + '<option value="date_desc"' + (S.inv.logSort === 'date_desc' ? ' selected' : '') + '>🆕 下单时间从晚到早</option>'
        + '<option value="eta_asc"' + (S.inv.logSort === 'eta_asc' ? ' selected' : '') + '>🎯 预计到货最早在前</option>'
        + '<option value="wait_desc"' + (S.inv.logSort === 'wait_desc' ? ' selected' : '') + '>📦 待到数量最多</option>'
        + '<option value="num_asc"' + (S.inv.logSort === 'num_asc' ? ' selected' : '') + '>🔢 编号从小到大</option>'
        + '</select>'
        + '<input data-fk="inv_log_q" class="ctl" style="width:185px;padding:4px 8px" value="' + esc(S.inv.logQ) + '" oninput="onSearchInp(function(){S.inv.logQ=event.target.value})" oncompositionend="window._ime=false;S.inv.logQ=this.value;render()" placeholder="搜工厂/下单日/单号/编号..." />'
        + '<button class="btn btn-sm btn-p" onclick="expLogisticsCsv()">⬇ 导出跟单CSV</button>'
        + '</div></div>';
      const filterPanel = '<div class="filter-panel">' + supBar + seaBar + stageBar + ctrlBar + '</div>';

      const tbl = '<div class="card" style="overflow:hidden"><div class="c-head"><h2>🚚 ' + (isClosedView ? '已结单 / 已到货归档' : '已下单未到货 · 采购物流跟进表') + '（共 ' + fil.length + ' 单 · 与独立采购看板双向实时同步）</h2><span class="sub">行内改工厂/状态/预计到货即自动回写采购看板</span></div>'
        + '<div id="gooseLogTblWrap" class="tw" style="max-height:68vh"><table class="ct"><thead><tr>'
        + '<th>下单时间 / 工厂 / 采购单号</th><th>产品图 / 编号 / SKU / 季节</th><th>采购 / 已到 / 待到</th><th>物流跟进状态 (双向联动)</th><th>' + (isClosedView ? '实际入库时间 / 发货信息' : '预计到货 / 发货信息') + '</th>'
        + '</tr></thead><tbody>'
        + (fil.map(function (r) {
          const x = r.x, o = r.o, tr = r.tr;
          const waitCls = r.waitDays == null ? 'tag-n' : r.waitDays >= 30 ? 'tag-dg' : r.waitDays >= 15 ? 'tag-wn' : 'tag-n';
          const pctArr = o.qty > 0 ? Math.min(100, Math.round(o.arrived / o.qty * 100)) : 0;
          const etaTag = tr.eta
            ? (r.dLeft < 0 ? ('<span class="tag tag-dg">已超期 ' + Math.abs(r.dLeft) + ' 天</span>') : r.dLeft === 0 ? '<span class="tag tag-wn">今日预计到</span>' : ('<span class="tag tag-ac">还有 ' + r.dLeft + ' 天</span>'))
            : '<span class="sub" style="font-size:11px">未设预计到货</span>';
          const canNext = tr.stage !== 'arrived' && tr.stage !== 'closed';
          const rowBg = r.isClosed ? 'background:#F6FCF8' : tr.stage === 'arrived' ? 'background:#F4FBF7' : r.isOverdueEta ? 'background:#FFF7F6' : '';
          const feishuShipHint = tr.note
            ? ('<div class="sub" style="font-size:10.5px;margin-top:3px;color:var(--ink2)">' + esc(tr.note.replace(/^\[飞书\]\s*/, '🚚 ')) + '</div>')
            : '';
          const lxArrTime = tr.lxArrivedTimeFull || tr.lxArrivedAt || tr.arrivedTimeFull || tr.arrivedAt || '';
          const updLine = tr.updatedAt
            ? ('<div class="sub tnum" style="margin-top:2px;font-size:10.5px;color:' + (tr.fromBoard ? 'var(--ac)' : 'var(--ink2)') + '">🕒 更新 ' + esc(fmtBoardShortTime(tr.updatedAt)) + (tr.updatedBy ? (' · ' + esc(tr.updatedBy)) : '') + '</div>')
            : (lxArrTime ? ('<div class="sub tnum" style="margin-top:2px;font-size:10.5px;color:var(--ok)">🕒 入库 ' + esc(lxArrTime.slice(5)) + ' · 领星</div>') : '');
          const supSt = tr.supplier ? getSupSt(tr.supplier) : null;
          const supTip = tr.supplierInherited
            ? '默认沿用该 SKU 历史工厂（飞书插件同步不同工厂时将自动覆盖；也可手动切换）'
            : '切换工厂（同步回写独立采购看板）';
          const supSelHtml = '<select class="ctl" title="' + supTip + '" style="padding:1px 5px;font-size:10.5px;font-weight:700;border-radius:6px;' + (supSt ? ('background:' + supSt.bg + ';color:' + supSt.fg + ';border-color:' + supSt.bd + (tr.supplierInherited ? ';border-style:dashed' : '')) : 'color:var(--ink3)') + '" onchange="updPoTrack(\'' + jsq(o.sn) + '\',\'' + jsq(o.sku) + '\',{supplier:this.value})">'
            + '<option value="">未标工厂</option>'
            + allSupNames.map(function (sp) { return '<option value="' + esc(sp) + '"' + (tr.supplier === sp ? ' selected' : '') + '>' + esc(sp) + '</option>'; }).join('')
            + '</select>';

          return '<tr style="' + rowBg + '">'
            + '<td class="tnum" style="min-width:178px;white-space:nowrap">'
            + '<div class="row-w" style="gap:4px"><span class="b" style="font-size:13px;color:var(--ink)">' + esc(o.orderDate || '-') + '</span>'
            + (r.isClosed ? '<span class="tag tag-ok" style="padding:0 5px;font-size:10.5px">已结单</span>' : (r.waitDays != null ? ('<span class="tag ' + waitCls + '" style="padding:0 5px;font-size:10.5px">已等' + r.waitDays + '天</span>') : ''))
            + supSelHtml
            + '</div>'
            + '<div class="sub" style="margin-top:3px;font-family:monospace;font-size:11px">' + esc(o.sn) + ' · ' + esc(o.wh) + (o.buyer ? (' · ' + esc(o.buyer)) : '') + '</div>'
            + updLine
            + '</td>'
            + '<td style="min-width:215px"><div class="row-w" style="flex-wrap:nowrap;gap:8px">'
            + skuImgT(x.asin, x.picUrl, 38, x.shortNum, x.code + ' · ' + (x.cnName || x.seasonName))
            + '<div style="min-width:0;cursor:pointer" onclick="openPoDrawer(\'' + jsq(x.code) + '\')" title="点此查看该款全部历史采购单">'
            + '<div class="b" style="font-size:12.5px">' + esc(x.code) + ' <span class="sub" style="font-weight:500">' + esc(o.sku) + '</span></div>'
            + '<div class="sub" style="font-size:11px;max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(x.cnName || x.seasonName) + '</div>'
            + '<div class="sub" style="font-size:10.5px">' + esc(x.seasonName) + (o.price > 0 ? (' · ¥' + Number(o.price).toFixed(2)) : '') + '</div>'
            + '</div></div></td>'
            + '<td class="tnum" style="min-width:118px">'
            + '<div class="row-w" style="gap:5px">'
            + (r.isClosed && o.wait === 0 ? ('<span class="tok b" style="font-size:13px">已全到 ' + o.arrived.toLocaleString('en-US') + '</span>') : ('<span class="tw b" style="font-size:13px">待到 ' + o.wait.toLocaleString('en-US') + '</span>' + (r.isTail ? '<span class="tag tag-n" style="padding:0 4px;font-size:10px">尾差</span>' : '')))
            + '</div>'
            + '<div class="sub" style="font-size:11px">已到 ' + o.arrived + ' / 采购 ' + o.qty + '</div>'
            + '<div class="pbar" style="width:86px;margin-top:3px"><div class="pbar-f" style="width:' + pctArr + '%"></div></div>'
            + '</td>'
            + '<td style="min-width:170px;white-space:nowrap"><div class="row-w" style="gap:4px;flex-wrap:nowrap">'
            + '<select class="ctl" style="padding:4px 6px;font-size:12px;font-weight:600" onchange="updPoTrack(\'' + jsq(o.sn) + '\',\'' + jsq(o.sku) + '\',{stage:this.value})">'
            + PO_STAGES.map(function (st) { return '<option value="' + st[0] + '"' + (tr.stage === st[0] ? ' selected' : '') + '>' + st[1] + '</option>'; }).join('')
            + '</select>'
            + (canNext ? ('<button class="btn btn-sm btn-soft" style="padding:3px 6px;font-size:11px" title="推进到下一阶段" onclick="nextPoStage(\'' + jsq(o.sn) + '\',\'' + jsq(o.sku) + '\',\'' + jsq(tr.stage) + '\')">推进 →</button>') : '')
            + '</div>' + (r.isClosed && tr.closeReason ? ('<div style="margin-top:3px"><span class="tag tag-ok" style="font-size:10px;padding:1px 5px">' + esc(tr.closeReason) + '</span></div>') : '') + '</td>'
            + '<td style="min-width:205px;white-space:nowrap">'
            + (r.isClosed
              ? ('<div class="b tnum tok">' + (lxArrTime ? ('📦 ' + esc(lxArrTime)) : '—') + '</div>'
                + (tr.arrivedAtSource ? ('<div class="sub" style="font-size:10.5px;margin-top:2px">' + esc(tr.arrivedAtSource) + '</div>') : '') + feishuShipHint)
              : ('<div class="row-w" style="gap:4px;flex-wrap:nowrap">'
                + '<input type="date" class="ctl tnum" style="padding:3px 5px;font-size:11.5px" value="' + esc(tr.eta) + '" onchange="updPoTrack(\'' + jsq(o.sn) + '\',\'' + jsq(o.sku) + '\',{eta:this.value})" />'
                + '<button class="btn btn-sm btn-ghost" style="padding:2px 5px;font-size:10.5px" onclick="setPoEtaOffset(\'' + jsq(o.sn) + '\',\'' + jsq(o.sku) + '\',7)">+7</button>'
                + '<button class="btn btn-sm btn-ghost" style="padding:2px 5px;font-size:10.5px" onclick="setPoEtaOffset(\'' + jsq(o.sn) + '\',\'' + jsq(o.sku) + '\',15)">+15</button>'
                + '</div><div style="margin-top:4px">' + etaTag + '</div>'
                + (o.arrived > 0 && lxArrTime ? ('<div class="sub tok" style="font-size:10.5px;margin-top:2px">📦 已入库 ' + esc(lxArrTime.slice(5)) + '</div>') : '') + feishuShipHint))
            + '</td></tr>';
        }).join('') || '<tr><td colspan="5" class="empty">当前筛选条件下暂无采购单</td></tr>') + '</tbody></table></div></div>';

      return '<div class="stack">' + viewBar + buildProcurementLinkBar() + kpiBar + filterPanel + tbl + '</div>';
    }

    function expInvCsv() {
      const rows = window._invExportRows || [];
      dlCsv('goose-inventory-ledger-' + S.site + '.csv',
        ['编号', '主SKU', 'MSKU', '中文品名', '负责人', '季节', '累计采购', '已到货', '工厂待到货', '逾期未到', '采购单数', '最近待到下单日', '手动跟单状态', '预计到货日', '国内仓现货', 'FBA在途', 'FBA可售', 'FBA调拨中', '累计已销售', '近30天销量', '近7天销量', '日均销量', '消化率%', '全盘总库存(含待到)', 'FBA含在途可售天', '全盘可售天', '采购总额(RMB)'],
        rows.map(function (r) {
          return [r.x.code, r.x.pickSku, r.x.msku, r.x.cnName, r.x.principal, r.x.seasonName, r.x.purQty, r.x.recvQty, r.x.waitQty, r.x.overdueQty, (r.x.orders || []).length, r.latestPoDate, r.latestPoStageLbl, r.nearestEta, r.x.localTotal, r.inb, r.avail, r.fcRes, r.soldTotal, r.sold30, r.sold7, r.vel, r.sellThrough, r.totalPipe, r.dosFba >= 999 ? '' : r.dosFba, r.dosAll >= 999 ? '' : r.dosAll, r.x.purAmtRmb];
        })
      );
    }
    function ledMatchesShop(x) {
      if (S.shop === 'all') return true;
      if (Array.isArray(x.stores) && x.stores.length) return x.stores.indexOf(S.shop) !== -1;
      const st = String(x.store || 'Giga').toLowerCase().indexOf('ingozen') !== -1 ? 'InGozen' : 'Giga';
      return st === S.shop;
    }

    function rInventory(d) {
      const ledAll = (DATA && DATA.inventoryLedger) || [];
      const led = ledAll.filter(ledMatchesShop);
      if (!ledAll.length) {
        const isOld = !DATA || !DATA.serverVersion || DATA.serverVersion < '4.7';
        return '<div class="card c-pad empty" style="max-width:660px;margin:20px auto;text-align:left">'
          + '<div class="b" style="font-size:15.5px;margin-bottom:8px">' + (isOld ? '⚠️ 请重启新版后台（GooseOps 4.7）以加载全盘采购单与产品图库' : '暂无全盘库存数据') + '</div>'
          + '<div class="sub" style="line-height:1.8">' + (isOld ? '双击文件夹里的 <b>一键更新GooseOps.bat</b> 或 <b>启动GooseOps.bat</b>，会自动重启后台并拉取领星采购单明细 + 图库 + 国内仓库存 + 美加 FBA 库存。' : '请点击右上角「🔄 实时刷新领星」同步最新数据。') + '</div></div>';
      }

      const pendingTotalCnt = led.reduce(function (acc, x) {
        if (S.owner !== 'all' && x.principal !== S.owner) return acc;
        return acc + (x.orders || []).filter(function (o) {
          const tr = getPoTrack(o);
          const wait = Number(o.wait || 0);
          const arrived = Number(o.arrived || 0);
          const isClosed = tr.stage === 'closed' || (wait <= 0 && arrived >= 5) || (wait > 0 && wait < 5 && arrived > 0);
          return wait > 0 && !isClosed;
        }).length;
      }, 0);
      const pbSt = S.pb.status || {};
      const pbMini = pbSt.connected
        ? ('<span class="tag ' + (pbSt.mode === 'http' ? 'tag-ok' : 'tag-wn') + '" style="font-size:11px">🔗 ' + (pbSt.mode === 'http' ? '已联动采购看板' : '本机看板数据') + '</span>')
        : '';
      const viewBar = '<div class="card" style="padding:8px 12px"><div class="row-b">'
        + '<div class="pills">'
        + '<button class="pill ' + (S.inv.view !== 'logistics' ? 'on-ac' : '') + '" style="padding:5px 12px;font-size:12.5px" onclick="S.inv.view=\'ledger\';render()">📦 全盘库存总览（采购/到货/国内仓/FBA/销量）</button>'
        + '<button class="pill ' + (S.inv.view === 'logistics' ? 'on-ac' : '') + '" style="padding:5px 12px;font-size:12.5px" onclick="S.inv.view=\'logistics\';syncProcurementBoard(true);render()">🚚 采购物流跟进 <span class="pcnt">' + pendingTotalCnt + '单未到</span></button>'
        + '</div>'
        + '<div class="row-w" style="gap:8px">' + pbMini + '<span class="sub">' + (S.inv.view === 'logistics' ? '与独立采购看板双向实时同步 · 下单时间从早到晚' : '全链路库存盘子 · 已按左侧店铺与负责人联动') + '</span></div>'
        + '</div></div>';

      if (S.inv.view === 'logistics') {
        return rInvLogistics(d, led, viewBar);
      }

      const shopSuffix = S.shop !== 'all' ? (' · ' + S.shop) : '';
      const siteLabel = (S.site === 'US' ? '美站 US' : S.site === 'CA' ? '加站 CA' : '美+加合并') + shopSuffix;
      const emptySite = { avail: 0, fcRes: 0, inb: 0, soldTotal: 0, sold30: 0, sold7: 0, vel: 0 };
      const rowsAll = led.filter(function (x) {
        return S.owner === 'all' || x.principal === S.owner;
      }).map(function (x) {
        const u = S.shop !== 'all' ? ((x.usByStore && x.usByStore[S.shop]) || emptySite) : (x.us || emptySite);
        const ca = S.shop !== 'all' ? ((x.caByStore && x.caByStore[S.shop]) || emptySite) : (x.ca || emptySite);
        const avail = S.site === 'US' ? u.avail : S.site === 'CA' ? ca.avail : (u.avail + ca.avail);
        const fcRes = S.site === 'US' ? u.fcRes : S.site === 'CA' ? ca.fcRes : (u.fcRes + ca.fcRes);
        const inb = S.site === 'US' ? u.inb : S.site === 'CA' ? ca.inb : (u.inb + ca.inb);
        const soldTotal = S.site === 'US' ? u.soldTotal : S.site === 'CA' ? ca.soldTotal : (u.soldTotal + ca.soldTotal);
        const sold30 = S.site === 'US' ? u.sold30 : S.site === 'CA' ? ca.sold30 : (u.sold30 + ca.sold30);
        const sold7 = S.site === 'US' ? u.sold7 : S.site === 'CA' ? ca.sold7 : (u.sold7 + ca.sold7);
        const vel = Math.round((S.site === 'US' ? u.vel : S.site === 'CA' ? ca.vel : (u.vel + ca.vel)) * 100) / 100;
        const fbaTotal = avail + fcRes;
        const totalOnHand = x.localTotal + inb + fbaTotal;
        const totalPipe = x.waitQty + totalOnHand;
        const sellThrough = x.purQty > 0 ? Math.min(100, Math.round(soldTotal / x.purQty * 1000) / 10) : 0;
        const dosFba = vel > 0 ? Math.round((fbaTotal + inb) / vel) : ((fbaTotal + inb) > 0 ? 999 : 0);
        const dosAll = vel > 0 ? Math.round(totalPipe / vel) : (totalPipe > 0 ? 999 : 0);
        const isActive = (x.purQty > 0 || totalPipe > 0 || soldTotal > 0 || sold30 > 0);
        const isSeasonal = x.seasonId !== 'evergreen';
        // 采购全部已到货(waitQty===0) + 近30天无动销(sold30===0) + 无补货在途(inb===0) 的季节款默认隐藏（刚到国内仓尚未首销的新款除外）
        const isNewLocalOnly = (u.soldTotal + ca.soldTotal) === 0 && x.localTotal > 0;
        const isEndedSeasonal = isSeasonal && x.waitQty === 0 && sold30 === 0 && inb === 0 && !isNewLocalOnly;
        const isLowFba = vel >= 0.3 && dosFba <= 30;
        const isSlow = totalOnHand >= 150 && (vel < 0.5 || dosAll >= 150);

        // Summarize active/latest PO + manual tracking badge right on the row!
        const orders = x.orders || [];
        const pendOrders = orders.filter(function (o) { return o.wait > 0; });
        const focusPo = pendOrders[0] || orders[0] || null;
        const focusTrack = focusPo ? getPoTrack(focusPo) : null;
        const latestPoDate = focusPo ? focusPo.orderDate : '';
        const latestPoStage = focusTrack ? poStageInfo(focusTrack.stage) : null;
        const latestPoStageLbl = latestPoStage ? latestPoStage[1].replace(/^[^\u4e00-\u9fa5]+/, '') : '';
        const etas = pendOrders.map(function (o) { return getPoTrack(o).eta; }).filter(Boolean).sort();
        const nearestEta = etas[0] || (focusTrack && focusTrack.eta) || '';

        let statusTag = '<span class="tag tag-n">静默/筹备</span>';
        if (x.overdueQty > 0) statusTag = '<span class="tag tag-dg">🔴 采购逾期 ' + x.overdueQty + '</span>';
        else if (isEndedSeasonal) statusTag = '<span class="tag tag-n">🍂 过季已清/无补货</span>';
        else if (isLowFba && x.waitQty === 0 && x.localTotal < 30) statusTag = '<span class="tag tag-dg">🚨 需返单(FBA ' + dosFba + '天)</span>';
        else if (isLowFba && (x.localTotal >= 30 || x.waitQty > 0)) statusTag = '<span class="tag tag-wn">📦 速发FBA(国内有货/待到)</span>';
        else if (isSlow) statusTag = '<span class="tag tag-wn">⚠️ 压货/慢动销</span>';
        else if (x.waitQty > 0) statusTag = '<span class="tag tag-in">🏭 工厂生产中</span>';
        else if (inb > 0) statusTag = '<span class="tag tag-ac">🚢 大货在途</span>';
        else if (fbaTotal > 0 && vel > 0) statusTag = '<span class="tag tag-ok">✅ 库存健康</span>';
        return { x: x, u: u, ca: ca, avail: avail, fcRes: fcRes, fbaTotal: fbaTotal, inb: inb, soldTotal: soldTotal, sold30: sold30, sold7: sold7, vel: vel, totalOnHand: totalOnHand, totalPipe: totalPipe, sellThrough: sellThrough, dosFba: dosFba, dosAll: dosAll, isActive: isActive, isEndedSeasonal: isEndedSeasonal, isLowFba: isLowFba, isSlow: isSlow, statusTag: statusTag, pendCnt: pendOrders.length, latestPoDate: latestPoDate, latestPoStage: latestPoStage, latestPoStageLbl: latestPoStageLbl, nearestEta: nearestEta, hasManualPo: Boolean(focusTrack && focusTrack.isManual) };
      });

      const endedHiddenCnt = rowsAll.filter(function (r) { return r.isActive && r.isEndedSeasonal; }).length;
      const activeRows = rowsAll.filter(function (r) { return r.isActive && (S.inv.showEnded || !r.isEndedSeasonal); });
      const sCnt = {};
      activeRows.forEach(function (r) { sCnt[r.x.seasonId] = (sCnt[r.x.seasonId] || 0) + 1; });
      const seaBar = '<div class="pills">'
        + '<button class="pill ' + (S.inv.sea === 'all' ? 'on' : '') + '" onclick="S.inv.sea=\'all\';render()">全部季节 (' + activeRows.length + ')</button>'
        + d.seasons.filter(function (s) { return sCnt[s.id]; }).map(function (s) {
          return '<button class="pill ' + (S.inv.sea === s.id ? 'on-ac' : '') + '" onclick="S.inv.sea=\'' + s.id + '\';render()">' + esc(s.name) + ' <span class="pcnt">' + sCnt[s.id] + '</span></button>';
        }).join('') + '</div>';

      const q = (S.inv.q || '').trim().toLowerCase();
      const fil = rowsAll.filter(function (r) {
        if (S.inv.scope !== 'all' && !S.inv.showEnded && r.isEndedSeasonal) return false;
        if (S.inv.scope === 'active' && !r.isActive) return false;
        if (S.inv.scope === 'wait' && r.x.waitQty <= 0) return false;
        if (S.inv.scope === 'local' && r.x.localTotal <= 0) return false;
        if (S.inv.scope === 'inb' && r.inb <= 0) return false;
        if (S.inv.scope === 'low_fba' && !r.isLowFba) return false;
        if (S.inv.scope === 'slow' && !r.isSlow) return false;
        if (S.inv.sea !== 'all' && r.x.seasonId !== S.inv.sea) return false;
        return !q || (r.x.code + ' ' + r.x.shortNum + ' ' + r.x.pickSku + ' ' + r.x.msku + ' ' + r.x.cnName + ' ' + r.x.seasonName + ' ' + r.x.principal + ' ' + r.latestPoDate).toLowerCase().indexOf(q) !== -1;
      }).sort(function (a, b) {
        if (S.inv.sort === 'wait') return b.x.waitQty - a.x.waitQty || a.x.sortNum - b.x.sortNum;
        if (S.inv.sort === 'pur') return b.x.purQty - a.x.purQty || a.x.sortNum - b.x.sortNum;
        if (S.inv.sort === 'pipe') return b.totalPipe - a.totalPipe || a.x.sortNum - b.x.sortNum;
        if (S.inv.sort === 'local') return b.x.localTotal - a.x.localTotal || a.x.sortNum - b.x.sortNum;
        if (S.inv.sort === 'sold30') return b.sold30 - a.sold30 || a.x.sortNum - b.x.sortNum;
        if (S.inv.sort === 'dos') return (a.dosFba || 9999) - (b.dosFba || 9999) || b.vel - a.vel;
        if (S.inv.sort === 'po_date') return (b.latestPoDate || '').localeCompare(a.latestPoDate || '') || a.x.sortNum - b.x.sortNum;
        if (S.inv.sort === 'num_desc') return b.x.sortNum - a.x.sortNum;
        return a.x.sortNum - b.x.sortNum;
      });
      window._invExportRows = fil;

      // Aggregate KPIs for current filtered rows
      let tPur = 0, tPurAmt = 0, tRecv = 0, tWait = 0, tWaitAmt = 0, tLocal = 0, tLocalAvail = 0, tLocalLock = 0, tLocalCost = 0, tInb = 0, tAvail = 0, tFcRes = 0, tSoldTot = 0, tSold30 = 0;
      fil.forEach(function (r) {
        tPur += r.x.purQty; tPurAmt += r.x.purAmtRmb; tRecv += r.x.recvQty; tWait += r.x.waitQty; tWaitAmt += r.x.waitAmtRmb;
        tLocal += r.x.localTotal; tLocalAvail += r.x.localAvail; tLocalLock += r.x.localLock; tLocalCost += r.x.localCostRmb; tInb += r.inb; tAvail += r.avail; tFcRes += r.fcRes;
        tSoldTot += r.soldTotal; tSold30 += r.sold30;
      });
      const fWan = function (v) { return v >= 10000 ? ('¥' + (v / 10000).toFixed(1) + '万') : ('¥' + Math.round(v).toLocaleString('en-US')); };
      const kpiBar = '<div style="display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px">'
        + '<div class="stat-box" style="background:var(--surface);border:1px solid var(--line);padding:11px 13px"><div class="l">🛒 累计采购总量</div><div class="v tnum" style="font-size:18px">' + tPur.toLocaleString('en-US') + '<span class="sub"> 件</span></div><div class="sub" style="margin-top:2px">' + fWan(tPurAmt) + '</div></div>'
        + '<div class="stat-box" style="background:var(--surface);border:1px solid var(--line);padding:11px 13px"><div class="l">🏭 已到货 / 工厂待到货</div><div class="v tnum" style="font-size:18px"><span class="tok">' + tRecv.toLocaleString('en-US') + '</span> / <span class="tw">' + tWait.toLocaleString('en-US') + '</span></div><div class="sub" style="margin-top:2px">待交货 ' + fWan(tWaitAmt) + '</div></div>'
        + '<div class="stat-box" style="background:var(--surface);border:1px solid var(--line);padding:11px 13px"><div class="l">🏠 国内仓现货</div><div class="v tnum tt" style="font-size:18px">' + tLocalAvail.toLocaleString('en-US') + '<span class="sub"> 可用' + (tLocalLock > 0 ? (' +锁' + tLocalLock.toLocaleString('en-US')) : '') + '</span></div><div class="sub" style="margin-top:2px">合计 ' + tLocal.toLocaleString('en-US') + ' 件 · ' + fWan(tLocalCost) + '</div></div>'
        + '<div class="stat-box" style="background:var(--surface);border:1px solid var(--line);padding:11px 13px"><div class="l">🚢 FBA 真在途 (' + siteLabel + ')</div><div class="v tnum" style="font-size:18px;color:#2563EB">' + tInb.toLocaleString('en-US') + '<span class="sub"> 件</span></div><div class="sub" style="margin-top:2px">未接收在途货件</div></div>'
        + '<div class="stat-box" style="background:var(--surface);border:1px solid var(--line);padding:11px 13px"><div class="l">📦 FBA 在库 (' + siteLabel + ')</div><div class="v tnum tok" style="font-size:18px">' + tAvail.toLocaleString('en-US') + '<span class="sub"> 可售</span></div><div class="sub" style="margin-top:2px">调拨/预留 +' + tFcRes.toLocaleString('en-US') + '</div></div>'
        + '<div class="stat-box" style="background:var(--surface);border:1px solid var(--line);padding:11px 13px"><div class="l">📈 累计已销售 (' + siteLabel + ')</div><div class="v tnum" style="font-size:18px">' + tSoldTot.toLocaleString('en-US') + '<span class="sub"> 件</span></div><div class="sub" style="margin-top:2px">近30天 <b class="tt">' + tSold30.toLocaleString('en-US') + '</b> 件</div></div>'
        + '</div>';

      const waitCnt = activeRows.filter(function (r) { return r.x.waitQty > 0; }).length;
      const locCnt = activeRows.filter(function (r) { return r.x.localTotal > 0; }).length;
      const inbCnt = activeRows.filter(function (r) { return r.inb > 0; }).length;
      const lowCnt = activeRows.filter(function (r) { return r.isLowFba; }).length;
      const slowCnt = activeRows.filter(function (r) { return r.isSlow; }).length;

      const ctl = '<div class="row-b"><div class="pills">'
        + '<button class="pill ' + (S.inv.scope === 'active' ? 'on-ac' : '') + '" onclick="S.inv.scope=\'active\';render()">有效款 (' + activeRows.length + ')</button>'
        + '<button class="pill ' + (S.inv.scope === 'wait' ? 'on-ac' : '') + '" onclick="S.inv.scope=\'wait\';render()">🏭 工厂待到货 (' + waitCnt + ')</button>'
        + '<button class="pill ' + (S.inv.scope === 'local' ? 'on-ac' : '') + '" onclick="S.inv.scope=\'local\';render()">🏠 国内仓有货 (' + locCnt + ')</button>'
        + '<button class="pill ' + (S.inv.scope === 'inb' ? 'on-ac' : '') + '" onclick="S.inv.scope=\'inb\';render()">🚢 FBA在途 (' + inbCnt + ')</button>'
        + '<button class="pill ' + (S.inv.scope === 'low_fba' ? 'on-dg' : '') + '" onclick="S.inv.scope=\'low_fba\';render()">🚨 FBA低库存≤30天 (' + lowCnt + ')</button>'
        + '<button class="pill ' + (S.inv.scope === 'slow' ? 'on-dg' : '') + '" onclick="S.inv.scope=\'slow\';render()">⚠️ 慢动销/压货 (' + slowCnt + ')</button>'
        + '<button class="pill ' + (S.inv.scope === 'all' ? 'on' : '') + '" onclick="S.inv.scope=\'all\';render()">全部含空壳 (' + rowsAll.length + ')</button>'
        + '</div><div class="row-w">'
        + '<label style="font-size:12px;color:var(--ink2);display:inline-flex;align-items:center;gap:4px;cursor:pointer;user-select:none" title="显示采购已全到货、近30天0动销且无补货的过季款"><input type="checkbox" ' + (S.inv.showEnded ? 'checked' : '') + ' onchange="S.inv.showEnded=this.checked;render()"/>含已过季无动销(' + endedHiddenCnt + ')</label>'
        + '<select class="ctl" style="padding:4px 8px" onchange="S.inv.sort=this.value;render()">'
        + '<option value="num"' + (S.inv.sort === 'num' ? ' selected' : '') + '>🔢 编号从小到大</option>'
        + '<option value="num_desc"' + (S.inv.sort === 'num_desc' ? ' selected' : '') + '>🆕 最新编号在前</option>'
        + '<option value="po_date"' + (S.inv.sort === 'po_date' ? ' selected' : '') + '>📅 最近下单时间在前</option>'
        + '<option value="wait"' + (S.inv.sort === 'wait' ? ' selected' : '') + '>🏭 工厂待到货最多</option>'
        + '<option value="local"' + (S.inv.sort === 'local' ? ' selected' : '') + '>🏠 国内仓现货最多</option>'
        + '<option value="pipe"' + (S.inv.sort === 'pipe' ? ' selected' : '') + '>📦 全盘总库存最多</option>'
        + '<option value="pur"' + (S.inv.sort === 'pur' ? ' selected' : '') + '>🛒 累计采购最多</option>'
        + '<option value="sold30"' + (S.inv.sort === 'sold30' ? ' selected' : '') + '>🔥 近30天销量最多</option>'
        + '<option value="dos"' + (S.inv.sort === 'dos' ? ' selected' : '') + '>🚨 FBA可售天数最短</option>'
        + '</select>'
        + '<input data-fk="inv_q" class="ctl" style="width:170px;padding:4px 8px" value="' + esc(S.inv.q) + '" oninput="onSearchInp(function(){S.inv.q=event.target.value})" oncompositionend="window._ime=false;S.inv.q=this.value;render()" placeholder="搜编号/MSKU/下单日..." />'
        + '<button class="btn btn-sm btn-p" onclick="expInvCsv()">⬇ 导出全盘CSV</button>'
        + '</div></div>';

      const tbl = '<div class="card" style="overflow:hidden"><div class="c-head"><h2>📦 全盘采购 &amp; 库存台账（共 ' + fil.length + ' 款 · 点击产品或「跟单」查采购单）</h2><div class="row-w sub" style="font-size:11px;gap:8px"><span><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#10B981;margin-right:3px"></i>已销</span><span><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#0D7A6F;margin-right:3px"></i>FBA库</span><span><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#3B82F6;margin-right:3px"></i>在途</span><span><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#8B5CF6;margin-right:3px"></i>国内</span><span><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#F59E0B;margin-right:3px"></i>待到</span></div></div>'
        + '<div class="tw" style="max-height:70vh"><table class="ct"><thead><tr>'
        + '<th>产品 / 编号 / 季节</th><th>采购</th><th>已到 / 待到 / 跟单</th><th>国内仓</th><th>在途</th><th>FBA库</th><th>已销(累/30d)</th><th>全盘 &amp; 可售天</th><th>状态</th>'
        + '</tr></thead><tbody>'
        + (fil.map(function (r) {
          const x = r.x;
          const barTot = Math.max(1, r.soldTotal + r.fbaTotal + r.inb + x.localTotal + x.waitQty);
          const pct = function (n) { return (n / barTot * 100).toFixed(1); };
          const bar = '<div style="display:flex;height:6px;border-radius:4px;overflow:hidden;background:#EFECE4;width:96px;margin-top:4px">'
            + (r.soldTotal > 0 ? '<div style="width:' + pct(r.soldTotal) + '%;background:#10B981" title="已销售 ' + r.soldTotal + '"></div>' : '')
            + (r.fbaTotal > 0 ? '<div style="width:' + pct(r.fbaTotal) + '%;background:#0D7A6F" title="FBA在库 ' + r.fbaTotal + '"></div>' : '')
            + (r.inb > 0 ? '<div style="width:' + pct(r.inb) + '%;background:#3B82F6" title="FBA在途 ' + r.inb + '"></div>' : '')
            + (x.localTotal > 0 ? '<div style="width:' + pct(x.localTotal) + '%;background:#8B5CF6" title="国内仓 ' + x.localTotal + '"></div>' : '')
            + (x.waitQty > 0 ? '<div style="width:' + pct(x.waitQty) + '%;background:#F59E0B" title="工厂待到货 ' + x.waitQty + '"></div>' : '')
            + '</div>';
          const poCnt = (x.orders || []).length;
          const etaShort = r.nearestEta ? ('预计' + r.nearestEta.slice(5)) : '';
          const poLine = poCnt > 0
            ? ('<div style="margin-top:3px;display:flex;align-items:center;gap:3px;flex-wrap:wrap">'
              + (r.latestPoDate ? ('<span class="sub" style="font-size:10px">' + r.latestPoDate.slice(5) + '</span>') : '')
              + (r.hasManualPo && r.latestPoStage ? ('<span class="tag ' + r.latestPoStage[2] + '" style="padding:0 4px;font-size:10px">' + r.latestPoStage[1] + '</span>') : '')
              + (etaShort ? ('<span class="tag tag-ac" style="padding:0 4px;font-size:10px">' + etaShort + '</span>') : '')
              + '<button class="btn btn-sm ' + (r.pendCnt > 0 ? 'btn-soft' : 'btn-ghost') + '" style="padding:1px 5px;font-size:10px" onclick="openPoDrawer(\'' + jsq(x.code) + '\')">📋' + (r.pendCnt > 0 ? (r.pendCnt + '待') : (poCnt + '单')) + '</button>'
              + '</div>')
            : '';
          return '<tr>'
            + '<td style="min-width:190px;max-width:215px"><div class="row-w" style="flex-wrap:nowrap;gap:7px">'
            + skuImgT(x.asin, x.picUrl, 36, x.shortNum, x.code + ' · ' + (x.cnName || x.seasonName))
            + '<div style="min-width:0;cursor:pointer" onclick="openPoDrawer(\'' + jsq(x.code) + '\')" title="点击查看全部采购单下单时间与跟单进度"><div class="b" style="font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(x.code) + ' <span class="sub" style="font-weight:500">' + esc(x.msku !== x.pickSku ? x.msku : x.pickSku) + '</span></div>'
            + '<div class="sub" style="font-size:10.5px;max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(x.cnName || x.seasonName) + '</div>'
            + '<div class="sub" style="font-size:10px">' + esc(x.principal + ' · ' + x.seasonName) + '</div></div></div></td>'
            + '<td class="tnum"><div class="b">' + x.purQty.toLocaleString('en-US') + '</div><div class="sub" style="font-size:10.5px">' + (x.purAmtRmb > 0 ? fWan(x.purAmtRmb) : '-') + '</div></td>'
            + '<td class="tnum" style="min-width:130px"><div class="row-w" style="gap:5px"><span class="tok b">到' + x.recvQty.toLocaleString('en-US') + '</span>' + (x.waitQty > 0 ? ('<span class="tw b">待' + x.waitQty.toLocaleString('en-US') + '</span>') : '<span class="sub">待0</span>') + '</div>' + poLine + '</td>'
            + '<td class="tnum"><div class="b ' + (x.localTotal > 0 ? 'tt' : 'sub') + '">' + x.localAvail.toLocaleString('en-US') + '</div>' + (x.localLock > 0 ? ('<div class="sub" style="font-size:10.5px">锁+' + x.localLock + '</div>') : '<div class="sub" style="font-size:10.5px">' + (x.localCostRmb > 0 ? fWan(x.localCostRmb) : '-') + '</div>') + '</td>'
            + '<td class="tnum"><div class="b" style="color:' + (r.inb > 0 ? '#2563EB' : 'var(--ink-3)') + ';cursor:' + (r.inb > 0 ? 'pointer' : 'default') + '" ' + (r.inb > 0 ? ('title="点击直达物流面板定位该SKU" onclick="jumpFreightSku(\'' + jsq(x.code) + '\')"') : '') + '>' + r.inb.toLocaleString('en-US') + '</div>' + (S.site === 'ALL' && (r.u.inb > 0 || r.ca.inb > 0) ? ('<div class="sub" style="font-size:10.5px">美' + r.u.inb + '/加' + r.ca.inb + '</div>') : '') + '</td>'
            + '<td class="tnum"><div class="b ' + (r.avail > 0 ? 'tok' : 'sub') + '">' + r.avail.toLocaleString('en-US') + '</div>' + (r.fcRes > 0 ? ('<div class="sub" style="font-size:10.5px">调+' + r.fcRes + '</div>') : (S.site === 'ALL' && (r.u.avail > 0 || r.ca.avail > 0) ? ('<div class="sub" style="font-size:10.5px">美' + r.u.avail + '/加' + r.ca.avail + '</div>') : '')) + '</td>'
            + '<td class="tnum"><div class="b">' + r.soldTotal.toLocaleString('en-US') + ' <span class="sub" style="font-weight:500">(' + r.sellThrough + '%)</span></div><div class="sub" style="font-size:10.5px">30d <b>' + r.sold30 + '</b> · 日' + r.vel + '</div></td>'
            + '<td class="tnum"><div class="b">盘' + r.totalPipe.toLocaleString('en-US') + '</div><div class="sub" style="font-size:10.5px">FBA' + (r.dosFba >= 999 ? '∞' : (r.dosFba + 'd')) + '·全' + (r.dosAll >= 999 ? '∞' : (r.dosAll + 'd')) + '</div>' + bar + '</td>'
            + '<td style="white-space:nowrap">' + r.statusTag + '</td></tr>';
        }).join('') || '<tr><td colspan="9" class="empty">当前筛选条件下暂无产品</td></tr>') + '</tbody></table></div></div>';

      return '<div class="stack">' + viewBar + kpiBar + seaBar + ctl + tbl + '</div>';
    }

