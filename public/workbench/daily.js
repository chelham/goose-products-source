    // ==================== 1. DAILY OPS & MULTI-SKU LINKED REVIEW (ZERO 200-ITEM DROPDOWNS!) ====================
    function taskMatchesSku(t, p) {
      if (t.items && t.items.length) {
        return t.items.some(function (it) { return it.asin === p.asin && it.site === p.site; });
      }
      return t.asin === p.asin && t.site === p.site;
    }
    function taskItemForSku(t, p) {
      if (t.items && t.items.length) {
        return t.items.find(function (it) { return it.asin === p.asin && it.site === p.site; }) || null;
      }
      return (t.asin === p.asin && t.site === p.site) ? { base: t.base } : null;
    }
    function togDailyPick(k) {
      const idx = S.dPickKeys.indexOf(k);
      if (idx >= 0) S.dPickKeys.splice(idx, 1);
      else S.dPickKeys.push(k);
      S.revKey = k;
      render();
    }
    function pickAllDailyFiltered() {
      const d = getData(); if (!d) return;
      const pq = S.dPickQ.trim().toLowerCase();
      d.products.forEach(function (p) {
        if (S.dPickSea !== 'all' && p.seasonId !== S.dPickSea) return;
        if (pq && (p.msku + ' ' + p.model + ' ' + p.asin + ' ' + p.seasonName).toLowerCase().indexOf(pq) === -1) return;
        const k = p.store + ':' + p.site + ':' + p.asin;
        if (S.dPickKeys.indexOf(k) === -1) S.dPickKeys.push(k);
      });
      render();
      toast('已选中当前筛选共 ' + S.dPickKeys.length + ' 款 SKU');
    }

    function rDaily(d) {
      const prods = d.products.slice().sort(function (a, b) { return a.mNum - b.mNum; });
      const pickedList = S.dPickKeys.map(function (k) { return { k: k, p: findP(k) }; }).filter(function (x) { return Boolean(x.p); });

      // Visual multi-SKU picker grid (filtered by season pill + quick model# input)
      const pq = S.dPickQ.trim().toLowerCase();
      const pickList = prods.filter(function (p) {
        return (S.dPickSea === 'all' || p.seasonId === S.dPickSea) && (!pq || (p.msku + ' ' + p.model + ' ' + p.asin + ' ' + p.seasonName).toLowerCase().indexOf(pq) !== -1);
      });

      const seasonCounts = {};
      prods.forEach(function (p) { seasonCounts[p.seasonId] = (seasonCounts[p.seasonId] || 0) + 1; });
      const sBar = '<div class="pills">'
        + '<button class="pill ' + (S.dPickSea === 'all' ? 'on' : '') + '" onclick="S.dPickSea=\'all\';render()">全部(' + prods.length + ')</button>'
        + d.seasons.filter(function (s) { return seasonCounts[s.id]; }).map(function (s) {
          return '<button class="pill ' + (S.dPickSea === s.id ? 'on-ac' : '') + '" onclick="S.dPickSea=\'' + s.id + '\';render()">' + esc(s.name) + ' <span class="pcnt">' + seasonCounts[s.id] + '</span></button>';
        }).join('') + '</div>';

      const composer = '<div class="card c-pad stack">'
        + '<div class="row-b"><div class="row-w"><span class="b">1. 点选分类：</span>'
        + TASK_CATS.map(function (c) { return '<button class="pill ' + (S.dCat === c ? 'on-ac' : '') + '" onclick="S.dCat=\'' + c + '\';render()">' + c + '</button>'; }).join('')
        + '</div><div class="row-w">'
        + (pickedList.length ? '<button class="btn btn-sm btn-ghost" onclick="S.dPickKeys=[];render()">清空已选</button>' : '')
        + '<button class="btn btn-sm ' + (S.dPickOpen || pickedList.length ? 'btn-p' : '') + '" onclick="S.dPickOpen=!S.dPickOpen;render()">'
        + (pickedList.length ? ('✅ 已多选 ' + pickedList.length + ' 款 SKU (' + (S.dPickOpen ? '收起' : '继续增删') + ')') : '📦 多选绑定 SKU (一个举动可对应多款)')
        + '</button></div></div>'
        + (S.dPickOpen ? ('<div style="background:var(--subtle);border:1px solid var(--line);border-radius:10px;padding:12px" class="stack">'
          + '<div class="row-b">' + sBar + '<div class="row-w"><input data-fk="d_pick_q" class="ctl" style="width:170px" value="' + esc(S.dPickQ) + '" oninput="onSearchInp(function(){S.dPickQ=event.target.value})" oncompositionend="window._ime=false;S.dPickQ=this.value;render()" placeholder="输编号秒滤，如 069 / 134..." />'
          + '<button class="btn btn-sm" onclick="pickAllDailyFiltered()">全选当前筛选(' + pickList.length + ')</button>'
          + '<button class="btn btn-sm btn-p" onclick="S.dPickOpen=false;render()">选好了 ✓</button></div></div>'
          + '<div class="picker-grid">' + pickList.slice(0, 80).map(function (p) {
            const k = p.store + ':' + p.site + ':' + p.asin;
            const isSel = S.dPickKeys.indexOf(k) !== -1;
            return '<button class="pk-card ' + (isSel ? 'on' : '') + '" onclick="togDailyPick(\'' + k + '\')">'
              + '<span style="font-weight:800;font-size:13px;color:' + (isSel ? 'var(--ac)' : 'var(--ink-3)') + '">' + (isSel ? '☑' : '☐') + '</span>'
              + imgT(p.asin, 34, !p.hasMainImg)
              + '<div style="min-width:0;flex:1"><div class="b" style="font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(p.msku) + '</div><div class="sub" style="font-size:11px">' + esc(p.seasonName + (p.store === 'InGozen' ? ' · IG' : '')) + '</div></div></button>';
          }).join('') + '</div></div>') : '')
        + (pickedList.length ? ('<div class="row-w" style="gap:6px"><span class="sub b">本次操作联动 ' + pickedList.length + ' 款：</span>'
          + pickedList.map(function (x) {
            return '<span class="tag tag-ac">' + esc(x.p.msku) + ' <a href="javascript:void(0)" style="color:inherit;margin-left:4px;font-weight:800" onclick="togDailyPick(\'' + x.k + '\')">×</a></span>';
          }).join('') + '</div>') : '')
        + '<div class="row-w" style="gap:8px">'
        + '<input id="tTitle" class="ctl" style="flex:1;min-width:220px" placeholder="输入今日举动（如：春季款统一否掉 winter 词根 / 情人节5款统一提价 $2），回车同时为已选全部 SKU 拍下基线..." onkeydown="if(event.key===\'Enter\') addTask()" />'
        + '<button class="btn btn-p" onclick="addTask()">+ 保存事项' + (pickedList.length > 1 ? (' (' + pickedList.length + '款)') : '') + '</button></div></div>';

      // Tasks list
      const tasks = S.ops.tasks.filter(function (t) {
        if (S.site !== 'ALL' && t.site !== S.site && !(t.items && t.items.some(function (it) { return it.site === S.site; }))) return false;
        if (S.owner !== 'all' && t.owner && t.owner !== S.owner && !(t.items && t.items.some(function (it) { return it.owner === S.owner; }))) return false;
        if (S.dSub === 'todo' && t.status === 'done') return false;
        if (S.dSub === 'done' && t.status !== 'done') return false;
        return true;
      });
      const leftList = '<div class="card"><div class="c-head"><div class="pills">'
        + '<button class="pill ' + (S.dSub === 'todo' ? 'on' : '') + '" onclick="S.dSub=\'todo\';render()">待办</button>'
        + '<button class="pill ' + (S.dSub === 'done' ? 'on' : '') + '" onclick="S.dSub=\'done\';render()">已完成</button>'
        + '<button class="pill ' + (S.dSub === 'all' ? 'on' : '') + '" onclick="S.dSub=\'all\';render()">全部(' + tasks.length + ')</button>'
        + '</div></div><div class="q-list">'
        + (tasks.map(function (t) {
          const items = (t.items && t.items.length) ? t.items : (t.asin ? [{ key: (t.store || 'Giga') + ':' + t.site + ':' + t.asin, msku: t.msku, store: t.store || 'Giga', site: t.site, asin: t.asin }] : []);
          const chips = items.length ? ('<div class="row-w" style="gap:5px;margin-top:5px">'
            + (items.length > 1 ? '<span class="tag tag-in">联动 ' + items.length + ' 款</span>' : '')
            + items.map(function (it) {
              const rk = it.key || ((it.store || 'Giga') + ':' + it.site + ':' + it.asin);
              return '<a href="javascript:void(0)" class="tag tag-ac" style="text-decoration:none" onclick="S.revKey=\'' + rk + '\';render()">' + esc(it.msku || it.asin) + ' →</a>';
            }).join('') + '</div>') : '';
          const isEd = S.editTaskId === t.id;
          if (isEd) {
            return '<div class="q-item" style="background:#F8FAFC">'
              + '<div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:6px">'
              + '<div class="row-w" style="gap:6px">'
              + '<select id="editTaskCat_' + esc(t.id) + '" class="ctl" style="padding:4px 7px;font-size:12px">'
              + TASK_CATS.map(function (c) { return '<option value="' + c + '"' + (t.cat === c ? ' selected' : '') + '>' + c + '</option>'; }).join('')
              + '</select>'
              + '<input id="editTaskTitle_' + esc(t.id) + '" class="ctl" style="flex:1;min-width:180px;padding:4px 8px;font-size:12.5px" value="' + esc(t.title) + '" placeholder="修改具体执行措施（如：提价至$20.99、降bid 20%...）" onkeydown="if(event.key===\'Enter\') saveTaskEdit(\'' + jsq(t.id) + '\'); if(event.key===\'Escape\') cancelEditTask();" />'
              + '</div>'
              + '<div class="row-b" style="gap:6px">'
              + '<span class="sub">' + esc(t.date) + ' · 回车保存</span>'
              + '<div class="row-w" style="gap:5px"><button class="btn btn-sm btn-p" onclick="saveTaskEdit(\'' + jsq(t.id) + '\')">保存措施</button><button class="btn btn-sm btn-ghost" onclick="cancelEditTask()">取消</button></div>'
              + '</div>' + chips + '</div></div>';
          }
          return '<div class="q-item ' + (t.status === 'done' ? 'done' : '') + '">'
            + '<div class="q-main"><input type="checkbox" ' + (t.status === 'done' ? 'checked' : '') + ' onchange="togTask(\'' + t.id + '\',this.checked)" style="width:16px;height:16px;cursor:pointer;margin-top:2px" />'
            + '<div style="min-width:0;flex:1"><div class="q-title" style="cursor:pointer" title="点击修改具体措施" onclick="startEditTask(\'' + jsq(t.id) + '\')">' + esc(t.title) + '</div><div class="q-meta">' + esc(t.date + ' · ' + t.cat) + '</div>' + chips + '</div></div>'
            + '<div class="row-w" style="gap:4px;flex-shrink:0"><button class="btn btn-sm btn-soft" onclick="startEditTask(\'' + jsq(t.id) + '\')">改措施</button><button class="btn btn-sm btn-ghost" onclick="delTask(\'' + t.id + '\')">删</button></div></div>';
        }).join('') || '<div class="empty"><b>暂无待办</b>在上方多选 SKU + 输一句话回车即可同步建档</div>') + '</div></div>';

      // Right: Visual SKU Review Selector (Zero <select>!) + Timeline
      const rq = S.revQ.trim().toLowerCase();
      const revCandidates = prods.map(function (p) {
        const logs = S.ops.tasks.filter(function (t) { return taskMatchesSku(t, p); });
        return { p: p, logs: logs, k: p.store + ':' + p.site + ':' + p.asin };
      }).filter(function (x) {
        if (S.revOnlyLogged && !x.logs.length) return false;
        if (S.revSea !== 'all' && x.p.seasonId !== S.revSea) return false;
        return !rq || (x.p.msku + ' ' + x.p.model + ' ' + x.p.seasonName).toLowerCase().indexOf(rq) !== -1;
      }).sort(function (a, b) { return b.logs.length - a.logs.length || a.p.mNum - b.p.mNum; });

      const sel = revCandidates.find(function (x) { return x.k === S.revKey; }) || revCandidates[0];
      if (sel) S.revKey = sel.k;

      const rightPane = '<div class="card"><div class="c-head"><h2>单品复盘对比（自动汇总所有联动举动）</h2><div class="row-w"><label class="sub row-w" style="cursor:pointer"><input type="checkbox" ' + (S.revOnlyLogged ? 'checked' : '') + ' onchange="S.revOnlyLogged=this.checked;render()"/> 仅看有记录</label><input data-fk="rev_q" class="ctl" style="width:140px;padding:4px 8px" value="' + esc(S.revQ) + '" oninput="onSearchInp(function(){S.revQ=event.target.value})" oncompositionend="window._ime=false;S.revQ=this.value;render()" placeholder="搜编号如 032..." /></div></div>'
        + '<div class="c-pad stack">'
        + '<div class="picker-grid" style="max-height:120px">' + revCandidates.slice(0, 24).map(function (x) {
          return '<button class="pk-card ' + (sel && sel.k === x.k ? 'on' : '') + '" onclick="S.revKey=\'' + x.k + '\';render()">' + imgT(x.p.asin, 30, !x.p.hasMainImg)
            + '<div style="min-width:0;flex:1"><div class="b" style="font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(x.p.msku) + '</div><div class="sub" style="font-size:10.5px">' + esc(x.p.seasonName) + (x.logs.length ? (' · <b class="tt">' + x.logs.length + '条</b>') : '') + '</div></div></button>';
        }).join('') + '</div>'
        + (sel ? ('<div style="border-top:1px solid var(--line);padding-top:12px">'
          + '<div class="row-b" style="margin-bottom:10px"><div class="row-w" style="gap:10px">' + imgT(sel.p.asin, 46, !sel.p.hasMainImg) + '<div><div class="b">' + esc(sel.p.msku) + '</div><div class="sub">' + esc(mLine(sel.p)) + ' · 加权日销 ' + sel.p.vel + ' · 7d订单毛利 ' + sel.p.w.d7.om + '%</div></div></div><button class="btn btn-sm btn-soft" onclick="openDrawer(\'' + sel.k + '\')">360°</button></div>'
          + (sel.logs.length ? sel.logs.map(function (t) {
            const it = taskItemForSku(t, sel.p);
            const base = (it && it.base) ? it.base : t.base;
            const multiCnt = (t.items && t.items.length > 1) ? t.items.length : 0;
            const isEdR = S.editTaskId === ('r_' + t.id);
            const headRow = isEdR
              ? ('<div class="row-w" style="gap:6px;margin-bottom:6px">'
                + '<select id="editTaskCat_' + esc(t.id) + '" class="ctl" style="padding:3px 6px;font-size:11.5px">'
                + TASK_CATS.map(function (c) { return '<option value="' + c + '"' + (t.cat === c ? ' selected' : '') + '>' + c + '</option>'; }).join('')
                + '</select>'
                + '<input id="editTaskTitle_' + esc(t.id) + '" class="ctl" style="flex:1;padding:4px 7px;font-size:12px" value="' + esc(t.title) + '" onkeydown="if(event.key===\'Enter\') saveTaskEdit(\'' + jsq(t.id) + '\'); if(event.key===\'Escape\') cancelEditTask();" />'
                + '<button class="btn btn-sm btn-p" onclick="saveTaskEdit(\'' + jsq(t.id) + '\')">保存</button>'
                + '<button class="btn btn-sm btn-ghost" onclick="cancelEditTask()">取消</button></div>')
              : ('<div class="row-b" style="gap:6px"><span class="b">' + esc(t.title) + (multiCnt ? (' <span class="tag tag-in">联动' + multiCnt + '款</span>') : '') + '</span><div class="row-w" style="gap:6px;flex-shrink:0"><span class="sub">' + esc(t.date + ' · ' + t.cat) + '</span><button class="btn btn-sm btn-ghost" style="padding:2px 6px;font-size:11px" onclick="S.editTaskId=\'r_' + jsq(t.id) + '\';render();setTimeout(function(){var el=document.getElementById(\'editTaskTitle_' + jsq(t.id) + '\');if(el)el.focus();},20)">改措施</button></div></div>');
            return '<div style="padding:11px;border:1px solid var(--line);border-radius:10px;margin-bottom:8px">' + headRow
              + (base ? '<div class="g4" style="margin-top:8px"><div class="stat-box"><div class="l">日销</div><div class="v tnum">' + base.vel + '→' + sel.p.vel + '</div></div><div class="stat-box"><div class="l">CVR</div><div class="v tnum">' + base.cvr + '%→' + sel.p.w.d7.cvr + '%</div></div><div class="stat-box"><div class="l">7d订单毛利</div><div class="v tnum">' + base.om + '%→' + sel.p.w.d7.om + '%</div></div><div class="stat-box"><div class="l">可售</div><div class="v tnum">' + base.avail + '→' + sel.p.avail + '</div></div></div>' : '')
              + '<input class="ctl" style="width:100%;margin-top:8px" value="' + esc(t.rev || '') + '" placeholder="填写复盘结果..." oninput="updTaskRev(\'' + t.id + '\',this.value)" /></div>';
          }).join('') : '<div class="empty" style="padding:20px"><b>该 SKU 暂无操作日志</b>点上方「多选绑定 SKU」勾选它（可同时多选其他款）即可记录</div>') + '</div>') : '<div class="empty">无匹配 SKU</div>')
        + '</div></div>';

      return '<div class="stack">' + composer + '<div class="g2">' + leftList + rightPane + '</div></div>';
    }

