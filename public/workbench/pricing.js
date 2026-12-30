    // ==================== 6. NEW PRODUCT PRICING & PROFIT CALCULATOR (BY MODEL NUMBER · _ZUHE MAX COST · FBA + FBM!) ====================
    function fxDefForSite(site) { return site === 'CA' ? 4.8 : 6.7; }
    function calcPrcLog(weightG, mode, siteInfo) {
      const fx = Math.max(1, Number(S.prc.fxRmb) || fxDefForSite(S.site));
      if (mode === 'real' && siteInfo && siteInfo.log > 0) return Number(siteInfo.log);
      const perKg = mode === 'air' ? (Number(S.prc.airPerKg) || 55) : (Number(S.prc.seaPerKg) || 18);
      const kg = Math.max(0.05, (Number(weightG) || 140) / 1000);
      return Math.round((kg * perKg / fx) * 100) / 100;
    }
    function calcFbmShipRmb(weightG) {
      const kg = Math.max(0.05, (Number(weightG) || 140) / 1000);
      const perKg = Number(S.prc.fbmPerKg) || (S.site === 'CA' ? 105 : 90);
      const reg = Number(S.prc.fbmRegRmb) || (S.site === 'CA' ? 20 : 18);
      return Math.round((kg * perKg + reg) * 100) / 100;
    }
    function calcPrcFba(weightG, siteInfo) {
      if (siteInfo && siteInfo.fba > 0) return Number(siteInfo.fba);
      const g = Number(weightG) || 140;
      if (S.site === 'CA') return g >= 300 ? 10.5 : g >= 180 ? 8.8 : 7.8;
      return g >= 300 ? 5.8 : g >= 180 ? 4.75 : 4.25;
    }
    function selectPricingModel(code, variantSku) {
      const cat = (DATA && DATA.pricingCatalog) || [];
      const item = cat.find(function (x) { return x.code === code; }) || cat[0];
      if (!item) return;
      const fxDefault = fxDefForSite(S.site);
      if (S.prc.siteSynced !== S.site) {
        S.prc.fxRmb = fxDefault;
        S.prc.fbmPerKg = S.site === 'CA' ? 105 : 90;
        S.prc.fbmRegRmb = S.site === 'CA' ? 20 : 18;
        S.prc.siteSynced = S.site;
      }
      const v = (variantSku && (item.variants || []).find(function (x) { return x.sku === variantSku; })) || (item.variants || [])[0];
      const sInfo = S.site === 'CA' ? item.ca : item.us;
      const cg = v ? Number(v.cgPrice || 0) : Number(item.cgPriceRmb || 0);
      const wt = (v && v.weightG > 0) ? v.weightG : (item.weightG || 140);
      window._prcRaw = {};
      S.prc.code = item.code;
      S.prc.sku = v ? v.sku : item.pickSku;
      S.prc.cgRmb = cg;
      S.prc.weightG = wt;
      S.prc.logVal = calcPrcLog(wt, S.prc.mode || 'sea', sInfo);
      S.prc.fbaVal = calcPrcFba(wt, sInfo);
      S.prc.fbmShipRmb = calcFbmShipRmb(wt);
      if (sInfo && sInfo.price > 5) {
        S.prc.price = Number(sInfo.price);
      } else {
        const fx = Math.max(1, Number(S.prc.fxRmb) || fxDefault);
        const fixed = S.prc.fulfill === 'fbm'
          ? ((cg + S.prc.fbmShipRmb + (Number(S.prc.fbmPackRmb) || 0)) / fx)
          : ((cg / fx) + S.prc.logVal + S.prc.fbaVal);
        const vr = (Number(S.prc.commPct) + Number(S.prc.tacosPct) + Number(S.prc.retPct) + Number(S.prc.couponPct)) / 100;
        const denom = Math.max(0.15, 1 - vr - 0.25);
        const rawP = fixed / denom;
        S.prc.price = Math.max(9.99, Math.ceil(rawP) - 0.01 < rawP ? (Math.ceil(rawP) + 0.99) : (Math.ceil(rawP) - 0.01));
      }
      render();
    }
    function prcDisp(field, fallback) {
      if (window._prcRaw && Object.prototype.hasOwnProperty.call(window._prcRaw, field)) return window._prcRaw[field];
      return fallback != null ? String(fallback) : String(S.prc[field] == null ? '' : S.prc[field]);
    }
    function setPrcNum(field, val, clearDraft) {
      const raw = String(val == null ? '' : val);
      if (clearDraft) delete window._prcRaw[field];
      else window._prcRaw[field] = raw;
      const trimmed = raw.trim();
      const n = trimmed === '' ? 0 : Number(trimmed);
      if (isFinite(n)) {
        S.prc[field] = n;
        if (field === 'fxRmb' || field === 'seaPerKg' || field === 'airPerKg' || field === 'weightG') {
          const cat = (DATA && DATA.pricingCatalog) || [];
          const item = cat.find(function (x) { return x.code === S.prc.code; });
          const sInfo = item ? (S.site === 'CA' ? item.ca : item.us) : null;
          if (S.prc.mode !== 'real') {
            S.prc.logVal = calcPrcLog(S.prc.weightG, S.prc.mode, sInfo);
            delete window._prcRaw.logVal;
          }
        }
        if (field === 'fbmPerKg' || field === 'fbmRegRmb' || field === 'weightG') {
          S.prc.fbmShipRmb = calcFbmShipRmb(S.prc.weightG);
          delete window._prcRaw.fbmShipRmb;
        }
      }
      render();
    }
    function blurPrcNum(field) {
      if (window._rendering) return;
      if (window._prcRaw && Object.prototype.hasOwnProperty.call(window._prcRaw, field)) {
        delete window._prcRaw[field];
        setTimeout(function () { if (!window._rendering) render(); }, 0);
      }
    }
    function setPrcLogMode(mode) {
      S.prc.mode = mode;
      delete window._prcRaw.logVal;
      const cat = (DATA && DATA.pricingCatalog) || [];
      const item = cat.find(function (x) { return x.code === S.prc.code; });
      const sInfo = item ? (S.site === 'CA' ? item.ca : item.us) : null;
      S.prc.logVal = calcPrcLog(S.prc.weightG, mode, sInfo);
      render();
    }
    function calcRowPricing(it) {
      const sInfo = S.site === 'CA' ? it.ca : it.us;
      const fx = Math.max(1, Number(S.prc.fxRmb) || fxDefForSite(S.site));
      const pur = it.cgPriceRmb / fx;
      const log = calcPrcLog(it.weightG, S.prc.mode || 'sea', sInfo);
      const fba = calcPrcFba(it.weightG, sInfo);
      const fixedFba = pur + log + fba;
      const fbmShipRmb = calcFbmShipRmb(it.weightG);
      const fbmPackRmb = Math.max(0, Number(S.prc.fbmPackRmb) || 0);
      const fixedFbm = (it.cgPriceRmb + fbmShipRmb + fbmPackRmb) / fx;
      const vr = (Math.max(0, Number(S.prc.commPct) || 0) + Math.max(0, Number(S.prc.tacosPct) || 0) + Math.max(0, Number(S.prc.retPct) || 0) + Math.max(0, Number(S.prc.couponPct) || 0)) / 100;
      const sug = function (fixed, tg) {
        const d = 1 - vr - tg / 100;
        if (d <= 0.03) return 0;
        const p = fixed / d;
        return Math.ceil(p) - 0.01 < p ? (Math.ceil(p) + 0.99) : (Math.ceil(p) - 0.01);
      };
      const curP = sInfo && sInfo.price > 0 ? sInfo.price : 0;
      const activeFixed = S.prc.fulfill === 'fbm' ? fixedFbm : fixedFba;
      const curNet = curP > 0 ? (curP * (1 - vr) - activeFixed) : 0;
      const curMargin = curP > 0 ? (curNet / curP * 100) : null;
      return {
        sInfo: sInfo, pur: pur, log: log, fba: fba, fixedFba: fixedFba, fbmShipRmb: fbmShipRmb, fixedFbm: fixedFbm,
        curP: curP, curNet: curNet, curMargin: curMargin,
        p20: sug(fixedFba, 20), p25: sug(fixedFba, 25), p30: sug(fixedFba, 30),
        fbm20: sug(fixedFbm, 20), fbm25: sug(fixedFbm, 25), fbm30: sug(fixedFbm, 30)
      };
    }
    function expPricingCsv() {
      const rows = window._prcBatchRows || [];
      const cur = S.site === 'CA' ? 'CAD' : 'USD';
      dlCsv('goose-pricing-' + S.site + '.csv',
        ['编号', '取值SKU(最高/ZUHE)', '后缀数', '中文名', '季节', '采购价(RMB)', '毛重(g)', '折合采购(' + cur + ')', 'FBA头程(' + cur + ')', 'FBA费(' + cur + ')', 'FBM直发运费(RMB)', '现售价(' + cur + ')', 'FBA 20%建议价', 'FBA 25%建议价', 'FBA 30%建议价', 'FBM 20%建议价', 'FBM 25%建议价', 'FBM 30%建议价'],
        rows.map(function (r) {
          return [r.it.code, r.it.pickSku, r.it.variantCount, r.it.cnName, r.it.seasonName, r.it.cgPriceRmb, r.it.weightG, r.m.pur.toFixed(2), r.m.log.toFixed(2), r.m.fba.toFixed(2), r.m.fbmShipRmb.toFixed(2), r.m.curP || '', r.m.p20.toFixed(2), r.m.p25.toFixed(2), r.m.p30.toFixed(2), r.m.fbm20.toFixed(2), r.m.fbm25.toFixed(2), r.m.fbm30.toFixed(2)];
        })
      );
    }

    function rPricing(d) {
      const cat = (DATA && DATA.pricingCatalog) || [];
      if (!cat.length) {
        const isOldServer = !DATA || !DATA.serverVersion;
        return '<div class="card c-pad empty" style="max-width:660px;margin:20px auto;text-align:left">'
          + '<div class="b" style="font-size:15.5px;margin-bottom:8px">' + (isOldServer ? '⚠️ 检测到本机后台还是旧版本进程（端口 3456 尚未重启）' : '暂无领星本地产品成本目录') + '</div>'
          + (isOldServer
            ? '<div class="sub" style="line-height:1.8">网页已更新到 GooseOps 4.5，但后台 Node 服务还在跑旧版本，所以没返回「本地产品成本表」。<br/><b>解决方法（5秒搞定）：</b><br/>1. 关掉之前打开的黑色命令行窗口；<br/>2. 重新双击文件夹里的 <b>启动GooseOps.bat</b>（新版会自动清理旧进程并启动 4.5 后台）；<br/>3. 刷新本网页即可看到全部 151 款按编号排序的领星成本与 _ZUHE 最高价！</div>'
            : '<div class="sub">请点击右上角「🔄 实时刷新领星」拉取最新本地产品管理表。</div>')
          + '</div>';
      }
      const sym = d.sym || '$';
      const curLabel = S.site === 'CA' ? 'CAD' : 'USD';
      if (S.prc.siteSynced !== S.site || !S.prc.code || !cat.some(function (x) { return x.code === S.prc.code; })) {
        const defItem = cat.find(function (x) { return x.code === 'HM100116'; }) || cat[0];
        const fxDefault = fxDefForSite(S.site);
        window._prcRaw = {};
        S.prc.siteSynced = S.site;
        S.prc.fxRmb = fxDefault;
        S.prc.fbmPerKg = S.site === 'CA' ? 105 : 90;
        S.prc.fbmRegRmb = S.site === 'CA' ? 20 : 18;
        S.prc.code = defItem.code;
        S.prc.sku = defItem.pickSku;
        S.prc.cgRmb = Number(defItem.cgPriceRmb || 0);
        S.prc.weightG = defItem.weightG || 140;
        const sInfo0 = S.site === 'CA' ? defItem.ca : defItem.us;
        S.prc.logVal = calcPrcLog(S.prc.weightG, S.prc.mode || 'sea', sInfo0);
        S.prc.fbaVal = calcPrcFba(S.prc.weightG, sInfo0);
        S.prc.fbmShipRmb = calcFbmShipRmb(S.prc.weightG);
        S.prc.price = (sInfo0 && sInfo0.price > 5) ? Number(sInfo0.price) : (S.site === 'CA' ? 27.99 : 19.99);
      }

      const q = (S.prc.q || '').trim().toLowerCase();
      const prcSortKey = function (it) {
        const c = String(it.code || '').toUpperCase();
        const m = c.match(/^([A-Z]+)(\d+)$/);
        if (!m) return [9, 99999999, c];
        const grp = m[1] === 'HM' ? 0 : m[1] === 'IG' ? 1 : 2;
        const tailStr = m[2].replace(/^[12]0+/, '') || m[2];
        const series = m[2].charAt(0) === '2' ? 1 : 0;
        return [grp * 10 + series, Number(tailStr) || Number(m[2]), c];
      };
      const fil = cat.filter(function (it) {
        if (S.prc.scope === 'new' && !it.isNew) return false;
        if (S.prc.scope === 'multi' && it.variantCount <= 1) return false;
        if (S.prc.scope === 'unlisted' && (S.site === 'CA' ? it.ca : it.us)) return false;
        return !q || (it.code + ' ' + it.shortNum + ' ' + it.pickSku + ' ' + it.cnName + ' ' + it.seasonName + ' ' + (it.variants || []).map(function (v) { return v.sku; }).join(' ')).toLowerCase().indexOf(q) !== -1;
      }).sort(function (a, b) {
        const ka = prcSortKey(a), kb = prcSortKey(b);
        const cmp = (ka[0] - kb[0]) || (ka[1] - kb[1]) || ka[2].localeCompare(kb[2]);
        return S.prc.sort === 'num_desc' ? -cmp : cmp;
      });

      const sel = fil.find(function (x) { return x.code === S.prc.code; }) || fil[0] || cat[0];
      const sInfo = S.site === 'CA' ? sel.ca : sel.us;
      const multiCnt = cat.filter(function (x) { return x.variantCount > 1; }).length;
      const newCnt = cat.filter(function (x) { return x.isNew; }).length;
      const isFbm = S.prc.fulfill === 'fbm';

      // Top Control & Global Rate Bar (FX USD=6.7, CAD=4.8 + FBA & FBM global rates!)
      const topBar = '<div class="card" style="padding:10px 12px;display:flex;flex-direction:column;gap:8px">'
        + '<div class="row-b"><div class="pills">'
        + '<button class="pill ' + (S.prc.scope === 'all' ? 'on' : '') + '" onclick="S.prc.scope=\'all\';render()">全部编号 (' + cat.length + ')</button>'
        + '<button class="pill ' + (S.prc.scope === 'new' ? 'on-ac' : '') + '" onclick="S.prc.scope=\'new\';render()">🆕 新品/高编号(≥110 &amp; IG · ' + newCnt + ')</button>'
        + '<button class="pill ' + (S.prc.scope === 'multi' ? 'on-ac' : '') + '" onclick="S.prc.scope=\'multi\';render()">📦 多后缀取最高/_ZUHE (' + multiCnt + ')</button>'
        + '<button class="pill ' + (S.prc.scope === 'unlisted' ? 'on' : '') + '" onclick="S.prc.scope=\'unlisted\';render()">🌱 未上架/筹备款</button>'
        + '</div><div class="row-w">'
        + '<button class="btn btn-sm" onclick="S.prc.sort=(S.prc.sort===\'num_asc\'?\'num_desc\':\'num_asc\');render()">' + (S.prc.sort === 'num_asc' ? ('🔢 编号升序 (' + cat.length + '款)') : ('🆕 最新编号在前 (' + cat.length + '款)')) + '</button>'
        + '<input data-fk="prc_q" class="ctl" style="width:175px;padding:4px 8px" value="' + esc(S.prc.q) + '" oninput="onSearchInp(function(){S.prc.q=event.target.value})" oncompositionend="window._ime=false;S.prc.q=this.value;render()" placeholder="搜编号/中文名，如 116 / 青蛙..." />'
        + '<button class="btn btn-sm btn-p" onclick="expPricingCsv()">⬇ 导出测算CSV</button>'
        + '</div></div>'
        + '<div class="row-w" style="gap:7px;padding-top:7px;border-top:1px solid var(--line);font-size:11.5px">'
        + '<span class="b" style="white-space:nowrap">参数(' + curLabel + ')：</span>'
        + '<label class="sub row-w" style="gap:3px">汇率<input data-fk="prc_fx" class="ctl tnum" style="width:44px;padding:2px 5px;font-size:11.5px" type="text" inputmode="decimal" value="' + esc(prcDisp('fxRmb')) + '" oninput="setPrcNum(\'fxRmb\',this.value)" onblur="blurPrcNum(\'fxRmb\')" /></label>'
        + '<label class="sub row-w" style="gap:3px">海运¥/kg<input data-fk="prc_sea" class="ctl tnum" style="width:40px;padding:2px 5px;font-size:11.5px" type="text" inputmode="decimal" value="' + esc(prcDisp('seaPerKg')) + '" oninput="setPrcNum(\'seaPerKg\',this.value)" onblur="blurPrcNum(\'seaPerKg\')" /></label>'
        + '<label class="sub row-w" style="gap:3px">空运¥/kg<input data-fk="prc_air" class="ctl tnum" style="width:40px;padding:2px 5px;font-size:11.5px" type="text" inputmode="decimal" value="' + esc(prcDisp('airPerKg')) + '" oninput="setPrcNum(\'airPerKg\',this.value)" onblur="blurPrcNum(\'airPerKg\')" /></label>'
        + '<label class="sub row-w" style="gap:3px">FBM¥/kg<input data-fk="prc_fbm_kg" class="ctl tnum" style="width:40px;padding:2px 5px;font-size:11.5px" type="text" inputmode="decimal" value="' + esc(prcDisp('fbmPerKg')) + '" oninput="setPrcNum(\'fbmPerKg\',this.value)" onblur="blurPrcNum(\'fbmPerKg\')" /></label>'
        + '<label class="sub row-w" style="gap:3px">挂号¥<input data-fk="prc_fbm_reg" class="ctl tnum" style="width:38px;padding:2px 5px;font-size:11.5px" type="text" inputmode="decimal" value="' + esc(prcDisp('fbmRegRmb')) + '" oninput="setPrcNum(\'fbmRegRmb\',this.value)" onblur="blurPrcNum(\'fbmRegRmb\')" /></label>'
        + '<label class="sub row-w" style="gap:3px">佣金%<input data-fk="prc_comm" class="ctl tnum" style="width:38px;padding:2px 5px;font-size:11.5px" type="text" inputmode="decimal" value="' + esc(prcDisp('commPct')) + '" oninput="setPrcNum(\'commPct\',this.value)" onblur="blurPrcNum(\'commPct\')" /></label>'
        + '<label class="sub row-w" style="gap:3px">TACoS%<input data-fk="prc_tacos" class="ctl tnum" style="width:38px;padding:2px 5px;font-size:11.5px" type="text" inputmode="decimal" value="' + esc(prcDisp('tacosPct')) + '" oninput="setPrcNum(\'tacosPct\',this.value)" onblur="blurPrcNum(\'tacosPct\')" /></label>'
        + '<label class="sub row-w" style="gap:3px">退货%<input data-fk="prc_ret" class="ctl tnum" style="width:36px;padding:2px 5px;font-size:11.5px" type="text" inputmode="decimal" value="' + esc(prcDisp('retPct')) + '" oninput="setPrcNum(\'retPct\',this.value)" onblur="blurPrcNum(\'retPct\')" /></label>'
        + '<label class="sub row-w" style="gap:3px">Coupon%<input data-fk="prc_coup" class="ctl tnum" style="width:36px;padding:2px 5px;font-size:11.5px" type="text" inputmode="decimal" value="' + esc(prcDisp('couponPct')) + '" oninput="setPrcNum(\'couponPct\',this.value)" onblur="blurPrcNum(\'couponPct\')" /></label>'
        + '</div></div>';

      // Left Column: Numeric-Sorted Product List
      const leftList = '<div class="card alist" style="max-height:740px"><div class="ascroll">'
        + (fil.map(function (it) {
          const on = it.code === sel.code;
          const si = S.site === 'CA' ? it.ca : it.us;
          const asin = (si && si.asin) || (it.us && it.us.asin) || '';
          const hasImg = (si && si.hasImg) || (it.us && it.us.hasImg);
          return '<div class="ai ' + (on ? 'on' : '') + '" onclick="selectPricingModel(\'' + it.code + '\')">'
            + skuImgT(asin, it.picUrl, 38, it.shortNum, it.code + ' · ' + (it.cnName || it.seasonName))
            + '<div style="flex:1;min-width:0">'
            + '<div class="row-b" style="gap:4px"><span class="b" style="font-size:12.5px">' + esc(it.code) + (it.variantCount > 1 ? (' <span class="tag tag-ac" style="padding:0 5px;font-size:10px">取_' + esc(it.pickSuffix) + '</span>') : '') + '</span><span class="tnum b td" style="font-size:12.5px">¥' + it.cgPriceRmb.toFixed(2) + '</span></div>'
            + '<div class="sub" style="font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:2px">' + esc(it.cnName || it.seasonName) + '</div>'
            + '<div class="row-b sub" style="font-size:10.5px;margin-top:1px"><span>' + it.weightG + 'g · ' + it.variantCount + '后缀</span><span class="tnum">' + (si && si.price > 0 ? ('现售 ' + fM(si.price, sym)) : '<b class="tt">新品待定价</b>') + '</span></div>'
            + '</div></div>';
        }).join('') || '<div class="empty">无匹配产品编号</div>') + '</div></div>';

      // Right Column: Both FBA & FBM Math computed simultaneously for instant side-by-side comparison!
      const fx = Math.max(1, Number(S.prc.fxRmb) || fxDefForSite(S.site));
      const price = Math.max(0.01, Number(S.prc.price) || 0);
      const cgRmb = Math.max(0, Number(S.prc.cgRmb) || 0);
      const pur = cgRmb / fx;
      const log = Math.max(0, Number(S.prc.logVal) || 0);
      const fba = Math.max(0, Number(S.prc.fbaVal) || 0);
      const fbmShipRmb = Math.max(0, Number(S.prc.fbmShipRmb) || 0);
      const fbmPackRmb = Math.max(0, Number(S.prc.fbmPackRmb) || 0);
      const fbmShipUsd = fbmShipRmb / fx;
      const fbmPackUsd = fbmPackRmb / fx;

      const commPct = Math.max(0, Number(S.prc.commPct) || 0);
      const tacosPct = Math.max(0, Number(S.prc.tacosPct) || 0);
      const retPct = Math.max(0, Number(S.prc.retPct) || 0);
      const couponPct = Math.max(0, Number(S.prc.couponPct) || 0);

      const commFee = price * commPct / 100;
      const adFee = price * tacosPct / 100;
      const retFee = price * retPct / 100;
      const couponFee = price * couponPct / 100;
      const varRate = (commPct + tacosPct + retPct + couponPct) / 100;

      // FBA metrics
      const fixedFba = pur + log + fba;
      const fbaNet = price - fixedFba - commFee - adFee - retFee - couponFee;
      const fbaMargin = price > 0 ? (fbaNet / price * 100) : 0;
      const fbaBE = (1 - varRate) > 0.05 ? (fixedFba / (1 - varRate)) : 0;
      const fbaMaxAcos = price > 0 ? Math.max(0, ((price - fixedFba - commFee - retFee - couponFee) / price) * 100) : 0;

      // FBM metrics (No head freight, No FBA fee; has direct international shipping + packaging!)
      const fixedFbm = pur + fbmShipUsd + fbmPackUsd;
      const fbmNet = price - fixedFbm - commFee - adFee - retFee - couponFee;
      const fbmMargin = price > 0 ? (fbmNet / price * 100) : 0;
      const fbmBE = (1 - varRate) > 0.05 ? (fixedFbm / (1 - varRate)) : 0;
      const fbmMaxAcos = price > 0 ? Math.max(0, ((price - fixedFbm - commFee - retFee - couponFee) / price) * 100) : 0;

      const fixedCost = isFbm ? fixedFbm : fixedFba;
      const netProfit = isFbm ? fbmNet : fbaNet;
      const netMargin = isFbm ? fbmMargin : fbaMargin;
      const breakEvenPrice = isFbm ? fbmBE : fbaBE;
      const maxAcos = isFbm ? fbmMaxAcos : fbaMaxAcos;

      const selAsin = (sInfo && sInfo.asin) || (sel.us && sel.us.asin) || '';
      const selHasImg = (sInfo && sInfo.hasImg) || (sel.us && sel.us.hasImg);

      const variantsHtml = '<div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--line)">'
        + '<div class="sub b" style="margin-bottom:6px">该编号【' + esc(sel.code) + '】在领星共有 ' + sel.variantCount + ' 个后缀（默认自动取最高价/_ZUHE，点芯片可切换对比）：</div>'
        + '<div class="row-w" style="gap:6px">'
        + (sel.variants || []).map(function (v) {
          const isCur = v.sku === S.prc.sku;
          const isBest = v.sku === sel.pickSku;
          return '<button class="pill ' + (isCur ? 'on-ac' : '') + '" onclick="selectPricingModel(\'' + sel.code + '\',\'' + jsq(v.sku) + '\')">'
            + (isCur ? '✓ ' : '') + '<b>' + esc(v.sku) + '</b> <span class="pcnt">¥' + v.cgPrice.toFixed(2) + ' · ' + (v.weightG || '-') + 'g' + (isBest ? ' · 最高/主取' : '') + '</span></button>';
        }).join('') + '</div></div>';

      // FBA vs FBM Side-by-Side Comparison Strip
      const diffFbaVsFbm = fbaNet - fbmNet;
      const cmpStrip = '<div class="g2">'
        + '<div class="stat-box" style="cursor:pointer;border:2px solid ' + (!isFbm ? 'var(--ac)' : 'var(--line)') + ';background:' + (!isFbm ? 'var(--ac-soft)' : 'var(--subtle)') + '" onclick="S.prc.fulfill=\'fba\';render()">'
        + '<div class="row-b"><span class="b" style="font-size:13px">📦 FBA 配送测算 ' + (!isFbm ? '<span class="tag tag-ac">当前查看</span>' : '') + '</span><span class="sub">头程 ' + fM(log, sym) + ' + FBA ' + fM(fba, sym) + '</span></div>'
        + '<div class="row-b" style="margin-top:6px"><span class="v tnum ' + (fbaMargin >= 20 ? 'tok' : fbaMargin >= 10 ? 'tw' : 'td') + '">' + fM(fbaNet, sym) + ' <span style="font-size:13px">(' + fbaMargin.toFixed(1) + '%)</span></span><span class="sub tnum">底价 ' + fM(fbaBE, sym) + '</span></div></div>'
        + '<div class="stat-box" style="cursor:pointer;border:2px solid ' + (isFbm ? 'var(--ac)' : 'var(--line)') + ';background:' + (isFbm ? 'var(--ac-soft)' : 'var(--subtle)') + '" onclick="S.prc.fulfill=\'fbm\';render()">'
        + '<div class="row-b"><span class="b" style="font-size:13px">✈️ FBM 自发货测算 ' + (isFbm ? '<span class="tag tag-ac">当前查看</span>' : '') + '</span><span class="sub">直发 ¥' + fbmShipRmb.toFixed(1) + ' + 包材 ¥' + fbmPackRmb.toFixed(1) + ' (' + fM(fbmShipUsd + fbmPackUsd, sym) + ')</span></div>'
        + '<div class="row-b" style="margin-top:6px"><span class="v tnum ' + (fbmMargin >= 20 ? 'tok' : fbmMargin >= 10 ? 'tw' : 'td') + '">' + fM(fbmNet, sym) + ' <span style="font-size:13px">(' + fbmMargin.toFixed(1) + '%)</span></span><span class="sub tnum">底价 ' + fM(fbmBE, sym) + ' · ' + (diffFbaVsFbm >= 0 ? ('FBA多赚 ' + fM(diffFbaVsFbm, sym)) : ('FBM多赚 ' + fM(-diffFbaVsFbm, sym))) + '</span></div></div>'
        + '</div>';

      const quickPrices = S.site === 'CA' ? [19.99, 24.99, 27.99, 29.99, 34.99, 39.99] : [14.99, 16.99, 18.99, 19.99, 22.99, 24.99, 29.99];
      const segs = isFbm
        ? [['采购', pur, '#3B82F6'], ['FBM直发运费', fbmShipUsd, '#6366F1'], ['包装费', fbmPackUsd, '#8B5CF6'], ['佣金', commFee, '#F59E0B'], ['广告', adFee, '#EF4444'], ['退货/券', retFee + couponFee, '#94A3B8'], ['净利', Math.max(0, netProfit), '#067647']]
        : [['采购', pur, '#3B82F6'], ['头程', log, '#6366F1'], ['FBA费', fba, '#8B5CF6'], ['佣金', commFee, '#F59E0B'], ['广告', adFee, '#EF4444'], ['退货/券', retFee + couponFee, '#94A3B8'], ['净利', Math.max(0, netProfit), '#067647']];

      const barHtml = '<div style="display:flex;height:13px;border-radius:7px;overflow:hidden;background:#EFECE4;margin:6px 0 5px">'
        + segs.map(function (s) {
          const pct = price > 0 ? Math.max(0, Math.min(100, s[1] / price * 100)) : 0;
          return pct > 0.4 ? '<div style="width:' + pct.toFixed(1) + '%;background:' + s[2] + '" title="' + s[0] + ' ' + fM(s[1], sym) + ' (' + pct.toFixed(1) + '%)"></div>' : '';
        }).join('') + '</div>'
        + '<div class="row-w sub" style="font-size:11px;gap:10px">'
        + segs.map(function (s) { return '<span><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:' + s[2] + ';margin-right:3px"></i>' + s[0] + ' ' + fM(s[1], sym) + '</span>'; }).join('')
        + '</div>';

      const costInputs = isFbm
        ? ('<div class="g4">'
          + '<div><div class="sub b" style="margin-bottom:4px">FBM 计划售价 (' + sym + ')</div><input data-fk="prc_price" class="ctl tnum" style="width:100%;font-size:15px;font-weight:800" type="text" inputmode="decimal" value="' + esc(prcDisp('price')) + '" oninput="setPrcNum(\'price\',this.value)" onblur="blurPrcNum(\'price\')" /></div>'
          + '<div><div class="sub b" style="margin-bottom:4px">采购成本 (¥ → ' + fM(pur, sym) + ')</div><input data-fk="prc_cg" class="ctl tnum" style="width:100%" type="text" inputmode="decimal" value="' + esc(prcDisp('cgRmb')) + '" oninput="setPrcNum(\'cgRmb\',this.value)" onblur="blurPrcNum(\'cgRmb\')" /></div>'
          + '<div><div class="row-b" style="margin-bottom:4px"><span class="sub b">FBM直发运费(¥ → ' + fM(fbmShipUsd, sym) + ')</span><button class="pill" style="padding:0 5px;font-size:10px" onclick="setPrcNum(\'fbmShipRmb\',calcFbmShipRmb(S.prc.weightG),true)">按重算</button></div><input data-fk="prc_fbm_ship" class="ctl tnum" style="width:100%" type="text" inputmode="decimal" value="' + esc(prcDisp('fbmShipRmb')) + '" oninput="setPrcNum(\'fbmShipRmb\',this.value)" onblur="blurPrcNum(\'fbmShipRmb\')" /></div>'
          + '<div><div class="sub b" style="margin-bottom:4px">FBM包装/杂费 (¥ → ' + fM(fbmPackUsd, sym) + ')</div><input data-fk="prc_fbm_pack" class="ctl tnum" style="width:100%" type="text" inputmode="decimal" value="' + esc(prcDisp('fbmPackRmb')) + '" oninput="setPrcNum(\'fbmPackRmb\',this.value)" onblur="blurPrcNum(\'fbmPackRmb\')" /></div>'
          + '</div>')
        : ('<div class="g4">'
          + '<div><div class="sub b" style="margin-bottom:4px">FBA 计划售价 (' + sym + ')</div><input data-fk="prc_price" class="ctl tnum" style="width:100%;font-size:15px;font-weight:800" type="text" inputmode="decimal" value="' + esc(prcDisp('price')) + '" oninput="setPrcNum(\'price\',this.value)" onblur="blurPrcNum(\'price\')" /></div>'
          + '<div><div class="sub b" style="margin-bottom:4px">采购成本 (¥ → ' + fM(pur, sym) + ')</div><input data-fk="prc_cg" class="ctl tnum" style="width:100%" type="text" inputmode="decimal" value="' + esc(prcDisp('cgRmb')) + '" oninput="setPrcNum(\'cgRmb\',this.value)" onblur="blurPrcNum(\'cgRmb\')" /></div>'
          + '<div><div class="row-b" style="margin-bottom:4px"><span class="sub b">头程 (' + sym + ')</span><span class="row-w" style="gap:3px"><button class="pill ' + (S.prc.mode === 'sea' ? 'on-ac' : '') + '" style="padding:0 5px;font-size:10px" onclick="setPrcLogMode(\'sea\')">海运</button><button class="pill ' + (S.prc.mode === 'air' ? 'on-ac' : '') + '" style="padding:0 5px;font-size:10px" onclick="setPrcLogMode(\'air\')">空运</button>' + (sInfo && sInfo.log > 0 ? '<button class="pill ' + (S.prc.mode === 'real' ? 'on-ac' : '') + '" style="padding:0 5px;font-size:10px" onclick="setPrcLogMode(\'real\')">实测</button>' : '') + '</span></div><input data-fk="prc_log" class="ctl tnum" style="width:100%" type="text" inputmode="decimal" value="' + esc(prcDisp('logVal')) + '" oninput="setPrcNum(\'logVal\',this.value)" onblur="blurPrcNum(\'logVal\')" /></div>'
          + '<div><div class="sub b" style="margin-bottom:4px">FBA 配送费 (' + sym + (sInfo && sInfo.fba > 0 ? ' · 实测' : ' · 按重估') + ')</div><input data-fk="prc_fba" class="ctl tnum" style="width:100%" type="text" inputmode="decimal" value="' + esc(prcDisp('fbaVal')) + '" oninput="setPrcNum(\'fbaVal\',this.value)" onblur="blurPrcNum(\'fbaVal\')" /></div>'
          + '</div>');

      const targets = [15, 20, 25, 30, 35, 40];
      const rightPanel = '<div class="stack">'
        + '<div class="card c-pad"><div class="row-b"><div class="row-w" style="gap:12px">'
        + skuImgT(selAsin, sel.picUrl, 56, sel.shortNum, sel.code + ' · ' + (sel.cnName || sel.seasonName))
        + '<div><div class="b" style="font-size:16px">' + esc(sel.code) + ' · <span class="tt">' + esc(S.prc.sku) + '</span> <span class="tag tag-ac">' + esc(sel.seasonName) + '</span></div>'
        + '<div class="sub" style="margin-top:3px">' + esc(sel.cnName) + '</div>'
        + '<div class="sub" style="margin-top:3px">毛重 <b>' + S.prc.weightG + 'g</b>' + (sel.dims ? (' · 尺寸 ' + esc(sel.dims) + 'cm') : '') + (sInfo ? (' · ' + S.site + ' 现售 <b>' + fM(sInfo.price, sym) + '</b> · 实测FBA ' + fM(sInfo.fba, sym) + ' · 30d订单毛利 ' + sInfo.om30 + '%') : ' · 暂未上架或无30d销量') + '</div></div></div>'
        + '<button class="btn btn-sm btn-ghost" onclick="selectPricingModel(\'' + sel.code + '\')">↺ 重置默认最高价</button></div>'
        + variantsHtml + '</div>'
        + '<div class="card c-pad stack">'
        + cmpStrip
        + '<div class="g4">'
        + '<div class="stat-box"><div class="l">' + (isFbm ? 'FBM' : 'FBA') + ' 预计单件净利</div><div class="v tnum ' + (netProfit >= 4 ? 'tok' : netProfit > 0 ? 'tw' : 'td') + '">' + fM(netProfit, sym) + '</div></div>'
        + '<div class="stat-box"><div class="l">' + (isFbm ? 'FBM' : 'FBA') + ' 预计净利率</div><div class="v tnum ' + (netMargin >= 20 ? 'tok' : netMargin >= 10 ? 'tw' : 'td') + '">' + netMargin.toFixed(1) + '%</div></div>'
        + '<div class="stat-box"><div class="l">0% 盈亏平衡底价</div><div class="v tnum td">' + (breakEvenPrice > 0 ? fM(breakEvenPrice, sym) : '-') + '</div></div>'
        + '<div class="stat-box"><div class="l">最大可承受 ACoS</div><div class="v tnum tt">' + maxAcos.toFixed(1) + '%</div></div>'
        + '</div>'
        + costInputs
        + '<div class="row-w" style="gap:5px"><span class="sub">快捷试价：</span>' + quickPrices.map(function (qp) {
          return '<button class="pill ' + (Math.abs(price - qp) < 0.05 ? 'on-ac' : '') + '" style="padding:2px 8px;font-size:11.5px" onclick="setPrcNum(\'price\',' + qp + ',true)">' + sym + qp + '</button>';
        }).join('') + '</div>'
        + barHtml
        + '<div class="tw"><table class="ct"><thead><tr><th>目标净利率 (' + (isFbm ? 'FBM' : 'FBA') + ')</th><th>理论底价</th><th>建议 .99 定价</th><th>对应单件净利</th><th>vs 现售价</th><th>套用</th></tr></thead><tbody>'
        + targets.map(function (tg) {
          const denom = 1 - varRate - tg / 100;
          if (denom <= 0.03) return '<tr><td class="b">' + tg + '%</td><td colspan="5" class="sub">当前费用占比过高无法达到</td></tr>';
          const exactP = fixedCost / denom;
          const niceP = Math.ceil(exactP) - 0.01 < exactP ? (Math.ceil(exactP) + 0.99) : (Math.ceil(exactP) - 0.01);
          const niceNet = niceP * (1 - varRate) - fixedCost;
          let cmp = '<span class="tag tag-n">待上架定价</span>';
          if (sInfo && sInfo.price > 0) {
            const diff = niceP - sInfo.price;
            cmp = diff > 0.5 ? ('<span class="tag tag-wn">需提价 +' + fM(diff, sym) + '</span>') : diff < -0.5 ? ('<span class="tag tag-ok">低于现价 ' + fM(diff, sym) + '</span>') : '<span class="tag tag-ac">接近现价</span>';
          }
          return '<tr><td class="b tnum">' + tg + '%</td><td class="tnum sub">' + fM(exactP, sym) + '</td><td class="tnum b tt">' + fM(niceP, sym) + '</td><td class="tnum tok b">' + fM(niceNet, sym) + '</td><td>' + cmp + '</td>'
            + '<td><button class="btn btn-sm" onclick="setPrcNum(\'price\',' + niceP.toFixed(2) + ',true)">套用</button></td></tr>';
        }).join('') + '</tbody></table></div></div></div>';

      // Bottom Full-Width Batch Pricing Matrix (Numeric Order · FBA + FBM!)
      const batchRows = fil.map(function (it) { return { it: it, m: calcRowPricing(it) }; });
      window._prcBatchRows = batchRows;
      const batchTbl = '<div class="card" style="overflow:hidden"><div class="c-head"><h2>📋 全量产品定价测算速查表（按数字编号排序 · 共 ' + batchRows.length + ' 款 · 多后缀自动取 _ZUHE 最高价）</h2><span class="sub">汇率 ' + S.prc.fxRmb + ' · ' + (S.prc.mode === 'air' ? '空运' : '海运') + ' · FBM ¥' + S.prc.fbmPerKg + '/kg+¥' + S.prc.fbmRegRmb + ' · TACoS ' + S.prc.tacosPct + '%</span></div>'
        + '<div class="tw" style="max-height:460px"><table class="ct"><thead><tr><th>编号</th><th>取值后缀 (最高价)</th><th>中文品名 / 季节</th><th>最高采购(¥)</th><th>毛重 / FBM运费</th><th>FBA费</th><th>现售价 / 净利率</th><th>FBA 20%</th><th>FBA 25%</th><th>FBA 30%</th><th>FBM 25%</th></tr></thead><tbody>'
        + batchRows.map(function (r) {
          const it = r.it, m = r.m;
          return '<tr style="cursor:pointer" onclick="selectPricingModel(\'' + it.code + '\')">'
            + '<td class="b tnum">' + esc(it.code) + '</td>'
            + '<td><span class="b">' + esc(it.pickSku) + '</span>' + (it.variantCount > 1 ? (' <span class="tag tag-ac">' + it.variantCount + '后缀</span>') : '') + '</td>'
            + '<td style="max-width:220px"><div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(it.cnName) + '</div><div class="sub">' + esc(it.seasonName) + '</div></td>'
            + '<td class="tnum b td">¥' + it.cgPriceRmb.toFixed(2) + '<div class="sub">' + fM(m.pur, sym) + '</div></td>'
            + '<td class="tnum">' + it.weightG + 'g<div class="sub">FBM ¥' + m.fbmShipRmb.toFixed(1) + '</div></td>'
            + '<td class="tnum">' + fM(m.fba, sym) + '</td>'
            + '<td class="tnum">' + (m.curP > 0 ? ('<b>' + fM(m.curP, sym) + '</b><div class="' + (m.curMargin >= 20 ? 'tok' : m.curMargin >= 10 ? 'tw' : 'td') + '">' + m.curMargin.toFixed(1) + '%</div>') : '<span class="tag tag-in">未售新品</span>') + '</td>'
            + '<td class="tnum b">' + fM(m.p20, sym) + '</td>'
            + '<td class="tnum b tt">' + fM(m.p25, sym) + '</td>'
            + '<td class="tnum b tok">' + fM(m.p30, sym) + '</td>'
            + '<td class="tnum b" style="color:#6366F1">' + fM(m.fbm25, sym) + '</td></tr>';
        }).join('') + '</tbody></table></div></div>';

      return '<div class="stack">' + topBar + '<div class="md">' + leftList + rightPanel + '</div>' + batchTbl + '</div>';
    }

