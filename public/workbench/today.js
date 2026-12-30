    // ==================== 0. TODAY FOCUS ====================
    function etaSourceLbl(src) {
      if (src === 'freight_edd') return ' <b class="tok">(货代预约EDD)</b>';
      if (src === 'rail_est') return ' <span class="sub">(到站+5天推算)</span>';
      if (src === 'port_est') return ' <span class="sub">(到港+10天推算)</span>';
      if (src === 'stage_est') return ' <span class="sub">(节点推算)</span>';
      if (src === 'override') return ' <span class="sub">(自定义天数)</span>';
      if (src === 'history') return ' <span class="sub">(历史货件)</span>';
      return ' <span class="sub">(发货+30天)</span>';
    }
    function etaAlertTag(dEta, sh) {
      if (sh && sh.isHistory) {
        const stL = sh.st === 'RECEIVING' ? '亚马逊接收中' : (sh.st === 'DELIVERED' ? '已送达' : '已完结/关闭');
        return '<span class="tag tag-ok">✅ ' + stL + '</span>';
      }
      if (sh && sh.isDeliveredByCarrier) return '<span class="tag tag-ok">✅ 货代已交仓·待上架</span>';
      if (sh && String(sh.st || '').toUpperCase() === 'WORKING') return '<span class="tag tag-n">📝 备货建单中</span>';
      if (sh ? sh.isTodayEta : dEta === 0) return '<span class="tag" style="background:#DC2626;color:#fff;font-weight:800">🔴 今日到货 (D+0)</span>';
      if (sh ? sh.isOverdue : dEta < 0) return '<span class="tag tag-dg">🔴 超预约 ' + Math.abs(dEta) + ' 天待签收</span>';
      if (dEta === 1 && (!sh || sh.isArriving3)) return '<span class="tag tag-wn">🟠 明日到货 (D+1)</span>';
      if (dEta === 2 && (!sh || sh.isArriving3)) return '<span class="tag tag-wn">🟡 后天到货 (D+2)</span>';
      if (dEta === 3 && (!sh || sh.isArriving3)) return '<span class="tag tag-in">🔵 3天内到货 (D+3)</span>';
      return '<span class="tag tag-n">预计 D+' + Math.max(1, dEta) + '</span>';
    }
    function carrierTag(carrier) {
      if (carrier === 'YT') return '<span class="tag" style="background:#EFF6FF;color:#1D4ED8;border:1px solid #BFDBFE;font-weight:700">YT 云驼</span>';
      if (carrier === 'NZ') return '<span class="tag" style="background:#FFF7ED;color:#C2410C;border:1px solid #FED7AA;font-weight:700">NZ 大货</span>';
      return '<span class="tag tag-n">其他货代</span>';
    }

    // ==================== 0B. SINGLE-SKU DECISION COCKPIT (单品决策台) ====================
    function jumpSkuDesk(key, subTab) {
      if (key) {
        const sp = key.split(':');
        if (sp.length === 3 && S.site !== 'ALL' && S.site !== sp[1]) S.site = sp[1];
        S.skuDesk.selKey = key;
      }
      if (subTab) S.skuDesk.tab = subTab;
      S.tab = 'sku_desk';
      render();
    }

    function addSkuDeskLog(key) {
      const p = findP(key);
      if (!p) return;
      const inp = document.getElementById('sdLogInp');
      const txt = (inp ? inp.value : '').trim();
      if (!txt) { toast('请输入本次操作记录'); return; }
      const cat = S.skuDesk.logCat || '广告调优';
      const base = { vel: p.vel, cvr: p.w.d7.cvr || p.cvr, om: getAdjOrderProfit(p, 'd7').om, avail: p.avail };
      const item = { key: p.store + ':' + p.site + ':' + p.asin, store: p.store, site: p.site, asin: p.asin, msku: p.msku, owner: p.principal, base: base };
      S.ops.tasks.unshift({
        id: 't' + Date.now() + '_' + Math.random().toString(36).slice(2), date: todayStr(), store: p.store, site: p.site, asin: p.asin, msku: p.msku, owner: p.principal,
        cat: cat, title: txt, status: 'todo', rev: '', base: base, items: [item]
      });
      saveOps('已记录复盘并拍下当前基线'); render();
    }

    function rSkuDesk(d, sig) {
      const sd = S.skuDesk;
      const q = (sd.q || '').trim().toLowerCase();
      const paceUrgSet = new Set((sig.paceUrg || []).map(function (x) { return x.p.store + ':' + x.p.site + ':' + x.p.asin; }));
      const profAbnSet = new Set((sig.profAbn.d7 || []).map(function (x) { return x.p.store + ':' + x.p.site + ':' + x.p.asin; }));
      const adAbnSet = new Set((sig.abnAsins || []).map(function (x) { return x.site + ':' + x.asin; }));

      // Map ads.byAsin by site:asin for instant ACoS / break-even / ad groups lookup
      const adByKey = {};
      ((d.ads && d.ads.byAsin) || []).forEach(function (a) {
        adByKey[a.site + ':' + a.asin] = a;
      });

      // Build unified enriched rows
      const allRows = (d.products || []).map(function (p) {
        const key = p.store + ':' + p.site + ':' + p.asin;
        const pc = calcPacing(p);
        const adj7 = getAdjOrderProfit(p, 'd7');
        const adj14 = getAdjOrderProfit(p, 'd14');
        const adj30 = getAdjOrderProfit(p, 'd30');
        const adObj = adByKey[p.site + ':' + p.asin] || null;
        const dos = pc.fOut != null ? pc.fOut : (pc.vel > 0 ? Math.round(p.avail / pc.vel) : 999);
        const isPace = paceUrgSet.has(key);
        const isProf = profAbnSet.has(key);
        const isAd = adAbnSet.has(p.site + ':' + p.asin);
        const hasFbm = Boolean(adj7.hasFbm || adj14.hasFbm);
        const urgScore = (isPace ? 3 : 0) + (isProf ? 3 : 0) + (isAd ? 2 : 0);
        return { p: p, key: key, pc: pc, dos: dos, adObj: adObj, adj7: adj7, adj14: adj14, adj30: adj30, isPace: isPace, isProf: isProf, isAd: isAd, hasFbm: hasFbm, urgScore: urgScore };
      });

      const seaOptsRaw = [];
      const seaSeen = {};
      allRows.forEach(function (r) {
        if (r.p.seasonId && !seaSeen[r.p.seasonId]) {
          seaSeen[r.p.seasonId] = 1;
          seaOptsRaw.push([r.p.seasonId, r.p.seasonName]);
        }
      });
      const seaOpts = sortSeasonsUpcoming(seaOptsRaw, function (s) { return s[0]; });

      const rows = allRows.filter(function (r) {
        const p = r.p;
        if (sd.shop !== 'all' && p.store !== sd.shop) return false;
        if (sd.sea !== 'all' && p.seasonId !== sd.sea) return false;
        if (sd.fil === 'urgent' && r.urgScore === 0) return false;
        if (sd.fil === 'pace' && !r.isPace) return false;
        if (sd.fil === 'profit' && !r.isProf) return false;
        if (sd.fil === 'ad' && !r.isAd) return false;
        if (sd.fil === 'fbm' && !r.hasFbm) return false;
        if (q) {
          const hay = [p.msku, p.model, p.asin, p.title, p.seasonName, p.principal, p.store].join(' ').toLowerCase();
          if (hay.indexOf(q) === -1) return false;
        }
        return true;
      });

      rows.sort(function (a, b) {
        if (sd.sort === 'vel') return (b.p.w.d7.vol - a.p.w.d7.vol) || (b.p.vel - a.p.vel);
        if (sd.sort === 'om_asc') return a.adj7.om - b.adj7.om;
        if (sd.sort === 'dos_asc') return (a.dos || 999) - (b.dos || 999);
        if (sd.sort === 'spend') return (b.p.w.d7.spn || 0) - (a.p.w.d7.spn || 0);
        if (sd.sort === 'urg') return (b.urgScore - a.urgScore) || (b.p.w.d7.vol - a.p.w.d7.vol);
        return (a.p.mNum || 999999) - (b.p.mNum || 999999);
      });

      // Resolve selected SKU
      let sel = rows.find(function (r) { return r.key === sd.selKey; }) || allRows.find(function (r) { return r.key === sd.selKey; }) || rows[0] || allRows[0] || null;
      if (sel && sd.selKey !== sel.key) sd.selKey = sel.key;

      // Single-row compact toolbar on left pane
      const toolbar = '<div class="filter-panel" style="padding:8px 10px;gap:6px">'
        + '<div class="row-w" style="gap:6px">'
        + '<input class="ctl" data-fk="sd_q" style="flex:1;min-width:120px" placeholder="搜款号 / ASIN / 标题..." value="' + esc(sd.q) + '" oncompositionstart="window._ime=true" oncompositionend="window._ime=false;S.skuDesk.q=this.value;render()" oninput="onSearchInp(function(){S.skuDesk.q=event.target.value})" />'
        + '<select class="ctl" style="padding:5px 7px" onchange="S.skuDesk.sea=this.value;render()">'
        + '<option value="all"' + (sd.sea === 'all' ? ' selected' : '') + '>全部季节 (按临近排)</option>'
        + seaOpts.map(function (s) { return '<option value="' + esc(s[0]) + '"' + (sd.sea === s[0] ? ' selected' : '') + '>' + esc(s[1]) + '</option>'; }).join('')
        + '</select>'
        + '<select class="ctl" style="padding:5px 7px" onchange="S.skuDesk.sort=this.value;render()">'
        + '<option value="vel"' + (sd.sort === 'vel' ? ' selected' : '') + '>按7d销量</option>'
        + '<option value="urg"' + (sd.sort === 'urg' ? ' selected' : '') + '>按异常优先</option>'
        + '<option value="om_asc"' + (sd.sort === 'om_asc' ? ' selected' : '') + '>按7d毛利率↑</option>'
        + '<option value="dos_asc"' + (sd.sort === 'dos_asc' ? ' selected' : '') + '>按可售天数↑</option>'
        + '<option value="spend"' + (sd.sort === 'spend' ? ' selected' : '') + '>按7d广告费</option>'
        + '<option value="num"' + (sd.sort === 'num' ? ' selected' : '') + '>按款号排序</option>'
        + '</select>'
        + '</div>'
        + '<div class="row-b" style="gap:6px">'
        + '<div class="pills">'
        + [['all', '全部'], ['urgent', '异常'], ['pace', '需控速'], ['profit', '利润异常'], ['ad', '广告超标'], ['fbm', '含FBM']].map(function (it) {
          return '<button class="pill ' + (sd.fil === it[0] ? 'on-ac' : '') + '" onclick="S.skuDesk.fil=\'' + it[0] + '\';render()">' + it[1] + '</button>';
        }).join('')
        + '</div>'
        + '<div class="pills">'
        + [['all', '双店'], ['Giga', 'Giga'], ['InGozen', 'InGozen']].map(function (it) {
          return '<button class="pill ' + (sd.shop === it[0] ? 'on' : '') + '" onclick="S.skuDesk.shop=\'' + it[0] + '\';render()">' + it[1] + '</button>';
        }).join('')
        + '</div>'
        + '</div></div>';

      // Left table (strictly fits container without horizontal scroll!)
      const leftTable = '<div class="card" style="overflow:hidden">'
        + '<div class="tw" style="max-height:calc(100vh - 205px)"><table class="ct" style="table-layout:fixed;width:100%"><thead><tr>'
        + '<th style="width:37%">款号 / 站点</th>'
        + '<th style="width:15%;text-align:right">7d销量</th>'
        + '<th style="width:16%;text-align:right">7d毛利</th>'
        + '<th style="width:17%;text-align:right">可售/DOS</th>'
        + '<th style="width:15%;text-align:right">ACoS</th>'
        + '</tr></thead><tbody>'
        + (rows.map(function (r) {
          const p = r.p, isSel = sel && sel.key === r.key, ao = r.adObj;
          const omCls = r.adj7.om < 0 ? 'td b' : (r.adj7.om < 12 ? 'tw' : 'tok');
          const dosVal = r.dos != null && r.dos < 900 ? (r.dos + 'd') : '—';
          const acosVal = ao && ao.acos > 0 ? (ao.acos + '%') : '—';
          const dots = (r.isPace ? '<span class="sdot sdot-dg" title="需控速/断货预警"></span>' : '')
            + (r.isProf ? '<span class="sdot sdot-wn" title="7d利润异常"></span>' : '')
            + (r.isAd ? '<span class="sdot sdot-in" title="广告超盈亏线"></span>' : '');
          return '<tr class="ck-row ' + (isSel ? 'sel' : '') + '" onclick="S.skuDesk.selKey=\'' + jsq(r.key) + '\';render()">'
            + '<td style="padding:8px 7px"><div style="display:flex;align-items:center;gap:7px;min-width:0">'
            + imgT(p.asin, 30, !p.hasMainImg)
            + '<div style="min-width:0;flex:1"><div class="row-w" style="gap:4px;flex-wrap:nowrap;overflow:hidden"><b style="font-size:12px;white-space:nowrap">' + esc(p.model || p.msku) + '</b>' + dots
            + (p.store === 'InGozen' ? '<span class="tag tag-n" style="font-size:9.5px;padding:0 4px">IG</span>' : '')
            + (S.site === 'ALL' ? '<span class="tag tag-n" style="font-size:9.5px;padding:0 4px">' + esc(p.site) + '</span>' : '')
            + '</div><div class="sub" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(p.seasonName + ' · ' + p.principal) + '</div></div></div></td>'
            + '<td class="tnum" style="text-align:right;padding:8px 6px"><b>' + p.w.d7.vol + '</b><div class="sub">' + p.vel + '/d</div></td>'
            + '<td class="tnum" style="text-align:right;padding:8px 6px"><span class="' + omCls + '">' + r.adj7.om + '%</span><div class="sub">' + fM0(r.adj7.op, p.sym) + '</div></td>'
            + '<td class="tnum" style="text-align:right;padding:8px 6px"><b class="' + (r.isPace ? 'td' : '') + '">' + p.avail + '</b>' + (p.inb > 0 ? '<span class="sub">+' + p.inb + '</span>' : '') + '<div class="sub">' + dosVal + '</div></td>'
            + '<td class="tnum" style="text-align:right;padding:8px 7px"><span class="' + (r.isAd ? 'td b' : '') + '">' + acosVal + '</span><div class="sub">' + (p.w.d7.spn > 0 ? fM0(p.w.d7.spn, p.sym) : '') + '</div></td>'
            + '</tr>';
        }).join('') || '<tr><td colspan="5" class="empty">当前筛选下无匹配 SKU</td></tr>')
        + '</tbody></table></div></div>';

      // Right Cockpit Pane
      let rightPane = '<div class="card c-pad empty"><b>请选择左侧任意款号</b>点击左侧任意 SKU，在此一站查看利润、库存、广告与复盘记录。</div>';
      if (sel) {
        const p = sel.p, pc = sel.pc, ao = sel.adObj;
        const beAcos = (ao && ao.be) || (p.w.d30 && p.w.d30.preM) || 25;
        const mKey = extractModelKey(p.model || p.msku);
        const ledRow = (DATA && Array.isArray(DATA.inventoryLedger))
          ? DATA.inventoryLedger.find(function (x) {
            return extractModelKey(x.code || x.msku || x.pickSku) === mKey || (x.asin && x.asin === p.asin);
          })
          : null;
        const skuShips = (d.shipments || []).filter(function (sh) {
          return (sh.asin === p.asin || extractModelKey(sh.msku || sh.sku) === mKey) && (!sh.site || sh.site === p.site);
        });
        // Fix: dataService exports ao.groups (not ao.ags!), plus merge matching campaigns (for InGozen / shared campaigns)
        const rawGroups = (ao && Array.isArray(ao.groups) ? ao.groups : (ao && Array.isArray(ao.ags) ? ao.ags : [])).slice();
        const seenCids = new Set(rawGroups.map(function (g) { return String(g.cid || '') + ':' + String(g.agid || g.gn || ''); }));
        const seenCampIds = new Set(rawGroups.map(function (g) { return String(g.cid || ''); }).filter(Boolean));
        const matchedCamps = ((d.ads && d.ads.campaigns) || []).filter(function (c) {
          if (c.site && c.site !== p.site) return false;
          if (seenCampIds.has(String(c.id || ''))) return false;
          const asins = Array.isArray(c.asins) ? c.asins : [];
          if (asins.indexOf(p.asin) !== -1) return true;
          const cnUp = String(c.name || '').toUpperCase();
          return mKey && mKey.length >= 4 && cnUp.indexOf(mKey) !== -1;
        });
        matchedCamps.forEach(function (c) {
          const w = (c.w && (c.w.d30 || c.w.d7)) || {};
          const k = String(c.id || '') + ':camp';
          if (seenCids.has(k)) return;
          seenCids.add(k);
          rawGroups.push({
            cid: c.id || '', agid: '',
            cn: c.name || '', gn: c.store === 'InGozen' ? 'InGozen 活动' : '关联活动',
            tt: c.tt || c.sp || 'SP', oob: Boolean(c.dg && c.dg.d7 && c.dg.d7.status === 'budget_capped'),
            cl: w.clicks || 0, spn: w.spends || 0, cpc: w.cpc || 0, ord: w.orders || 0, cvr: w.cvr || 0, acos: w.acos || 0,
          });
        });
        const skuAgs = rawGroups.sort(function (a, b) { return (b.spn || 0) - (a.spn || 0); });
        const skuLogs = (S.ops.tasks || []).filter(function (t) { return taskMatchesSku(t, p); });

        // Focal 1-line priority verdict banner
        let vCls = 'v-ok', vTitle = '经营健康', vDesc = '近7d毛利 ' + sel.adj7.om + '% · 可售 ' + p.avail + ' 件 · 维持当前节奏即可', vAct = '';
        if (sel.isPace && pc.gap) {
          vCls = 'v-dg';
          vTitle = '首要动作：控速防断货';
          vDesc = pc.plbl + '，下一批 ' + (pc.etaMD || '在途') + ' 到货前建议控速 ≤ ' + pc.safeV + ' 件/天 (降速 ' + pc.slow + '%)';
          vAct = '<button class="btn btn-sm" onclick="S.skuDesk.tab=\'stock\';render()">看28天推演</button>';
        } else if (sel.isProf && sel.adj7.om < 0) {
          vCls = 'v-dg';
          vTitle = '首要动作：7d 亏损止血';
          vDesc = '近7d净毛利 ' + sel.adj7.om + '% (' + fM0(sel.adj7.op, p.sym) + ')，优先查高耗低效词与售价/FBM运费';
          vAct = '<button class="btn btn-sm" onclick="S.skuDesk.tab=\'ads\';render()">查 ' + skuAgs.length + ' 个广告组</button>';
        } else if (sel.isAd && ao && ao.acos > beAcos) {
          vCls = 'v-wn';
          vTitle = '首要动作：压降广告 ACoS';
          vDesc = '近30d ACoS ' + ao.acos + '% > 盈亏线 ' + beAcos + '%，待否 ' + ((ao.negs || []).length) + ' 词 / 可拓 ' + ((ao.harvs || []).length) + ' 词';
          vAct = '<button class="btn btn-sm" onclick="S.skuDesk.tab=\'ads\';render()">看广告组与词</button>';
        } else if (sel.isPace) {
          vCls = 'v-wn';
          vTitle = '关注库存：' + pc.plbl;
          vDesc = '当前可售 ' + p.avail + ' 件 (日销 ' + pc.vel + ')，在途 ' + p.inb + ' 件，请确认补货衔接';
          vAct = '<button class="btn btn-sm" onclick="S.skuDesk.tab=\'stock\';render()">看库存明细</button>';
        } else if (sel.isProf) {
          vCls = 'v-wn';
          vTitle = '利润偏低提醒';
          vDesc = '近7d净毛利率 ' + sel.adj7.om + '% (30d ' + sel.adj30.om + '%)，建议检查广告占比与折扣';
          vAct = '<button class="btn btn-sm" onclick="S.skuDesk.tab=\'ads\';render()">看广告</button>';
        }
        const verdictBar = '<div class="ck-verdict ' + vCls + '">'
          + '<div style="min-width:0"><b>' + esc(vTitle) + '</b><span style="margin-left:8px;opacity:.9">' + esc(vDesc) + '</span></div>'
          + (vAct ? '<div style="flex-shrink:0">' + vAct + '</div>' : '')
          + '</div>';

        // Cockpit header (NO overflow:hidden clipping .ck-tabs!)
        const headCard = '<div class="card">'
          + '<div class="c-pad" style="padding:12px 14px">'
          + '<div style="display:flex;align-items:flex-start;gap:12px">'
          + '<div style="cursor:zoom-in;flex-shrink:0" onclick="openLb(\'' + p.asin + '\')">' + imgT(p.asin, 56, !p.hasMainImg) + '</div>'
          + '<div style="flex:1;min-width:0">'
          + '<div class="row-b" style="gap:6px">'
          + '<div class="row-w" style="gap:5px"><b style="font-size:15px">' + esc(p.msku) + '</b>'
          + '<span class="tag tag-n">' + esc(p.store + ' · ' + p.site) + '</span>'
          + '<span class="tag tag-ac">' + esc(p.seasonName) + '</span>'
          + '</div>'
          + '<div class="row-w" style="gap:5px">'
          + '<button class="btn btn-sm" onclick="copyTxt(\'' + jsq(p.asin) + '\',\'ASIN\')">' + esc(p.asin) + '</button>'
          + '<a class="btn btn-sm btn-ghost" href="' + esc(p.amazonUrl) + '" target="_blank" rel="noopener">Amazon ↗</a>'
          + '</div></div>'
          + '<div class="sub" style="margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(p.title || '—') + '</div>'
          + '<div class="row-b" style="margin-top:8px;gap:6px">'
          + '<div class="sub">售价 <b style="color:var(--ink)">' + fM(p.price, p.sym) + '</b> · 负责人 ' + esc(p.principal) + ' · 盈亏ACoS <b>' + beAcos + '%</b></div>'
          + '<div class="row-w" style="gap:5px">'
          + '<button class="btn btn-sm btn-soft" onclick="jumpAsin(\'' + p.site + ':' + p.asin + '\',\'' + jsq(p.model || p.msku) + '\')">进广告中心</button>'
          + '<button class="btn btn-sm" onclick="openPoDrawer(\'' + jsq(p.model || p.msku) + '\')">采购单</button>'
          + '<button class="btn btn-sm" onclick="S.tab=\'pricing\';selectPricingModel(\'' + jsq(p.model) + '\')">定价测算</button>'
          + '</div></div></div></div></div>'
          + '<div class="ck-tabs">'
          + [['overview', '概览与利润'], ['stock', '库存与采购 (' + p.avail + (p.inb > 0 ? '+' + p.inb : '') + ')'], ['ads', '该品广告 (' + skuAgs.length + ')'], ['log', '调优复盘 (' + skuLogs.length + ')']].map(function (tb) {
            return '<button class="ck-tab ' + (sd.tab === tb[0] ? 'on' : '') + '" onclick="S.skuDesk.tab=\'' + tb[0] + '\';render()">' + tb[1] + '</button>';
          }).join('')
          + '</div></div>';

        // Tab body
        let bodyHtml = '';
        const holidayEndMd = {
          new_year: [1, 1], winter: [2, 15], valentine: [2, 14], st_patrick: [3, 17],
          easter: [4, 5], spring: [5, 15], patriotic: [7, 4], summer: [8, 15],
          back_to_school: [9, 1], fall: [11, 1], halloween: [10, 31], thanksgiving: [11, 26], christmas: [12, 25]
        };
        const buildHolidayAlert = function () {
          const now = new Date();
          const y = now.getFullYear();
          const todayMs = Date.UTC(y, now.getMonth(), now.getDate());
          const onHand = Number(p.avail || 0) + Number(p.fcRes || 0);
          const cnTotal = ledRow ? (Number(ledRow.localTotal || 0) + Number(ledRow.waitQty || 0)) : 0;
          const md = holidayEndMd[p.seasonId];
          if (!md || p.seasonId === 'evergreen') {
            const totInb = Number(p.inb || 0);
            const min60 = Math.round(((onHand + totInb) / 60) * 100) / 100;
            const tone = p.vel < min60 * 0.7 ? 'tag-wn' : 'tag-ok';
            const lbl = p.vel < min60 * 0.7 ? '周转偏慢' : '四季周转健康';
            return {
              isEvergreen: true, tone: tone, lbl: lbl, minVelFull: min60,
              shortTxt: '四季常青 · 按60天消化在库+在途需日销 ≥ ' + min60 + '/天（现 ' + p.vel + '/天）',
              html: '<div class="card c-pad" style="border-left:3px solid var(--ac)">'
                + '<div class="row-b" style="margin-bottom:6px"><b style="font-size:13px">库存警戒 · 四季常青 60 天周转反推</b><span class="tag ' + tone + '">' + lbl + '</span></div>'
                + '<div class="g3 tnum">'
                + '<div class="stat-box"><div class="l">在库 + 在途合计</div><div class="v">' + (onHand + totInb) + ' 件</div><div class="sub">可售' + p.avail + ' + 调拨' + (p.fcRes || 0) + ' + 在途' + totInb + '</div></div>'
                + '<div class="stat-box"><div class="l">60天清仓最低日销</div><div class="v tt">' + min60 + ' 件/天</div><div class="sub">当前日销 ' + p.vel + ' 件/天</div></div>'
                + '<div class="stat-box"><div class="l">预计可售天数 (DOS)</div><div class="v">' + (p.vel > 0 ? Math.round((onHand + totInb) / p.vel) + ' 天' : '—') + '</div><div class="sub">含国内/待到共 ' + (onHand + totInb + cnTotal) + ' 件</div></div>'
                + '</div></div>'
            };
          }
          let endMs = Date.UTC(y, md[0] - 1, md[1]);
          if (endMs < todayMs - 3 * 86400000) endMs = Date.UTC(y + 1, md[0] - 1, md[1]);
          const targetMs = endMs - 7 * 86400000; // Perfect state: sell out 7 days BEFORE holiday!
          const daysToEnd = Math.max(1, Math.round((endMs - todayMs) / 86400000));
          const daysLeft = Math.max(1, Math.round((targetMs - todayMs) / 86400000));
          const fmtMD = function (ms) { const dt = new Date(ms); return String(dt.getUTCMonth() + 1).padStart(2, '0') + '/' + String(dt.getUTCDate()).padStart(2, '0'); };
          const endMD = fmtMD(endMs), targetMD = fmtMD(targetMs);

          // Group skuShips by arrival date relative to target sellout date
          const sortedSh = skuShips.slice().sort(function (a, b) { return (a.dEta || 30) - (b.dEta || 30); });
          const inbBeforeArr = [], inbLateArr = [];
          let inbBefore = 0, inbLate = 0;
          sortedSh.forEach(function (sh) {
            const de = Math.max(0, Number(sh.dEta != null ? sh.dEta : 30));
            const q = Number(sh.qty || sh.rem || 0);
            if (q <= 0) return;
            if (de < daysLeft) { inbBefore += q; inbBeforeArr.push({ dEta: de, etaDate: sh.etaDate || addDaysMD(de), qty: q, id: sh.id }); }
            else { inbLate += q; inbLateArr.push({ dEta: de, etaDate: sh.etaDate || addDaysMD(de), qty: q, id: sh.id }); }
          });

          const totalBefore = onHand + inbBefore;
          const minVelOnHand = Math.round((onHand / daysLeft) * 100) / 100;
          const minVelFull = Math.round((totalBefore / daysLeft) * 100) / 100;
          const minVelPipe = Math.round(((totalBefore + cnTotal) / daysLeft) * 100) / 100;
          const estRem = Math.round(totalBefore - (p.vel || 0) * daysLeft);

          // Stage-by-stage breakdown by arrival batches (merge same-week batches for readability)
          const stages = [];
          const firstEta = inbBeforeArr.length ? Math.max(0, inbBeforeArr[0].dEta) : daysLeft;
          if (inbBeforeArr.length) {
            if (firstEta >= 3) {
              const s1Need = Math.round((onHand / firstEta) * 100) / 100;
              stages.push({
                lbl: '阶段1 · 今→首批到仓 (' + (inbBeforeArr[0].etaDate || '').slice(-5) + ' · ' + firstEta + '天)',
                qty: onHand + ' 件 (现库)',
                minV: s1Need,
                note: p.vel > s1Need && onHand > 0 ? ('现速 ' + p.vel + '/d 会提前断档，可控速或 FBM 衔接') : ('现库够撑至首批入库')
              });
            }
            // Group remaining arrivals by etaDate
            const byDt = [];
            inbBeforeArr.forEach(function (b) {
              const last = byDt[byDt.length - 1];
              if (last && Math.abs(b.dEta - last.dEta) <= 3) { last.qty += b.qty; }
              else byDt.push({ dEta: b.dEta, etaDate: b.etaDate, qty: b.qty });
            });
            let cumArr = 0;
            const stageBase = firstEta >= 3 ? 2 : 1;
            byDt.forEach(function (b, idx) {
              cumArr += b.qty;
              const remDays = Math.max(1, daysLeft - Math.max(0, b.dEta));
              const remStockAtArr = Math.max(0, Math.round(onHand - (p.vel || 0) * Math.max(0, b.dEta))) + cumArr;
              const needV = Math.round((remStockAtArr / remDays) * 100) / 100;
              const arrTag = b.dEta <= 2 ? '近期入库' : ((b.etaDate || '').slice(-5) + ' 入库');
              stages.push({
                lbl: '阶段' + (idx + stageBase) + ' · ' + arrTag + ' +' + b.qty + ' 件 (距清仓剩 ' + remDays + '天)',
                qty: '累需清 ' + remStockAtArr + ' 件',
                minV: needV,
                note: (p.vel || 0) >= needV ? ('现速达标 ✓') : ('需提速 +' + Math.round((needV - (p.vel || 0)) * 100) / 100 + '/天')
              });
            });
          } else {
            stages.push({
              lbl: '单阶段 · 今→节前一周 (' + targetMD + ' · 剩 ' + daysLeft + '天)',
              qty: onHand + ' 件 (无节前在途)',
              minV: minVelOnHand,
              note: (p.vel || 0) >= minVelOnHand ? '现速可按期清完 ✓' : ('需提速 +' + Math.round((minVelOnHand - (p.vel || 0)) * 100) / 100 + '/天')
            });
          }

          let tone = 'tag-ok', borderC = '#059669', bgC = '#F0FDF4', lbl = '完美清仓节奏';
          let actionMsg = '按当前日销 ' + p.vel + ' 件，预计正好在节前 1 周 (' + targetMD + ') 左右售罄。';
          if (inbLate > 0) {
            tone = 'tag-dg'; borderC = '#DC2626'; bgC = '#FEF2F2'; lbl = '到仓过晚风险';
            actionMsg = '有 ' + inbLate + ' 件在途预计晚于节前一周 (' + targetMD + ') 才到仓！节前有效库存 ' + totalBefore + ' 件需日销 ≥ ' + minVelFull + '/天。';
          } else if ((p.vel || 0) < minVelFull * 0.85 && totalBefore > 0) {
            tone = 'tag-dg'; borderC = '#DC2626'; bgC = '#FEF2F2'; lbl = '滞销警戒 · 需加速';
            actionMsg = '当前日销 ' + p.vel + ' < 清仓最低线 ' + minVelFull + '/天，按现速到 ' + targetMD + ' 将积压约 ' + estRem + ' 件！建议加大推广/促销拉升至 ≥ ' + minVelFull + '/天。';
          } else if ((p.vel || 0) < minVelFull && totalBefore > 0) {
            tone = 'tag-wn'; borderC = '#D97706'; bgC = '#FFFBEB'; lbl = '略偏慢 · 需盯紧';
            actionMsg = '距完美清仓差 ' + Math.round((minVelFull - (p.vel || 0)) * 100) / 100 + ' 件/天（预计余 ' + Math.max(0, estRem) + ' 件），小幅加预算即可清完。';
          } else if ((p.vel || 0) > minVelFull * 1.35 && totalBefore > 0) {
            const estDays = Math.round(totalBefore / Math.max(0.1, p.vel));
            tone = 'tag-in'; borderC = '#2563EB'; bgC = '#EFF6FF'; lbl = '偏快 · 可提价保利';
            actionMsg = '按现速 ' + p.vel + '/天 预计提前 ' + Math.max(1, daysLeft - estDays) + ' 天售罄，可小步提价吃更高毛利！';
          }

          const html = '<div class="card c-pad" style="border-left:4px solid ' + borderC + '">'
            + '<div class="row-b" style="margin-bottom:8px;flex-wrap:wrap;gap:6px">'
            + '<div><b style="font-size:13px">库存警戒 · 节前一周完美清仓反推</b> <span class="sub">(' + esc(p.seasonName) + ' ' + endMD + ' 结束 · 目标清仓日 <b style="color:var(--ink)">' + targetMD + '</b> · 剩 <b>' + daysLeft + '</b> 天)</span></div>'
            + '<span class="tag ' + tone + '" style="font-weight:700">' + lbl + '</span>'
            + '</div>'
            + '<div style="padding:7px 10px;border-radius:7px;background:' + bgC + ';font-size:12px;margin-bottom:9px;color:var(--ink)">' + esc(actionMsg) + '</div>'
            + '<div class="g4 tnum" style="margin-bottom:9px">'
            + '<div class="stat-box"><div class="l">仅清当前在库 (' + onHand + '件)</div><div class="v">' + minVelOnHand + '<span class="sub">/天</span></div><div class="sub">可售' + p.avail + ' + 调拨' + (p.fcRes || 0) + '</div></div>'
            + '<div class="stat-box" style="border:1px solid ' + borderC + '"><div class="l">清在库+节前在途 (' + totalBefore + '件)</div><div class="v ' + ((p.vel || 0) < minVelFull ? 'td' : 'tok') + '">' + minVelFull + '<span class="sub">/天</span></div><div class="sub">当前实销 <b>' + (p.vel || 0) + '</b>/天</div></div>'
            + '<div class="stat-box"><div class="l">含国内/待到全盘 (' + (totalBefore + cnTotal) + '件)</div><div class="v">' + minVelPipe + '<span class="sub">/天</span></div><div class="sub">国内+采购 +' + cnTotal + '件</div></div>'
            + '<div class="stat-box"><div class="l">节前一周预计余货</div><div class="v ' + (estRem > 15 ? 'td' : 'tok') + '">' + (estRem > 0 ? ('+' + estRem) : estRem) + '<span class="sub"> 件</span></div><div class="sub">' + (inbLate > 0 ? ('<b class="td">过晚在途 ' + inbLate + ' 件</b>') : ('距节日剩 ' + daysToEnd + '天')) + '</div></div>'
            + '</div>'
            + '<div class="tw"><table class="ct"><thead><tr><th>分阶段节点（按货件预计到仓）</th><th style="text-align:right">待消化量</th><th style="text-align:right">最低日销</th><th>与现速对比</th></tr></thead><tbody>'
            + stages.map(function (st) {
              return '<tr><td style="font-size:11.5px"><b>' + esc(st.lbl) + '</b></td><td class="tnum" style="text-align:right;font-size:11.5px">' + esc(st.qty) + '</td><td class="tnum" style="text-align:right"><b class="' + ((p.vel || 0) < st.minV ? 'td' : 'tok') + '">' + st.minV + '/天</b></td><td class="sub" style="font-size:11.5px">' + esc(st.note) + '</td></tr>';
            }).join('')
            + '</tbody></table></div></div>';

          return {
            isEvergreen: false, tone: tone, lbl: lbl, minVelFull: minVelFull, daysLeft: daysLeft, targetMD: targetMD,
            shortTxt: '节前一周(' + targetMD + ')清仓需日销 ≥ ' + minVelFull + '/天（现 ' + (p.vel || 0) + '/天 · ' + lbl + '）',
            html: html
          };
        };
        const holAlert = buildHolidayAlert();

        if (sd.tab === 'overview') {
          const g = p.grade || {};
          const sal7 = Number(p.w.d7 && p.w.d7.amt || 0) || (Number(p.w.d7 && p.w.d7.vol || 0) * Number(p.price || 0));
          const bud20d7 = Math.round(((sal7 * 0.20) / 7) * 100) / 100;
          const spnDay7 = Math.round((Number(p.w.d7 && p.w.d7.spn || 0) / 7) * 100) / 100;
          bodyHtml = '<div class="card c-pad">'
            + '<div class="row-b" style="margin-bottom:8px"><b style="font-size:13px">7 / 14 / 30 天核心经营（已扣真实 FBM 运费）</b>'
            + (g.score != null ? ('<span class="tag ' + gradeToneCls(g.tone) + '">' + esc(g.label || '') + ' · ' + g.score + '分</span>') : '')
            + '</div>'
            + '<div class="tw"><table class="ct"><thead><tr><th>窗口</th><th style="text-align:right">销量</th><th style="text-align:right">Sessions</th><th style="text-align:right">CVR</th><th style="text-align:right">自然占比</th><th style="text-align:right">广告费 / TACoS · 20%日预算</th><th style="text-align:right">净毛利 / 毛利率</th></tr></thead><tbody>'
            + [['d7', '近 7 天', 7], ['d14', '近 14 天', 14], ['d30', '近 30 天', 30]].map(function (wn) {
              const w = p.w[wn[0]] || {};
              const days = wn[2];
              const adj = getAdjOrderProfit(p, wn[0]);
              const omCls = adj.om >= 20 ? 'tok b' : (adj.om < 0 ? 'td b' : 'tw b');
              const sal = Number(w.amt || 0) || (Number(w.vol || 0) * Number(p.price || 0));
              const bud20 = Math.round(((sal * 0.20) / days) * 100) / 100;
              const curDay = Math.round((Number(w.spn || 0) / days) * 100) / 100;
              const over20 = curDay > bud20 && bud20 > 0;
              return '<tr><td><b>' + wn[1] + '</b>' + (adj.hasFbm ? ' <span class="tag tag-wn" style="font-size:10px">FBM ' + adj.mfnV + '</span>' : '') + '</td>'
                + '<td class="tnum" style="text-align:right"><b>' + (w.vol || 0) + '</b></td>'
                + '<td class="tnum" style="text-align:right">' + (w.sess || 0) + '</td>'
                + '<td class="tnum" style="text-align:right">' + (w.cvr || 0) + '%</td>'
                + '<td class="tnum" style="text-align:right">' + (w.nat || 0) + '%</td>'
                + '<td class="tnum" style="text-align:right"><div>' + fM0(w.spn || 0, p.sym) + ' <span class="' + ((w.tacos || 0) > 20 ? 'td' : 'sub') + '">(' + (w.tacos || 0) + '%)</span></div>'
                + '<div class="sub" style="font-size:10.5px">20%建议 <b class="' + (over20 ? 'td' : 'tok') + '">' + fM(bud20, p.sym) + '/天</b>' + (curDay > 0 ? (' · 实' + fM(curDay, p.sym)) : '') + '</div></td>'
                + '<td class="tnum" style="text-align:right"><span class="' + omCls + '">' + adj.om + '%</span> <span class="sub">' + fM0(adj.op, p.sym) + '</span></td></tr>';
            }).join('')
            + '</tbody></table></div>'
            + (g.advice ? ('<div class="sub" style="margin-top:8px;padding-top:8px;border-top:1px solid var(--line);color:var(--ink2)">' + esc(g.advice) + '</div>') : '')
            + '</div>'
            + '<div class="g2">'
            + '<div class="card c-pad"><div class="sub">库存警戒 &amp; 节前清仓反推</div><div class="row-b" style="margin-top:4px"><b style="font-size:15px" class="tnum ' + (pc.gap ? 'td' : '') + '">' + esc(holAlert.lbl) + '</b><button class="btn btn-sm btn-ghost" onclick="S.skuDesk.tab=\'stock\';render()">看分阶段反推 →</button></div>'
            + '<div class="sub" style="margin-top:4px">' + esc(holAlert.shortTxt) + '</div></div>'
            + '<div class="card c-pad"><div class="sub">广告效率（20% TACoS 每日建议预算）</div><div class="row-b" style="margin-top:4px"><b style="font-size:15px" class="tnum ' + (sel.isAd ? 'td' : 'tok') + '">ACoS ' + (ao && ao.acos > 0 ? (ao.acos + '%') : '—') + '</b><button class="btn btn-sm btn-ghost" onclick="S.skuDesk.tab=\'ads\';render()">看 ' + skuAgs.length + ' 个广告组 →</button></div>'
            + '<div class="sub" style="margin-top:4px">20% TACoS 建议日花 <b class="' + (spnDay7 > bud20d7 && bud20d7 > 0 ? 'td' : 'tok') + '">' + fM(bud20d7, p.sym) + '/天</b>（近7d日均 ' + fM(spnDay7, p.sym) + '）· 盈亏线 ' + beAcos + '%</div></div>'
            + '</div>';
        } else if (sd.tab === 'stock') {
          const days28 = (pc.tl || []).slice(0, 28);
          const cnVal = ledRow ? ((ledRow.localTotal || 0) + ' / ' + (ledRow.waitQty || 0)) : '—';
          const cnSub = ledRow && ledRow.localLock > 0 ? ('含锁 ' + ledRow.localLock) : (ledRow ? (ledRow.warehouse || '国内仓') : '未匹配台账');
          bodyHtml = holAlert.html
            + '<div class="card c-pad">'
            + '<div class="g4 tnum" style="margin-bottom:10px">'
            + '<div class="stat-box"><div class="l">FBA 可售</div><div class="v">' + p.avail + '</div></div>'
            + '<div class="stat-box"><div class="l">FC 调拨/预留</div><div class="v">' + (p.fcRes || 0) + '</div></div>'
            + '<div class="stat-box"><div class="l">FBA 真在途</div><div class="v tt">' + p.inb + '</div></div>'
            + '<div class="stat-box"><div class="l">国内仓 / 采购待到</div><div class="v">' + cnVal + '</div><div class="sub" style="font-size:10px">' + esc(cnSub) + '</div></div>'
            + '</div>'
            + '<div class="row-b" style="margin-bottom:6px"><b style="font-size:12.5px">未来 28 天逐日库存推演（按日销 ' + pc.vel + ' 件）</b>'
            + '<button class="btn btn-sm btn-ghost" onclick="jumpPacingSku(\'' + jsq(p.model || p.msku) + '\')">看完整50天矩阵 →</button></div>'
            + (days28.length ? ('<div class="cal28 tnum">' + days28.map(function (dy) {
              const cls = dy.inc > 0 ? 'arr' : (dy.stock <= 0 ? 'out' : (dy.stock <= Math.ceil(pc.vel * 5) ? 'warn' : ''));
              return '<div class="cal-d ' + cls + '"><div class="cal-dt">' + esc(dy.md) + '</div><div class="cal-v">' + dy.stock + '</div>' + (dy.inc > 0 ? ('<div class="cal-in">+' + dy.inc + '</div>') : '') + '</div>';
            }).join('') + '</div>') : '<div class="sub">暂无推演数据</div>')
            + '</div>'
            + '<div class="card" style="overflow:hidden"><div class="c-head"><h2>在途货件明细 (' + skuShips.length + ')</h2><button class="btn btn-sm btn-ghost" onclick="jumpFreightSku(\'' + jsq(p.model || p.msku) + '\',\'' + jsq(p.store) + '\')">货代轨迹 →</button></div>'
            + (skuShips.length ? ('<div class="tw"><table class="ct"><thead><tr><th>货件号</th><th>状态</th><th style="text-align:right">数量</th><th>预计到仓</th></tr></thead><tbody>'
              + skuShips.map(function (sh) {
                return '<tr><td style="font-family:monospace;font-size:12px">' + esc(sh.id || sh.shipmentId) + '</td><td>' + esc(sh.st || sh.status || 'IN_TRANSIT') + '</td><td class="tnum" style="text-align:right"><b>' + (sh.qty || sh.rem || 0) + '</b></td><td class="tnum">' + esc(sh.etaDate || '—') + '</td></tr>';
              }).join('') + '</tbody></table></div>') : '<div class="c-pad sub">当前无未签收 FBA 在途货件</div>')
            + '</div>';
        } else if (sd.tab === 'ads') {
          const negs = (ao && Array.isArray(ao.negs)) ? ao.negs : [];
          const harvs = (ao && Array.isArray(ao.harvs)) ? ao.harvs : [];
          bodyHtml = '<div class="card" style="overflow:hidden"><div class="c-head"><h2>关联广告组 (' + skuAgs.length + ' · 盈亏线 ' + beAcos + '%)</h2><button class="btn btn-sm btn-soft" onclick="jumpAsin(\'' + p.site + ':' + p.asin + '\',\'' + jsq(p.model || p.msku) + '\')">进广告中心否词/拓词 →</button></div>'
            + (skuAgs.length ? ('<div class="tw"><table class="ct"><thead><tr><th>活动 / 广告组</th><th style="text-align:right">点击</th><th style="text-align:right">花费</th><th style="text-align:right">订单</th><th style="text-align:right">CVR</th><th style="text-align:right">ACoS</th></tr></thead><tbody>'
              + skuAgs.slice(0, 20).map(function (c) {
                const over = c.acos > beAcos || (c.spn >= 12 && c.ord === 0);
                return '<tr><td style="max-width:240px;white-space:normal;font-size:12px"><div><b>' + esc(c.cn || c.gn) + '</b></div><div class="sub">' + esc((c.gn && c.cn && c.gn !== c.cn ? (c.gn + ' · ') : '') + (c.tt || '') + (c.oob ? ' · 预算不足' : '')) + '</div></td>'
                  + '<td class="tnum" style="text-align:right">' + (c.cl || 0) + '</td>'
                  + '<td class="tnum" style="text-align:right">' + fM(c.spn || 0, p.sym) + '</td>'
                  + '<td class="tnum" style="text-align:right"><b>' + (c.ord || 0) + '</b></td>'
                  + '<td class="tnum" style="text-align:right">' + (c.cvr || 0) + '%</td>'
                  + '<td class="tnum" style="text-align:right"><span class="' + (over ? 'td b' : 'tok') + '">' + (c.acos > 0 && c.acos < 900 ? (c.acos + '%') : (c.spn > 0 ? '0单' : '—')) + '</span></td></tr>';
              }).join('') + '</tbody></table></div>') : '<div class="c-pad empty"><b>近30天暂无关联广告组</b>点右上角进广告中心查看共享活动。</div>')
            + '</div>'
            + ((negs.length || harvs.length)
              ? ('<div class="g2">'
                + '<div class="card c-pad"><div class="row-b" style="margin-bottom:6px"><b style="font-size:12.5px">待否搜索词 (' + negs.length + ')</b><span class="sub">按花费排序</span></div>'
                + (negs.length ? negs.slice(0, 6).map(function (t) {
                  return '<div class="row-b" style="padding:4px 0;border-bottom:1px solid var(--line);font-size:11.5px"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:66%" title="' + esc(t.q) + '">' + esc(t.q) + '</span><span class="tnum td">' + fM(t.spn, p.sym) + ' · ' + (t.ord || 0) + '单</span></div>';
                }).join('') : '<div class="sub">暂无待否词</div>')
                + '</div>'
                + '<div class="card c-pad"><div class="row-b" style="margin-bottom:6px"><b style="font-size:12.5px">可拓精准词 (' + harvs.length + ')</b><span class="sub">高转化词</span></div>'
                + (harvs.length ? harvs.slice(0, 6).map(function (t) {
                  return '<div class="row-b" style="padding:4px 0;border-bottom:1px solid var(--line);font-size:11.5px"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:66%" title="' + esc(t.q) + '">' + esc(t.q) + '</span><span class="tnum tok">' + (t.ord || 0) + '单 · ' + (t.acos || 0) + '%</span></div>';
                }).join('') : '<div class="sub">暂无可拓词</div>')
                + '</div></div>')
              : '');
        } else {
          bodyHtml = '<div class="card c-pad">'
            + '<div class="b" style="font-size:12.5px;margin-bottom:8px">快速记录本次调优（自动拍下当前销量 / CVR / 毛利 / 可售基线）</div>'
            + '<div class="row-w" style="gap:6px">'
            + '<select class="ctl" onchange="S.skuDesk.logCat=this.value">'
            + TASK_CATS.map(function (c) { return '<option value="' + c + '"' + (sd.logCat === c ? ' selected' : '') + '>' + c + '</option>'; }).join('')
            + '</select>'
            + '<input id="sdLogInp" class="ctl" style="flex:1" placeholder="例：售价从$19.99提至$20.99，停AT，raincoat预算加至$6..." onkeydown="if(event.key===\'Enter\') addSkuDeskLog(\'' + jsq(sel.key) + '\')" />'
            + '<button class="btn btn-p btn-sm" onclick="addSkuDeskLog(\'' + jsq(sel.key) + '\')">保存并拍基线</button>'
            + '</div></div>'
            + '<div class="card" style="overflow:hidden"><div class="c-head"><h2>该品历史调优复盘 (' + skuLogs.length + ')</h2><button class="btn btn-sm btn-ghost" onclick="goTab(\'daily\')">全部复盘 →</button></div>'
            + (skuLogs.length ? ('<div class="q-list">' + skuLogs.map(function (t) {
              const it = taskItemForSku(t, p);
              const b = (it && it.base) || t.base;
              const isEdS = S.editTaskId === ('sd_' + t.id);
              return '<div class="q-item" style="padding:10px 14px"><div style="min-width:0;flex:1">'
                + (isEdS
                  ? ('<div class="row-w" style="gap:6px">'
                    + '<select id="editTaskCat_' + esc(t.id) + '" class="ctl" style="padding:3px 6px;font-size:11.5px">'
                    + TASK_CATS.map(function (c) { return '<option value="' + c + '"' + (t.cat === c ? ' selected' : '') + '>' + c + '</option>'; }).join('')
                    + '</select>'
                    + '<input id="editTaskTitle_' + esc(t.id) + '" class="ctl" style="flex:1;padding:4px 7px;font-size:12px" value="' + esc(t.title) + '" onkeydown="if(event.key===\'Enter\') saveTaskEdit(\'' + jsq(t.id) + '\'); if(event.key===\'Escape\') cancelEditTask();" />'
                    + '<button class="btn btn-sm btn-p" onclick="saveTaskEdit(\'' + jsq(t.id) + '\')">保存</button>'
                    + '<button class="btn btn-sm btn-ghost" onclick="cancelEditTask()">取消</button></div>')
                  : ('<div class="row-b" style="gap:6px"><div class="row-w" style="gap:6px"><span class="tag tag-n">' + esc(t.date) + '</span><span class="tag tag-ac">' + esc(t.cat || '复盘') + '</span><b>' + esc(t.title) + '</b></div>'
                    + '<button class="btn btn-sm btn-soft" style="padding:2px 7px;font-size:11px;flex-shrink:0" onclick="S.editTaskId=\'sd_' + jsq(t.id) + '\';render();setTimeout(function(){var el=document.getElementById(\'editTaskTitle_' + jsq(t.id) + '\');if(el)el.focus();},20)">改措施</button></div>'))
                + (b ? ('<div class="sub tnum" style="margin-top:4px">操作基线：日销 ' + b.vel + ' · CVR ' + b.cvr + '% · 毛利 ' + b.om + '% · 可售 ' + b.avail + '  →  当前：日销 <b>' + p.vel + '</b> · CVR <b>' + (p.w.d7.cvr || p.cvr) + '%</b> · 毛利 <b>' + sel.adj7.om + '%</b></div>') : '')
                + '<input class="ctl" style="width:100%;margin-top:6px;padding:4px 8px;font-size:12px" value="' + esc(t.rev || '') + '" placeholder="填写复盘结果..." oninput="updTaskRev(\'' + jsq(t.id) + '\',this.value)" />'
                + '</div></div>';
            }).join('') + '</div>') : '<div class="c-pad empty"><b>暂无历史调优记录</b>在上方输入一句操作内容，即可开始追踪该品调整前后的数据变化。</div>')
            + '</div>';
        }
        rightPane = headCard + verdictBar + bodyHtml;
      }

      return '<div class="cockpit"><div class="cockpit-left">' + toolbar + leftTable + '</div><div class="cockpit-right">' + rightPane + '</div></div>';
    }

    function rToday(d, sig) {
      const doneCnt = Object.keys(S.ops.done || {}).length;
      const tpw = S.tProfWin || 'd7';
      const profList = sig.profAbn[tpw] || [];
      const groupedShips = groupShipmentsById(d.shipments);
      const arriving3 = groupedShips.filter(function (s) { return s.isArriving3; });
      const todayArrCnt = arriving3.filter(function (s) { return s.isTodayEta; }).length;
      const recent24 = getRecent24hReceipts(d);
      const arrived24Cnt = recent24.filter(function (s) { return s.isArrived24h; }).length;
      const recvUpd24Cnt = recent24.length - arrived24Cnt;
      const fbmNeedCnt = getFbmNeedActionCount();

      // 2-tier Focal Hierarchy: 3 primary urgent focus cards + 1 quiet secondary bar
      const brief = '<div class="focal-wrap">'
        + '<div class="focal-pri">'
        + '<button type="button" class="fcard ' + (todayArrCnt > 0 ? 'urg-dg' : (recent24.length > 0 ? 'urg-ok' : 'urg-wn')) + '" onclick="S.pMode=\'freight\';S.frFil=\'' + (arriving3.length ? 'arriving3' : 'all') + '\';goTab(\'pacing\')">'
        + '<span class="fcard-k"><span><svg class="metric-icon" width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 7 12 2l10 5v10l-10 5-10-5ZM2 7l10 5 10-5M12 12v10M7 4.5l10 5"/></svg>FBA 近 3 天到货</span>' + (recent24.length > 0 ? ('<span class="tag tag-ok">24h 入库 ' + recent24.length + ' 票</span>') : '<span class="tag tag-n">24h 入库 0 票</span>') + '</span>'
        + '<span class="fcard-v tnum">' + arriving3.length + '<span class="sub" style="font-size:13px;font-weight:500;margin-left:5px">票待到仓' + (todayArrCnt > 0 ? (' · <b class="td">今日 ' + todayArrCnt + '</b>') : '') + '</span></span>'
        + '<span class="fcard-s">' + (arrived24Cnt > 0 ? ('领星前24h实际到仓 ' + arrived24Cnt + ' 票，请核对上架') : (recvUpd24Cnt > 0 ? ('前24h有 ' + recvUpd24Cnt + ' 票持续接收上架中') : '查看 YT / NZ 物流轨迹与入库状态')) + '</span>'
        + '</button>'
        + '<button type="button" class="fcard ' + ((sig.paceUrg.length > 0 || sig.profAbn.d7.length > 0) ? 'urg-dg' : 'urg-ok') + '" onclick="S.skuDesk.fil=\'urgent\';S.skuDesk.sort=\'urg\';goTab(\'sku_desk\')">'
        + '<span class="fcard-k"><span><svg class="metric-icon" width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 13h5l3-10 4 18 3-8h5"/></svg>待干预 SKU</span><span class="tag ' + ((sig.paceUrg.length + sig.profAbn.d7.length) > 0 ? 'tag-dg' : 'tag-ok') + '">' + ((sig.paceUrg.length + sig.profAbn.d7.length) > 0 ? '优先处理' : '无异常') + '</span></span>'
        + '<span class="fcard-v tnum"><span class="' + (sig.paceUrg.length > 0 ? 'td' : '') + '">' + sig.paceUrg.length + '</span><span class="sub" style="font-size:13px;font-weight:500;margin:0 8px">需控速</span><span class="' + (sig.profAbn.d7.length > 0 ? 'td' : '') + '">' + sig.profAbn.d7.length + '</span><span class="sub" style="font-size:13px;font-weight:500;margin-left:4px">利润异常</span></span>'
        + '<span class="fcard-s">前往单品决策台，按异常优先级处理</span>'
        + '</button>'
        + '<button type="button" class="fcard ' + (fbmNeedCnt > 0 ? 'urg-dg' : 'urg-ok') + '" onclick="goTab(\'fbm_anomaly\')">'
        + '<span class="fcard-k"><span><svg class="metric-icon" width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 13v-2a9 9 0 0 1 18 0v6a4 4 0 0 1-4 4h-4M6 11H5a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h1a1 1 0 0 0 1-1v-5Zm12 0h1a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-1a1 1 0 0 1-1-1v-5Z"/></svg>FBM 尾程售后</span>' + (fbmNeedCnt > 0 ? '<span class="tag tag-dg">需联系买家</span>' : '<span class="tag tag-ok">无异常</span>') + '</span>'
        + '<span class="fcard-v tnum ' + (fbmNeedCnt > 0 ? 'td' : 'tok') + '">' + fbmNeedCnt + '<span class="sub" style="font-size:13px;font-weight:500;margin-left:5px">单待处理</span></span>'
        + '<span class="fcard-s">' + (fbmNeedCnt > 0 ? '查看投递、待取及地址异常与邮件模板' : '当前 FBM 尾程投递正常') + '</span>'
        + '</button>'
        + '</div>'
        + '<div class="focal-sec">'
        + '<div class="fsec-items">'
        + '<span class="fsec-it" onclick="S.adView=\'product\';goTab(\'ads\')">广告异常 <b class="tnum">' + sig.abnAsins.length + '</b> 款</span>'
        + '<span class="fsec-it" onclick="S.lScope=\'need_img\';goTab(\'listing\')">待补主图 <b class="tnum">' + sig.imgSprint.length + '</b> 款</span>'
        + '<span class="fsec-it" onclick="goTab(\'daily\')">未完成复盘 <b class="tnum">' + sig.openTasks.length + '</b> 条</span>'
        + '<span class="fsec-it" style="cursor:default">今日已处理 <b class="tok tnum">' + doneCnt + '</b> 项</span>'
        + '</div>'
        + '<div class="row-w" style="gap:6px">'
        + '<button class="btn btn-soft btn-sm" onclick="goTab(\'sku_desk\')">进单品决策台</button>'
        + '<button class="btn btn-p btn-sm" onclick="goTab(\'daily\')">记复盘</button>'
        + '</div></div>'
        + '</div>';

      // 0. 24h Lingxing Actual Warehouse Receipt Alert + 3-Day FBA Shipment Arrival Reminder (Click-to-expand SKU thumbnails!)
      const hasAnyAlertShip = recent24.length > 0 || arriving3.length > 0;
      const headBg = todayArrCnt > 0 ? 'background:#FEF2F2;' : (recent24.length > 0 ? 'background:#F0FDF4;' : '');
      const cardBorder = todayArrCnt > 0 ? 'border-color:#FCA5A5;' : (recent24.length > 0 ? 'border-color:#86EFAC;' : '');

      const arr24Rows = recent24.slice(0, 8).map(function (sh) {
        const badge = sh.isArrived24h
          ? '<span class="tag tag-ok" style="font-weight:700">24h内实际到仓 · ' + sh.recHoursAgo + 'h前</span>'
          : '<span class="tag tag-ac" style="font-weight:600">24h内入库更新 · ' + sh.modHoursAgo + 'h前</span>';
        const timeSub = sh.receivingAt ? ('领星到仓 ' + sh.receivingAt.slice(5)) : ('更新 ' + (sh.gmtModified || '').slice(5));
        const recvSub = '已收 ' + (sh.totalRecv || 0) + ' / 发 ' + (sh.totalQty || 0);
        return '<tr style="background:#F0FDF4;border-left:4px solid #059669">'
          + '<td><div class="row-w" style="gap:5px">' + carrierTag(sh.carrier) + '<b style="font-family:monospace;color:#065F46">' + esc(sh.id) + '</b></div>'
          + '<div class="sub">' + esc(sh.store + ' · ' + sh.site + ' · ' + sh.name) + '</div></td>'
          + '<td class="tnum">' + badge + '<div class="sub" style="margin-top:2px">' + esc(timeSub) + '</div></td>'
          + '<td class="tnum"><b class="tok">' + esc(recvSub) + '</b><div class="sub">' + esc(sh.destWh || '—') + (sh.waybillNo ? (' · ' + esc(sh.waybillNo)) : '') + '</div></td>'
          + '<td style="min-width:210px;max-width:340px;white-space:normal">' + renderShipSkuExpand(sh, 'arr24') + '</td>'
          + '<td style="max-width:240px;white-space:normal">'
          + '<span class="tag tag-ok" style="font-size:10.5px">' + esc(sh.st || 'RECEIVING') + '</span> '
          + '<span class="sub" style="color:var(--ink)">' + esc(sh.latestTrack || (sh.fStatus || '领星已标记到仓/接收中')) + '</span>'
          + '</td></tr>';
      }).join('');

      const arr3Rows = arriving3.slice(0, 12).map(function (sh) {
        const isRed = sh.isTodayEta;
        const isOver = sh.isOverdue;
        const rowStyle = isRed
          ? 'background:#FEF2F2;border-left:4px solid #DC2626;'
          : (isOver ? 'background:#FFF1F2;border-left:4px solid #F43F5E;' : '');
        return '<tr style="' + rowStyle + '">'
          + '<td><div class="row-w" style="gap:5px">' + carrierTag(sh.carrier) + '<b style="font-family:monospace;' + (isRed ? 'color:#B91C1C' : '') + '">' + esc(sh.id) + '</b></div>'
          + '<div class="sub">' + esc(sh.store + ' · ' + sh.site + ' · ' + sh.name) + '</div></td>'
          + '<td class="tnum">' + etaAlertTag(sh.dEta, sh) + '<div class="sub" style="margin-top:2px">' + esc(sh.etaDate) + etaSourceLbl(sh.etaSource) + '</div></td>'
          + '<td class="tnum"><b class="tt">' + sh.totalQty + ' 件</b><div class="sub">' + esc(sh.destWh || '—') + (sh.waybillNo ? (' · ' + esc(sh.waybillNo)) : '') + '</div></td>'
          + '<td style="min-width:210px;max-width:340px;white-space:normal">' + renderShipSkuExpand(sh, 'today') + '</td>'
          + '<td style="max-width:240px;white-space:normal">'
          + (sh.hasFreightTrack
            ? ('<span class="tag tag-ac" style="font-size:10.5px">' + esc(sh.fStatus || '已同步') + '</span> <span class="sub" style="color:var(--ink)">' + esc(sh.latestTrack || '—') + '</span>')
            : '<span class="sub">尚未同步货代轨迹 · 点右侧进物流面板同步</span>')
          + '</td></tr>';
      }).join('');

      const sArr3 = '<div class="card" style="' + cardBorder + 'overflow:hidden"><div class="c-head" style="' + headBg + '">'
        + '<h2>FBA 到货与入库 <span class="sub">24h 实际入库 <b class="tok">' + recent24.length + '</b> 票 · 近3天待到 ' + arriving3.length + ' 票' + (todayArrCnt > 0 ? (' · <b class="td">今日到货 ' + todayArrCnt + ' 票</b>') : '') + '</span></h2>'
        + '<div class="row-w">'
        + '<button class="btn btn-sm btn-soft" onclick="S.pMode=\'freight\';S.frFil=\'arriving3\';goTab(\'pacing\')">物流信息跟进 →</button>'
        + '</div></div>'
        + (hasAnyAlertShip
          ? ('<div class="tw" style="max-height:360px"><table class="ct"><thead><tr><th>货代 / FBA货件号 / 名称</th><th>实际入库 / 预计到仓</th><th>目的仓 &amp; 件数</th><th>包含款号（点击看图）</th><th>货代轨迹 / 领星状态</th></tr></thead><tbody>'
            + arr24Rows + arr3Rows + '</tbody></table></div>')
          : '<div class="empty" style="padding:16px"><b>当前无 24h 新入库或未来 3 天待到货的 FBA 货件</b>（同步领星数据或 YT/NZ 货代轨迹后会自动联动提醒）</div>')
        + '</div>';

      // 1. Pacing (Strictly 窗口期 + 四季常青, avail > 0 & vel >= 0.3!)
      const sPace = '<div class="card"><div class="c-head"><h2>需控速 SKU <span class="sub">(窗口期/四季 · 在售且有日销)</span></h2><button class="btn btn-ghost btn-sm" onclick="goTab(\'pacing\')">50天数字表 →</button></div><div class="q-list">'
        + (sig.paceUrg.slice(0, 5).map(function (x) {
          const p = x.p, pc = x.pc, dk = 'pace_' + p.site + '_' + p.asin;
          const actTxt = pc.gap ? ('控速 ≤ ' + pc.safeV + '件/天 (降' + pc.slow + '%)') : (pc.fOutMD + ' 售罄 · 需补货');
          return '<div class="q-item ' + (isDone(dk) ? 'done' : '') + '">'
            + '<div class="q-main" style="cursor:pointer" onclick="openDrawer(\'' + p.store + ':' + p.site + ':' + p.asin + '\')">' + imgT(p.asin, 40)
            + '<div style="min-width:0"><div class="q-title">' + esc(p.msku) + '</div><div class="q-meta">' + esc(mLine(p)) + ' · 可售 ' + p.avail + (p.fcRes > 0 ? ('(调' + p.fcRes + ')') : '') + ' · 在途 ' + p.inb + ' · 日销 ' + pc.vel + '</div></div></div>'
            + '<div class="q-metric"><div class="q-big td tnum">' + esc(pc.plbl) + '</div><div class="sub">' + esc(actTxt) + '</div></div>'
            + '<div class="q-act"><button class="btn btn-sm" onclick="quickLog(\'' + p.store + '\',\'' + p.site + '\',\'' + p.asin + '\',\'提价控速\',\'' + jsq(p.msku + ' ' + actTxt) + '\')">+待办</button><button class="btn btn-sm btn-ghost" onclick="toggleDone(\'' + dk + '\',\'' + jsq(p.msku) + '\')">' + (isDone(dk) ? '恢复' : '✓') + '</button></div></div>';
        }).join('') || '<div class="empty"><b>窗口期/四季在售产品暂无断档急事</b></div>') + '</div></div>';

      // 2. Profit Anomaly Card right on Today Focus (7 / 14 / 30d toggleable · 已扣真实FBM运费!)
      const sProf = '<div class="card"><div class="c-head"><h2>利润异常预警 <span class="sub">(已扣真实FBM运费)</span></h2><div class="row-w"><div class="seg">'
        + '<button class="seg-b ' + (tpw === 'd7' ? 'on' : '') + '" onclick="S.tProfWin=\'d7\';render()">7d(' + sig.profAbn.d7.length + ')</button>'
        + '<button class="seg-b ' + (tpw === 'd14' ? 'on' : '') + '" onclick="S.tProfWin=\'d14\';render()">14d(' + sig.profAbn.d14.length + ')</button>'
        + '<button class="seg-b ' + (tpw === 'd30' ? 'on' : '') + '" onclick="S.tProfWin=\'d30\';render()">30d(' + sig.profAbn.d30.length + ')</button>'
        + '</div><button class="btn btn-ghost btn-sm" onclick="S.anWin=\'' + tpw + '\';goTab(\'anomaly\')">全部 →</button></div></div><div class="q-list">'
        + (profList.slice(0, 5).map(function (a) {
          const p = a.p, adj = a.adj, dk = 'pan_' + tpw + '_' + p.site + '_' + p.asin;
          return '<div class="q-item ' + (isDone(dk) ? 'done' : '') + '">'
            + '<div class="q-main" style="cursor:pointer" onclick="openDrawer(\'' + p.store + ':' + p.site + ':' + p.asin + '\')">' + imgT(p.asin, 40)
            + '<div style="min-width:0"><div class="q-title">' + esc(p.msku) + ' <span class="tag ' + (a.sev >= 3 ? 'tag-dg' : 'tag-wn') + '">' + esc(a.tag) + '</span></div><div class="q-meta">' + esc(mLine(p)) + ' · ' + a.w.vol + '件 · TACoS ' + a.w.tacos + '%' + (adj.hasFbm ? (' · 扣FBM运-' + fM0(adj.fbmShipDeduct, p.sym)) : '') + '</div></div></div>'
            + '<div class="q-metric"><div class="q-big tnum ' + (adj.op < 0 ? 'td' : 'tw') + '">' + adj.om + '% (' + fM0(adj.op, p.sym) + ')</div><div class="sub">7/14/30: ' + a.adj7.om + '%/' + a.adj14.om + '%/' + a.adj30.om + '%</div></div>'
            + '<div class="q-act"><button class="btn btn-sm btn-soft" onclick="jumpAsin(\'' + p.site + ':' + p.asin + '\')">查广告</button><button class="btn btn-sm btn-ghost" onclick="toggleDone(\'' + dk + '\',\'' + jsq(p.msku) + '\')">' + (isDone(dk) ? '恢复' : '✓') + '</button></div></div>';
        }).join('') || '<div class="empty"><b>近' + tpw.slice(1) + '天窗口期/四季产品利润健康</b></div>') + '</div></div>';

      // 3. Ads (Product-first TOP 5 abnormal products!)
      const topAbn = sig.abnAsins.slice(0, 5);
      const sAds = '<div class="card"><div class="c-head"><h2>广告异常产品 TOP 5 <span class="sub">(点产品看异常活动)</span></h2><button class="btn btn-ghost btn-sm" onclick="S.adView=\'product\';goTab(\'ads\')">广告中心 →</button></div><div class="q-list">'
        + (topAbn.map(function (a) {
          const dk = 'adsku_' + a.site + '_' + a.asin;
          return '<div class="q-item ' + (isDone(dk) ? 'done' : '') + '">'
            + '<div class="q-main" style="cursor:pointer" onclick="jumpAsin(\'' + a.site + ':' + a.asin + '\')">' + imgT(a.asin, 40)
            + '<div style="min-width:0"><div class="q-title">' + esc(a.msku || a.model) + '</div><div class="q-meta">' + esc(a.owner + ' · ' + a.sName + ' · 异常活动 ' + (a.abnCamps || 0) + '个 · ' + a.agCnt + '组') + '</div></div></div>'
            + '<div class="q-metric"><div class="q-big td tnum">ACoS ' + fP(a.acos) + '</div><div class="sub">花费 ' + fM0(a.spend, a.sym) + ' / 盈亏 ' + a.be + '%</div></div>'
            + '<div class="q-act"><button class="btn btn-sm btn-soft" onclick="jumpAsin(\'' + a.site + ':' + a.asin + '\')">定位调优</button><button class="btn btn-sm btn-ghost" onclick="toggleDone(\'' + dk + '\',\'' + jsq(a.msku) + '\')">' + (isDone(dk) ? '恢复' : '✓') + '</button></div></div>';
        }).join('') || '<div class="empty"><b>当前无超盈亏线产品</b></div>') + '</div></div>';

      // 4. Image Sprint (Strictly Giga+InGozen No-Main-Image OR Future 2-6/7m First-Shipped!)
      const sImg = '<div class="card"><div class="c-head"><h2>抢做主图 · 未来新品 <span class="sub">(无主图 &amp; 窗口首发货)</span></h2><button class="btn btn-ghost btn-sm" onclick="S.lScope=\'need_img\';goTab(\'listing\')">全部 (' + sig.imgSprint.length + ') →</button></div><div class="q-list">'
        + (sig.imgSprint.slice(0, 5).map(function (x) {
          const p = x.p, lp = x.lp, k = p.store + '_' + p.site + '_' + p.asin;
          const badge = !p.hasMainImg ? '<span class="tag tag-dg">无主图</span>' : '<span class="tag tag-ac">窗口首发货</span>';
          const etaTxt = x.pc.etaMD ? (x.pc.etaMD + ' 到 +' + x.pc.etaQ) : (p.inb > 0 ? ('在途 ' + p.inb + '件') : '待发货');
          return '<div class="q-item">'
            + '<div class="q-main">' + imgT(p.asin, 40, !p.hasMainImg)
            + '<div style="min-width:0"><div class="q-title">' + esc(p.msku) + ' ' + badge + '</div><div class="q-meta">' + esc(mLine(p)) + ' · ' + esc(etaTxt) + '</div></div></div>'
            + '<div class="q-act"><select class="ctl" style="padding:4px 7px;font-size:12px" onchange="updLP(\'' + k + '\',{stage:this.value})">' + STAGES.map(function (st) { return '<option value="' + st[0] + '"' + (lp.stage === st[0] ? ' selected' : '') + '>' + st[1] + '</option>'; }).join('') + '</select></div></div>';
        }).join('') || '<div class="empty"><b>未来窗口新品主图已全部就绪</b></div>') + '</div></div>';

      return '<div class="stack">' + brief + sArr3 + '<div class="g2">' + sPace + sProf + '</div><div class="g2">' + sAds + sImg + '</div></div>';
    }

