    // ==================== 360° DRAWER ====================
    function findP(key) {
      if (!key || !DATA) return null;
      const sp = key.split(':');
      let store = '', site = '', asin = '';
      if (sp.length === 3) { store = sp[0]; site = sp[1]; asin = sp[2]; }
      else { site = sp[0]; asin = sp[1]; }
      const list = site === 'CA' ? DATA.ca.products : site === 'US' ? DATA.us.products : DATA.us.products.concat(DATA.ca.products);
      return list.find(function (p) { return p.asin === asin && (!store || p.store === store); })
        || DATA.us.products.find(function (p) { return p.asin === asin; })
        || DATA.ca.products.find(function (p) { return p.asin === asin; });
    }
    function openDrawer(key) { const p = findP(key); if (!p) return; S.dKey = key; S.sCost = p.cost; S.sSea = p.sea; S.sAir = p.air; rDrawer(); document.getElementById('drawer').classList.add('open'); }
    function closeDrawer() { document.getElementById('drawer').classList.remove('open'); }
    function rDrawer() {
      const p = findP(S.dKey); if (!p) return;
      const body = document.getElementById('dBody');
      const ae = document.activeElement;
      const fk = (ae && ae.getAttribute) ? ae.getAttribute('data-fk') : null;
      let ss = null, se = null;
      if (fk) { try { ss = ae.selectionStart; se = ae.selectionEnd; } catch (e) {} }
      document.getElementById('dTitle').textContent = p.msku + ' · ' + p.store + ' · ' + p.seasonName;
      const fba = p.unitFba || (p.site === 'CA' ? 6.2 : 4.2), adU = p.w.d30.vol > 0 ? (p.spend / p.w.d30.vol) : 0;
      const seaN = p.price > 0 ? (p.price * 0.85 - fba - Number(S.sCost) - Number(S.sSea) - adU) : 0;
      const airN = p.price > 0 ? (p.price * 0.85 - fba - Number(S.sCost) - Number(S.sAir) - adU) : 0;
      const seaG = p.price > 0 ? (seaN / p.price * 100) : 0, airG = p.price > 0 ? (airN / p.price * 100) : 0;
      const pc = calcPacing(p);
      const g = p.grade || {};
      const bd = g.bd;
      const gradeCard = '<div class="card c-pad">'
        + '<div class="row-b"><div class="b">🎯 14天100分极速定级' + (g.score != null ? (' · <span class="' + (g.code === 'TRAP' ? 'ttrap' : g.score >= 75 ? 'tok' : g.score >= 55 ? 'tw' : 'td') + '">' + g.score + '分</span>') : '') + '</div><span class="tag ' + gradeToneCls(g.tone) + '">' + esc(g.label || '') + '</span></div>'
        + ((g.seedText || g.promoTag) ? ('<div class="row-w" style="margin-top:6px;gap:6px">' + (g.seedText ? ('<span class="tag ' + (g.seedAlert === 'S_SEED' ? 'tag-ok' : 'tag-dg') + '">' + esc(g.seedText) + '</span>') : '') + (g.promoTag ? ('<span class="tag tag-wn">' + esc(g.promoTag) + '</span>') : '') + '</div>') : '')
        + (bd ? ('<div class="g5 tnum" style="margin-top:8px">' + [
          ['动销', bd.vel, 25, p.w.d14.vol + '件'],
          ['CVR', bd.cvr, 25, p.w.d14.cvr + '%'],
          ['CTR', bd.ctr, 15, (p.w.d14.ctr || 0) + '%'],
          ['自然/广', bd.org, 20, (p.w.d14.nat || 0) + '%'],
          ['裸毛利', bd.prc, 15, (g.preAdM || 0) + '%·' + p.sym + (g.unitPre || 0)]
        ].map(function (it) {
          return '<div class="stat-box" style="padding:6px 8px"><div class="l">' + it[0] + ' (' + it[3] + ')</div><div class="v" style="font-size:13.5px">' + it[1] + '<span class="sub">/' + it[2] + '</span></div></div>';
        }).join('') + '</div>') : '')
        + '<div class="sub" style="margin-top:7px">' + esc(g.advice || '') + '</div></div>';
      body.innerHTML = '<div class="stack">'
        + '<div class="row-w" style="align-items:flex-start;gap:14px"><div style="cursor:zoom-in;text-align:center" onclick="openLb(\'' + p.asin + '\')">' + imgT(p.asin, 110, !p.hasMainImg) + '<div class="sub tt b" style="margin-top:4px">' + (p.hasMainImg ? '放大主图' : '暂缺主图') + '</div></div>'
        + '<div style="flex:1;min-width:0"><div class="b" style="font-size:15.5px">' + esc(p.msku) + ' <span class="tag tag-ac">' + esc(p.store) + '</span></div><div class="sub" style="margin-top:4px">' + esc(p.title) + '</div><div class="sub" style="margin-top:5px">ASIN: <b>' + esc(p.asin) + '</b> · ' + esc(p.principal + ' · ' + p.seasonName + ' · ' + p.fw.tag) + '</div>'
        + '<div class="row-w" style="margin-top:9px;gap:5px">'
        + '<button class="btn btn-sm btn-p" onclick="closeDrawer();jumpAsin(\'' + p.site + ':' + p.asin + '\',\'' + jsq(p.model || p.msku) + '\')">🎯 看广告</button>'
        + '<button class="btn btn-sm btn-soft" onclick="closeDrawer();jumpFreightSku(\'' + jsq(p.model || p.msku) + '\',\'' + jsq(p.store) + '\')">🚛 查物流</button>'
        + '<button class="btn btn-sm" onclick="closeDrawer();openPoDrawer(\'' + jsq(p.model || p.msku) + '\')">📦 查采购单</button>'
        + '<button class="btn btn-sm" onclick="closeDrawer();jumpPacingSku(\'' + jsq(p.model || p.msku) + '\')">📅 50天控速</button>'
        + '<button class="btn btn-sm" onclick="closeDrawer();S.tab=\'pricing\';selectPricingModel(\'' + jsq(p.model) + '\')">🧮 定价</button>'
        + '<button class="btn btn-sm" onclick="quickLog(\'' + p.store + '\',\'' + p.site + '\',\'' + p.asin + '\',\'常规复盘\',\'' + jsq(p.msku + ' 专项跟进') + '\')">+复盘</button>'
        + '<a class="btn btn-sm" href="' + esc(p.amazonUrl) + '" target="_blank">Amazon ↗</a></div></div></div>'
        + gradeCard
        + '<div class="card c-pad"><div class="row-b" style="margin-bottom:8px"><div class="b">💰 7 / 14 / 30 天订单利润（已扣真实 FBM 运费）</div>'
        + ((getAdjOrderProfit(p, 'd14').hasFbm || getAdjOrderProfit(p, 'd30').hasFbm) ? ('<button class="btn btn-sm btn-soft" onclick="closeDrawer();S.tab=\'anomaly\';S.anTab=\'fbm\';S.fbmAn.q=\'' + jsq(p.model || p.asin) + '\';render()">✈️ FBM拆解 →</button>') : '')
        + '</div><div class="g3 tnum">' + [['d7', '近7天'], ['d14', '近14天'], ['d30', '近30天']].map(function (x) {
          const w = p.w[x[0]];
          const adj = getAdjOrderProfit(p, x[0]);
          const cls = adj.om >= 22 ? 'tok' : adj.om < 0 ? 'td' : 'tw';
          return '<div class="stat-box"><div class="l">' + x[1] + ' · ' + w.vol + '件' + (adj.hasFbm ? (' <span style="color:#B45309">(含FBM ' + adj.mfnV + ')</span>') : '') + '</div><div class="v ' + cls + '">' + adj.om + '% <span class="sub">(' + fM0(adj.op, p.sym) + ')</span></div>' + (adj.hasFbm ? ('<div class="sub" style="font-size:10.5px;color:#B45309">扣运 -' + fM(adj.fbmShipDeduct, p.sym) + '</div>') : '') + '</div>';
        }).join('') + '</div></div>'
        + '<div class="card c-pad"><div class="row-b"><div class="b">🚢 未来 50 天控速</div><span class="tag ' + (pc.gap ? 'tag-dg' : 'tag-ac') + '">' + esc(pc.plbl) + '</span></div><div class="sub" style="margin-top:5px">可售 <b>' + p.avail + '</b> · 在途 <b>' + p.inb + '</b>' + (pc.etaMD ? (' (' + pc.etaMD + ' 到 +' + pc.etaQ + ')') : '') + ' · 日销 <b>' + pc.vel + '/天</b>' + (pc.gap ? (' · <b class="td">控速≤' + pc.safeV + '/天</b>') : '') + '</div></div>'
        + '<div class="card c-pad"><div class="b" style="margin-bottom:8px">🧮 海运 vs 空运净利测算</div><div class="g3" style="margin-bottom:8px"><label class="sub">采购(' + p.sym + ')<input data-fk="dr_cost" class="ctl" style="width:100%;margin-top:3px" type="text" inputmode="decimal" value="' + esc(S.sCost) + '" oninput="S.sCost=this.value;rDrawer()" /></label><label class="sub">海运(' + p.sym + ')<input data-fk="dr_sea" class="ctl" style="width:100%;margin-top:3px" type="text" inputmode="decimal" value="' + esc(S.sSea) + '" oninput="S.sSea=this.value;rDrawer()" /></label><label class="sub">空运(' + p.sym + ')<input data-fk="dr_air" class="ctl" style="width:100%;margin-top:3px" type="text" inputmode="decimal" value="' + esc(S.sAir) + '" oninput="S.sAir=this.value;rDrawer()" /></label></div><div class="g2"><div class="stat-box"><div class="l">🚢 海运净利</div><div class="v tnum ' + (seaG >= 20 ? 'tok' : 'tw') + '">' + seaG.toFixed(1) + '% (' + fM(seaN, p.sym) + ')</div></div><div class="stat-box"><div class="l">✈️ 空运净利</div><div class="v tnum ' + (airG >= 15 ? 'tt' : 'td') + '">' + airG.toFixed(1) + '% (' + fM(airN, p.sym) + ')</div></div></div></div></div>';
      if (fk && body.querySelector) {
        const nxt = body.querySelector('[data-fk="' + fk + '"]');
        if (nxt) { nxt.focus(); if (ss !== null && nxt.setSelectionRange) { try { nxt.setSelectionRange(ss, se); } catch (e) {} } }
      }
    }

    // ACTIONS
    function openMobNav() {
      const sb = document.getElementById('sideBar'), mk = document.getElementById('sideMask');
      if (sb) sb.classList.add('open');
      if (mk) mk.classList.add('open');
    }
    function closeMobNav() {
      const sb = document.getElementById('sideBar'), mk = document.getElementById('sideMask');
      if (sb) sb.classList.remove('open');
      if (mk) mk.classList.remove('open');
    }
    function closeMobileModal() {
      const m = document.getElementById('mobModal');
      if (m) m.classList.remove('open');
    }
    async function openMobileModal() {
      closeMobNav();
      const m = document.getElementById('mobModal');
      const body = document.getElementById('mobBody');
      if (m) m.classList.add('open');
      if (!body) return;
      body.innerHTML = '<div class="sub">⏳ 正在检测本机外网隧道 / Tailscale / 局域网地址...</div>';
      try {
        const res = await fetch('/api/mobile-info');
        const info = await res.json();
        const urlRow = function (url, tag, tone) {
          return '<div class="row-b" style="padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:var(--subtle);gap:8px;margin-top:6px">'
            + '<div style="min-width:0;flex:1"><span class="tag ' + tone + '" style="font-size:10.5px">' + tag + '</span>'
            + '<div class="b" style="font-family:monospace;font-size:12px;word-break:break-all;margin-top:3px">' + esc(url) + '</div></div>'
            + '<button class="btn btn-sm btn-p" onclick="copyTxt(\'' + jsq(url) + '\',\'访问链接\')">📋 复制</button></div>';
        };
        const passCard = info.passcodeEnabled
          ? '<div class="tag tag-ok" style="padding:5px 10px;font-size:12px">🔒 已开启外网访问口令保护（电脑本机免密，手机登录一次 30 天免输）</div>'
          : '<div class="tag tag-wn" style="padding:5px 10px;font-size:12px">⚠️ 尚未设置外网口令 · 双击「开启手机外网访问.bat」时会自动引导设置</div>';
        const tunnelHtml = info.tunnelUrl
          ? ('<div class="card c-pad"><div class="b">🌐 出门 4G / 5G 公网加密链接（电脑端已验证）</div>'
            + urlRow(info.tunnelUrl, 'HTTPS 加密公网', 'tag-ok')
            + (info.tunnelUpdatedAt ? ('<div class="sub" style="margin-top:6px">最近验证：' + esc(info.tunnelUpdatedAt) + ' · 发微信到手机直接点开即可</div>') : '')
            + '</div>')
          : ('<div class="card c-pad"><div class="b">🌐 出门 4G / 5G 外网访问（推荐）</div>'
            + '<div class="sub" style="margin-top:6px;line-height:1.7">在电脑文件夹里双击 <b><code>开启手机外网访问.bat</code></b>：<br/>1) 自动检查并引导设置手机访问口令（防泄露）；<br/>2) 等待 HTTPS 验证通过后复制新链接。首次自动生成的口令在电脑项目目录 .env 的 MOBILE_PASSCODE 一行，请勿分享整个文件。</div></div>');
        const tsHtml = (info.tailscaleUrls && info.tailscaleUrls.length)
          ? ('<div class="card c-pad"><div class="b">🛡️ Tailscale 永久固定私网地址（已检测到）</div>'
            + info.tailscaleUrls.map(function (u) { return urlRow(u, '永久固定 IP', 'tag-ac'); }).join('')
            + '<div class="sub" style="margin-top:6px">手机装好 Tailscale 后此地址永久不变，无需每次开隧道。</div></div>')
          : '';
        const lanHtml = (info.lanUrls && info.lanUrls.length)
          ? ('<div class="card c-pad"><div class="b">📶 同公司 Wi-Fi 局域网直连</div>'
            + info.lanUrls.map(function (u) { return urlRow(u, '局域网', 'tag-n'); }).join('') + '</div>')
          : '';
        const tipHtml = '<div class="card c-pad"><div class="b">💡 手机端使用小技巧</div>'
          + '<div class="sub" style="margin-top:5px;line-height:1.7">• <b>添加到主屏幕</b>：Safari 点底部「分享 → 添加到主屏幕」，Chrome 点右上角「添加到主屏幕」，就能像原生 App 一样全屏打开。<br/>'
          + '• <b>单手操作</b>：点左上角 <b>☰</b> 展开/收起菜单；顶部搜索框直接搜款号/中文/PO/FBA。</div></div>';
        body.innerHTML = '<div class="stack">' + passCard + tunnelHtml + tsHtml + lanHtml + tipHtml + '</div>';
      } catch (e) {
        body.innerHTML = '<div class="td">读取本机访问地址失败：' + esc(e.message || e) + '</div>';
      }
    }

    function goTab(id) {
      closeMobNav();
      S.tab = id;
      // Allow another read on explicit navigation after a failed request.
      if (id === 'goals' && !S.goals.data) S.goals.error = '';
      if (id === 'fbm_anomaly' && !S.fbm.data) S.fbm.error = '';
      render();
    }
    function jumpAsin(key, modelHint) {
      const sp = key.split(':');
      if (S.site !== 'ALL' && S.site !== sp[0]) S.site = sp[0];
      let mKey = String(modelHint || '').trim().toUpperCase();
      if (!mKey && DATA) {
        const d = getData();
        const hit = (d.products || []).find(function (p) { return p.asin === sp[1] && (!sp[0] || p.site === sp[0]); });
        if (hit) mKey = String(hit.model || hit.msku || '').toUpperCase();
      }
      S.tab = 'ads'; S.adView = 'desk'; S.adOnlyAbn = false; S.adSea = 'all'; S.selAsin = key;
      if (mKey) S.adSku = mKey;
      render();
    }
    function jumpFreightSku(model, store) {
      S.tab = 'pacing'; S.pMode = 'freight'; S.frFil = 'all'; S.frCarrier = 'all'; S.frChan = 'all'; S.frQ = '';
      S.frSku = String(model || '').trim().toUpperCase();
      S.frSkuQ = '';
      if (store && (/ingozen/i.test(store) || /giga/i.test(store))) {
        S.frShop = /ingozen/i.test(store) ? 'InGozen' : 'Giga';
      } else {
        S.frShop = 'all';
      }
      render();
    }
    function jumpPacingSku(model) {
      S.tab = 'pacing'; S.pMode = 'matrix'; S.pSea = 'all'; S.pFil = 'all'; S.pShowZero = true;
      S.pQ = String(model || '').trim();
      render();
    }
    function quickLog(store, site, asin, cat, title) {
      const p = findP(store + ':' + site + ':' + asin);
      const base = p ? { vel: p.vel, cvr: p.w.d7.cvr || p.cvr, om: p.w.d7.om || p.gm, avail: p.avail } : null;
      const item = p ? { key: p.store + ':' + p.site + ':' + p.asin, store: p.store, site: p.site, asin: p.asin, msku: p.msku, owner: p.principal, base: base } : null;
      S.ops.tasks.unshift({ id: 't' + Date.now() + '_' + Math.random().toString(36).slice(2), date: todayStr(), store: store, site: site, asin: asin, msku: p ? p.msku : '', owner: p ? p.principal : '', cat: cat, title: title, status: 'todo', rev: '', base: base, items: item ? [item] : [] });
      saveOps('已记入「每日复盘」并拍下当前基线'); render();
    }
    function addTask() {
      const el = document.getElementById('tTitle');
      const title = (el ? el.value : '').trim();
      if (!title) { toast('请输入今日操作内容'); return; }
      const items = (S.dPickKeys || []).map(function (k) {
        const p = findP(k);
        if (!p) return null;
        return {
          key: p.store + ':' + p.site + ':' + p.asin,
          store: p.store, site: p.site, asin: p.asin, msku: p.msku, owner: p.principal,
          base: { vel: p.vel, cvr: p.w.d7.cvr || p.cvr, om: p.w.d7.om || p.gm, avail: p.avail }
        };
      }).filter(Boolean);
      const first = items[0] || null;
      S.ops.tasks.unshift({
        id: 't' + Date.now() + '_' + Math.random().toString(36).slice(2),
        date: todayStr(),
        store: first ? first.store : 'Giga',
        site: first ? first.site : (S.site === 'ALL' ? 'US' : S.site),
        asin: items.length === 1 ? first.asin : '',
        msku: items.length === 1 ? first.msku : (items.length > 1 ? (items.length + '款联动') : ''),
        owner: first ? first.owner : (S.owner === 'all' ? '' : S.owner),
        cat: S.dCat,
        title: title,
        status: 'todo',
        rev: '',
        base: items.length === 1 ? first.base : null,
        items: items
      });
      if (first) S.revKey = first.key;
      S.dPickKeys = [];
      S.dPickOpen = false;
      saveOps(items.length > 1 ? ('已保存事项并同步为 ' + items.length + ' 款 SKU 拍下基线') : '已保存事项'); render();
    }
    function togTask(id, ck) { const t = S.ops.tasks.find(function (x) { return x.id === id; }); if (t) { t.status = ck ? 'done' : 'todo'; saveOps(); render(); } }
    function updTaskRev(id, v) { const t = S.ops.tasks.find(function (x) { return x.id === id; }); if (t) { t.rev = v; saveOps('已保存复盘结论', 650); } }
    function startEditTask(id) {
      S.editTaskId = id;
      render();
      setTimeout(function () {
        const inp = document.getElementById('editTaskTitle_' + id);
        if (inp) { inp.focus(); try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {} }
      }, 20);
    }
    function cancelEditTask() { S.editTaskId = ''; render(); }
    function saveTaskEdit(id) {
      const t = S.ops.tasks.find(function (x) { return x.id === id; });
      if (!t) return;
      const inp = document.getElementById('editTaskTitle_' + id);
      const sel = document.getElementById('editTaskCat_' + id);
      const nextTitle = inp ? inp.value.trim() : '';
      if (!nextTitle) { toast('具体措施不能为空'); return; }
      t.title = nextTitle;
      if (sel && sel.value) t.cat = sel.value;
      S.editTaskId = '';
      saveOps('已更新具体措施'); render();
    }
    function delTask(id) { S.ops.tasks = S.ops.tasks.filter(function (x) { return x.id !== id; }); if (S.editTaskId === id) S.editTaskId = ''; saveOps(); render(); }
    function updLP(k, patch) { S.ops.lp[k] = Object.assign({ stage: 'not_started', mainImgOk: false, galleryOk: false, aplusOk: false, videoOk: false, seoOk: false, note: '' }, S.ops.lp[k] || {}, patch); saveOps('已保存进度'); render(); }
    function setShipTd(id, v) { S.ops.shipTd[id] = Math.max(1, Math.min(120, Number(v) || 30)); saveOps('已更新到仓天数并重算每日库存'); render(); }
    function togRoot(sid, root) { if (!S.rootPicked[sid]) S.rootPicked[sid] = {}; S.rootPicked[sid][root] = !S.rootPicked[sid][root]; render(); }
    function pickAllPre(sid) { const sel = (window._curRootSel && window._curRootSel.seasonId === sid) ? window._curRootSel : getData().ads.roots.find(function (r) { return r.seasonId === sid; }); if (!sel) return; if (!S.rootPicked[sid]) S.rootPicked[sid] = {}; (sel.presetConflictRoots || []).forEach(function (r) { S.rootPicked[sid][r.root] = true; }); render(); toast('已全选互斥词根'); }
    function copySeasonRoots(sid, withPre) { const sel = (window._curRootSel && window._curRootSel.seasonId === sid) ? window._curRootSel : getData().ads.roots.find(function (r) { return r.seasonId === sid; }); if (!sel) return; const set = {}; (sel.irrelevantRoots || []).forEach(function (r) { set[r.root] = 1; }); if (withPre) (sel.presetConflictRoots || []).forEach(function (r) { set[r.root] = 1; }); const arr = Object.keys(set); copyTxt(arr.join('\n'), sel.seasonName + ' 否词根(' + arr.length + ')'); }
    function expRootsCsv(sid) { const sel = (window._curRootSel && window._curRootSel.seasonId === sid) ? window._curRootSel : getData().ads.roots.find(function (r) { return r.seasonId === sid; }); if (!sel) return; const picked = S.rootPicked[sid] || {}; const arr = Object.keys(picked).filter(function (k) { return picked[k]; }); dlCsv('root-negate-' + sid + '.csv', ['Season', 'Root', 'MatchType'], arr.map(function (r) { return [sel.seasonName, r, 'negativePhrase']; })); }
    function expPoolCsv() { const d = getData(); const pool = window._curExpRows || (S.expKind === 'head' ? d.ads.exp.head : d.ads.exp.lt).filter(function (t) { return (S.expSea === 'all' || t.seasonId === S.expSea) && (!S.expOnlyNew || !t.alreadyExact); }); dlCsv('expand-' + S.expKind + (S.adSku ? ('-' + S.adSku) : '') + '.csv', ['Site', 'Season', 'Owner', 'Keyword', 'Match', 'Bid', 'Orders', 'CVR', 'ACoS'], pool.map(function (t) { return [t.site, t.seasonName, t.principal, t.query, 'exact', t.suggestedBid, t.orders, t.cvr, t.acos]; })); }
    function togSkuRoot(skuKey, root) { if (!S.skuRootPicked[skuKey]) S.skuRootPicked[skuKey] = {}; S.skuRootPicked[skuKey][root] = !S.skuRootPicked[skuKey][root]; render(); }
    function pickAllSkuPre(skuKey) {
      const a = getData().ads.byAsin.find(function (x) { return (x.site + ':' + x.asin) === skuKey; });
      if (!a) return;
      if (!S.skuRootPicked[skuKey]) S.skuRootPicked[skuKey] = {};
      (a.presetRoots || []).forEach(function (r) { S.skuRootPicked[skuKey][r.root] = true; });
      render(); toast('已全选该款前置互斥词根');
    }
    function expSkuRootsCsv(skuKey, msku) {
      const picked = S.skuRootPicked[skuKey] || {};
      const arr = Object.keys(picked).filter(function (k) { return picked[k]; });
      dlCsv('sku-negate-roots-' + (msku || skuKey) + '.csv', ['MSKU', 'Root', 'MatchType'], arr.map(function (r) { return [msku, r, 'negativePhrase']; }));
    }
    function expSkuPoolCsv(msku) {
      const rows = window._skuExpRows || [];
      dlCsv('sku-expand-' + (msku || 'sku') + '.csv', ['MSKU', 'Keyword', 'Type', 'Source', 'Match', 'SuggestedBid', 'Orders', 'CVR', 'ACoS'], rows.map(function (t) {
        return [msku, t.query, (t.wordCount <= 3 ? 'Head' : 'LongTail'), (t.fromSelf ? 'Self' : 'SameSeason'), 'exact', t.suggestedBid, t.orders, t.cvr, t.acos];
      }));
    }

    function renderGSearch(val) {
      const dd = document.getElementById('gSearchDD');
      const q = (val || '').trim().toLowerCase();
      if (!q || !DATA) { dd.classList.remove('open'); return; }
      const d = getData();
      const led = (DATA && DATA.inventoryLedger) || [];
      const cnByCode = {};
      led.forEach(function (x) { if (x && x.code && x.cnName) cnByCode[String(x.code).toUpperCase()] = x.cnName; });

      // 1. Live Amazon Products (with Chinese name + red/green status + one-click jumps)
      const pHits = (d.products || []).filter(function (p) {
        const cn = cnByCode[String(p.model || '').toUpperCase()] || '';
        return (p.msku + ' ' + p.model + ' ' + p.asin + ' ' + p.seasonName + ' ' + p.title + ' ' + cn + ' ' + p.store).toLowerCase().indexOf(q) !== -1;
      }).sort(function (a, b) { return a.mNum - b.mNum; }).slice(0, 7);

      // 2. FBA Shipments / Waybills
      const shipSeen = {};
      const shHits = (d.shipments || []).concat(d.historyShipments || []).filter(function (sh) {
        if (!sh || !sh.id || shipSeen[sh.id]) return false;
        const hit = (sh.id + ' ' + (sh.name || '') + ' ' + (sh.waybillNo || '') + ' ' + (sh.destWh || '') + ' ' + (sh.store || '')).toLowerCase().indexOf(q) !== -1;
        if (hit) shipSeen[sh.id] = 1;
        return hit;
      }).slice(0, 4);

      // 3. Procurement Ledger / Unlisted New Models / PO Numbers
      const pModelSet = {};
      pHits.forEach(function (p) { if (p.model) pModelSet[String(p.model).toUpperCase()] = 1; });
      const poHits = [];
      led.forEach(function (x) {
        if (poHits.length >= 4) return;
        const orders = x.orders || [];
        const matchedPo = orders.find(function (o) { return String(o.sn || '').toLowerCase().indexOf(q) !== -1; });
        const selfMatch = (String(x.code || '') + ' ' + String(x.cnName || '') + ' ' + String(x.pickSku || '')).toLowerCase().indexOf(q) !== -1;
        if (matchedPo || (selfMatch && !pModelSet[String(x.code || '').toUpperCase()])) {
          poHits.push({ x: x, po: matchedPo || null });
        }
      });

      const closeDD = "closeGlobalSearch();";
      let out = '';
      if (pHits.length) {
        out += '<div class="gs-grp">在售产品 (' + pHits.length + ') · 点行进单品决策台</div>' + pHits.map(function (p) {
          const adj = getAdjOrderProfit(p, 'd14');
          const shopTag = p.store === 'InGozen' ? '<span class="tag tag-wn" style="font-size:10px;padding:0 4px">IG</span>' : '<span class="tag tag-in" style="font-size:10px;padding:0 4px">Giga</span>';
          const stockTag = p.avail <= 0 ? '<span class="tag tag-dg" style="font-size:10px;padding:0 4px">断货</span>' : ('<span class="sub tnum">库' + p.avail + (p.inb > 0 ? ('+' + p.inb + '途') : '') + '</span>');
          const profTag = p.w.d14.vol > 0 ? ('<span class="tnum ' + (adj.om < 0 ? 'td b' : adj.om < 15 ? 'tw b' : 'tok') + '" style="font-size:11px">14d ' + adj.om + '%</span>') : '';
          return '<div class="gs-item" onclick="' + closeDD + 'jumpSkuDesk(\'' + p.store + ':' + p.site + ':' + p.asin + '\')">'
            + imgT(p.asin, 34, !p.hasMainImg)
            + '<div style="flex:1;min-width:0"><div class="row-w" style="gap:4px">' + shopTag + '<span class="b" style="font-size:12px">' + esc(p.msku) + '</span>' + stockTag + profTag + '</div>'
            + '<div class="sub" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(p.site + ' · ' + p.seasonName + (cnByCode[String(p.model || '').toUpperCase()] ? (' · ' + cnByCode[String(p.model || '').toUpperCase()]) : '')) + '</div></div>'
            + '<div class="gs-acts" onclick="event.stopPropagation()">'
            + '<button class="btn btn-sm btn-soft" style="padding:2px 6px;font-size:11px" onclick="' + closeDD + 'jumpAsin(\'' + p.site + ':' + p.asin + '\',\'' + jsq(p.model || p.msku) + '\')">广告</button>'
            + '<button class="btn btn-sm" style="padding:2px 6px;font-size:11px" onclick="' + closeDD + 'jumpFreightSku(\'' + jsq(p.model || p.msku) + '\',\'' + jsq(p.store) + '\')">物流</button>'
            + '<button class="btn btn-sm" style="padding:2px 6px;font-size:11px" onclick="' + closeDD + 'openPoDrawer(\'' + jsq(p.model || p.msku) + '\')">采购</button>'
            + '</div></div>';
        }).join('');
      }
      if (shHits.length) {
        out += '<div class="gs-grp">🚛 FBA 货件 / 运单 (' + shHits.length + ')</div>' + shHits.map(function (sh) {
          return '<div class="gs-item" onclick="' + closeDD + 'S.tab=\'pacing\';S.pMode=\'freight\';S.frShop=\'all\';S.frSku=\'\';S.frFil=\'' + (sh.st === 'CLOSED' || sh.st === 'RECEIVING' ? 'history' : 'all') + '\';S.frQ=\'' + jsq(sh.id) + '\';render()">'
            + '<div style="flex:1;min-width:0"><div class="b" style="font-size:12px;font-family:monospace">' + esc(sh.id) + ' <span class="tag tag-n" style="font-size:10px">' + esc(sh.store || '') + '</span> <span class="sub">' + esc(sh.st || '') + '</span></div>'
            + '<div class="sub">' + esc((sh.name || '') + (sh.destWh ? (' · ' + sh.destWh) : '')) + '</div></div>'
            + '<span class="btn btn-sm btn-soft" style="padding:2px 6px;font-size:11px">看物流 →</span></div>';
        }).join('');
      }
      if (poHits.length) {
        out += '<div class="gs-grp">📦 采购单 / 未上架新品 (' + poHits.length + ')</div>' + poHits.map(function (it) {
          const x = it.x, po = it.po;
          return '<div class="gs-item" onclick="' + closeDD + (po ? ('S.tab=\'inventory\';S.inv.view=\'logistics\';S.inv.logQ=\'' + jsq(po.sn) + '\';render()') : ('openPoDrawer(\'' + jsq(x.code) + '\')')) + '">'
            + '<div style="flex:1;min-width:0"><div class="b" style="font-size:12px">' + esc(x.code) + (po ? (' · <span style="font-family:monospace">' + esc(po.sn) + '</span>') : '') + ' <span class="sub">待到' + (x.waitQty || 0) + ' / 国内仓' + (x.localTotal || 0) + '</span></div>'
            + '<div class="sub" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(x.cnName || x.seasonName || '') + '</div></div>'
            + '<span class="btn btn-sm" style="padding:2px 6px;font-size:11px">' + (po ? '看采购物流 →' : '查采购单 →') + '</span></div>';
        }).join('');
      }
      dd.innerHTML = out || '<div class="c-pad sub">未找到匹配的 SKU / 中文名 / PO单号 / FBA货件</div>';
      dd.classList.add('open');
    }

    document.querySelectorAll('#siteSw button').forEach(function (b) { b.addEventListener('click', function () { S.site = b.dataset.site; S.selAsin = ''; render(); }); });
    document.querySelectorAll('#shopSw button').forEach(function (b) { b.addEventListener('click', function () { S.shop = b.dataset.shop; S.adShop = b.dataset.shop; S.skuDesk.shop = b.dataset.shop; S.selAsin = ''; render(); }); });
    document.querySelectorAll('#ownerSw button').forEach(function (b) { b.addEventListener('click', function () { S.owner = b.dataset.owner; S.selAsin = ''; render(); }); });
    // Keep typing focus in the search field. Rows retain their existing click actions.
    const gs = document.getElementById('gSearch');
    const searchList = document.getElementById('gSearchDD');
    const searchClear = document.getElementById('gSearchClear');
    const searchVoice = document.getElementById('gSearchVoice');
    let searchIndex = -1;
    function closeGlobalSearch() {
      searchList.classList.remove('open');
      gs.setAttribute('aria-expanded','false');
      gs.setAttribute('aria-activedescendant','');
      searchVoice.textContent = '';
      searchIndex = -1;
    }
    function updateGlobalSearch() {
      searchIndex = -1;
      gs.setAttribute('aria-activedescendant','');
      renderGSearch(gs.value);
      const open = searchList.classList.contains('open');
      gs.setAttribute('aria-expanded',String(open));
      if (!open) { searchVoice.textContent = ''; return; }
      searchList.scrollTop = 0;
      const rows = searchList.querySelectorAll('.gs-item');
      rows.forEach((row,i)=>{
        row.id = 'goose-hit-'+i;
        row.setAttribute('role','row');
        row.setAttribute('aria-selected','false');
        for (const cell of row.children) if (!cell.hasAttribute('role')) cell.setAttribute('role','gridcell');
      });
      searchVoice.textContent = rows.length ? rows.length+' 条结果，上下键选择，回车打开' : '未找到匹配的记录';
    }
    if (gs) {
      gs.addEventListener('input',updateGlobalSearch);
      gs.addEventListener('focus',()=>{ if(gs.value.trim()) updateGlobalSearch(); });
      gs.addEventListener('click',()=>{ if(gs.value.trim() && !searchList.classList.contains('open')) updateGlobalSearch(); });
      gs.addEventListener('keydown',e=>{
        if (e.isComposing || window._ime || e.keyCode===229) return;
        const arrow = e.key==='ArrowDown' || e.key==='ArrowUp';
        if (!searchList.classList.contains('open') && arrow && gs.value.trim()) updateGlobalSearch();
        if (!searchList.classList.contains('open')) return;
        if (e.key==='Escape') {
          e.stopPropagation();
          e.preventDefault();
          closeGlobalSearch();
          return;
        }
        const rows = searchList.querySelectorAll('.gs-item');
        if (!rows.length) return;
        if (e.key==='Enter' && searchIndex>=0) {
          e.preventDefault();
          rows[searchIndex].click();
          return;
        }
        if (!arrow) return;
        e.preventDefault();
        const dir=e.key==='ArrowDown'?1:-1;
        if (searchIndex>=0) rows[searchIndex].setAttribute('aria-selected','false');
        searchIndex=searchIndex<0 ? (dir===1?0:rows.length-1) : (searchIndex+dir+rows.length)%rows.length;
        const active=rows[searchIndex];
        active.setAttribute('aria-selected','true');
        gs.setAttribute('aria-activedescendant',active.id);
        active.scrollIntoView({block:'nearest',inline:'nearest'});
      });
      searchClear.addEventListener('click',()=>{
        gs.value='';
        closeGlobalSearch();
        gs.focus();
      });
      gs.closest?.('.gsearch-wrap')?.addEventListener('focusout',e=>{
        if(e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) closeGlobalSearch();
      });
    }
    document.addEventListener('click',e=>{
      if(!e.target.closest?.('.gsearch-wrap')) closeGlobalSearch();
    });
    document.addEventListener('compositionstart', function () { window._ime = true; });
    document.addEventListener('compositionend', function () { window._ime = false; });
    document.addEventListener('keydown', function (e) {
      if (e.isComposing || window._ime || document.getElementById('systemPanel')?.open) return;
      // A preview can sit above a drawer. Use the visible close button so
      // lazy modules retain their cleanup logic and only one layer closes.
      const layer = document.querySelector('.lb.open') || Array.from(document.querySelectorAll('.db.open')).pop();
      if (layer) {
        if (e.key === 'Escape') {
          e.preventDefault();
          layer.querySelector('.dh button, .lbc button')?.click();
        } else if (e.key === 'Tab') {
          const items = Array.from(layer.querySelectorAll(
            'button:enabled, a[href], input:enabled, select:enabled, textarea:enabled, [tabindex]'
          )).filter(el => el.tabIndex >= 0 && el.getClientRects().length);
          const index = items.indexOf(document.activeElement);
          if (items.length && (index < 0 || (e.shiftKey ? index === 0 : index === items.length-1))) {
            e.preventDefault();
            items[e.shiftKey ? items.length-1 : 0].focus();
          }
        }
        return;
      }
      if (e.key === '/' && document.activeElement && !document.activeElement.isContentEditable && !['INPUT','SELECT','TEXTAREA'].includes(document.activeElement.tagName) && !e.metaKey && !e.altKey && !e.ctrlKey) { e.preventDefault(); if (gs) gs.focus(); }
      else if (e.key === 'Escape') closeGlobalSearch();
    });
