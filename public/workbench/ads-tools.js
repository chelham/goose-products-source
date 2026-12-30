    // ==================== 2. ADS VISUAL DASHBOARD + PRODUCT-FIRST WORKFLOW ====================
    function renderAdsViz(d) {
      // Chart 1: 7d / 14d / 30d Spend vs Sales + ACoS SVG bar+line
      const sumW = function (k) {
        let sp = 0, sa = 0, ord = 0;
        d.ads.campaigns.forEach(function (c) { sp += c.w[k].spends; sa += c.w[k].sales; ord += c.w[k].orders; });
        return { sp: sp, sa: sa, ord: ord, acos: sa > 0 ? Math.round(sp / sa * 1000) / 10 : 0 };
      };
      const w7 = sumW('d7'), w14 = sumW('d14'), w30 = sumW('d30');
      const maxV = Math.max(100, w30.sa, w30.sp);
      const bars = [['近7天', w7, 36], ['近14天', w14, 124], ['近30天', w30, 212]];
      const c1 = '<div class="viz-card"><div class="viz-t"><span>📊 7 / 14 / 30天 花费与销售</span><span class="sub">7d ACoS <b class="' + (w7.acos > w30.acos + 3 ? 'td' : 'tok') + '">' + w7.acos + '%</b></span></div>'
        + '<svg class="svg-box" viewBox="0 0 280 138">'
        + '<line x1="20" y1="108" x2="268" y2="108" stroke="#E6E4DD" stroke-width="1"/>'
        + bars.map(function (b) {
          const hSa = Math.max(4, Math.round(b[1].sa / maxV * 82));
          const hSp = Math.max(4, Math.round(b[1].sp / maxV * 82));
          const x = b[2];
          return '<rect x="' + x + '" y="' + (108 - hSa) + '" width="22" height="' + hSa + '" rx="3" fill="#0D7A6F" opacity=".28"/>'
            + '<rect x="' + (x + 25) + '" y="' + (108 - hSp) + '" width="22" height="' + hSp + '" rx="3" fill="#0D7A6F"/>'
            + '<text x="' + (x + 23) + '" y="' + (102 - Math.max(hSa, hSp)) + '" text-anchor="middle" font-size="10" font-weight="700" fill="' + (b[1].acos > 35 ? '#D92D20' : '#067647') + '">' + b[1].acos + '%</text>'
            + '<text x="' + (x + 23) + '" y="122" text-anchor="middle" font-size="10.5" fill="#4B5563" font-weight="600">' + b[0] + '</text>'
            + '<text x="' + (x + 23) + '" y="134" text-anchor="middle" font-size="9.5" fill="#838D9B">花' + fM0(b[1].sp, d.sym) + '</text>';
        }).join('')
        + '</svg><div class="row-w sub" style="font-size:11px;margin-top:2px"><span style="display:inline-block;width:9px;height:9px;background:#0D7A6F;opacity:.28;border-radius:2px"></span>广告销售 <span style="display:inline-block;width:9px;height:9px;background:#0D7A6F;border-radius:2px;margin-left:8px"></span>广告花费 · 顶部数字=ACoS</div></div>';

      // Chart 2: Product Scatter Quadrant (Spend vs ACoS — Clickable!)
      const pts = d.ads.byAsin.filter(function (a) { return a.spend > 0; }).slice(0, 45);
      const maxSp = Math.max(50, pts.reduce(function (m, a) { return Math.max(m, a.spend); }, 0));
      const avgBe = pts.length ? Math.round(pts.reduce(function (s, a) { return s + a.be; }, 0) / pts.length) : 32;
      const yBe = Math.round(108 - Math.min(90, avgBe) / 90 * 92);
      const c2 = '<div class="viz-card"><div class="viz-t"><span>🎯 产品四象限（花费 × ACoS · 点圆点定位产品）</span><span class="sub">红线=均盈亏 ' + avgBe + '%</span></div>'
        + '<svg class="svg-box" viewBox="0 0 330 138">'
        + '<rect x="28" y="14" width="290" height="' + Math.max(10, yBe - 14) + '" fill="#FEF3F2" opacity=".55"/>'
        + '<rect x="28" y="' + yBe + '" width="290" height="' + Math.max(10, 108 - yBe) + '" fill="#ECFDF3" opacity=".55"/>'
        + '<line x1="28" y1="108" x2="318" y2="108" stroke="#D4D1C7" stroke-width="1"/>'
        + '<line x1="28" y1="14" x2="28" y2="108" stroke="#D4D1C7" stroke-width="1"/>'
        + '<line x1="28" y1="' + yBe + '" x2="318" y2="' + yBe + '" stroke="#D92D20" stroke-width="1" stroke-dasharray="4 3"/>'
        + '<text x="314" y="25" text-anchor="end" font-size="9.5" fill="#D92D20" font-weight="700">超盈亏止损区</text>'
        + '<text x="314" y="103" text-anchor="end" font-size="9.5" fill="#067647" font-weight="700">盈利放量区</text>'
        + '<text x="24" y="20" text-anchor="end" font-size="9" fill="#838D9B">90%</text>'
        + '<text x="24" y="' + (yBe + 3) + '" text-anchor="end" font-size="9" fill="#D92D20">' + avgBe + '%</text>'
        + '<text x="24" y="110" text-anchor="end" font-size="9" fill="#838D9B">0%</text>'
        + '<text x="173" y="128" text-anchor="middle" font-size="10" fill="#838D9B">广告花费 → (最高 ' + fM0(maxSp, d.sym) + ')</text>'
        + pts.map(function (a) {
          const x = Math.round(34 + (a.spend / maxSp) * 276);
          const acClamped = Math.min(90, a.acos >= 999 ? 88 : a.acos);
          const y = Math.round(108 - (acClamped / 90) * 92);
          const isSel = (a.site + ':' + a.asin) === S.selAsin;
          const col = a.acos > a.be ? '#D92D20' : '#067647';
          return '<circle class="sc-dot" cx="' + x + '" cy="' + y + '" r="' + (isSel ? 7 : 4.5) + '" fill="' + col + '" opacity="' + (isSel ? '1' : '.75') + '" stroke="' + (isSel ? '#16191D' : '#fff') + '" stroke-width="' + (isSel ? 2 : 1) + '" onclick="S.adView=\'product\';S.selAsin=\'' + a.site + ':' + a.asin + '\';S.adOnlyAbn=false;render()"><title>' + esc(a.msku + ' | 花费 ' + fM0(a.spend, a.sym) + ' | ACoS ' + fP(a.acos) + ' (盈亏 ' + a.be + '%)') + '</title></circle>';
        }).join('') + '</svg></div>';

      // Chart 3: Season Spend vs Waste Horizontal Bars (Clickable to filter!)
      const byS = {};
      d.ads.byAsin.forEach(function (a) {
        if (!byS[a.sid]) byS[a.sid] = { id: a.sid, name: a.sName, sp: 0, w: 0 };
        byS[a.sid].sp += a.spend;
      });
      d.ads.roots.forEach(function (r) { if (byS[r.seasonId]) byS[r.seasonId].w += r.totalRootWaste; });
      const sArr = Object.keys(byS).map(function (k) { return byS[k]; }).sort(function (a, b) { return b.sp - a.sp; }).slice(0, 6);
      const maxS = Math.max(10, sArr[0] ? sArr[0].sp : 10);
      const c3 = '<div class="viz-card"><div class="viz-t"><span>🌸 各季节花费与废耗（点按季节过滤）</span><span class="sub">红=废词根</span></div><div>'
        + (sArr.map(function (s) {
          const wp = Math.max(6, Math.round(s.sp / maxS * 100));
          const ww = Math.min(wp, Math.round(s.w / maxS * 100));
          return '<div class="hbar-row" onclick="S.adView=\'product\';S.adSea=(S.adSea===\'' + s.id + '\'?\'all\':\'' + s.id + '\');render()"><span class="hbar-l" style="' + (S.adSea === s.id ? 'color:var(--ac);font-weight:800' : '') + '">' + esc(s.name) + '</span><div class="hbar-tr"><div class="hbar-f" style="width:' + wp + '%"></div>' + (ww > 0 ? '<div class="hbar-w" style="width:' + ww + '%"></div>' : '') + '</div><span class="hbar-v tnum">' + fM0(s.sp, d.sym) + '</span></div>';
        }).join('') || '<div class="sub">暂无数据</div>') + '</div></div>';

      return '<div class="viz-grid">' + c1 + c2 + c3 + '</div>';
    }

    // ==================== v5.3 AD HELPERS: SP BULK EXPORT · STAGE TAGS · 7D OPTIMIZATION SNAPSHOTS ====================
    function adStageTag(st) {
      if (st === 'promo') return '<span class="tag tag-stage-promo">📣推广期</span>';
      if (st === 'harvest') return '<span class="tag tag-stage-harvest">🍂收割期</span>';
      return '<span class="tag tag-n">⚡爬坡</span>';
    }
    function haloTag(indOrd, haloPct) {
      if (!indOrd || haloPct < 20) return '';
      return ' <span class="tag tag-halo" title="跨款连带出单 ' + indOrd + ' 单（占该词总单 ' + haloPct + '%），请勿轻易否词或关停">✨连带' + haloPct + '%</span>';
    }
    function bidMoveHtml(cpc, sugBid, sym) {
      if (!sugBid || sugBid <= 0) return '<span class="sub">CPC ' + fM(cpc, sym) + '</span>';
      const diff = cpc > 0 ? Math.round((sugBid - cpc) / cpc * 100) : 0;
      const cls = diff <= -8 ? 'td' : diff >= 8 ? 'tok' : 'tt';
      const arrow = diff <= -5 ? ('↓' + Math.abs(diff) + '%') : diff >= 5 ? ('↑' + diff + '%') : '持平';
      return '<div class="tnum"><span class="sub">' + fM(cpc, sym) + ' →</span> <b class="' + cls + '">' + fM(sugBid, sym) + '</b> <span class="sub ' + cls + '">(' + arrow + ')</span></div>';
    }
    function exportSpBulkCsv(entries, filename) {
      if (!entries || !entries.length) { toast('⚠️ 请先勾选至少 1 项操作'); return 0; }
      const headers = [
        'Product', 'Entity', 'Operation', 'Campaign ID', 'Ad Group ID', 'Portfolio ID', 'Ad ID', 'Keyword ID', 'Product Targeting ID',
        'Campaign Name', 'Ad Group Name', 'Start Date', 'End Date', 'Targeting Type', 'State', 'Daily Budget', 'SKU',
        'Ad Group Default Bid', 'Bid', 'Keyword Text', 'Match Type', 'Bidding Strategy', 'Placement', 'Percentage', 'Product Targeting Expression'
      ];
      const escCsv = function (v) { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? ('"' + s.replace(/"/g, '""') + '"') : s; };
      const lines = [headers.join(',')].concat(entries.map(function (e) {
        return [
          e.product || 'Sponsored Products', e.entity || '', e.op || 'Update', e.cid || '', e.agid || '', '', '', '', '',
          e.cn || '', e.gn || '', '', '', '', e.state || '', e.bud != null ? e.bud : '', '',
          '', e.bid != null ? e.bid : '', e.kw || '', e.match || '', '', e.placement || '', e.pct != null ? e.pct : '', e.expr || ''
        ].map(escCsv).join(',');
      }));
      const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = (filename || 'amazon-sp-bulk') + '-' + todayStr() + '.csv';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      toast('✅ 已导出 ' + entries.length + ' 条亚马逊 SP Bulk 批量操作表（可直接去后台上传）');
      return entries.length;
    }
    function togAdBulk(k) {
      S.adBulkPick[k] = !S.adBulkPick[k];
      render();
    }
    function setAllDeskBulk(groupKey, val) {
      const keys = (window._deskKeyGroups && window._deskKeyGroups[groupKey]) || [];
      keys.forEach(function (k) { S.adBulkPick[k] = Boolean(val); });
      render();
    }
    function recordAdSnapByKey(k) {
      const meta = window._adSnapPool && window._adSnapPool[k];
      if (!meta) return;
      recordAdSnap(meta);
    }
    function recordAdSnap(meta) {
      if (!S.ops.adSnaps) S.ops.adSnaps = [];
      const rec = Object.assign({ id: 'sn_' + Date.now() + '_' + Math.floor(Math.random() * 999), date: todayStr(), site: S.site, note: '' }, meta);
      S.ops.adSnaps.unshift(rec);
      if (S.ops.adSnaps.length > 120) S.ops.adSnaps = S.ops.adSnaps.slice(0, 120);
      saveOps('📸 已记录广告调优快照，7天后自动对比改前/改后效果');
      render();
    }
    function delAdSnap(id) {
      S.ops.adSnaps = (S.ops.adSnaps || []).filter(function (x) { return x.id !== id; });
      saveOps(); render();
    }
    function updAdSnapNote(id, val) {
      const it = (S.ops.adSnaps || []).find(function (x) { return x.id === id; });
      if (it) { it.note = val; saveOps(null, 650); }
    }
    function exportDeskBulk(alsoSnap) {
      const map = window._deskBulkMap || {};
      const entries = [];
      const snapCamps = {};
      Object.keys(map).forEach(function (k) {
        if (!S.adBulkPick[k]) return;
        const item = map[k];
        entries.push(item.bulk);
        if (alsoSnap && item.snap && !snapCamps[item.snap.cid || item.snap.label]) {
          snapCamps[item.snap.cid || item.snap.label] = item.snap;
        }
      });
      const n = exportSpBulkCsv(entries, 'goose-sp-bulk-' + S.site.toLowerCase());
      if (n > 0 && alsoSnap) {
        if (!S.ops.adSnaps) S.ops.adSnaps = [];
        Object.keys(snapCamps).forEach(function (sk) {
          S.ops.adSnaps.unshift(Object.assign({ id: 'sn_' + Date.now() + '_' + Math.floor(Math.random() * 9999), date: todayStr(), site: S.site, note: '' }, snapCamps[sk]));
        });
        if (S.ops.adSnaps.length > 120) S.ops.adSnaps = S.ops.adSnaps.slice(0, 120);
        saveOps('📸 已导出 ' + n + ' 条 Bulk 并同步记录 ' + Object.keys(snapCamps).length + ' 条7天效果追踪快照');
        render();
      }
    }
    function exportOverBudgetBulk() {
      const map = window._oobBulkMap || {};
      const entries = Object.keys(map)
        .filter(function (k) { return S.adStructPick[k]; })
        .map(function (k) { return map[k]; });
      if (!entries.length) { toast('请先勾选至少 1 个撞预算盈利活动'); return; }
      exportSpBulkCsv(entries, 'goose-overbudget-scale-' + S.site.toLowerCase());
    }
    function exportStructPlanCsv() {
      const rows = window._structGapRows || [];
      if (!rows.length) { toast('当前筛选下没有结构缺口款'); return; }
      dlCsv('goose-ad-structure-gaps-' + S.site.toLowerCase() + '-' + todayStr() + '.csv',
        ['店铺', 'MSKU', 'ASIN', '等级', '季节', '30d单量', '可售库存', '30d ACoS%', '缺失结构项', '推荐补建精准词', '推荐自家互投ASIN'],
        rows.map(function (x) {
          return [
            x.store, x.msku, x.asin, x.grade, x.sName, x.ord30, x.avail, x.acos30,
            (x.missing || []).join(' / '),
            (x.recExactTerms || []).map(function (t) { return t.q + '(' + t.ord + '单)'; }).join(' ; '),
            (x.recDefenseAsins || []).map(function (h) { return h.asin + '(' + h.model + ')'; }).join(' ; '),
          ];
        })
      );
    }
    function exportAsinBulk(mode) {
      const list = (mode === 'attack' ? window._asinAttackRows : window._asinDefendRows) || [];
      const entries = list.map(function (t) {
        if (mode === 'attack') {
          return { entity: 'Product Targeting', op: 'Create', cid: t.cid, agid: t.agid, cn: t.cn, gn: t.gn, state: 'enabled', bid: t.sugBid || 0.55, expr: 'asin="' + t.q.toUpperCase() + '"' };
        }
        return { entity: 'Negative Product Targeting', op: 'Create', cid: t.cid, agid: t.agid, cn: t.cn, gn: t.gn, state: 'enabled', expr: 'asin="' + t.q.toUpperCase() + '"' };
      });
      exportSpBulkCsv(entries, 'goose-asin-' + mode + '-bulk');
    }
    function exportWcExactBulk(q, sugBid) {
      exportSpBulkCsv([
        { entity: 'Keyword', op: 'Create', cn: '【请填入目标广告活动名】', gn: '【请填入目标广告组名】', state: 'enabled', bid: sugBid || 0.65, kw: q, match: 'Exact' }
      ], 'goose-wc-exact-' + q.replace(/[^a-z0-9]+/gi, '-').slice(0, 24));
    }
    function exportSkuBulkNegs(skuKey) {
      const info = (window._skuBulkInfo && window._skuBulkInfo[skuKey]) || null;
      if (!info) return;
      const picked = S.skuRootPicked[skuKey] || {};
      const roots = Object.keys(picked).filter(function (k) { return picked[k]; });
      const entries = [];
      (info.groups || []).forEach(function (g) {
        roots.forEach(function (rt) {
          entries.push({ entity: 'Negative Keyword', op: 'Create', cid: g.cid, agid: g.agid, cn: g.cn, gn: g.gn, state: 'enabled', kw: rt, match: 'Negative Phrase' });
        });
      });
      if (!entries.length) {
        roots.forEach(function (rt) {
          entries.push({ entity: 'Negative Keyword', op: 'Create', cn: info.msku + ' 广告活动', gn: '请填入广告组', state: 'enabled', kw: rt, match: 'Negative Phrase' });
        });
      }
      exportSpBulkCsv(entries, 'goose-sku-neg-' + info.msku);
    }

    // ==================== EXACT NEGATION & WORD CLOUD BATCH HELPERS (v5.7) ====================
    function matchThemeWord(qLower, phrase) {
      const p = String(phrase || '').toLowerCase().trim();
      if (!p) return false;
      const escP = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp('(?:^|[^a-z0-9])' + escP + '(?:$|[^a-z0-9])', 'i').test(qLower);
    }
    function evalClientThemeConflict(query, seasonId, presets) {
      const ql = String(query || '').toLowerCase().trim();
      const hasOutfitIntent = /\b(outfit|outfits|clothes|clothing|costume|costumes|dress|dresses|hat|sweater|wear)\b/i.test(ql);
      const statueGuard = { 'concrete goose': 1, 'cement goose': 1, 'plastic goose': 1, 'goose statue': 1, 'lawn statue': 1 };
      const pr = (presets && (presets[seasonId] || presets.spring)) || { ip: [], diy: [], religion: [], crossSeason: [], mismatch: [] };
      const custom = (S.enCustomWords && S.enCustomWords[seasonId]) || [];
      const hits = [];
      let cat = '';
      const checkList = function (arr, cName, guardStatue) {
        (arr || []).forEach(function (w) {
          if (guardStatue && hasOutfitIntent && statueGuard[w]) return;
          if (matchThemeWord(ql, w)) {
            if (hits.indexOf(w) === -1) hits.push(w);
            if (!cat) cat = cName;
          }
        });
      };
      checkList(custom, 'custom', false);
      checkList(pr.ip, 'ip', false);
      checkList(pr.diy, 'diy', false);
      checkList(pr.religion, 'season', false);
      if (seasonId && seasonId !== 'evergreen') checkList(pr.crossSeason, 'season', false);
      checkList(pr.mismatch, 'mismatch', true);
      return { conflict: hits.length > 0, cat: cat, hits: hits.slice(0, 4) };
    }
    function addCustomNegWords(seasonId) {
      const el = document.getElementById('enCustomInp');
      if (!el) return;
      const raw = String(el.value || '').trim();
      if (!raw) return;
      const words = raw.split(/[,，;\n]+/).map(function (s) { return s.trim().toLowerCase(); }).filter(Boolean);
      if (!words.length) return;
      const cur = (S.enCustomWords && S.enCustomWords[seasonId]) ? S.enCustomWords[seasonId].slice() : [];
      words.forEach(function (w) { if (cur.indexOf(w) === -1) cur.push(w); });
      S.enCustomWords[seasonId] = cur;
      sSet('goose_en_custom_v1', S.enCustomWords);
      el.value = '';
      render();
      toast('已为当前季节新增 ' + words.length + ' 个自定义否词规则');
    }
    function removeCustomNegWord(seasonId, word) {
      const cur = (S.enCustomWords && S.enCustomWords[seasonId]) ? S.enCustomWords[seasonId].slice() : [];
      S.enCustomWords[seasonId] = cur.filter(function (w) { return w !== word; });
      sSet('goose_en_custom_v1', S.enCustomWords);
      render();
    }
    function copyExactNegPicked() {
      const rows = window._enRows || [];
      const picked = rows.filter(function (r) { return S.enPick[r._k]; });
      const list = picked.length ? picked : rows;
      const uniq = [];
      list.forEach(function (r) { if (uniq.indexOf(r.q) === -1) uniq.push(r.q); });
      if (!uniq.length) return toast('当前没有可复制的精准否词');
      copyTxt(uniq.join('\n'), '精准否词 (' + uniq.length + ' 词)');
    }
    function exportExactNegBulk() {
      const rows = window._enRows || [];
      const picked = rows.filter(function (r) { return S.enPick[r._k]; });
      if (!picked.length) return toast('请先勾选至少 1 条要精准否定的搜索词');
      const entries = picked.map(function (t) {
        return { entity: 'Negative Keyword', op: 'Create', cid: t.cid, agid: t.agid, cn: t.cn, gn: t.gn, state: 'enabled', kw: t.q, match: 'Negative Exact' };
      });
      exportSpBulkCsv(entries, 'goose-exact-neg-' + (S.enTab === 'theme' ? S.enSea : S.enMetric));
    }
    function copyWcPicked() {
      const rows = window._wcRows || [];
      const picked = rows.filter(function (r) { return S.wcPick[r.q]; });
      const list = picked.length ? picked : rows.slice(0, 30);
      if (!list.length) return toast('暂无可复制的出单词');
      copyTxt(list.map(function (r) { return r.q; }).join('\n'), '出单词 (' + list.length + ' 词)');
    }
    function exportWcBatchBulk() {
      const rows = window._wcRows || [];
      const picked = rows.filter(function (r) { return S.wcPick[r.q]; });
      if (!picked.length) return toast('请先在下方列表勾选要建精准组的出单词');
      const entries = picked.map(function (it) {
        return { entity: 'Keyword', op: 'Create', cn: '【精准拓词】' + (it.sName || '鹅服'), gn: '高转化精准组', state: 'enabled', kw: it.q, match: 'Exact', bid: it.sugBid || 0.65 };
      });
      exportSpBulkCsv(entries, 'goose-wordcloud-exact-batch');
    }

