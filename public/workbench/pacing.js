    // ==================== 3. 50-DAY PACING + YT/NZ FREIGHT LOGISTICS TRACKER (v5.7) ====================
    function hasSalesOrInbound(p) {
      return Boolean((p.w && p.w.d30 && p.w.d30.vol > 0) || p.vel > 0 || p.inb > 0 || p.avail > 0);
    }
    async function submitFreightPaste() {
      const text = String(S.frPasteText || '').trim();
      if (!text) return toast('请先粘贴 YT（云驼跨境）或 NZ（大货运单）表格内容，或上传 CSV 文件');
      S.frSyncing = true; render();
      try {
        const r = await fetch('/api/freight/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: text, carrier: S.frPasteCarrier || 'AUTO', source: 'ui_paste' }),
        });
        const j = await r.json();
        if (!r.ok || !j.ok) throw new Error(j.error || ('HTTP ' + r.status));
        S.frPasteText = '';
        S.frPasteOpen = false;
        toast('✅ 物流同步成功（' + j.detectedCarrier + '）：解析 ' + j.parsedCount + ' 票（新增 ' + j.added + ' · 更新 ' + j.updated + '），正在刷新预测...');
        await loadLive(false);
      } catch (e) {
        toast('❌ 物流解析失败：' + e.message);
      } finally {
        S.frSyncing = false; render();
      }
    }
    function handleFreightFileUpload(inp) {
      const file = inp && inp.files && inp.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function (ev) {
        S.frPasteText = String(ev.target.result || '');
        S.frPasteOpen = true;
        render();
        toast('已读取文件「' + file.name + '」，请点击「⚡ 立即解析并同步」');
      };
      reader.readAsText(file, 'utf-8');
    }
    async function syncYuntuoApi() {
      if (S.frYtSyncing) return;
      S.frYtSyncing = true; render();
      try {
        const r = await fetch('/api/freight/sync-yt', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        const j = await r.json();
        if (!r.ok || !j.ok) {
          if (j.error && j.error.indexOf('未配置') !== -1) S.frYtCfgOpen = true;
          throw new Error(j.error || ('HTTP ' + r.status));
        }
        toast('✅ 云驼 API 同步完成：已按 FBA 单号匹配 ' + j.matched + ' / ' + j.queried + ' 票（更新 ' + j.updated + ' · 新增 ' + j.added + '）');
        await loadLive(false);
      } catch (e) {
        toast('❌ 云驼 API 同步失败：' + e.message);
      } finally {
        S.frYtSyncing = false; render();
      }
    }
    async function saveYuntuoApiConfig(syncNow) {
      const acc = (document.getElementById('ytCfgAccount') || {}).value || '';
      const sec = (document.getElementById('ytCfgSecret') || {}).value || '';
      if (!acc.trim()) return toast('请填写云驼 API 账号（如 29626_YJZTCN）');
      S.frYtSyncing = true; render();
      try {
        const r = await fetch('/api/freight/yt-config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ account: acc.trim(), secret: sec.trim(), syncNow: Boolean(syncNow) }),
        });
        const j = await r.json();
        if (!r.ok || !j.ok) throw new Error(j.error || ('HTTP ' + r.status));
        S.frYtCfgOpen = false;
        if (j.syncResult && j.syncResult.ok) {
          toast('✅ 云驼 API 已保存并同步完成：匹配 ' + j.syncResult.matched + ' / ' + j.syncResult.queried + ' 票！');
        } else {
          toast('✅ 云驼 API 配置已保存');
        }
        await loadLive(false);
      } catch (e) {
        toast('❌ 保存失败：' + e.message);
      } finally {
        S.frYtSyncing = false; render();
      }
    }

    async function saveInlineFreightEdit(fbaId) {
      const getVal = function (id) { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
      const payload = {
        shipmentId: fbaId,
        waybillNo: getVal('fr_wb_' + fbaId),
        status: getVal('fr_st_' + fbaId),
        latestTrack: getVal('fr_tr_' + fbaId),
        sailDate: getVal('fr_sail_' + fbaId),
        portEta: getVal('fr_port_' + fbaId),
        edd: getVal('fr_edd_' + fbaId),
      };
      try {
        const r = await fetch('/api/freight/update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const j = await r.json();
        if (!r.ok || !j.ok) throw new Error(j.error || ('HTTP ' + r.status));
        S.frEditId = '';
        toast('✅ 已保存 ' + fbaId + ' 物流轨迹与 EDD，50天控速已联动更新');
        await loadLive(false);
      } catch (e) {
        toast('❌ 保存失败：' + e.message);
      }
    }

    function rPacing(d, sig) {
      const gigaRows = sig.pRows.filter(function (x) { return x.p.store === 'Giga' || x.p.inb > 0 || x.p.avail > 0 || (x.p.w && x.p.w.d30 && x.p.w.d30.vol > 0); });
      const baseRows = gigaRows.filter(function (x) {
        if (!S.pShowClear && isEndingLowStock(x.p)) return false;
        if (!S.pShowZero && !hasSalesOrInbound(x.p)) return false;
        return true;
      });
      const groupedShips = groupShipmentsById(d.shipments);
      const histShips = Array.isArray(d.historyShipments) ? d.historyShipments : [];
      const arr3Cnt = groupedShips.filter(function (s) { return s.isArriving3; }).length;
      const todayArrCnt = groupedShips.filter(function (s) { return s.isTodayEta; }).length;

      const sCnt = {};
      baseRows.forEach(function (x) { sCnt[x.p.seasonId] = (sCnt[x.p.seasonId] || 0) + 1; });
      const seasonBar = '<div class="pills">'
        + '<button class="pill ' + (S.pSea === 'all' ? 'on' : '') + '" onclick="S.pSea=\'all\';render()">全部季节 (' + baseRows.length + ')</button>'
        + d.seasons.filter(function (s) { return sCnt[s.id]; }).map(function (s) {
          return '<button class="pill ' + (S.pSea === s.id ? 'on-ac' : '') + '" onclick="S.pSea=\'' + s.id + '\';render()">' + esc(s.name) + ' <span class="pcnt">' + sCnt[s.id] + '</span></button>';
        }).join('') + '</div>';

      const ctlRight = S.pMode === 'freight'
        ? ''
        : ('<div class="row-w">'
          + '<button class="btn btn-sm ' + (S.pFil === 'urgent' ? 'btn-dg' : '') + '" onclick="S.pFil=(S.pFil===\'urgent\'?\'all\':\'urgent\');render()">' + (S.pFil === 'urgent' ? '🚨 仅看需控速 (已开)' : '只看需控速') + '</button>'
          + '<button class="btn btn-sm" onclick="S.pSort=(S.pSort===\'num\'?\'urg\':\'num\');render()">' + (S.pSort === 'num' ? '🔢 编号从小到大' : '🔥 断货紧迫优先') + '</button>'
          + '<select class="ctl" style="padding:4px 8px" onchange="S.velMode=this.value;render()"><option value="weighted"' + (S.velMode === 'weighted' ? ' selected' : '') + '>加权日销(50/30/20)</option><option value="d7"' + (S.velMode === 'd7' ? ' selected' : '') + '>7日均</option><option value="d14"' + (S.velMode === 'd14' ? ' selected' : '') + '>14日均</option><option value="d30"' + (S.velMode === 'd30' ? ' selected' : '') + '>30日均</option></select>'
          + '<label class="sub row-w" style="cursor:pointer"><input type="checkbox" ' + (S.pShowClear ? 'checked' : '') + ' onchange="S.pShowClear=this.checked;render()"/> 含2月内清货尾款</label>'
          + '<label class="sub row-w" style="cursor:pointer"><input type="checkbox" ' + (S.pShowZero ? 'checked' : '') + ' onchange="S.pShowZero=this.checked;render()"/> 含0销0在途</label>'
          + '<input data-fk="p_q" class="ctl" style="width:145px;padding:4px 8px" value="' + esc(S.pQ) + '" oninput="onSearchInp(function(){S.pQ=event.target.value})" oncompositionend="window._ime=false;S.pQ=this.value;render()" placeholder="搜编号/MSKU..." /></div>');

      const ctl = '<div class="row-b" style="flex-wrap:wrap;gap:8px"><div class="pills">'
        + '<button class="pill ' + (S.pMode === 'matrix' ? 'on-ac' : '') + '" onclick="S.pMode=\'matrix\';render()">📅 50天每日库存数字表</button>'
        + '<button class="pill ' + (S.pMode === 'freight' ? 'on-ac' : '') + '" onclick="S.pMode=\'freight\';render()">🚛 物流信息跟进 YT/NZ <span class="pcnt">' + groupedShips.length + (todayArrCnt > 0 ? (' · 🔴' + todayArrCnt) : '') + '</span></button>'
        + '<button class="pill ' + (S.pMode === 'shipments' ? 'on' : '') + '" onclick="S.pMode=\'shipments\';render()">🚢 在途货件改天数 (' + d.shipments.length + ')</button>'
        + '</div>' + ctlRight + '</div>';

      // ==================== SUB-VIEW: YT / NZ FREIGHT LOGISTICS TRACKER ====================
      if (S.pMode === 'freight') {
        const normShopName = function (st) {
          const s = String(st || '').trim();
          if (/ingozen/i.test(s)) return 'InGozen';
          if (/giga/i.test(s)) return 'Giga';
          return s || 'Giga';
        };
        const frShopOk = function (sh) {
          if (!S.frShop || S.frShop === 'all') return true;
          return normShopName(sh.store) === S.frShop;
        };
        const gigaShipCnt = groupedShips.filter(function (s) { return normShopName(s.store) === 'Giga'; }).length;
        const igShipCnt = groupedShips.filter(function (s) { return normShopName(s.store) === 'InGozen'; }).length;
        const gigaHistCnt = histShips.filter(function (s) { return normShopName(s.store) === 'Giga'; }).length;
        const igHistCnt = histShips.filter(function (s) { return normShopName(s.store) === 'InGozen'; }).length;

        const shopActiveShips = groupedShips.filter(frShopOk);
        const shopHistShips = histShips.filter(frShopOk);

        // Build SKU catalog across shipments + products + inventoryLedger for instant SKU locator
        const ledByCode = {};
        ((DATA && DATA.inventoryLedger) || []).forEach(function (x) {
          if (x && x.code) ledByCode[String(x.code).toUpperCase()] = x;
        });
        const frSkuMap = {};
        const ensureFrSku = function (rawKey, modelHint) {
          const key = String(rawKey || '').trim().toUpperCase();
          if (!key) return null;
          if (!frSkuMap[key]) {
            const mCode = String(modelHint || extractModelKey(key) || key).toUpperCase();
            const led = ledByCode[mCode] || null;
            frSkuMap[key] = {
              key: key, model: mCode, mskus: [], stores: [], activeShips: 0, activeQty: 0, histShips: 0,
              nearestEta: '', nearestDEta: 999,
              avail: 0, fcRes: 0, inb: 0, vel: 0, localTotal: led ? Number(led.localTotal || 0) : 0,
              waitPo: led ? Number(led.waitQty || 0) : 0,
              cnName: led ? (led.cnName || '') : '', img: led ? (led.picUrl || '') : '',
              primaryAsin: '', primaryStore: '', primarySite: S.site === 'CA' ? 'CA' : 'US', sName: led ? (led.seasonName || '') : ''
            };
          }
          return frSkuMap[key];
        };
        const registerShipSkus = function (list, isHist) {
          list.forEach(function (sh) {
            const stName = normShopName(sh.store);
            const seenInSh = {};
            (sh.skus || []).forEach(function (k) {
              const mKey = String(k.model || extractModelKey(k.msku) || k.msku || '').toUpperCase();
              const it = ensureFrSku(mKey, mKey);
              if (!it) return;
              if (k.msku && it.mskus.indexOf(k.msku) === -1) it.mskus.push(k.msku);
              if (it.stores.indexOf(stName) === -1) it.stores.push(stName);
              if (!seenInSh[mKey]) {
                seenInSh[mKey] = 1;
                if (isHist) it.histShips += 1;
                else it.activeShips += 1;
              }
              if (!isHist) {
                it.activeQty += Number(k.qty || 0);
                if (sh.etaDate && Number(sh.dEta != null ? sh.dEta : 999) < it.nearestDEta) {
                  it.nearestDEta = Number(sh.dEta != null ? sh.dEta : 999);
                  it.nearestEta = sh.etaDate;
                }
              }
            });
          });
        };
        registerShipSkus(shopActiveShips, false);
        registerShipSkus(shopHistShips, true);
        (d.products || []).forEach(function (p) {
          if (S.frShop !== 'all' && normShopName(p.store) !== S.frShop) return;
          const mKey = String(p.model || extractModelKey(p.msku) || '').toUpperCase();
          const it = frSkuMap[mKey];
          if (!it) return;
          it.avail += Number(p.avail || 0);
          it.fcRes += Number(p.fcRes || 0);
          it.inb += Number(p.inb || 0);
          it.vel = Math.round((it.vel + Number(p.vel || 0)) * 10) / 10;
          if (!it.primaryAsin && p.asin) { it.primaryAsin = p.asin; it.primaryStore = p.store; it.primarySite = p.site; }
          if (!it.sName && p.seasonName) it.sName = p.seasonName;
        });

        const frSkuList = Object.keys(frSkuMap).map(function (k) { return frSkuMap[k]; }).sort(function (a, b) {
          return (b.activeQty - a.activeQty) || (b.activeShips - a.activeShips) || a.key.localeCompare(b.key);
        });
        const selFrSkuKey = String(S.frSku || '').trim().toUpperCase();
        const selFrSkuObj = selFrSkuKey ? (frSkuMap[selFrSkuKey] || {
          key: selFrSkuKey, model: extractModelKey(selFrSkuKey) || selFrSkuKey, mskus: [selFrSkuKey], stores: [],
          activeShips: 0, activeQty: 0, histShips: 0, nearestEta: '', nearestDEta: 999,
          avail: 0, fcRes: 0, inb: 0, vel: 0, localTotal: 0, waitPo: 0, cnName: '', img: '', primaryAsin: '', primaryStore: 'Giga', primarySite: 'US', sName: ''
        }) : null;
        const frSkuMatchesShip = function (sh, skuKey) {
          if (!skuKey) return true;
          const up = skuKey.toUpperCase();
          return (sh.skus || []).some(function (k) {
            return String(k.model || '').toUpperCase() === up
              || String(k.msku || '').toUpperCase().indexOf(up) !== -1
              || up.indexOf(String(k.model || '').toUpperCase()) !== -1 && String(k.model || '').length >= 5;
          });
        };

        const ytCnt = shopActiveShips.filter(function (s) { return s.carrier === 'YT'; }).length;
        const nzCnt = shopActiveShips.filter(function (s) { return s.carrier === 'NZ'; }).length;
        const shopArr3Cnt = shopActiveShips.filter(function (s) { return s.isArriving3; }).length;
        const shopTodayArrCnt = shopActiveShips.filter(function (s) { return s.isTodayEta; }).length;
        const trackedCnt = shopActiveShips.filter(function (s) { return s.hasFreightTrack; }).length;
        const sailedCnt = shopActiveShips.filter(function (s) { return /开船|到港|清关|派送|转运|卸船|拆柜|提柜|火车|交仓|签收/.test(s.fStatus || '') || Boolean(s.sailDate); }).length;
        const untrackedCnt = shopActiveShips.length - trackedCnt;
        const fq = (S.frQ || '').trim().toLowerCase();
        const fMeta = (DATA && DATA.freightMeta) || {};
        const ytCfg = fMeta.ytConfig || { configured: false, account: '', maskedSecret: '' };
        const chStats = fMeta.channelStats || { overall: {}, channels: [], byShipment: {} };
        const chList = Array.isArray(chStats.channels) ? chStats.channels : [];
        const chByShip = chStats.byShipment || {};
        const chAvgMap = {};
        chList.forEach(function (c) { chAvgMap[c.channel] = c.avgDeliveryDays; });
        const lastSyncLbl = fMeta.lastSyncAt ? fmtBoardShortTime(fMeta.lastSyncAt) : '尚未同步';

        const sourceShips = S.frFil === 'history' ? shopHistShips : shopActiveShips;
        const filShips = sourceShips.filter(function (sh) {
          if (selFrSkuKey && !frSkuMatchesShip(sh, selFrSkuKey)) return false;
          if (S.frCarrier !== 'all' && sh.carrier !== S.frCarrier) return false;
          if (S.frChan !== 'all' && (sh.fService || '未分类渠道') !== S.frChan) return false;
          if (S.frFil === 'arriving3' && !sh.isArriving3) return false;
          if (S.frFil === 'sailed' && !(/开船|到港|清关|派送|卸船|拆柜|提柜|火车|交仓|签收/.test(sh.fStatus || '') || Boolean(sh.sailDate))) return false;
          if (S.frFil === 'untracked' && sh.hasFreightTrack) return false;
          if (fq) {
            const podText = (sh.pods || []).map(function (pd) { return (pd.status || '') + ' ' + (pd.remark || ''); }).join(' ');
            const hay = (sh.id + ' ' + sh.name + ' ' + sh.store + ' ' + sh.waybillNo + ' ' + sh.cabinetNo + ' ' + sh.fService + ' ' + sh.destWh + ' ' + sh.fStatus + ' ' + sh.latestTrack + ' ' + podText + ' ' + (sh.skus || []).map(function (k) { return k.msku + ' ' + k.model; }).join(' ')).toLowerCase();
            if (hay.indexOf(fq) === -1) return false;
          }
          return true;
        });

        // SKU Locator + Store Switcher Bar (top of freight panel!)
        const frSkuQ = (S.frSkuQ || '').trim().toLowerCase();
        const filteredFrSkuOpts = frSkuList.filter(function (it) {
          if (!frSkuQ) return true;
          return (it.key + ' ' + it.mskus.join(' ') + ' ' + it.cnName + ' ' + it.sName + ' ' + it.stores.join(' ')).toLowerCase().indexOf(frSkuQ) !== -1;
        });
        const frSkuBar = '<div class="card" style="padding:9px 12px;border-color:' + (selFrSkuObj ? '#0D7A6F' : 'var(--line)') + ';background:' + (selFrSkuObj ? '#F3FBF9' : '#fff') + ';display:flex;flex-direction:column;gap:8px">'
          + '<div class="row-b" style="gap:8px;flex-wrap:wrap">'
          + '<div class="row-w" style="gap:6px;flex:1;min-width:min(100%,340px)">'
          + '<span class="b" style="font-size:12px;color:#0D7A6F;white-space:nowrap">🎯 定位 SKU 查库存物流</span>'
          + '<input data-fk="fr_sku_q" class="ctl" style="width:125px;padding:4px 7px;font-size:12px;flex-shrink:0" value="' + esc(S.frSkuQ) + '" oninput="onSearchInp(function(){S.frSkuQ=event.target.value})" oncompositionend="window._ime=false;S.frSkuQ=this.value;render()" placeholder="搜款号/MSKU/品名..." />'
          + '<select class="ctl" style="flex:1;min-width:170px;max-width:340px;padding:4px 7px;font-size:12px;font-weight:600" onchange="S.frSku=this.value;render()">'
          + '<option value="">全部 SKU（' + frSkuList.length + ' 款 · ' + (S.frShop === 'all' ? '双店全部物流' : (S.frShop + ' 店铺物流')) + '）</option>'
          + filteredFrSkuOpts.map(function (it) {
            const stTag = it.stores.length > 1 ? '双店' : (it.stores[0] || '');
            return '<option value="' + esc(it.key) + '"' + (selFrSkuKey === it.key ? ' selected' : '') + '>' + esc(it.key + (it.sName ? (' · ' + it.sName) : '') + ' [' + stTag + ' · 在途' + it.activeShips + '票/' + it.activeQty + '件 · 可售' + it.avail + ']') + '</option>';
          }).join('')
          + '</select>'
          + (selFrSkuObj ? '<button class="btn btn-sm btn-dg" style="white-space:nowrap;flex-shrink:0" onclick="S.frSku=\'\';S.frSkuQ=\'\';render()">✕ 清除定位</button>' : '')
          + '</div>'
          + '<div class="row-w" style="gap:6px;max-width:100%">'
          + '<span class="sub b" style="font-size:11.5px;white-space:nowrap">🏪 店铺：</span>'
          + '<div class="seg">'
          + '<button class="seg-b ' + (S.frShop === 'all' ? 'on' : '') + '" onclick="S.frShop=\'all\';render()">双店(' + groupedShips.length + ')</button>'
          + '<button class="seg-b ' + (S.frShop === 'Giga' ? 'on' : '') + '" onclick="S.frShop=\'Giga\';render()">🟦 Giga(' + gigaShipCnt + ')</button>'
          + '<button class="seg-b ' + (S.frShop === 'InGozen' ? 'on' : '') + '" onclick="S.frShop=\'InGozen\';render()">🟧 InGozen(' + igShipCnt + ')</button>'
          + '</div></div></div>'
          + (selFrSkuObj
            ? ('<div class="row-b" style="padding:8px 11px;border-radius:8px;background:#fff;border:1px solid #B2E2DA;gap:10px;flex-wrap:wrap">'
              + '<div class="row-w" style="gap:9px">'
              + (selFrSkuObj.primaryAsin ? skuImgT(selFrSkuObj.primaryAsin, selFrSkuObj.img, 38, selFrSkuObj.model, selFrSkuObj.mskus[0] || selFrSkuObj.key) : '')
              + '<div><div class="b" style="font-size:13px">🔒 已定位 SKU：' + esc(selFrSkuObj.key)
              + (selFrSkuObj.sName ? (' <span class="tag tag-ac" style="font-size:10.5px">' + esc(selFrSkuObj.sName) + '</span>') : '')
              + (selFrSkuObj.stores.length ? (' <span class="tag tag-n" style="font-size:10.5px">' + esc(selFrSkuObj.stores.join(' + ')) + '</span>') : '')
              + '</div><div class="sub" style="margin-top:2px">' + esc(selFrSkuObj.cnName || selFrSkuObj.mskus.join(' / ')) + '</div></div></div>'
              + '<div class="row-w tnum" style="gap:10px;font-size:12px;flex-wrap:wrap">'
              + '<span>FBA可售 <b class="' + (selFrSkuObj.avail < 30 ? 'td' : 'tok') + '">' + selFrSkuObj.avail + '</b>' + (selFrSkuObj.fcRes > 0 ? ('(调' + selFrSkuObj.fcRes + ')') : '') + '</span>'
              + '<span>在途 <b class="tt">' + selFrSkuObj.activeQty + '件</b>(' + selFrSkuObj.activeShips + '票' + (selFrSkuObj.nearestEta ? ('·最近' + selFrSkuObj.nearestEta.slice(5)) : '') + ')</span>'
              + '<span>国内仓 <b>' + selFrSkuObj.localTotal + '</b></span>'
              + (selFrSkuObj.waitPo > 0 ? ('<span>工厂待到 <b class="tw">' + selFrSkuObj.waitPo + '</b></span>') : '')
              + '<span>日销 <b>' + selFrSkuObj.vel + '/天</b></span>'
              + (selFrSkuObj.primaryAsin ? ('<button class="btn btn-sm btn-soft" onclick="openDrawer(\'' + (selFrSkuObj.primaryStore || 'Giga') + ':' + (selFrSkuObj.primarySite || 'US') + ':' + selFrSkuObj.primaryAsin + '\')">360°详情</button>') : '')
              + '<button class="btn btn-sm" onclick="openPoDrawer(\'' + jsq(selFrSkuObj.model) + '\')">📦 查采购单</button>'
              + '<button class="btn btn-sm" onclick="S.pMode=\'matrix\';S.pQ=\'' + jsq(selFrSkuObj.model) + '\';render()">📅 50天表</button>'
              + '</div></div>')
            : '')
          + '</div>';

        const ov = chStats.overall || {};
        const frKpi = '<div class="g4">'
          + '<div class="stat-box" style="background:var(--surface);border:1px solid var(--line)"><div class="l">🚛 ' + (S.frShop === 'all' ? '双店在途 FBA 货件' : (S.frShop + ' 在途货件')) + '</div><div class="v tnum">' + shopActiveShips.length + ' <span class="sub">票</span></div><div class="sub">YT 云驼 <b>' + ytCnt + '</b> · NZ 大货 <b>' + nzCnt + '</b>' + (S.frShop === 'all' ? (' · Giga ' + gigaShipCnt + ' / IG ' + igShipCnt) : '') + '</div></div>'
          + '<div class="stat-box" style="background:' + (shopTodayArrCnt > 0 ? '#FEF2F2' : 'var(--surface)') + ';border:1px solid ' + (shopTodayArrCnt > 0 ? '#FCA5A5' : 'var(--line)') + ';cursor:pointer" onclick="S.frFil=\'arriving3\';render()"><div class="l">🔴 近 3 天到货（今日标红）</div><div class="v tnum ' + (shopTodayArrCnt > 0 ? 'td' : 'tw') + '">' + shopArr3Cnt + ' <span class="sub">票</span></div><div class="sub">' + (shopTodayArrCnt > 0 ? ('<b class="td">今日到货 ' + shopTodayArrCnt + ' 票！</b>点此筛选') : '仅含确认预约交仓/临近到仓货件') + '</div></div>'
          + '<div class="stat-box" style="background:var(--surface);border:1px solid var(--line);cursor:pointer" onclick="S.frChOpen=!S.frChOpen;render()"><div class="l">⏱️ 云驼平均到仓时效 <span class="tt">' + (S.frChOpen ? '▲收起分渠道' : '▼展开分渠道(' + chList.length + ')') + '</span></div><div class="v tnum tt">' + (ov.avgDeliveryDays != null ? (ov.avgDeliveryDays + ' <span class="sub">天</span>') : '待同步') + '</div><div class="sub">' + (ov.sampleCount ? (ov.sampleCount + ' 票签收实测 · ' + ov.minDeliveryDays + '~' + ov.maxDeliveryDays + '天') : '点「一键同步云驼」拉取样本') + '</div></div>'
          + '<div class="stat-box" style="background:var(--surface);border:1px solid var(--line)"><div class="l">📡 云驼 YT API 轨迹</div><div class="v tnum tok">' + trackedCnt + ' <span class="sub">/ ' + shopActiveShips.length + ' 票</span></div><div class="sub">' + (ytCfg.configured ? ('<b class="tok">✓ 已连 ' + esc(ytCfg.account) + '</b> · ' + esc(lastSyncLbl)) : ('最近同步：' + esc(lastSyncLbl))) + '</div></div>'
          + '</div>';

        // Per-channel Yuntuo average arrival time board (collapsible so main shipments table sits above fold!)
        const chBoard = (chList.length && S.frChOpen) ? (
          '<div class="card" style="overflow:hidden"><div class="c-head">'
          + '<h2>📊 云驼分渠道平均到仓时效统计 <span class="sub">(共 ' + chList.length + ' 个渠道 · 累计 ' + (ov.totalYtTracks || 0) + ' 票轨迹 · ' + (ov.sampleCount || 0) + ' 票已签收实测 · 点击渠道一键筛选)</span></h2>'
          + '<div class="row-w">' + (S.frChan !== 'all' ? ('<button class="btn btn-sm btn-soft" onclick="S.frChan=\'all\';render()">✕ 清除渠道筛选（当前：' + esc(S.frChan) + '）</button>') : '') + '<button class="btn btn-sm btn-ghost" onclick="S.frChOpen=false;render()">▲ 收起</button></div>'
          + '</div><div class="tw"><table class="ct"><thead><tr>'
          + '<th>云驼渠道</th><th class="tnum">在途 / 历史总票</th><th class="tnum">平均到仓 (收货→签收)</th><th class="tnum">中位 / 最快~最慢</th><th class="tnum">亚马逊上架 (RECEIVING)</th><th class="tnum">海运段 / 尾程段均耗</th><th>常走目的仓</th>'
          + '</tr></thead><tbody>'
          + chList.map(function (c) {
            const on = S.frChan === c.channel;
            const fastCls = c.avgDeliveryDays == null ? 'sub' : (c.avgDeliveryDays <= 30 ? 'tok' : c.avgDeliveryDays <= 36 ? 'tt' : 'tw');
            const segTxt = (c.avgSailToPortDays != null ? ('开船→到港 <b>' + c.avgSailToPortDays + '天</b>') : '开船→到港 —')
              + ' · '
              + (c.avgPortToDelivDays != null ? ('到港→交仓 <b>' + c.avgPortToDelivDays + '天</b>') : '到港→交仓 —');
            return '<tr style="cursor:pointer;' + (on ? 'background:#ECFDF5;border-left:3px solid #059669;' : '') + '" onclick="S.frCarrier=\'YT\';S.frChan=(S.frChan===\'' + jsq(c.channel) + '\'?\'all\':\'' + jsq(c.channel) + '\');render()">'
              + '<td><span class="tag ' + (on ? 'tag-ok' : 'tag-ac') + '" style="font-size:12px;font-weight:700">🚢 ' + esc(c.channel) + '</span>' + (on ? ' <span class="sub tok b">筛选中</span>' : '') + '</td>'
              + '<td class="tnum"><b>' + c.inTransitCount + '</b> 在途 <span class="sub">/ 共 ' + c.totalCount + ' 票</span></td>'
              + '<td class="tnum"><b class="' + fastCls + '" style="font-size:14px">' + (c.avgDeliveryDays != null ? (c.avgDeliveryDays + ' 天') : '暂无签收样本') + '</b>' + (c.sampleCount > 0 ? (' <span class="sub">(' + c.sampleCount + '票)</span>') : '') + '</td>'
              + '<td class="tnum sub">' + (c.medianDeliveryDays != null ? ('中位 <b>' + c.medianDeliveryDays + '天</b> · ' + c.minDeliveryDays + '~' + c.maxDeliveryDays + '天') : '—') + '</td>'
              + '<td class="tnum">' + (c.avgReceivingDays != null ? ('<b>' + c.avgReceivingDays + ' 天</b> <span class="sub">(' + c.recvSampleCount + '票)</span>') : '<span class="sub">—</span>') + '</td>'
              + '<td class="tnum sub">' + segTxt + '</td>'
              + '<td class="sub">' + esc((c.topDests || []).join(' · ') || '—') + '</td></tr>';
          }).join('')
          + '</tbody></table></div></div>'
        ) : '';

        const syncBar = '<div class="card" style="padding:9px 12px;display:flex;flex-direction:column;gap:8px">'
          + '<div class="row-b" style="flex-wrap:wrap;gap:6px">'
          + '<div class="pills">'
          + '<button class="pill ' + (S.frCarrier === 'all' && S.frFil === 'all' && S.frChan === 'all' ? 'on' : '') + '" onclick="S.frCarrier=\'all\';S.frFil=\'all\';S.frChan=\'all\';render()">全部在途 <span class="pcnt">' + shopActiveShips.length + '</span></button>'
          + '<button class="pill ' + (S.frCarrier === 'YT' ? 'on-ac' : '') + '" onclick="S.frCarrier=(S.frCarrier===\'YT\'?\'all\':\'YT\');if(S.frCarrier!==\'YT\')S.frChan=\'all\';render()">🟦 YT 云驼 <span class="pcnt">' + ytCnt + '</span></button>'
          + '<button class="pill ' + (S.frCarrier === 'NZ' ? 'on-ac' : '') + '" onclick="S.frCarrier=(S.frCarrier===\'NZ\'?\'all\':\'NZ\');S.frChan=\'all\';render()">🟧 NZ 大货 <span class="pcnt">' + nzCnt + '</span></button>'
          + '<button class="pill ' + (S.frFil === 'arriving3' ? 'on-dg' : '') + '" onclick="S.frFil=(S.frFil===\'arriving3\'?\'all\':\'arriving3\');render()">🔴 近3天到货 <span class="pcnt">' + shopArr3Cnt + '</span></button>'
          + '<button class="pill ' + (S.frFil === 'sailed' ? 'on-ac' : '') + '" onclick="S.frFil=(S.frFil===\'sailed\'?\'all\':\'sailed\');render()">🚢 已开船/到港 <span class="pcnt">' + sailedCnt + '</span></button>'
          + '<button class="pill ' + (S.frFil === 'untracked' ? 'on' : '') + '" onclick="S.frFil=(S.frFil===\'untracked\'?\'all\':\'untracked\');render()">⏳ 未同步 <span class="pcnt">' + untrackedCnt + '</span></button>'
          + '<button class="pill ' + (S.frFil === 'history' ? 'on-ac' : '') + '" onclick="S.frFil=(S.frFil===\'history\'?\'all\':\'history\');render()">📜 历史/接收中 <span class="pcnt">' + shopHistShips.length + '</span></button>'
          + '</div>'
          + '<div class="row-w" style="gap:5px;flex-wrap:wrap">'
          + '<input data-fk="fr_q" class="ctl" style="width:155px;padding:4px 7px;font-size:12px" value="' + esc(S.frQ) + '" oninput="onSearchInp(function(){S.frQ=event.target.value})" oncompositionend="window._ime=false;S.frQ=this.value;render()" placeholder="搜FBA/渠道/运单/柜号..." />'
          + '<button class="btn btn-sm ' + (S.frExpandAll ? 'btn-soft' : '') + '" onclick="S.frExpandAll=!S.frExpandAll;render()">' + (S.frExpandAll ? '▲ 收起轨迹' : '📜 展开全部轨迹') + '</button>'
          + '<button class="btn btn-sm btn-p" ' + (S.frYtSyncing ? 'disabled' : '') + ' onclick="syncYuntuoApi()">' + (S.frYtSyncing ? '⏳ 同步中...' : '⚡ 同步云驼API') + '</button>'
          + '<button class="btn btn-sm" onclick="S.frYtCfgOpen=!S.frYtCfgOpen;render()">🔑 API' + (ytCfg.configured ? '(已连)' : '') + '</button>'
          + '<button class="btn btn-sm btn-soft" onclick="S.frPasteOpen=!S.frPasteOpen;render()">📥 导入NZ·YT</button>'
          + '<button class="btn btn-sm btn-ghost" onclick="S.frGuideOpen=!S.frGuideOpen;render()">🧩 插件</button>'
          + '</div></div>'
          + (S.frYtCfgOpen
            ? ('<div style="padding:10px 12px;border-radius:8px;background:#EFF6FF;border:1px solid #BFDBFE;display:flex;flex-direction:column;gap:8px;font-size:12px">'
              + '<div class="row-b"><span><b>🔑 云驼跨境（愿景征途 TMS-OIS）官方 API 配置</b> · 每 30 分钟随领星自动拉取全部 YT FBA 货件完整轨迹与渠道时效</span>'
              + (ytCfg.configured ? ('<span class="tag tag-ok">✓ 已连接：' + esc(ytCfg.account) + '</span>') : '<span class="tag tag-wn">未配置</span>') + '</div>'
              + '<div class="row-w" style="gap:8px;flex-wrap:wrap">'
              + '<label class="row-w" style="gap:5px">API账号 <input id="ytCfgAccount" class="ctl" style="width:180px;padding:4px 8px" value="' + esc(ytCfg.account) + '" placeholder="如 29626_YJZTCN" /></label>'
              + '<label class="row-w" style="gap:5px">API密钥 <input id="ytCfgSecret" type="password" class="ctl" style="width:240px;padding:4px 8px" value="" placeholder="' + (ytCfg.maskedSecret ? ('已保存(' + esc(ytCfg.maskedSecret) + ')，留空保持不变') : '填入32位API密钥') + '" /></label>'
              + '<button class="btn btn-sm btn-p" ' + (S.frYtSyncing ? 'disabled' : '') + ' onclick="saveYuntuoApiConfig(true)">💾 保存并立即同步</button>'
              + '<button class="btn btn-sm btn-ghost" onclick="S.frYtCfgOpen=false;render()">收起</button>'
              + '</div></div>')
            : '')
          + (S.frGuideOpen
            ? ('<div style="padding:10px 12px;border-radius:8px;background:#F0FDFA;border:1px solid #99F6E4;font-size:12px;line-height:1.65">'
              + '<div class="b" style="margin-bottom:4px">🧩 配套 Chrome / Edge 插件「GooseOps 货代物流同步助手 (NZ/YT)」使用说明</div>'
              + '<div>1. YT 云驼已支持 <b>官方 API 自动按 FBA 单号拉取完整历史轨迹、对应渠道与历史平均到仓时效</b>（无需手动打开网页）；NZ 大货运单可使用本插件一键抓取。</div>'
              + '<div>2. 浏览器打开 <code>chrome://extensions/</code>（Edge 为 <code>edge://extensions/</code>）→ 打开右上角「开发者模式」→「加载已解压的扩展程序」→ 选择项目目录里的 <b><code>freight-sync-extension</code></b>。</div>'
              + '<div>3. 登录 <b>NZ 大货运单（转运中）</b> 后点右上角插件 →「🔄 一键抓取当前页并同步」，自动推送到本机 <code>http://localhost:3456/api/freight/sync</code>！</div></div>')
            : '')
          + (S.frPasteOpen
            ? ('<div style="padding:10px 12px;border-radius:8px;background:var(--subtle);border:1px solid var(--line);display:flex;flex-direction:column;gap:8px">'
              + '<div class="row-b" style="flex-wrap:wrap;gap:6px"><span class="b" style="font-size:12px">📋 直接在 NZ（大货运单）或 YT（云驼跨境）网页全选复制表格粘贴到下方，或上传导出 CSV：</span>'
              + '<div class="row-w" style="gap:6px">'
              + '<select class="ctl" style="padding:3px 7px;font-size:12px" onchange="S.frPasteCarrier=this.value">'
              + '<option value="AUTO"' + (S.frPasteCarrier === 'AUTO' ? ' selected' : '') + '>自动识别 YT / NZ</option>'
              + '<option value="NZ"' + (S.frPasteCarrier === 'NZ' ? ' selected' : '') + '>强制按 NZ 大货解析</option>'
              + '<option value="YT"' + (S.frPasteCarrier === 'YT' ? ' selected' : '') + '>强制按 YT 云驼解析</option></select>'
              + '<label class="btn btn-sm" style="cursor:pointer">📂 选 CSV 文件<input type="file" accept=".csv,.tsv,.txt" style="display:none" onchange="handleFreightFileUpload(this)"/></label>'
              + '<button class="btn btn-sm btn-p" ' + (S.frSyncing ? 'disabled' : '') + ' onclick="submitFreightPaste()">' + (S.frSyncing ? '⏳ 解析中...' : '⚡ 立即解析并同步') + '</button>'
              + '</div></div>'
              + '<textarea class="ctl" rows="4" style="width:100%;font-family:monospace;font-size:11.5px" placeholder="示例：直接从 NZ 大货运单或 YT 云驼页面 Ctrl+A / Ctrl+C 粘贴（自动按 FBA1B0... 单号匹配）" oninput="S.frPasteText=this.value">' + esc(S.frPasteText) + '</textarea>'
              + '</div>')
            : '')
          + '</div>';

        const frTable = '<div class="card" style="overflow:hidden"><div class="c-head">'
          + '<h2>' + (S.frFil === 'history' ? '📜 历史 / 接收中 / 已关闭货件' : '🚛 在途 FBA 物流信息跟进明细') + '（共 ' + filShips.length + ' 票'
          + (S.frShop !== 'all' ? (' · 店铺：' + esc(S.frShop)) : '')
          + (selFrSkuKey ? (' · 定位 SKU：' + esc(selFrSkuKey)) : '')
          + (S.frChan !== 'all' ? (' · 渠道：' + esc(S.frChan)) : '')
          + '）</h2>'
          + '<span class="sub">点击货件内任意款号芯片可直接定位该 SKU 物流 · 表头已吸顶</span></div>'
          + '<div class="tw" style="max-height:68vh"><table class="ct"><thead><tr>'
          + '<th>店铺 / 货代 / FBA货件号</th><th>渠道 / 运单号 / 目的仓</th><th>包含款号 &amp; 总件数</th><th>云驼/货代状态 &amp; 全链路历史轨迹</th><th>时效 / 交仓节点</th><th style="width:62px">操作</th>'
          + '</tr></thead><tbody>'
          + (filShips.map(function (sh) {
            const isRed = Boolean(sh.isTodayEta);
            const isOver = Boolean(sh.isOverdue);
            const rowStyle = isRed
              ? 'background:#FEF2F2;border-left:4px solid #DC2626;'
              : (isOver ? 'background:#FFF1F2;border-left:4px solid #F43F5E;' : (sh.isArriving3 ? 'background:#FFFBEB;' : ''));
            const editing = S.frEditId === sh.id;
            const podOpen = Boolean(S.frExpandAll || (S.frPodOpen && S.frPodOpen[sh.id]));
            const shShop = normShopName(sh.store);
            const shopPill = shShop === 'InGozen'
              ? '<span class="tag tag-wn" style="font-size:10px;padding:1px 5px">InGozen</span>'
              : '<span class="tag tag-in" style="font-size:10px;padding:1px 5px">Giga</span>';
            // Sort matched SKU first when selFrSkuKey is active!
            const orderedSkus = (sh.skus || []).slice().sort(function (a, b) {
              if (!selFrSkuKey) return 0;
              const am = (String(a.model || '').toUpperCase() === selFrSkuKey || String(a.msku || '').toUpperCase().indexOf(selFrSkuKey) !== -1) ? 1 : 0;
              const bm = (String(b.model || '').toUpperCase() === selFrSkuKey || String(b.msku || '').toUpperCase().indexOf(selFrSkuKey) !== -1) ? 1 : 0;
              return bm - am;
            });
            const skuChips = orderedSkus.slice(0, 5).map(function (k) {
              const mUp = String(k.model || extractModelKey(k.msku) || k.msku || '').toUpperCase();
              const isHit = selFrSkuKey && (mUp === selFrSkuKey || String(k.msku || '').toUpperCase().indexOf(selFrSkuKey) !== -1);
              return '<span class="tag ' + (isHit ? 'tag-ok' : 'tag-n') + '" style="font-size:10.5px;margin:1px 3px 1px 0;cursor:pointer;' + (isHit ? 'border:1px solid #059669;font-weight:800' : '') + '" title="点击定位 ' + esc(mUp) + ' 的库存与全部物流" onclick="S.frSku=(S.frSku===\'' + jsq(mUp) + '\'?\'\':\'' + jsq(mUp) + '\');render()">' + esc(k.model) + '×' + k.qty + '</span>';
            }).join('') + (orderedSkus.length > 5 ? ('<span class="sub">+' + (orderedSkus.length - 5) + '款</span>') : '');
            const trStat = chByShip[sh.id] || null;
            const chanName = sh.fService || '';
            const chanAvg = chanName && chAvgMap[chanName] != null ? chAvgMap[chanName] : (trStat ? trStat.channelAvgDays : null);

            if (editing) {
              return '<tr style="background:#F0FDFA">'
                + '<td><div class="row-w" style="gap:4px">' + shopPill + carrierTag(sh.carrier) + '<b style="font-family:monospace">' + esc(sh.id) + '</b></div><div class="sub">' + esc(sh.name) + '</div></td>'
                + '<td><input id="fr_wb_' + esc(sh.id) + '" class="ctl" style="width:125px;padding:3px 6px;font-size:11.5px" value="' + esc(sh.waybillNo) + '" placeholder="运单号(NZ/999...)"/><div class="sub" style="margin-top:3px">仓：' + esc(sh.destWh || '—') + '</div></td>'
                + '<td class="tnum"><b class="tt">' + sh.totalQty + ' 件</b><div class="sub">' + (sh.skus || []).length + ' 款</div></td>'
                + '<td><select id="fr_st_' + esc(sh.id) + '" class="ctl" style="padding:3px 6px;font-size:11.5px;margin-bottom:4px">'
                + ['已收货', '已装柜/报关', '国内报关放行', '已出货', '已开船', '转运中', '已到港', '已卸船', '已清关', '已提柜', '已拆柜', '已转火车', '计划交仓时间', '派送中', '货物已签收'].map(function (st) {
                  return '<option value="' + st + '"' + ((sh.fStatus || '转运中') === st ? ' selected' : '') + '>' + st + '</option>';
                }).join('') + '</select>'
                + '<input id="fr_tr_' + esc(sh.id) + '" class="ctl" style="width:100%;min-width:170px;padding:3px 6px;font-size:11.5px" value="' + esc(sh.latestTrack) + '" placeholder="最新轨迹，如：已开船 预计12/29到港"/></td>'
                + '<td><div style="display:flex;flex-direction:column;gap:3px;font-size:11px">'
                + '<label>开船 <input id="fr_sail_' + esc(sh.id) + '" type="date" class="ctl" style="padding:2px 4px;font-size:11px" value="' + esc(sh.sailDate) + '"/></label>'
                + '<label>到港 <input id="fr_port_' + esc(sh.id) + '" type="date" class="ctl" style="padding:2px 4px;font-size:11px" value="' + esc(sh.portEta) + '"/></label>'
                + '<label><b>EDD</b> <input id="fr_edd_' + esc(sh.id) + '" type="date" class="ctl" style="padding:2px 4px;font-size:11px" value="' + esc(sh.edd || sh.etaDate) + '"/></label>'
                + '</div></td>'
                + '<td><div style="display:flex;flex-direction:column;gap:4px"><button class="btn btn-sm btn-p" onclick="saveInlineFreightEdit(\'' + jsq(sh.id) + '\')">保存</button><button class="btn btn-sm btn-ghost" onclick="S.frEditId=\'\';render()">取消</button></div></td>'
                + '</tr>';
            }

            const pods = Array.isArray(sh.pods) ? sh.pods : [];
            const shownPods = podOpen ? pods : pods.slice(0, 3);
            const podsHtml = shownPods.length
              ? ('<div style="margin-top:4px;padding:5px 7px;border-radius:6px;background:rgba(15,118,110,.04);border:1px solid #E2E8F0;font-size:11px;display:flex;flex-direction:column;gap:2px">'
                + shownPods.map(function (pd, idx) {
                  return '<div style="line-height:1.4;' + (idx === 0 ? 'color:var(--ink);font-weight:600' : 'color:var(--muted)') + '">'
                    + '<span class="tnum" style="color:#64748B;margin-right:4px">' + esc(pd.time || '') + '</span>'
                    + '<b style="' + (idx === 0 ? 'color:#0F766E' : 'color:#334155') + '">[' + esc(pd.status || '') + ']</b> '
                    + esc(pd.remark || '') + '</div>';
                }).join('')
                + (!podOpen && pods.length > 3
                  ? ('<div style="margin-top:2px"><button class="btn btn-sm btn-ghost" style="padding:1px 6px;font-size:10.5px;color:#0F766E" onclick="S.frPodOpen[\'' + jsq(sh.id) + '\']=true;render()">📜 展开其余 ' + (pods.length - 3) + ' 条（共 ' + pods.length + ' 条）▼</button></div>')
                  : (podOpen && pods.length > 3 && !S.frExpandAll
                    ? ('<div style="margin-top:2px"><button class="btn btn-sm btn-ghost" style="padding:1px 6px;font-size:10.5px" onclick="S.frPodOpen[\'' + jsq(sh.id) + '\']=false;render()">▲ 收起轨迹</button></div>')
                    : ''))
                + '</div>')
              : '';

            const chanBadge = chanName
              ? ('<div style="margin-bottom:3px"><span class="tag tag-ac" style="font-size:10.5px;font-weight:700;cursor:pointer" onclick="S.frCarrier=\'YT\';S.frChan=\'' + jsq(chanName) + '\';render()" title="点击筛选该渠道">🚢 ' + esc(chanName) + (chanAvg != null ? (' · 均' + chanAvg + '天') : '') + '</span></div>')
              : ('<div class="sub" style="margin-bottom:2px">' + esc(sh.mode || '海运') + '</div>');

            let transitHtml = '';
            if (trStat && trStat.actualTransitDays != null) {
              transitHtml = '<div style="margin-top:3px"><span class="tag tag-ok tnum" style="font-size:10.5px;font-weight:700">✅ 实测 ' + trStat.actualTransitDays + ' 天</span>'
                + (trStat.actualRecvDays != null ? (' <span class="sub">上架' + trStat.actualRecvDays + '天</span>') : '') + '</div>';
            } else if (trStat && trStat.actualRecvDays != null) {
              transitHtml = '<div style="margin-top:3px"><span class="tag tag-ok tnum" style="font-size:10.5px">📦 ' + trStat.actualRecvDays + '天接收</span></div>';
            } else if (trStat && trStat.elapsedDays != null && !sh.isDeliveredByCarrier && !sh.isHistory) {
              const remEst = chanAvg != null ? Math.max(0, Math.round(chanAvg - trStat.elapsedDays)) : null;
              transitHtml = '<div class="sub tnum" style="margin-top:3px">已走 <b style="color:var(--ink)">' + trStat.elapsedDays + '天</b>' + (remEst !== null ? (' · 估剩' + remEst + '天') : '') + '</div>';
            }

            const recMsFr = Number(sh.receivingAtMs || 0);
            const isRec24Fr = recMsFr > 0 && ((Date.now() - recMsFr) <= 24 * 3600000);
            return '<tr style="' + (isRec24Fr ? 'background:#F0FDF4;border-left:4px solid #059669;' : rowStyle) + '">'
              + '<td style="min-width:175px;max-width:210px"><div class="row-w" style="gap:4px">' + shopPill + carrierTag(sh.carrier)
              + '<b style="font-family:monospace;font-size:12px;' + (isRed ? 'color:#B91C1C' : '') + '">' + esc(sh.id) + '</b>'
              + '<span class="tag tag-n" style="font-size:10px;padding:1px 4px">' + esc(sh.site) + '</span>'
              + (isRec24Fr ? '<span class="tag tag-ok" style="font-size:10px;padding:1px 5px">24h到仓</span>' : '') + '</div>'
              + '<div class="sub" style="margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + esc(sh.name) + '">' + esc(sh.name) + '</div>'
              + '<div class="sub">' + esc('建单 ' + sh.cr + ' · ' + sh.st + (sh.receivingAt ? (' · 到仓 ' + sh.receivingAt.slice(5)) : '')) + '</div></td>'
              + '<td style="min-width:140px;max-width:170px">' + chanBadge
              + '<div class="b" style="font-family:monospace;font-size:11.5px;word-break:break-all">' + esc(sh.waybillNo || '未同步运单号') + '</div>'
              + (sh.cabinetNo ? ('<div class="sub">柜：<b style="font-family:monospace">' + esc(sh.cabinetNo) + '</b></div>') : '')
              + '<div class="sub">仓：<b>' + esc(sh.destWh || '—') + '</b>' + (sh.destCity ? (' (' + esc(sh.destCity) + ')') : '') + '</div></td>'
              + '<td style="min-width:175px;max-width:280px;white-space:normal"><div class="b tnum tt" style="margin-bottom:3px">' + sh.totalQty + ' 件' + (sh.isHistory && sh.totalRecv !== undefined ? (' <span class="sub">(已收' + sh.totalRecv + ')</span>') : '') + ' <span class="sub">(' + (sh.skus || []).length + '款)</span></div><div>' + skuChips + '</div><div style="margin-top:3px">' + renderShipSkuExpand(sh, 'fr') + '</div></td>'
              + '<td style="min-width:230px;max-width:340px;white-space:normal">'
              + (sh.hasFreightTrack
                ? ('<div class="row-w" style="gap:5px;flex-wrap:wrap"><span class="tag ' + (sh.isDeliveredByCarrier ? 'tag-ok' : 'tag-ac') + '" style="font-size:10.5px">' + esc(sh.fStatus || '转运中') + '</span>'
                  + (sh.latestTrackTime ? ('<span class="sub tnum">' + esc(sh.latestTrackTime) + '</span>') : '')
                  + (pods.length > 0 ? ('<span class="sub">· ' + pods.length + '条</span>') : '')
                  + '</div>'
                  + (!pods.length ? ('<div style="font-size:12px;margin-top:3px;color:var(--ink)">' + esc(sh.latestTrack || '—') + '</div>') : '')
                  + (sh.appointmentTime ? ('<div class="sub tok" style="margin-top:2px"><b>📅 交仓：' + esc(sh.appointmentTime) + '</b></div>') : '')
                  + podsHtml)
                : '<span class="sub">' + (sh.carrier === 'YT' ? '点上方「⚡ 同步云驼API」拉取轨迹' : '尚未同步轨迹（可用插件/导入）') + '</span>')
              + '</td>'
              + '<td class="tnum" style="min-width:145px">'
              + '<div>' + etaAlertTag(sh.dEta, sh) + '</div>'
              + transitHtml
              + (sh.etaDate ? ('<div style="margin-top:3px;font-size:12px"><b>' + (sh.etaSource === 'freight_edd' ? '交仓 ' : '预计 ') + esc(sh.etaDate) + '</b>' + etaSourceLbl(sh.etaSource) + '</div>') : '')
              + (sh.orderDate ? ('<div class="sub">收货：' + esc(sh.orderDate) + '</div>') : '')
              + (sh.sailDate ? ('<div class="sub">开船：' + esc(sh.sailDate) + '</div>') : '')
              + (sh.portEta ? ('<div class="sub">到港：' + esc(sh.portEta) + '</div>') : '')
              + (sh.railEta ? ('<div class="sub">海外仓：' + esc(sh.railEta) + '</div>') : '')
              + '</td>'
              + '<td><button class="btn btn-sm btn-ghost" style="padding:3px 6px" onclick="S.frEditId=\'' + jsq(sh.id) + '\';render()">✏️ 改</button></td>'
              + '</tr>';
          }).join('') || '<tr><td colspan="6" class="empty">当前筛选下暂无 FBA 货件' + (selFrSkuKey ? ('（' + esc(selFrSkuKey) + ' 可点上方「📜 历史/接收中」查看历史货件）') : '') + '</td></tr>')
          + '</tbody></table></div></div>';

        return '<div class="stack">' + ctl + frSkuBar + frKpi + chBoard + syncBar + frTable + '</div>';
      }

      if (S.pMode === 'shipments') {
        return '<div class="stack">' + seasonBar + ctl + '<div class="card" style="overflow:hidden"><div class="c-head"><h2>🚢 仅展示真实在途货件（已剔除 RECEIVING 接收中 &amp; CLOSED 已关闭 · 仅当天/超预约标红 · 货代EDD自动联动）</h2></div><div class="tw"><table class="ct"><thead><tr><th>货代 / 货件号 / 店铺</th><th>MSKU</th><th>状态 / 发货日 / 方式</th><th>真在途件数</th><th>在途天数(可改)</th><th>预计到仓日</th></tr></thead><tbody>'
          + (d.shipments.map(function (sh) {
            const customTd = S.ops.shipTd && S.ops.shipTd[sh.id] ? Number(S.ops.shipTd[sh.id]) : null;
            const td = customTd || sh.td || 30;
            const dEta = customTd ? (sh.dEta + (td - (sh.td || 30))) : sh.dEta;
            const isRed = customTd ? (dEta === 0 && !sh.isDeliveredByCarrier && sh.st !== 'WORKING') : Boolean(sh.isTodayEta);
            const isOver = customTd ? (dEta < 0 && !sh.isDeliveredByCarrier && sh.st !== 'WORKING') : Boolean(sh.isOverdue);
            const rowStyle = isRed ? 'background:#FEF2F2;border-left:4px solid #DC2626;' : (isOver ? 'background:#FFF1F2;border-left:4px solid #F43F5E;' : '');
            return '<tr style="' + rowStyle + '"><td><div class="row-w" style="gap:5px">' + carrierTag(sh.carrier) + '<b style="' + (isRed ? 'color:#B91C1C' : '') + '">' + esc(sh.id) + '</b></div><div class="sub">' + esc(sh.store + ' · ' + sh.name) + '</div></td><td><b>' + esc(sh.msku) + '</b></td><td class="tnum"><span class="tag tag-in">' + esc(sh.st) + '</span> ' + esc(sh.cr + ' · ' + sh.mode) + '</td><td class="tnum b tt">' + sh.qty + ' 件</td><td><input type="number" class="ctl tnum" style="width:66px;padding:4px 6px" value="' + td + '" onchange="setShipTd(\'' + esc(sh.id) + '\',this.value)" /> 天</td><td class="tnum b">' + etaAlertTag(dEta, sh) + ' <span class="sub">' + (!customTd && sh.etaDate ? sh.etaDate : addDaysMD(dEta)) + '</span></td></tr>';
          }).join('') || '<tr><td colspan="6" class="empty">当前无未接收在途货件</td></tr>') + '</tbody></table></div></div></div>';
      }

      const q = S.pQ.trim().toLowerCase();
      const fil = baseRows.filter(function (x) {
        if (S.pSea !== 'all' && x.p.seasonId !== S.pSea) return false;
        if (S.pFil === 'urgent' && !(x.pc.gap || x.pc.pst === 'no_inbound_risk' || x.pc.pst === 'stockout_now')) return false;
        return !q || (x.p.msku + ' ' + x.p.model + ' ' + x.p.asin + ' ' + x.p.seasonName).toLowerCase().indexOf(q) !== -1;
      }).sort(function (a, b) {
        if (S.pSort === 'num') return a.p.mNum - b.p.mNum || a.p.msku.localeCompare(b.p.msku);
        const pr = function (s) { return s === 'gap_pacing' ? 5 : s === 'stockout_now' ? 4 : s === 'no_inbound_risk' ? 3 : 1; };
        return pr(b.pc.pst) - pr(a.pc.pst) || (a.pc.fOut || 99) - (b.pc.fOut || 99);
      });

      const dayCols = [];
      for (let i = 1; i <= 50; i++) dayCols.push({ day: i, md: addDaysMD(i) });
      return '<div class="stack">' + seasonBar + ctl
        + '<div class="card" style="overflow:hidden"><div class="c-head"><h2>📅 未来 50 天每日库存递减数字表（编号升序 · 共 ' + fil.length + ' 款 · 实时FBA可售 + 仅未接收真在途）</h2><span class="sub">蓝底=在途到仓 · 黄底=≤10天警戒 · 红底=0(断货)</span></div>'
        + '<div class="tw" style="max-height:76vh"><table class="mx"><thead><tr><th class="st-l" style="min-width:290px">编号 / MSKU / 实时可售 / 日销 / 控速</th>'
        + dayCols.map(function (c) { return '<th class="tnum">' + c.md + '<div style="font-size:9.5px;opacity:.7">D' + c.day + '</div></th>'; }).join('')
        + '</tr></thead><tbody>'
        + (fil.map(function (x) {
          const p = x.p, pc = x.pc;
          const igTag = p.store === 'InGozen' ? '<span class="tag tag-in" style="margin-right:3px;font-size:10px;padding:1px 4px">IG</span>' : '';
          return '<tr><td class="st-l" style="min-width:290px"><div class="row-b" style="flex-wrap:nowrap;gap:8px"><div class="row-w" style="flex-wrap:nowrap;gap:8px;cursor:pointer;min-width:0" onclick="openDrawer(\'' + p.store + ':' + p.site + ':' + p.asin + '\')">' + imgT(p.asin, 34, !p.hasMainImg) + '<div style="min-width:0"><div class="b" style="font-size:12px;color:var(--ink)">' + igTag + esc(p.msku) + '</div><div class="sub" style="font-size:10.5px">可售 <b style="color:var(--ink)">' + p.avail + '</b>' + (p.fcRes > 0 ? (' (调拨' + p.fcRes + ')') : '') + ' · 在途 <b class="tt">' + p.inb + '</b> · 日销 <b>' + pc.vel + '</b>' + (pc.gap ? (' · <b class="td">控≤' + pc.safeV + '</b>') : '') + '</div></div></div>'
            + (pc.gap ? '<button class="btn btn-sm" style="padding:2px 6px;font-size:11px" onclick="quickLog(\'' + p.store + '\',\'' + p.site + '\',\'' + p.asin + '\',\'提价控速\',\'' + jsq(p.msku + ' 控速≤' + pc.safeV + '/天') + '\')">+待办</button>' : '') + '</div></td>'
            + pc.tl.map(function (t) {
              const cls = t.inc > 0 ? 'm-in' : t.stock <= 0 ? 'm-o' : (pc.vel > 0 && t.stock / pc.vel <= 10) ? 'm-w' : 'm-ok';
              return '<td class="tnum ' + cls + '">' + t.stock + (t.inc > 0 ? ('<div style="font-size:9.5px">+' + t.inc + '</div>') : '') + '</td>';
            }).join('') + '</tr>';
        }).join('') || '<tr><td colspan="51" class="empty">当前季节筛选下暂无 SKU</td></tr>') + '</tbody></table></div></div></div>';
    }

