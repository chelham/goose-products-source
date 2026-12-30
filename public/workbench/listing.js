    // ==================== 4. NEW PRODUCT LISTING / IMAGE (GIGA + INGOZEN, NO-IMAGE = FUTURE NEW!) ====================
    function rListing(d, sig) {
      const base = sig.pRows.filter(function (x) {
        if (S.lShop !== 'all' && x.p.store !== S.lShop) return false;
        if (S.lScope === 'need_img') return isNeedImageSprint(x.p);
        if (S.lScope === 'no_img_all') return !x.p.hasMainImg;
        return isFutureWindowNew(x.p);
      });
      const sCnt = {}; base.forEach(function (x) { sCnt[x.p.seasonId] = (sCnt[x.p.seasonId] || 0) + 1; });
      const q = S.lQ.trim().toLowerCase();
      const fil = base.filter(function (x) {
        if (!S.lShowReady && x.lp.stage === 'ready') return false;
        if (S.lSea !== 'all' && x.p.seasonId !== S.lSea) return false;
        return !q || (x.p.msku + ' ' + x.p.model + ' ' + x.p.asin + ' ' + x.p.seasonName).toLowerCase().indexOf(q) !== -1;
      }).sort(function (a, b) {
        return (!a.p.hasMainImg ? 0 : 1) - (!b.p.hasMainImg ? 0 : 1) || (b.p.inb > 0 ? 1 : 0) - (a.p.inb > 0 ? 1 : 0) || a.p.mNum - b.p.mNum;
      });

      const noImgCnt = sig.pRows.filter(function (x) { return !x.p.hasMainImg; }).length;
      const rdyCnt = base.filter(function (x) { return x.lp.stage === 'ready'; }).length;

      const ctl = '<div class="row-b"><div class="pills">'
        + '<button class="pill ' + (S.lScope === 'need_img' ? 'on-dg' : '') + '" onclick="S.lScope=\'need_img\';render()">🔥 抢图新品（无主图 + 窗口首发货）</button>'
        + '<button class="pill ' + (S.lScope === 'no_img_all' ? 'on-ac' : '') + '" onclick="S.lScope=\'no_img_all\';render()">📷 仅无主图新品 (' + noImgCnt + ')</button>'
        + '<button class="pill ' + (S.lScope === 'future_all' ? 'on' : '') + '" onclick="S.lScope=\'future_all\';render()">🌸 未来窗口全部 (含老款)</button>'
        + '</div><div class="row-w">'
        + '<div class="seg" style="width:196px"><button class="seg-b ' + (S.lShop === 'all' ? 'on' : '') + '" onclick="S.lShop=\'all\';render()">双店铺</button><button class="seg-b ' + (S.lShop === 'InGozen' ? 'on' : '') + '" onclick="S.lShop=\'InGozen\';render()">InGozen</button><button class="seg-b ' + (S.lShop === 'Giga' ? 'on' : '') + '" onclick="S.lShop=\'Giga\';render()">Giga</button></div>'
        + '<label class="sub row-w" style="cursor:pointer"><input type="checkbox" ' + (S.lShowReady ? 'checked' : '') + ' onchange="S.lShowReady=this.checked;render()"/> 含已就绪(' + rdyCnt + ')</label>'
        + '<input data-fk="l_q" class="ctl" style="width:140px;padding:4px 8px" value="' + esc(S.lQ) + '" oninput="onSearchInp(function(){S.lQ=event.target.value})" oncompositionend="window._ime=false;S.lQ=this.value;render()" placeholder="搜编号/MSKU..." /></div></div>';

      const sBar = '<div class="pills"><button class="pill ' + (S.lSea === 'all' ? 'on' : '') + '" onclick="S.lSea=\'all\';render()">全部季节(' + base.length + ')</button>'
        + d.seasons.filter(function (s) { return sCnt[s.id]; }).map(function (s) { return '<button class="pill ' + (S.lSea === s.id ? 'on-ac' : '') + '" onclick="S.lSea=\'' + s.id + '\';render()">' + esc(s.name) + ' <span class="pcnt">' + sCnt[s.id] + '</span></button>'; }).join('') + '</div>';

      return '<div class="stack">' + ctl + sBar
        + '<div class="card"><div class="c-head"><h2>待推进未来新品（共 ' + fil.length + ' 款 · 无主图与已发在途排最前，零万圣/秋季老品）</h2></div><div class="q-list">'
        + (fil.map(function (x) {
          const p = x.p, lp = x.lp, k = p.store + '_' + p.site + '_' + p.asin, dc = lpDone(lp);
          const tag = !p.hasMainImg ? '<span class="tag tag-dg">📷 无主图 · 未来新品</span>' : p.firstShip ? '<span class="tag tag-ac">📦 窗口期首发货</span>' : '<span class="tag tag-n">' + esc(p.fw.tag) + '</span>';
          const eta = x.pc.etaMD ? (x.pc.etaMD + ' 到仓 +' + x.pc.etaQ + '件') : (p.inb > 0 ? ('在途 ' + p.inb + '件') : (p.avail > 0 ? ('可售 ' + p.avail) : '待发首批'));
          return '<div class="q-item"><div class="q-main"><div style="cursor:zoom-in" onclick="openLb(\'' + p.asin + '\')">' + imgT(p.asin, 50, !p.hasMainImg) + '</div>'
            + '<div style="min-width:0"><div class="q-title"><span class="tag ' + (p.store === 'InGozen' ? 'tag-in' : 'tag-n') + '">' + esc(p.store) + '</span> ' + esc(p.msku) + ' ' + tag + '</div>'
            + '<div class="q-meta">' + esc(mLine(p)) + ' · ' + esc(eta) + ' · ' + esc(p.title.slice(0, 38)) + '</div>'
            + '<div class="row-w" style="margin-top:7px">' + [['mainImgOk', '主图'], ['galleryOk', '附图'], ['aplusOk', 'A+'], ['videoOk', '视频'], ['seoOk', '埋词']].map(function (f) {
              return '<span class="ck ' + (lp[f[0]] ? 'on' : '') + '" onclick="updLP(\'' + k + '\',{' + f[0] + ':' + (!lp[f[0]]) + '})">' + (lp[f[0]] ? '✓ ' : '') + f[1] + '</span>';
            }).join('') + '</div></div></div>'
            + '<div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px;flex-shrink:0">'
            + '<div class="row-w"><span class="sub tnum">' + dc + '/5</span><div class="pbar"><div class="pbar-f" style="width:' + Math.round(dc / 5 * 100) + '%"></div></div>'
            + '<select class="ctl" style="padding:4px 7px;font-size:12px" onchange="updLP(\'' + k + '\',{stage:this.value})">' + STAGES.map(function (st) { return '<option value="' + st[0] + '"' + (lp.stage === st[0] ? ' selected' : '') + '>' + st[1] + '</option>'; }).join('') + '</select></div>'
            + '<input class="ctl" style="width:200px;padding:4px 7px;font-size:12px" value="' + esc(lp.note || '') + '" placeholder="美工进度 / 卡点备注..." onchange="updLP(\'' + k + '\',{note:this.value})" /></div></div>';
        }).join('') || '<div class="empty"><b>🎉 当前筛选下没有待推进的未来新品</b></div>') + '</div></div></div>';
    }

