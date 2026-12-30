    // ==================== 5. NEW PRODUCT RAPID GRADING & PROFIT (7/14/30d · 100-PT SCORECARD) ====================
    function gradeToneCls(tone) {
      return tone === 'success' ? 'tag-ok' : tone === 'trap' ? 'tag-trap' : tone === 'danger' ? 'tag-dg' : tone === 'warning' ? 'tag-wn' : 'tag-ac';
    }
    function renderScoreCell(p) {
      const g = p.grade || {};
      if (g.score == null) {
        return '<span class="tag tag-n">待入仓</span><div class="sub" style="margin-top:3px">在途筹备中</div>';
      }
      const scCls = g.code === 'TRAP' ? 'tag-trap' : g.score >= 75 ? 'tag-ok' : g.score >= 55 ? 'tag-wn' : g.score >= 35 ? 'tag-ac' : 'tag-dg';
      const bd = g.bd;
      const chip = function (lbl, val, max) {
        const cls = val >= max * 0.72 ? 'hi' : val === 0 ? 'lo' : '';
        return '<span class="bd-chip ' + cls + '" title="' + lbl + ' ' + val + '/' + max + '">' + lbl + val + '</span>';
      };
      const gateTag = g.gate30 === 'PASS' ? '<span class="tok" style="font-size:10.5px;font-weight:700">✓30d自然达标</span>'
        : g.gate30 === 'TRAP' ? '<span class="ttrap" style="font-size:10.5px;font-weight:700">🚨真伪爆拦截</span>'
        : g.gate30 === 'PROMO' ? '<span class="tw" style="font-size:10.5px;font-weight:700">📣推广打词期</span>'
        : '';
      const preInfo = g.preAdM ? ('裸毛' + g.preAdM + '%(' + p.sym + (g.unitPre || 0) + ')') : '';
      return '<div class="row-w" style="gap:5px"><span class="score-pill ' + scCls + '">' + g.score + '分</span>' + gateTag + '</div>'
        + (bd ? ('<div class="bd-chips">' + chip('量', bd.vel, 25) + chip('转', bd.cvr, 25) + chip('点', bd.ctr, 15) + chip('自', bd.org, 20) + chip('利', bd.prc, 15) + '</div>') : '')
        + (preInfo ? ('<div class="sub" style="font-size:10.5px;margin-top:2px">' + esc(preInfo) + '</div>') : '');
    }
    function rProfit(d) {
      const activePurModels = {};
      ((DATA && DATA.inventoryLedger) || []).forEach(function (r) {
        if ((r.waitQty || 0) > 0 || (r.localTotal || 0) > 0) activePurModels[r.code] = true;
      });
      // 仅聚焦未来窗口期季节/节日产品定级，绝不混入四季常青/组合装！
      const baseAll = d.products.filter(function (p) {
        if (p.isEvergreen || !(p.fw && p.fw.f27)) return false;
        const hasActivity = hasSalesOrInbound(p) || Boolean(activePurModels[p.model]);
        if (!S.prShowZero && !hasActivity) return false;
        return true;
      });
      const seaCnt = {};
      baseAll.forEach(function (p) { seaCnt[p.seasonId] = (seaCnt[p.seasonId] || 0) + 1; });
      const base = S.prSea && S.prSea !== 'all'
        ? baseAll.filter(function (p) { return p.seasonId === S.prSea; })
        : baseAll;
      const wk = S.prWin, q = S.prQ.trim().toLowerCase();
      const gc = { S: 0, A: 0, TRAP: 0, B: 0, C: 0, PREP: 0 };
      let seedCnt = 0;
      base.forEach(function (p) {
        if (gc[p.grade.code] !== undefined) gc[p.grade.code]++;
        if (p.grade.seedAlert === 'S_SEED') seedCnt++;
      });
      const fil = base.filter(function (p) {
        if (S.prGrd === 'SEED') return p.grade.seedAlert === 'S_SEED';
        return (S.prGrd === 'all' || p.grade.code === S.prGrd) && (!q || (p.msku + ' ' + p.model + ' ' + p.seasonName + ' ' + p.store).toLowerCase().indexOf(q) !== -1);
      }).sort(function (a, b) {
        const aa = getAdjOrderProfit(a, wk), bb = getAdjOrderProfit(b, wk);
        if (S.prSort === 'score') {
          const sa = a.grade.score == null ? -1 : a.grade.score;
          const sb = b.grade.score == null ? -1 : b.grade.score;
          if (sb !== sa) return sb - sa;
          return bb.op - aa.op;
        }
        return S.prSort === 'num' ? (a.mNum - b.mNum) : S.prSort === 'margin' ? (bb.om - aa.om) : S.prSort === 'vol' ? (b.w[wk].vol - a.w[wk].vol) : (bb.op - aa.op);
      });

      const gBar = '<div class="g6">' + [
        ['S', '🏆 S级·真爆返单', 'tok', '≥75分'],
        ['A', '⚡ A级·主力/爬坡', 'tw', '55-74分'],
        ['TRAP', '🚨 真·伪爆款', 'ttrap', '结构薄利/旺季失灵'],
        ['B', '🌱 B级·观察测款', 'tt', '35-54分/冷启'],
        ['C', '⚠️ C级·警戒止损', 'td', '<35分禁补货'],
        ['PREP', '📦 在途筹备', 'muted', '未入仓']
      ].map(function (g) {
        return '<button class="gcard ' + (S.prGrd === g[0] ? 'on' : '') + '" onclick="S.prGrd=(S.prGrd===\'' + g[0] + '\'?\'all\':\'' + g[0] + '\');render()"><div class="sub">' + g[1] + '</div><div class="gcard-v tnum ' + g[2] + '">' + gc[g[0]] + '</div><div class="sub" style="font-size:10.5px;margin-top:2px">' + g[3] + '</div></button>';
      }).join('') + '</div>';

      const rubric = '<div class="rubric-bar">'
        + '<div><b>📐 14天100分标尺（纯未来窗口期定级 · 已扣领星真实FBM运费）</b>：'
        + '<b>量</b>动销(25) + <b>转</b>CVR(25) + <b>点</b>CTR(15) + <b>自</b>自然单/TACoS(20) + <b>利</b>广告前裸毛利空间(15，≥40%或≥$7满分) ｜ '
        + '<span class="ttrap b">🚨 伪爆款</span>仅抓「结构薄利(裸毛&lt;22%且&lt;$3.5)」或「距旺季≤2.5个月自然流仍失灵」</div>'
        + (seedCnt > 0 ? ('<button class="pill ' + (S.prGrd === 'SEED' ? 'on-ac' : '') + '" onclick="S.prGrd=(S.prGrd===\'SEED\'?\'all\':\'SEED\');render()">⚡ 7天S级种子 <span class="pcnt">' + seedCnt + '</span></button>') : '')
        + '</div>';

      const ctl = '<div class="row-b"><div class="pills">'
        + '<button class="pill ' + (!S.prSea || S.prSea === 'all' ? 'on-ac' : '') + '" onclick="S.prSea=\'all\';render()">🌸 全部窗口期 (' + baseAll.length + ')</button>'
        + d.seasons.filter(function (s) { return seaCnt[s.id]; }).map(function (s) {
          return '<button class="pill ' + (S.prSea === s.id ? 'on-ac' : '') + '" onclick="S.prSea=\'' + s.id + '\';render()">' + esc(s.name) + ' <span class="pcnt">' + seaCnt[s.id] + '</span></button>';
        }).join('') + '</div>'
        + '<div class="row-w"><div class="seg" style="width:176px"><button class="seg-b ' + (wk === 'd7' ? 'on' : '') + '" onclick="S.prWin=\'d7\';render()">7天数据</button><button class="seg-b ' + (wk === 'd14' ? 'on' : '') + '" onclick="S.prWin=\'d14\';render()">14天数据</button><button class="seg-b ' + (wk === 'd30' ? 'on' : '') + '" onclick="S.prWin=\'d30\';render()">30天数据</button></div>'
        + '<select class="ctl" style="padding:4px 8px" onchange="S.prSort=this.value;render()"><option value="score"' + (S.prSort === 'score' ? ' selected' : '') + '>按14天定级分</option><option value="profit"' + (S.prSort === 'profit' ? ' selected' : '') + '>按真实毛利额</option><option value="margin"' + (S.prSort === 'margin' ? ' selected' : '') + '>按真实毛利率</option><option value="vol"' + (S.prSort === 'vol' ? ' selected' : '') + '>按销量</option><option value="num"' + (S.prSort === 'num' ? ' selected' : '') + '>按编号升序</option></select>'
        + '<label class="sub row-w" style="cursor:pointer"><input type="checkbox" ' + (S.prShowZero ? 'checked' : '') + ' onchange="S.prShowZero=this.checked;render()"/> 含0销0库存</label>'
        + '<input data-fk="pr_q" class="ctl" style="width:140px;padding:4px 8px" value="' + esc(S.prQ) + '" oninput="onSearchInp(function(){S.prQ=event.target.value})" oncompositionend="window._ime=false;S.prQ=this.value;render()" placeholder="搜编号/MSKU..." /></div></div>';

      return '<div class="stack">' + ctl + gBar + rubric + '<div class="card" style="overflow:hidden"><div class="tw"><table class="ct"><thead><tr><th>SKU / 未来节日</th><th>14天定级分 &amp; 五维拆解</th><th>近' + wk.slice(1) + 'd真实毛利 (扣FBM)</th><th>实算毛利率 (7/14/30d)</th><th>转化与流量 (近' + wk.slice(1) + 'd)</th><th>定级与备货行动</th><th>测算</th></tr></thead><tbody>'
        + (fil.map(function (p) {
          const w = p.w[wk], an = detectProfitAnomaly(p, wk);
          const adj = getAdjOrderProfit(p, wk);
          const adj7 = wk === 'd7' ? adj : getAdjOrderProfit(p, 'd7');
          const adj14 = wk === 'd14' ? adj : getAdjOrderProfit(p, 'd14');
          const adj30 = wk === 'd30' ? adj : getAdjOrderProfit(p, 'd30');
          const diff = Math.round((adj7.om - adj30.om) * 10) / 10;
          const arr = diff >= 3 ? '<span class="tok">↑</span>' : diff <= -3 ? '<span class="td">↓</span>' : '';
          const tCls = gradeToneCls(p.grade.tone);
          const seedTag = p.grade.seedAlert === 'S_SEED' ? ' <span class="tag tag-ok">⚡7天S种子</span>'
            : p.grade.seedAlert === 'DEAD_RISK' ? ' <span class="tag tag-dg">🔴7天死款预警</span>' : '';
          const promoBadge = p.grade.promoTag ? (' <span class="tag tag-wn">' + esc(p.grade.promoTag) + '</span>') : '';
          const shopBadge = p.store === 'InGozen' ? '<span class="tag tag-in" style="margin-right:4px">InGozen</span>' : '';
          const fbmBadge = adj.hasFbm ? (' <span class="tag ' + (adj.pureFbm ? 'tag-in' : 'tag-wn') + '" style="font-size:10px">' + (adj.pureFbm ? '纯FBM' : '含FBM ' + adj.mfnV + '单') + '</span>') : '';
          const fbmOpSub = adj.hasFbm ? ('<div class="sub" style="color:#B45309">扣FBM运 -' + fM(adj.fbmShipDeduct, p.sym) + ' <span style="color:var(--muted)">(原 ' + fM(adj.rawOp, p.sym) + ')</span></div>') : '';
          const fbmOmSub = adj.hasFbm ? ('<div class="sub">领星原 ' + adj.rawOm + '% · ' + esc(adj.shipSrcLabel) + '</div>') : '';
          const ctrVal = w.ctr != null ? w.ctr : 0;
          const natVal = w.nat != null ? w.nat : 0;
          return '<tr><td><div class="row-w" style="flex-wrap:nowrap;gap:9px;cursor:pointer" onclick="openDrawer(\'' + p.store + ':' + p.site + ':' + p.asin + '\')">' + imgT(p.asin, 42, !p.hasMainImg) + '<div><div class="b">' + shopBadge + esc(p.msku) + fbmBadge + seedTag + promoBadge + (an && !p.grade.promoTag ? (' <span class="tag tag-dg">' + esc(an.tag) + '</span>') : '') + '</div><div class="sub">' + esc(mLine(p)) + ' · ' + esc(p.fw.tag) + '</div></div></div></td>'
            + '<td>' + renderScoreCell(p) + '</td>'
            + '<td class="tnum"><div class="b ' + (adj.op >= 0 ? 'tok' : 'td') + '">' + fM(adj.op, p.sym) + '</div><div class="sub">' + w.vol + '件 · ' + fM0(w.amt, p.sym) + '</div>' + fbmOpSub + '</td>'
            + '<td class="tnum"><div class="b ' + (adj.om >= 22 ? 'tok' : adj.om >= 10 ? 'tw' : 'td') + '">' + adj.om.toFixed(1) + '% ' + arr + '</div><div class="sub">' + adj7.om + '% / ' + adj14.om + '% / ' + adj30.om + '%</div>' + fbmOmSub + '</td>'
            + '<td class="tnum"><div>CVR <b class="' + (w.cvr >= 9.5 ? 'tok' : w.cvr < 5 ? 'td' : '') + '">' + w.cvr + '%</b> · CTR <b class="' + (ctrVal >= 2 ? 'tok' : ctrVal > 0 && ctrVal < 1.1 ? 'td' : '') + '">' + ctrVal + '%</b></div><div class="sub">自然 <b class="' + (natVal >= 40 ? 'tok' : natVal < 25 && w.vol >= 5 ? 'td' : '') + '">' + natVal + '%</b> · TACoS ' + w.tacos + '% · 库 ' + p.avail + '/' + p.inb + '</div></td>'
            + '<td style="max-width:255px"><span class="tag ' + tCls + '">' + esc(p.grade.label) + '</span><div class="sub" style="margin-top:3px">' + esc(p.grade.advice) + '</div></td>'
            + '<td><button class="btn btn-sm btn-soft" onclick="openDrawer(\'' + p.store + ':' + p.site + ':' + p.asin + '\')">主图&amp;评分</button></td></tr>';
        }).join('') || '<tr><td colspan="7" class="empty">当前筛选条件下暂无产品</td></tr>') + '</tbody></table></div></div></div>';
    }

