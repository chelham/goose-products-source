    // ==================== 10. ANNUAL GOAL PROGRESS (车翠婷 2026/2027) ====================
    function fWan(v) {
      const n = Number(v || 0);
      return (n < 0 ? '-' : '') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    function fRmb0(v) {
      const n = Number(v || 0);
      return (n < 0 ? '-¥' : '¥') + Math.round(Math.abs(n)).toLocaleString('en-US');
    }

    async function loadGoalsSummary(year, silent) {
      const y = Number(year || S.goals.year || 2026);
      S.goals.year = y;
      S.goals.error = '';
      if (!silent) { S.goals.loading = true; render(); }
      try {
        const res = await fetch('/api/goals/summary?year=' + y);
        const raw = await res.text();
        let json = null;
        try { json = raw ? JSON.parse(raw) : null; } catch (e) { json = null; }
        if (!res.ok || !json || !json.ok) {
          throw new Error((json && json.error) || ('服务返回异常 (HTTP ' + res.status + ')'));
        }
        S.goals.data = json;
        S.goals.error = '';
      } catch (err) {
        S.goals.error = String((err && err.message) || err || '加载失败');
        if (!silent) toast('加载年度目标失败：' + S.goals.error);
      } finally {
        S.goals.loading = false;
        if (!silent || S.tab === 'goals') render();
      }
    }

    async function syncGoalsLingxing(monthsArr, onlyUnsettled) {
      if (S.goals.syncing) return;
      S.goals.syncing = true;
      render();
      toast('⏳ 正在拉取领星订单利润并按 SKU 真实毛重扣减 FBM 运费...');
      try {
        const res = await fetch('/api/goals/sync-lingxing', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            year: S.goals.year,
            months: Array.isArray(monthsArr) ? monthsArr : null,
            onlyUnsettled: onlyUnsettled !== false,
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error || (json.errors && json.errors[0] && json.errors[0].error) || '同步失败');
        if (json.summary) S.goals.data = json.summary;
        const cnt = (json.synced || []).length;
        toast(cnt > 0 ? ('✅ 已更新 ' + cnt + ' 个月份的领星订单利润并扣减 FBM 运费') : 'ℹ️ 当前年度暂无需要拉取的未发月份');
      } catch (err) {
        toast('拉取领星订单利润失败：' + (err.message || err));
      } finally {
        S.goals.syncing = false;
        render();
      }
    }

    function openGoalUpload(forceYm) {
      S.goals.uploadYm = forceYm || '';
      const inp = document.getElementById('goalFileInp');
      if (inp) {
        inp.value = '';
        inp.click();
      }
    }

    function fileToBase64(file) {
      return new Promise(function (resolve, reject) {
        const reader = new FileReader();
        reader.onload = function () {
          const s = String(reader.result || '');
          const idx = s.indexOf(',');
          resolve(idx >= 0 ? s.slice(idx + 1) : s);
        };
        reader.onerror = function () { reject(new Error('读取文件失败')); };
        reader.readAsDataURL(file);
      });
    }

    async function handleGoalFiles(fileList) {
      const files = Array.from(fileList || []);
      if (!files.length) return;
      toast('⏳ 正在解析 ' + files.length + ' 个业绩 Excel 文件...');
      const allRecords = [];
      const allWarnings = [];
      const fileReports = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        try {
          const b64 = await fileToBase64(f);
          const res = await fetch('/api/goals/parse-excel', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              base64: b64,
              fileName: f.name,
              year: S.goals.year,
              forceYm: files.length === 1 ? (S.goals.uploadYm || '') : '',
              commit: false,
            }),
          });
          const json = await res.json();
          if (!res.ok || !json.ok) throw new Error(json.error || '解析失败');
          if (json.records && json.records.length) {
            json.records.forEach(function (r) { allRecords.push(r); });
            fileReports.push({ fileName: f.name, status: 'matched', months: json.records.map(function (r) { return r.ym; }) });
          } else {
            const msg = (json.warnings && json.warnings[0]) || '未自动识别出月份与销售额/毛利额列';
            allWarnings.push(msg);
            fileReports.push({ fileName: f.name, status: 'unmatched', reason: msg });
          }
        } catch (err) {
          const msg = f.name + ': ' + (err.message || err);
          allWarnings.push(msg);
          fileReports.push({ fileName: f.name, status: 'error', reason: err.message || String(err) });
        }
      }
      S.goals.uploadYm = '';
      S.goals.importPreview = {
        title: '📤 上传业绩 Excel 解析预览（核对无误后点击「确认写入实发业绩」）',
        records: allRecords.sort(function (a, b) { return String(a.ym).localeCompare(String(b.ym)); }),
        fileReports: fileReports,
        warnings: allWarnings,
      };
      render();
      if (allRecords.length) toast('✅ 成功解析 ' + allRecords.length + ' 条月度业绩，请核对后点确认保存');
      else toast('⚠️ 未自动匹配到业绩列，请查看解析提示或手动录入');
    }

    async function scanGoalsDir() {
      if (S.goals.scanning) return;
      const inp = document.getElementById('gcfg_dir');
      const dirPath = (inp ? inp.value : (S.goals.data && S.goals.data.config ? S.goals.data.config.localDir : 'E:\\资料\\业绩')).trim();
      S.goals.scanning = true;
      render();
      toast('📂 正在扫描本地目录：' + dirPath + ' ...');
      try {
        const res = await fetch('/api/goals/scan-dir', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dirPath: dirPath, year: S.goals.year, commit: false }),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error || '扫描失败');
        S.goals.importPreview = {
          title: '📂 本地目录扫描结果（' + json.dirPath + ' · 共扫到 ' + json.totalFiles + ' 个文件）',
          records: json.records || [],
          fileReports: json.fileReports || [],
          warnings: json.warnings || [],
        };
        toast((json.records && json.records.length) ? ('✅ 扫描出 ' + json.records.length + ' 个月份实发业绩，请核对后一键写入') : '⚠️ 目录内未自动匹配到业绩月表，请查看下方文件明细');
      } catch (err) {
        toast('扫描目录失败：' + (err.message || err));
      } finally {
        S.goals.scanning = false;
        render();
      }
    }

    async function commitGoalImport() {
      const prev = S.goals.importPreview;
      if (!prev || !prev.records || !prev.records.length) return;
      const toSave = [];
      prev.records.forEach(function (r, idx) {
        const ck = document.getElementById('gimp_ck_' + idx);
        if (ck && !ck.checked) return;
        const ymEl = document.getElementById('gimp_ym_' + idx);
        const sEl = document.getElementById('gimp_s_' + idx);
        const pEl = document.getElementById('gimp_p_' + idx);
        const cEl = document.getElementById('gimp_c_' + idx);
        const ym = ymEl ? ymEl.value.trim() : r.ym;
        const salesWan = sEl ? Number(sEl.value) : Number(r.salesWan || 0);
        const profitWan = pEl ? Number(pEl.value) : Number(r.grossProfitWan || 0);
        const commRmb = cEl ? Number(cEl.value) : Number(r.commissionRmb || 0);
        if (!/^\d{4}-\d{2}$/.test(ym)) return;
        toSave.push({
          ym: ym,
          salesWan: Number.isFinite(salesWan) ? salesWan : 0,
          grossProfitWan: Number.isFinite(profitWan) ? profitWan : 0,
          commissionRmb: Number.isFinite(commRmb) ? commRmb : 0,
          fbmShipRmb: Number(r.fbmShipRmb || 0),
          volume: Number(r.volume || 0),
          fileName: r.fileName || 'Excel导入',
          sheets: r.sheets || [],
          mode: 'excel',
        });
      });
      if (!toSave.length) { toast('请至少勾选一条有效月份记录'); return; }
      try {
        const res = await fetch('/api/goals/commit-records', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ records: toSave, year: S.goals.year }),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error || '写入失败');
        S.goals.data = json.summary;
        S.goals.importPreview = null;
        render();
        toast('✅ 已成功锁定 ' + json.savedCount + ' 个月份的实发业绩！');
      } catch (err) {
        toast('保存失败：' + (err.message || err));
      }
    }

    async function saveGoalMonthEdit(ym) {
      const sEl = document.getElementById('gm_sales_' + ym);
      const pEl = document.getElementById('gm_prof_' + ym);
      const cEl = document.getElementById('gm_comm_' + ym);
      const nEl = document.getElementById('gm_note_' + ym);
      const salesWan = Number(sEl ? sEl.value : 0);
      const grossProfitWan = Number(pEl ? pEl.value : 0);
      const commissionRmb = Number(cEl ? cEl.value : 0);
      const note = nEl ? nEl.value.trim() : '';
      if (!Number.isFinite(salesWan) || !Number.isFinite(grossProfitWan)) {
        toast('请输入有效的数字');
        return;
      }
      try {
        const res = await fetch('/api/goals/month', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ym: ym,
            year: S.goals.year,
            action: 'save_settlement',
            salesWan: salesWan,
            grossProfitWan: grossProfitWan,
            commissionRmb: Number.isFinite(commissionRmb) ? commissionRmb : 0,
            note: note,
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error || '保存失败');
        S.goals.data = json.summary;
        S.goals.editYm = '';
        render();
        toast('✅ 已保存 ' + ym + ' 实发业绩');
      } catch (err) {
        toast('保存失败：' + (err.message || err));
      }
    }

    async function clearGoalMonth(ym) {
      try {
        const res = await fetch('/api/goals/month', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ym: ym, year: S.goals.year, action: 'clear_settlement' }),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error || '操作失败');
        S.goals.data = json.summary;
        S.goals.editYm = '';
        render();
        toast('↩ ' + ym + ' 已恢复使用领星预估数据');
      } catch (err) {
        toast('操作失败：' + (err.message || err));
      }
    }

    async function saveGoalFbmOverride(ym, clearFlag) {
      const inp = document.getElementById('gfbm_ov_' + ym);
      const noteInp = document.getElementById('gfbm_note_' + ym);
      const val = clearFlag ? '' : (inp ? inp.value.trim() : '');
      if (!clearFlag && (val === '' || !Number.isFinite(Number(val)))) {
        toast('请输入有效的 FBM 实付运费总额（人民币元）');
        return;
      }
      try {
        const res = await fetch('/api/goals/month', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ym: ym,
            year: S.goals.year,
            action: clearFlag ? 'clear_fbm_override' : 'set_fbm_override',
            fbmShipRmb: clearFlag ? '' : Number(val),
            note: noteInp ? noteInp.value.trim() : '实付FBM运费账单',
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error || '保存失败');
        S.goals.data = json.summary;
        render();
        toast(clearFlag ? ('↩ ' + ym + ' 已恢复按 SKU 毛重自动计算 FBM 运费') : ('✅ 已更新 ' + ym + ' FBM 实付运费并重算预估毛利'));
      } catch (err) {
        toast('保存 FBM 运费失败：' + (err.message || err));
      }
    }

    async function saveGoalConfig() {
      const g = function (id) { const el = document.getElementById(id); return el ? el.value : undefined; };
      const ck = function (id) { const el = document.getElementById(id); return el ? el.checked : false; };
      const config = {
        localDir: g('gcfg_dir'),
        commissionLagMonths: Number(g('gcfg_lag')),
        fbmMode: g('gcfg_fbm_mode'),
        fbmUsPerKg: Number(g('gcfg_us_kg')),
        fbmUsRegRmb: Number(g('gcfg_us_reg')),
        fbmCaPerKg: Number(g('gcfg_ca_kg')),
        fbmCaRegRmb: Number(g('gcfg_ca_reg')),
        defaultWeightG: Number(g('gcfg_wt')),
        fbmFixedUsRmb: Number(g('gcfg_fix_us')),
        fbmFixedCaRmb: Number(g('gcfg_fix_ca')),
        usdRate: Number(g('gcfg_usd')),
        cadRate: Number(g('gcfg_cad')),
        deductExistingMfnLog: ck('gcfg_deduct_mfnlog'),
      };
      try {
        const res = await fetch('/api/goals/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ year: S.goals.year, config: config }),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error || '保存设置失败');
        S.goals.data = json.summary;
        S.goals.cfgOpen = false;
        render();
        toast('✅ 已保存 FBM 运费公式与目录配置，并实时重算预估毛利');
      } catch (err) {
        toast('保存配置失败：' + (err.message || err));
      }
    }

    async function saveGoalTargets() {
      const monthlyTargets = {};
      let sumS = 0, sumP = 0;
      for (let m = 1; m <= 12; m++) {
        const sEl = document.getElementById('gt_s_' + m);
        const pEl = document.getElementById('gt_p_' + m);
        const sVal = Number(sEl ? sEl.value : 0) || 0;
        const pVal = Number(pEl ? pEl.value : 0) || 0;
        monthlyTargets[String(m)] = { salesWan: sVal, profitWan: pVal };
        sumS += sVal;
        sumP += pVal;
      }
      const ySales = Number((document.getElementById('gt_year_s') || {}).value) || sumS;
      const yProf = Number((document.getElementById('gt_year_p') || {}).value) || sumP;
      try {
        const res = await fetch('/api/goals/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            year: S.goals.year,
            yearTargets: { salesTargetWan: ySales, profitTargetWan: yProf, monthlyTargets: monthlyTargets },
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error || '保存目标失败');
        S.goals.data = json.summary;
        S.goals.targetEditOpen = false;
        render();
        toast('✅ 已更新 ' + S.goals.year + ' 年度目标拆分');
      } catch (err) {
        toast('保存目标失败：' + (err.message || err));
      }
    }

    // ==================== 10B. REAL-TIME SEASONAL SUPPLY x SALES CYCLE FORECAST (MAX 4 MONTHS) ====================
    const GOAL_SEASON_CYCLES = [
      { id: 'valentine',      name: '情人节',         color: '#BE185D', cycle: '12/15–02/14', peak: '1月峰值',   defMargin: 22, weights: { 12: 0.14, 1: 0.64, 2: 0.22 }, weightsNextYear: { 1: 0.74, 2: 0.26 } },
      { id: 'st_patrick',     name: '圣帕特里克(ST.P)', color: '#15803D', cycle: '01/15–03/15', peak: '2月峰值',   defMargin: 21, weights: { 1: 0.11, 2: 0.65, 3: 0.24 } },
      { id: 'easter',         name: '复活节',         color: '#7C3AED', cycle: '01/25–04/08', peak: '3月峰值',   defMargin: 22, weights: { 1: 0.06, 2: 0.32, 3: 0.58, 4: 0.04 } },
      { id: 'spring',         name: '春季 / 春季派对', color: '#0D9488', cycle: '02/01–05/25', peak: '3–4月峰值', defMargin: 20, weights: { 2: 0.15, 3: 0.32, 4: 0.42, 5: 0.11 } },
      { id: 'winter',         name: '冬季',           color: '#0369A1', cycle: '10/25–02/15', peak: '12–1月峰值', defMargin: 22, weights: { 11: 0.21, 12: 0.56, 1: 0.20, 2: 0.03 }, weightsTail: { 1: 0.82, 2: 0.18 } },
      { id: 'evergreen',      name: '四季常青',       color: '#0F766E', cycle: '全年周转(限4月)', peak: '按4月周转', defMargin: 16, isEvergreen: true, weights: {} },
      { id: 'patriotic',      name: '独立日 / 爱国日', color: '#1D4ED8', cycle: '04/15–07/04', peak: '6月峰值',   defMargin: 21, weights: { 4: 0.09, 5: 0.22, 6: 0.63, 7: 0.06 } },
      { id: 'summer',         name: '夏季',           color: '#EA580C', cycle: '03/25–08/20', peak: '5–7月峰值', defMargin: 19, weights: { 4: 0.15, 5: 0.30, 6: 0.26, 7: 0.24, 8: 0.05 } },
      { id: 'back_to_school', name: '开学季',         color: '#CA8A04', cycle: '06/15–09/10', peak: '7–8月峰值', defMargin: 18, weights: { 6: 0.06, 7: 0.42, 8: 0.48, 9: 0.04 } },
      { id: 'fall',           name: '秋季',           color: '#B45309', cycle: '07/20–11/18', peak: '8–9月峰值', defMargin: 20, weights: { 7: 0.08, 8: 0.32, 9: 0.45, 10: 0.10, 11: 0.05 } },
      { id: 'halloween',      name: '万圣节',         color: '#9A3412', cycle: '07/25–10/28', peak: '9–10月峰值', defMargin: 24, weights: { 7: 0.08, 8: 0.19, 9: 0.49, 10: 0.24 } },
      { id: 'thanksgiving',   name: '感恩节',         color: '#92400E', cycle: '09/15–11/25', peak: '10–11月峰值', defMargin: 21, weights: { 9: 0.12, 10: 0.33, 11: 0.55 } },
      { id: 'christmas',      name: '圣诞节',         color: '#B91C1C', cycle: '10/01–12/20', peak: '11月峰值',   defMargin: 24, weights: { 10: 0.14, 11: 0.62, 12: 0.24 } },
      { id: 'new_year',       name: '新年',           color: '#D97706', cycle: '11/15–12/31', peak: '12月峰值',   defMargin: 21, weights: { 11: 0.18, 12: 0.82 } }
    ];

    function getGoalDraftOverrides(g) {
      const yKey = String(g.year);
      if (!S.goals.fcDraftByYear[yKey]) {
        const saved = (g.seasonPlan && g.seasonPlan.overrides) ? JSON.parse(JSON.stringify(g.seasonPlan.overrides)) : {};
        S.goals.fcDraftByYear[yKey] = saved;
        if (g.seasonPlan && g.seasonPlan.scen) S.goals.fcScen = g.seasonPlan.scen;
        if (g.seasonPlan && g.seasonPlan.includeUnassignedIg !== undefined) S.goals.fcIncludeIg = Boolean(g.seasonPlan.includeUnassignedIg);
      }
      return S.goals.fcDraftByYear[yKey];
    }

    function readGoalSeasonDraftFromDom(year) {
      const yKey = String(year);
      const out = Object.assign({}, S.goals.fcDraftByYear[yKey] || {});
      GOAL_SEASON_CYCLES.forEach(function (sc) {
        const addEl = document.getElementById('gfc_add_' + sc.id);
        const stEl = document.getElementById('gfc_st_' + sc.id);
        const prEl = document.getElementById('gfc_pr_' + sc.id);
        const mgEl = document.getElementById('gfc_mg_' + sc.id);
        if (!addEl && !stEl && !prEl && !mgEl) return;
        const entry = Object.assign({}, out[sc.id] || {});
        if (addEl) entry.addQty = Math.max(0, Math.round(Number(addEl.value) || 0));
        if (stEl && stEl.value.trim() !== '') entry.sellThroughPct = Math.max(10, Math.min(100, Number(stEl.value) || 85));
        if (prEl && prEl.value.trim() !== '') entry.avgPriceRmb = Math.max(20, Number(prEl.value) || 120.6);
        if (mgEl && mgEl.value.trim() !== '') entry.marginPct = Math.max(-20, Math.min(60, Number(mgEl.value) || 20));
        out[sc.id] = entry;
      });
      S.goals.fcDraftByYear[yKey] = out;
      return out;
    }

    function applyGoalSeasonInputs() {
      readGoalSeasonDraftFromDom(S.goals.year);
      render();
      toast('✅ 已按最新备货与参数实时重算未来 4 个月预估');
    }

    function resetGoalSeasonAdd() {
      const yKey = String(S.goals.year);
      S.goals.fcDraftByYear[yKey] = {};
      render();
      toast('↩ 已清空追加规划，仅按当前实时备货库存推演');
    }

    async function saveGoalSeasonPlan() {
      const overrides = readGoalSeasonDraftFromDom(S.goals.year);
      try {
        const res = await fetch('/api/goals/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            year: S.goals.year,
            seasonPlan: {
              scen: S.goals.fcScen || 'base',
              includeUnassignedIg: S.goals.fcIncludeIg !== false,
              overrides: overrides,
            },
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error || '保存失败');
        S.goals.data = json.summary;
        S.goals.fcDraftByYear[String(S.goals.year)] = JSON.parse(JSON.stringify(overrides));
        render();
        toast('✅ 已保存 ' + S.goals.year + ' 季节备货联动推演方案');
      } catch (err) {
        toast('保存推演方案失败：' + (err.message || err));
      }
    }

    /**
     * Build real-time seasonal supply x sales-cycle projection for `g.year`.
     * Strictly enforces max 4-month forward forecast horizon from current date!
     */
    function buildGoalSeasonForecast(g) {
      const cfg = g.config || {};
      const usdRate = Number(cfg.usdRate || 6.7);
      const cadRate = Number(cfg.cadRate || 4.8);
      const scen = S.goals.fcScen || 'base';
      const baseSellThrough = scen === 'cons' ? 75 : scen === 'opt' ? 92 : 85;
      const scenMarginDelta = scen === 'cons' ? -3 : scen === 'opt' ? 2 : 0;
      const includeIg = S.goals.fcIncludeIg !== false;
      const overrides = getGoalDraftOverrides(g);

      // Determine current reference date and strict 4-month forward window
      const baseDateStr = (DATA && DATA.baseDate) || todayStr();
      const refD = new Date(baseDateStr + 'T00:00:00Z');
      const curY = refD.getUTCFullYear();
      const curM = refD.getUTCMonth() + 1;
      const curD = refD.getUTCDate();
      const daysInCur = new Date(Date.UTC(curY, curM, 0)).getUTCDate();
      const curRemFrac = Math.max(0, (daysInCur - curD) / daysInCur);

      // Next 4 full months forward from today (e.g. in 2026-12 -> 2027-01, 2027-02, 2027-03, 2027-04)
      const horizonYms = [];
      const horizonMonthsInYear = [];
      const horizonMonthSet = {};
      for (let step = 1; step <= 4; step++) {
        const d = new Date(Date.UTC(curY, curM - 1 + step, 1));
        const hy = d.getUTCFullYear();
        const hm = d.getUTCMonth() + 1;
        const hym = hy + '-' + String(hm).padStart(2, '0');
        horizonYms.push(hym);
        if (hy === g.year) {
          horizonMonthsInYear.push(hm);
          horizonMonthSet[hm] = true;
        }
      }

      // Live supply & real weighted price/margin per season for 车翠婷
      const ledger = (DATA && DATA.inventoryLedger) || [];
      const usProds = (DATA && DATA.us && DATA.us.products) || [];
      const caProds = (DATA && DATA.ca && DATA.ca.products) || [];
      const prodStatsBySea = {};
      const accumProd = function (p, fx) {
        if (!p) return;
        const isCct = p.principal === '车翠婷' || /^CCT/i.test(p.msku || '');
        if (!isCct) return;
        const sid = p.seasonId || 'evergreen';
        if (!prodStatsBySea[sid]) prodStatsBySea[sid] = { revSum: 0, volSum: 0, gpSum: 0, prcSum: 0, prcCnt: 0 };
        const st = prodStatsBySea[sid];
        const v30 = Number(p.w && p.w.d30 ? p.w.d30.vol : 0);
        const amt30 = Number(p.w && p.w.d30 ? p.w.d30.amt : 0) * fx;
        const adj30 = getAdjOrderProfit(p, 'd30');
        const op30 = Number(adj30.op || 0) * fx;
        const prc = Number(p.price || (p.w && p.w.d30 ? p.w.d30.prc : 0) || 0) * fx;
        if (v30 > 0 && amt30 > 0) {
          st.revSum += amt30;
          st.volSum += v30;
          st.gpSum += op30;
        }
        if (prc > 30 && prc < 500) {
          st.prcSum += prc;
          st.prcCnt += 1;
        }
      };
      usProds.forEach(function (p) { accumProd(p, usdRate); });
      caProds.forEach(function (p) { accumProd(p, cadRate); });

      const supplyBySea = {};
      ledger.forEach(function (r) {
        const isCct = r.principal === '车翠婷' || /^CCT/i.test(r.msku || '');
        const isUnassignedIg = includeIg && (!r.principal || r.principal === '未分配') && /^IG/i.test(r.code || '');
        if (!isCct && !isUnassignedIg) return;
        const sid = r.seasonId || 'evergreen';
        if (!supplyBySea[sid]) supplyBySea[sid] = { skus: 0, fbaAvail: 0, fbaInb: 0, localDom: 0, poWait: 0, total: 0 };
        const fbaA = ((r.us && r.us.avail) || 0) + ((r.ca && r.ca.avail) || 0);
        const fbaI = ((r.us && r.us.inb) || 0) + ((r.ca && r.ca.inb) || 0);
        const loc = r.localTotal || 0;
        const wt = r.waitQty || 0;
        const tot = fbaA + fbaI + loc + wt;
        if (tot <= 0) return;
        supplyBySea[sid].skus += 1;
        supplyBySea[sid].fbaAvail += fbaA;
        supplyBySea[sid].fbaInb += fbaI;
        supplyBySea[sid].localDom += loc;
        supplyBySea[sid].poWait += wt;
        supplyBySea[sid].total += tot;
      });

      // Initialize monthly projection buckets (1..12)
      const byMonth = {};
      for (let m = 1; m <= 12; m++) {
        byMonth[m] = {
          month: m,
          inHorizon: Boolean(horizonMonthSet[m]),
          salesWan: 0,
          profitWan: 0,
          units: 0,
          seasons: [],
        };
      }

      const seasonRows = [];
      let totLiveSupply = 0, totAddQty = 0, totHorizonUnits = 0, totHorizonSalesWan = 0, totHorizonProfitWan = 0;

      GOAL_SEASON_CYCLES.forEach(function (sc) {
        const sup = supplyBySea[sc.id] || { skus: 0, fbaAvail: 0, fbaInb: 0, localDom: 0, poWait: 0, total: 0 };
        const ps = prodStatsBySea[sc.id] || null;
        const realAsp = (ps && ps.volSum >= 10) ? Math.round((ps.revSum / ps.volSum) * 10) / 10
          : (ps && ps.prcCnt > 0) ? Math.round((ps.prcSum / ps.prcCnt) * 10) / 10
          : 120.6;
        const boundedAsp = Math.max(70, Math.min(260, realAsp));
        const raw30dMargin = (ps && ps.volSum >= 120 && ps.revSum > 0)
          ? (ps.gpSum / ps.revSum) * 100
          : null;
        // Blend live active-season margin with peak-season baseline so off-season launch PPC doesn't distort peak profit
        const realMargin = raw30dMargin != null
          ? Math.max(15, Math.min(26, Math.round(((raw30dMargin * 0.5) + (sc.defMargin * 0.5)) * 10) / 10))
          : sc.defMargin;

        const ov = overrides[sc.id] || {};
        const addQty = Math.max(0, Math.round(Number(ov.addQty || 0)));
        const sellThroughPct = ov.sellThroughPct != null ? Number(ov.sellThroughPct) : baseSellThrough;
        const avgPriceRmb = ov.avgPriceRmb != null ? Number(ov.avgPriceRmb) : boundedAsp;
        const marginPct = ov.marginPct != null ? Number(ov.marginPct) : Math.max(8, Math.round((realMargin + scenMarginDelta) * 10) / 10);

        // Pick active monthly distribution weights for this season
        let rawWeights = sc.weights || {};
        if (sc.isEvergreen) {
          // Evergreen rotates strictly over the active horizon months (max 4 months, never stretched across 12 months!)
          rawWeights = {};
          const hCount = horizonMonthsInYear.length;
          if (hCount > 0) {
            const wEach = 1 / hCount;
            horizonMonthsInYear.forEach(function (hm) { rawWeights[hm] = wEach; });
          }
        } else if (sc.id === 'valentine' && g.year > curY && sc.weightsNextYear) {
          rawWeights = sc.weightsNextYear;
        } else if (sc.id === 'winter' && g.year > curY && curM >= 11 && sc.weightsTail) {
          rawWeights = sc.weightsTail;
        }

        // Compute share of this season's sales cycle that falls inside the 4-month horizon of g.year
        let horizonWeightSum = 0;
        const horizonDist = [];
        Object.keys(rawWeights).forEach(function (mk) {
          const mo = Number(mk);
          const w = Number(rawWeights[mk] || 0);
          if (w <= 0) return;
          if (horizonMonthSet[mo]) {
            horizonWeightSum += w;
            horizonDist.push({ month: mo, weight: w });
          }
        });
        horizonDist.sort(function (a, b) { return a.month - b.month; });

        const inHorizon = horizonWeightSum >= 0.12;
        const totalStock = sup.total + addQty;
        const fullSeasonSellUnits = Math.round(totalStock * (sellThroughPct / 100));
        // Only book units whose sales cycle falls inside the 4-month horizon!
        const horizonUnits = inHorizon ? Math.round(fullSeasonSellUnits * Math.min(1, horizonWeightSum)) : 0;
        const horizonSalesWan = Math.round(((horizonUnits * avgPriceRmb) / 10000) * 100) / 100;
        const horizonProfitWan = Math.round((horizonSalesWan * (marginPct / 100)) * 100) / 100;

        if (inHorizon) {
          totLiveSupply += sup.total;
          totAddQty += addQty;
          totHorizonUnits += horizonUnits;
          totHorizonSalesWan += horizonSalesWan;
          totHorizonProfitWan += horizonProfitWan;

          if (horizonUnits > 0 && horizonWeightSum > 0) {
            horizonDist.forEach(function (d) {
              const frac = d.weight / horizonWeightSum;
              const u = Math.round(horizonUnits * frac);
              const sW = Math.round((horizonSalesWan * frac) * 100) / 100;
              const pW = Math.round((horizonProfitWan * frac) * 100) / 100;
              const mb = byMonth[d.month];
              mb.units += u;
              mb.salesWan = Math.round((mb.salesWan + sW) * 100) / 100;
              mb.profitWan = Math.round((mb.profitWan + pW) * 100) / 100;
              mb.seasons.push({ id: sc.id, name: sc.name, color: sc.color, units: u, salesWan: sW, profitWan: pW });
            });
          }
        }

        seasonRows.push({
          id: sc.id,
          name: sc.name,
          color: sc.color,
          cycle: sc.cycle,
          peak: sc.peak,
          isEvergreen: Boolean(sc.isEvergreen),
          inHorizon: inHorizon,
          horizonSharePct: Math.round(Math.min(1, horizonWeightSum) * 100),
          skus: sup.skus,
          fbaAvail: sup.fbaAvail,
          fbaInb: sup.fbaInb,
          localDom: sup.localDom,
          poWait: sup.poWait,
          liveSupply: sup.total,
          addQty: addQty,
          totalStock: totalStock,
          sellThroughPct: sellThroughPct,
          avgPriceRmb: avgPriceRmb,
          marginPct: marginPct,
          horizonUnits: horizonUnits,
          horizonSalesWan: horizonSalesWan,
          horizonProfitWan: horizonProfitWan,
          horizonDist: horizonDist,
          rawWeights: rawWeights,
        });
      });

      Object.values(byMonth).forEach(function (mb) {
        mb.seasons.sort(function (a, b) { return b.salesWan - a.salesWan; });
      });

      // Horizon target totals inside g.year
      let horizonTargetSalesWan = 0;
      let horizonTargetProfitWan = 0;
      (g.months || []).forEach(function (m) {
        if (horizonMonthSet[m.month] && m.source === 'empty') {
          horizonTargetSalesWan += Number(m.targetSalesWan || 0);
          horizonTargetProfitWan += Number(m.targetProfitWan || 0);
        }
      });

      totHorizonSalesWan = Math.round(totHorizonSalesWan * 100) / 100;
      totHorizonProfitWan = Math.round(totHorizonProfitWan * 100) / 100;
      const horizonSalesCovPct = horizonTargetSalesWan > 0 ? Math.round((totHorizonSalesWan / horizonTargetSalesWan) * 1000) / 10 : 0;
      const horizonProfitCovPct = horizonTargetProfitWan > 0 ? Math.round((totHorizonProfitWan / horizonTargetProfitWan) * 1000) / 10 : 0;

      // Also compute remaining-month pace estimate for current partial month (e.g. 2026-12 remaining 10 days)
      let curMonthProjAddSalesWan = 0;
      let curMonthProjAddProfitWan = 0;
      if (g.year === curY && curRemFrac > 0.03) {
        const cm = (g.months || []).find(function (x) { return x.month === curM; });
        if (cm && cm.source === 'lingxing_est' && cm.lingxingMeta && cm.lingxingMeta.coveredDays > 0) {
          const remDays = Math.max(0, cm.lingxingMeta.monthDays - cm.lingxingMeta.coveredDays);
          // Dec late-month taper factor (~0.75x of early-Dec peak daily pace after Christmas cutoff)
          const taper = curM === 12 ? 0.72 : 0.95;
          curMonthProjAddSalesWan = Math.round(((cm.salesWan / cm.lingxingMeta.coveredDays) * remDays * taper) * 100) / 100;
          curMonthProjAddProfitWan = Math.round(((cm.finalProfitWan / cm.lingxingMeta.coveredDays) * remDays * taper) * 100) / 100;
        }
      }

      return {
        horizonYms: horizonYms,
        horizonMonthsInYear: horizonMonthsInYear,
        horizonLabel: horizonMonthsInYear.length
          ? (g.year + '年 ' + horizonMonthsInYear[0] + '–' + horizonMonthsInYear[horizonMonthsInYear.length - 1] + '月（未来' + horizonMonthsInYear.length + '个月）')
          : ('未来4个月在 ' + horizonYms[0] + ' ~ ' + horizonYms[horizonYms.length - 1]),
        hasHorizonInYear: horizonMonthsInYear.length > 0,
        totLiveSupply: totLiveSupply,
        totAddQty: totAddQty,
        totHorizonUnits: totHorizonUnits,
        totHorizonSalesWan: totHorizonSalesWan,
        totHorizonProfitWan: totHorizonProfitWan,
        horizonTargetSalesWan: Math.round(horizonTargetSalesWan * 100) / 100,
        horizonTargetProfitWan: Math.round(horizonTargetProfitWan * 100) / 100,
        horizonSalesCovPct: horizonSalesCovPct,
        horizonProfitCovPct: horizonProfitCovPct,
        curMonthProjAddSalesWan: curMonthProjAddSalesWan,
        curMonthProjAddProfitWan: curMonthProjAddProfitWan,
        byMonth: byMonth,
        inHorizonSeasons: seasonRows.filter(function (x) { return x.inHorizon; }).sort(function (a, b) { return b.horizonSalesWan - a.horizonSalesWan || b.liveSupply - a.liveSupply; }),
        beyondSeasons: seasonRows.filter(function (x) { return !x.inHorizon; }).sort(function (a, b) { return b.liveSupply - a.liveSupply; }),
      };
    }

    function rGoals() {
      const gs = S.goals;
      if (!gs.data) {
        if (gs.error) {
          return '<div class="card c-pad empty"><div class="b td">⚠️ 加载年度目标失败：' + esc(gs.error) + '</div><div style="margin-top:10px"><button class="btn btn-p btn-sm" onclick="loadGoalsSummary(' + Number(gs.year || 2026) + ')">🔄 重新加载</button></div></div>';
        }
        if (!gs.loading) setTimeout(function () { loadGoalsSummary(gs.year); }, 0);
        return '<div class="card c-pad empty"><b>⏳ 正在加载车翠婷年度目标进度...</b></div>';
      }
      const g = gs.data;
      const k = g.kpis;
      const cfg = g.config || {};
      const months = g.months || [];
      const sfc = buildGoalSeasonForecast(g);
      const linkFc = gs.linkSeasonFc !== false && sfc.hasHorizonInYear;

      const projSalesTotalWan = Math.round((k.totalSalesWan + (linkFc ? sfc.totHorizonSalesWan : 0)) * 100) / 100;
      const projProfitTotalWan = Math.round((k.totalProfitWan + (linkFc ? sfc.totHorizonProfitWan : 0)) * 100) / 100;
      const projSalesPct = k.salesTargetWan > 0 ? Math.round((projSalesTotalWan / k.salesTargetWan) * 1000) / 10 : 0;
      const projProfitPct = k.profitTargetWan > 0 ? Math.round((projProfitTotalWan / k.profitTargetWan) * 1000) / 10 : 0;

      const salesSettledPct = k.salesTargetWan > 0 ? Math.min(100, (k.settledSalesWan / k.salesTargetWan) * 100) : 0;
      const salesEstPct = k.salesTargetWan > 0 ? Math.min(Math.max(0, 100 - salesSettledPct), (k.estSalesWan / k.salesTargetWan) * 100) : 0;
      const salesStockFcPct = (linkFc && k.salesTargetWan > 0) ? Math.min(Math.max(0, 100 - salesSettledPct - salesEstPct), (sfc.totHorizonSalesWan / k.salesTargetWan) * 100) : 0;
      const profSettledPct = k.profitTargetWan > 0 ? Math.min(100, (k.settledProfitWan / k.profitTargetWan) * 100) : 0;
      const profEstPct = k.profitTargetWan > 0 ? Math.min(Math.max(0, 100 - profSettledPct), (k.estProfitWan / k.profitTargetWan) * 100) : 0;
      const profStockFcPct = (linkFc && k.profitTargetWan > 0) ? Math.min(Math.max(0, 100 - profSettledPct - profEstPct), (sfc.totHorizonProfitWan / k.profitTargetWan) * 100) : 0;

      // Top control bar
      const topBar = '<div class="card c-pad">'
        + '<input type="file" id="goalFileInp" accept=".xlsx,.csv,.tsv" multiple style="display:none" onchange="handleGoalFiles(this.files)" />'
        + '<div class="row-b" style="flex-wrap:wrap;gap:10px">'
        + '<div class="row-w" style="gap:8px;flex-wrap:wrap">'
        + '<span class="tag tag-ac" style="font-size:12px;padding:4px 10px">👤 ' + esc(g.owner) + ' · ' + esc(g.category) + '</span>'
        + '<div class="seg" style="width:auto">'
        + '<button class="seg-b ' + (g.year === 2026 ? 'on' : '') + '" style="padding:5px 14px" onclick="loadGoalsSummary(2026)">2026年 (300万 / 50万)</button>'
        + '<button class="seg-b ' + (g.year === 2027 ? 'on' : '') + '" style="padding:5px 14px" onclick="loadGoalsSummary(2027)">2027年 (500万 / 110万)</button>'
        + '</div>'
        + (sfc.hasHorizonInYear
          ? ('<button class="pill ' + (gs.linkSeasonFc !== false ? 'on-ac' : '') + '" onclick="S.goals.linkSeasonFc=!(S.goals.linkSeasonFc!==false);render()" title="实时读取领星在库/在途/国内仓/待到采购，最多预估未来4个月">🔗 季节备货联动(限4月): ' + (gs.linkSeasonFc !== false ? '已开启' : '已关闭') + '</button>')
          : ('<button class="pill on-ac" onclick="loadGoalsSummary(' + (g.year + 1) + ')" title="当前备货主要用于未来4个月（' + esc(sfc.horizonYms[0] + '~' + sfc.horizonYms[3]) + '）">📦 查看 ' + (g.year + 1) + ' 前4月备货推演 →</button>'))
        + '</div>'
        + '<div class="row-w" style="gap:6px;flex-wrap:wrap">'
        + '<button class="btn btn-p btn-sm" ' + (gs.syncing ? 'disabled' : '') + ' onclick="syncGoalsLingxing(null,true)">' + (gs.syncing ? '⏳ 拉取中...' : '🔄 拉取未发月份领星预估') + '</button>'
        + '<button class="btn btn-soft btn-sm" onclick="openGoalUpload(\'\')">📤 上传真实业绩 Excel</button>'
        + '<button class="btn btn-sm" ' + (gs.scanning ? 'disabled' : '') + ' onclick="scanGoalsDir()">' + (gs.scanning ? '⏳ 扫描中...' : '📂 扫描本地目录') + '</button>'
        + '<button class="btn btn-sm ' + (gs.cfgOpen ? 'btn-soft' : '') + '" onclick="S.goals.cfgOpen=!S.goals.cfgOpen;S.goals.targetEditOpen=false;render()">⚙️ 运费公式与目录</button>'
        + '<button class="btn btn-sm ' + (gs.targetEditOpen ? 'btn-soft' : '') + '" onclick="S.goals.targetEditOpen=!S.goals.targetEditOpen;S.goals.cfgOpen=false;render()">📐 调整月目标</button>'
        + '</div></div>'
        + '<div class="sub" style="margin-top:8px">' + esc(g.yearMeta.note || '') + ' · 提成约滞后 <b>' + (cfg.commissionLagMonths || 2) + '</b> 个月发放 · 本地业绩目录：<code style="font-size:11.5px;background:var(--subtle);padding:1px 6px;border-radius:4px">' + esc(cfg.localDir || 'E:\\资料\\业绩') + '</code></div>'
        + '</div>';

      const histSumG = g.fbmHistSummary || { US: { unitRmb: 37.16, qty: 0 }, CA: { unitRmb: 32.17, qty: 0 }, months: [] };
      const histUsAvg = Number((histSumG.US && histSumG.US.unitRmb) || 37.16).toFixed(2);
      const histCaAvg = Number((histSumG.CA && histSumG.CA.unitRmb) || 32.17).toFixed(2);
      const isHistMode = cfg.fbmMode !== 'by_weight' && cfg.fbmMode !== 'fixed';

      // Collapsible Config Panel
      const cfgPanel = gs.cfgOpen ? (
        '<div class="card c-pad" style="border:1.5px solid var(--ac);background:#F8FFFD">'
        + '<div class="row-b" style="margin-bottom:10px"><div class="b">⚙️ FBM 运费扣减口径 &amp; 本地业绩目录配置</div><button class="btn btn-sm btn-ghost" onclick="S.goals.cfgOpen=false;render()">收起</button></div>'
        + '<div class="g3" style="gap:10px">'
        + '<label class="sub">本地业绩文件夹路径（Windows一键扫描）<input id="gcfg_dir" class="ctl" style="width:100%;margin-top:3px" value="' + esc(cfg.localDir || 'E:\\资料\\业绩') + '" /></label>'
        + '<label class="sub">FBM 运费计算方式<select id="gcfg_fbm_mode" class="ctl" style="width:100%;margin-top:3px">'
        + '<option value="lingxing_hist"' + (isHistMode ? ' selected' : '') + '>按领星近3月历史实收单价（推荐 · US均¥' + histUsAvg + ' / CA均¥' + histCaAvg + '）</option>'
        + '<option value="by_weight"' + (cfg.fbmMode === 'by_weight' ? ' selected' : '') + '>按各 SKU 本地毛重公式计算</option>'
        + '<option value="fixed"' + (cfg.fbmMode === 'fixed' ? ' selected' : '') + '>按美/加固定单均运费计算</option>'
        + '</select></label>'
        + '<label class="sub">提成发放滞后月数<input id="gcfg_lag" type="number" min="0" max="6" class="ctl tnum" style="width:100%;margin-top:3px" value="' + esc(cfg.commissionLagMonths ?? 2) + '" /></label>'
        + '</div>'
        + '<div class="g4" style="gap:10px;margin-top:10px">'
        + '<label class="sub">美国 FBM 运费 (¥/kg)<input id="gcfg_us_kg" type="text" inputmode="decimal" class="ctl tnum" style="width:100%;margin-top:3px" value="' + esc(cfg.fbmUsPerKg ?? 90) + '" /></label>'
        + '<label class="sub">美国 FBM 挂号费 (¥/单)<input id="gcfg_us_reg" type="text" inputmode="decimal" class="ctl tnum" style="width:100%;margin-top:3px" value="' + esc(cfg.fbmUsRegRmb ?? 18) + '" /></label>'
        + '<label class="sub">加拿大 FBM 运费 (¥/kg)<input id="gcfg_ca_kg" type="text" inputmode="decimal" class="ctl tnum" style="width:100%;margin-top:3px" value="' + esc(cfg.fbmCaPerKg ?? 105) + '" /></label>'
        + '<label class="sub">加拿大 FBM 挂号费 (¥/单)<input id="gcfg_ca_reg" type="text" inputmode="decimal" class="ctl tnum" style="width:100%;margin-top:3px" value="' + esc(cfg.fbmCaRegRmb ?? 20) + '" /></label>'
        + '</div>'
        + '<div class="g4" style="gap:10px;margin-top:10px">'
        + '<label class="sub">无毛重SKU默认克重 (g)<input id="gcfg_wt" type="text" inputmode="decimal" class="ctl tnum" style="width:100%;margin-top:3px" value="' + esc(cfg.defaultWeightG ?? 140) + '" /></label>'
        + '<label class="sub">固定模式·美单均 (¥/单)<input id="gcfg_fix_us" type="text" inputmode="decimal" class="ctl tnum" style="width:100%;margin-top:3px" value="' + esc(cfg.fbmFixedUsRmb ?? 37.16) + '" /></label>'
        + '<label class="sub">固定模式·加单均 (¥/单)<input id="gcfg_fix_ca" type="text" inputmode="decimal" class="ctl tnum" style="width:100%;margin-top:3px" value="' + esc(cfg.fbmFixedCaRmb ?? 32.17) + '" /></label>'
        + '<div class="row-w" style="gap:6px"><label class="sub" style="flex:1">USD汇率<input id="gcfg_usd" type="text" inputmode="decimal" class="ctl tnum" style="width:100%;margin-top:3px" value="' + esc(cfg.usdRate ?? 6.7) + '" /></label><label class="sub" style="flex:1">CAD汇率<input id="gcfg_cad" type="text" inputmode="decimal" class="ctl tnum" style="width:100%;margin-top:3px" value="' + esc(cfg.cadRate ?? 4.8) + '" /></label></div>'
        + '</div>'
        + '<div class="row-b" style="margin-top:12px;flex-wrap:wrap;gap:8px">'
        + '<label class="row-w sub" style="gap:6px;cursor:pointer"><input id="gcfg_deduct_mfnlog" type="checkbox"' + (cfg.deductExistingMfnLog ? ' checked' : '') + ' /> <span>扣除领星已计的默认头程 <code style="font-size:11px">mfn_logistics_costs</code>（约¥3/单；默认不勾选，保留作国内打包操作费更保守）</span></label>'
        + '<div class="row-w" style="gap:6px"><button class="btn btn-sm" onclick="scanGoalsDir()">📂 用此路径立即扫描</button><button class="btn btn-p btn-sm" onclick="saveGoalConfig()">💾 保存设置并重算</button></div>'
        + '</div></div>'
      ) : '';

      // Collapsible Target Edit Panel
      const targetPanel = gs.targetEditOpen ? (
        '<div class="card c-pad" style="border:1.5px solid #F59E0B;background:#FFFDF5">'
        + '<div class="row-b" style="margin-bottom:10px"><div class="b">📐 调整 ' + g.year + ' 年度及各月目标拆分（单位：万元）</div><button class="btn btn-sm btn-ghost" onclick="S.goals.targetEditOpen=false;render()">取消</button></div>'
        + '<div class="row-w" style="gap:14px;margin-bottom:10px">'
        + '<label class="sub b">全年销售目标(万)<input id="gt_year_s" type="text" inputmode="decimal" class="ctl tnum" style="width:100px;margin-left:6px" value="' + esc(g.yearMeta.salesTargetWan) + '" /></label>'
        + '<label class="sub b">全年毛利目标(万)<input id="gt_year_p" type="text" inputmode="decimal" class="ctl tnum" style="width:100px;margin-left:6px" value="' + esc(g.yearMeta.profitTargetWan) + '" /></label>'
        + '</div>'
        + '<div class="g4" style="gap:8px">'
        + months.map(function (m) {
          return '<div class="stat-box" style="padding:7px 9px"><div class="b" style="font-size:12px;margin-bottom:4px">' + m.label + '</div>'
            + '<div class="row-w" style="gap:6px"><label class="sub" style="flex:1">销售<input id="gt_s_' + m.month + '" type="text" inputmode="decimal" class="ctl tnum" style="width:100%;padding:3px 6px" value="' + esc(m.targetSalesWan) + '" /></label>'
            + '<label class="sub" style="flex:1">毛利<input id="gt_p_' + m.month + '" type="text" inputmode="decimal" class="ctl tnum" style="width:100%;padding:3px 6px" value="' + esc(m.targetProfitWan) + '" /></label></div></div>';
        }).join('')
        + '</div>'
        + '<div class="row-b" style="margin-top:10px"><span class="sub">提示：2026年1-2月入职前不计入，3月从3.22起算。</span><button class="btn btn-p btn-sm" onclick="saveGoalTargets()">💾 保存月度目标</button></div>'
        + '</div>'
      ) : '';

      // Import Preview Confirmation Panel (for Upload Excel or Scan Dir)
      let importPanel = '';
      if (gs.importPreview) {
        const ip = gs.importPreview;
        const recs = ip.records || [];
        const reps = ip.fileReports || [];
        importPanel = '<div class="card c-pad" style="border:2px solid #059669;background:#F0FDF4">'
          + '<div class="row-b" style="margin-bottom:10px"><div class="b" style="color:#065F46">' + esc(ip.title) + '</div><button class="btn btn-sm btn-ghost" onclick="S.goals.importPreview=null;render()">关闭预览</button></div>'
          + (recs.length ? (
            '<div class="tw" style="background:#fff;border-radius:8px;border:1px solid #BBF7D0"><table class="ct"><thead><tr>'
            + '<th style="width:36px">导入</th><th>月份 (YYYY-MM)</th><th>来源文件 &amp; 识别列</th><th class="tnum">实发销售额 (万元)</th><th class="tnum">实发毛利额 (万元)</th><th class="tnum">实发提成 (元)</th><th>命中行</th>'
            + '</tr></thead><tbody>'
            + recs.map(function (r, idx) {
              const colInfo = r.detectedCols ? [r.detectedCols.sales, r.detectedCols.profit, r.detectedCols.commission].filter(Boolean).join(' · ') : '';
              return '<tr>'
                + '<td><input id="gimp_ck_' + idx + '" type="checkbox" checked /></td>'
                + '<td><input id="gimp_ym_' + idx + '" class="ctl tnum" style="width:94px;padding:3px 6px" value="' + esc(r.ym) + '" /></td>'
                + '<td><div class="b" style="font-size:12px">' + esc(r.fileName || '') + '</div><div class="sub">' + esc(colInfo || (r.sheets || []).join(',')) + '</div></td>'
                + '<td><input id="gimp_s_' + idx + '" type="text" inputmode="decimal" class="ctl tnum" style="width:96px;padding:3px 6px;font-weight:700" value="' + esc(r.salesWan) + '" /></td>'
                + '<td><input id="gimp_p_' + idx + '" type="text" inputmode="decimal" class="ctl tnum" style="width:96px;padding:3px 6px;font-weight:700;color:#047857" value="' + esc(r.grossProfitWan) + '" /></td>'
                + '<td><input id="gimp_c_' + idx + '" type="text" inputmode="decimal" class="ctl tnum" style="width:90px;padding:3px 6px" value="' + esc(r.commissionRmb || 0) + '" /></td>'
                + '<td class="sub tnum">' + (r.matchedRows || 1) + '行</td></tr>';
            }).join('') + '</tbody></table></div>'
            + '<div class="row-b" style="margin-top:10px"><span class="sub" style="color:#065F46">可在上方微调月份或数字，确认后这些月份将锁定为「✅ 实发Excel」，覆盖领星预估。</span>'
            + '<div class="row-w" style="gap:6px"><button class="btn btn-sm" onclick="S.goals.importPreview=null;render()">取消</button><button class="btn btn-p btn-sm" onclick="commitGoalImport()">✅ 确认写入实发业绩 (' + recs.length + '个月)</button></div></div>'
          ) : '<div class="sub" style="color:#991B1B;margin-bottom:8px">未能自动识别到业绩表格。你也可以直接在下方 12 个月台账中点「✏️ 录入」手动填写入库。</div>')
          + (reps.filter(function (x) { return x.status !== 'matched'; }).length ? (
            '<div style="margin-top:8px;padding-top:8px;border-top:1px dashed #86EFAC">'
            + '<div class="sub b" style="margin-bottom:4px">未导入/跳过的文件说明：</div>'
            + reps.filter(function (x) { return x.status !== 'matched'; }).map(function (x) {
              return '<div class="sub">• <b>' + esc(x.fileName) + '</b>：' + esc(x.reason || x.status) + '</div>';
            }).join('') + '</div>'
          ) : '')
          + '</div>';
      }

      // 4 Hero KPI Cards
      const paceCls = k.salesPaceDiffPct >= 0 ? 'tok' : k.salesPaceDiffPct >= -8 ? 'tw' : 'td';
      const isFutureYearOnly = linkFc && k.totalSalesWan === 0;
      const kpiCards = '<div class="g4">'
        // Card 1: Annual Sales (+ 4-month seasonal stock forecast segment)
        + '<div class="card c-pad">'
        + '<div class="row-b"><span class="sub b">🎯 ' + g.year + ' 销售额进度' + (linkFc ? ' (+4月备货)' : '') + '</span><span class="tag ' + ((linkFc ? projSalesPct : k.salesPct) >= 100 ? 'tag-ok' : 'tag-ac') + ' tnum">' + (linkFc ? projSalesPct : k.salesPct) + '%</span></div>'
        + '<div class="tnum" style="margin-top:6px"><span style="font-size:24px;font-weight:800;color:' + (isFutureYearOnly ? '#4F46E5' : 'var(--ink)') + '">¥' + fWan(linkFc ? projSalesTotalWan : k.totalSalesWan) + '万</span> <span class="sub">/ ' + k.salesTargetWan + '万</span></div>'
        + '<div style="height:10px;background:#E5E7EB;border-radius:999px;overflow:hidden;display:flex;margin:10px 0 8px">'
        + '<div style="width:' + salesSettledPct.toFixed(1) + '%;background:#059669" title="实发Excel ' + fWan(k.settledSalesWan) + '万"></div>'
        + '<div style="width:' + salesEstPct.toFixed(1) + '%;background:repeating-linear-gradient(45deg,#F59E0B,#F59E0B 4px,#FBBF24 4px,#FBBF24 8px)" title="领星预估 ' + fWan(k.estSalesWan) + '万"></div>'
        + '<div style="width:' + salesStockFcPct.toFixed(1) + '%;background:repeating-linear-gradient(45deg,#6366F1,#6366F1 4px,#A5B4FC 4px,#A5B4FC 8px)" title="未来4月备货推演 ' + fWan(sfc.totHorizonSalesWan) + '万"></div>'
        + '</div>'
        + (isFutureYearOnly
          ? ('<div class="sub tnum"><span style="color:#4F46E5;font-weight:700">● 未来4月备货推演 ¥' + fWan(sfc.totHorizonSalesWan) + '万</span> · 1–4月目标 <b>' + sfc.horizonTargetSalesWan + '万</b></div>'
            + '<div class="sub tnum" style="margin-top:3px">未来4月目标覆盖率 <b class="' + (sfc.horizonSalesCovPct >= 95 ? 'tok' : sfc.horizonSalesCovPct >= 75 ? 'tt' : 'tw') + '">' + sfc.horizonSalesCovPct + '%</b>（5–12月未到备货期）</div>')
          : ('<div class="sub tnum"><span style="color:#059669;font-weight:700">● 实发 ' + fWan(k.settledSalesWan) + '万(' + k.settledMonthsCount + '月)</span> · <span style="color:#D97706;font-weight:700">● 预估 ' + fWan(k.estSalesWan) + '万(' + k.estMonthsCount + '月)</span>' + (linkFc && sfc.totHorizonSalesWan > 0 ? (' · <span style="color:#4F46E5;font-weight:700">● 备货 ' + fWan(sfc.totHorizonSalesWan) + '万</span>') : '') + '</div>'
            + '<div class="sub tnum" style="margin-top:3px">' + (k.salesGapWan > 0 ? ('距目标还差 <b class="tw">¥' + fWan(k.salesGapWan) + '万</b>' + (sfc.curMonthProjAddSalesWan > 0 ? (' · 12月余天估补 +' + sfc.curMonthProjAddSalesWan + '万') : '')) : '<b class="tok">🎉 已超额达成全年销售目标！</b>') + '</div>'))
        + '</div>'

        // Card 2: Annual Gross Profit (+ 4-month seasonal stock forecast segment)
        + '<div class="card c-pad">'
        + '<div class="row-b"><span class="sub b">💰 ' + g.year + ' 毛利额进度' + (linkFc ? ' (+4月备货)' : ' (已扣FBM)') + '</span><span class="tag ' + ((linkFc ? projProfitPct : k.profitPct) >= 100 ? 'tag-ok' : 'tag-ac') + ' tnum">' + (linkFc ? projProfitPct : k.profitPct) + '%</span></div>'
        + '<div class="tnum" style="margin-top:6px"><span style="font-size:24px;font-weight:800;color:' + (isFutureYearOnly ? '#4F46E5' : '#047857') + '">¥' + fWan(linkFc ? projProfitTotalWan : k.totalProfitWan) + '万</span> <span class="sub">/ ' + k.profitTargetWan + '万</span></div>'
        + '<div style="height:10px;background:#E5E7EB;border-radius:999px;overflow:hidden;display:flex;margin:10px 0 8px">'
        + '<div style="width:' + profSettledPct.toFixed(1) + '%;background:#059669" title="实发毛利 ' + fWan(k.settledProfitWan) + '万"></div>'
        + '<div style="width:' + profEstPct.toFixed(1) + '%;background:repeating-linear-gradient(45deg,#0D9488,#0D9488 4px,#2DD4BF 4px,#2DD4BF 8px)" title="预估净毛利 ' + fWan(k.estProfitWan) + '万"></div>'
        + '<div style="width:' + profStockFcPct.toFixed(1) + '%;background:repeating-linear-gradient(45deg,#6366F1,#6366F1 4px,#A5B4FC 4px,#A5B4FC 8px)" title="未来4月备货预估毛利 ' + fWan(sfc.totHorizonProfitWan) + '万"></div>'
        + '</div>'
        + (isFutureYearOnly
          ? ('<div class="sub tnum"><span style="color:#4F46E5;font-weight:700">● 未来4月预估毛利 ¥' + fWan(sfc.totHorizonProfitWan) + '万</span> · 1–4月目标 <b>' + sfc.horizonTargetProfitWan + '万</b></div>'
            + '<div class="sub tnum" style="margin-top:3px">未来4月毛利覆盖率 <b class="' + (sfc.horizonProfitCovPct >= 95 ? 'tok' : sfc.horizonProfitCovPct >= 75 ? 'tt' : 'tw') + '">' + sfc.horizonProfitCovPct + '%</b> · 预估毛利率 ' + (sfc.totHorizonSalesWan > 0 ? ((sfc.totHorizonProfitWan / sfc.totHorizonSalesWan) * 100).toFixed(1) : '0.0') + '%</div>')
          : ('<div class="sub tnum">实发 <b style="color:#059669">' + fWan(k.settledProfitWan) + '万</b> + 预估净毛利 <b style="color:#0D9488">' + fWan(k.estProfitWan) + '万</b>' + (linkFc && sfc.totHorizonProfitWan > 0 ? (' + <b style="color:#4F46E5">备货 ' + fWan(sfc.totHorizonProfitWan) + '万</b>') : '') + '</div>'
            + '<div class="sub tnum" style="margin-top:3px">综合毛利率 <b>' + k.overallMarginPct + '%</b> (目标 ' + k.targetMarginPct + '%) · ' + (k.profitGapWan > 0 ? ('差 <b class="tw">' + fWan(k.profitGapWan) + '万</b>') : '<b class="tok">🎉 已达标</b>') + '</div>'))
        + '</div>'

        // Card 3: On future year -> Live 4-Month Seasonal Stock Pool; on current/past year -> FBM Shipping Deduction
        + (isFutureYearOnly
          ? ('<div class="card c-pad" style="border-color:#C7D2FE;background:#FAF9FF">'
            + '<div class="row-b"><span class="sub b" style="color:#4338CA">📦 未来4个月实时备货池</span><span class="tag tag-in tnum">' + sfc.inHorizonSeasons.length + ' 个在窗季节</span></div>'
            + '<div class="tnum" style="margin-top:6px"><span style="font-size:24px;font-weight:800;color:#4338CA">' + (sfc.totLiveSupply + sfc.totAddQty).toLocaleString('en-US') + '</span> <span class="sub">件' + (sfc.totAddQty > 0 ? (' (含追加+' + sfc.totAddQty.toLocaleString('en-US') + ')') : '') + '</span></div>'
            + '<div class="sub tnum" style="margin-top:10px">实时现有备货 <b>' + sfc.totLiveSupply.toLocaleString('en-US') + ' 件</b> · 4月窗预计售出 <b>' + sfc.totHorizonUnits.toLocaleString('en-US') + ' 件</b></div>'
            + '<div class="sub" style="margin-top:3px">口径：美加FBA在库+在途+国内仓+工厂待到（最多预估4个月）</div>'
            + '</div>')
          : ('<div class="card c-pad">'
            + '<div class="row-b"><span class="sub b">📦 预估月 · FBM 运费自动扣减</span><span class="tag tag-wn tnum">' + k.totalFbmVolume + ' 单</span></div>'
            + '<div class="tnum" style="margin-top:6px"><span style="font-size:24px;font-weight:800;color:#B45309">-' + fRmb0(k.totalFbmDeductRmb) + '</span> <span class="sub">(-' + fWan(k.totalFbmDeductWan) + '万)</span></div>'
            + '<div class="sub tnum" style="margin-top:10px">预估月领星原毛利 <b>¥' + fWan(k.estRawProfitWan) + '万</b> → 扣运费后 <b class="tok">¥' + fWan(k.estProfitWan) + '万</b></div>'
            + '<div class="sub" style="margin-top:3px">' + (isHistMode ? ('领星历史实收单价：美均¥' + histUsAvg + ' / 加均¥' + histCaAvg + (histSumG.months && histSumG.months.length ? (' (' + histSumG.months[0].slice(2) + '~' + histSumG.months[histSumG.months.length - 1].slice(2) + ')') : '')) : cfg.fbmMode === 'fixed' ? ('固定单均：美¥' + cfg.fbmFixedUsRmb + ' / 加¥' + cfg.fbmFixedCaRmb) : ('按SKU毛重：美¥' + cfg.fbmUsPerKg + '/kg+¥' + cfg.fbmUsRegRmb + ' · 加¥' + cfg.fbmCaPerKg + '/kg+¥' + cfg.fbmCaRegRmb)) + '</div>'
            + '</div>'))

        // Card 4: Pacing & Runway (or 4-Month Gap/Surplus on 2027)
        + (isFutureYearOnly
          ? (function () {
              const sDiff = Math.round((sfc.totHorizonSalesWan - sfc.horizonTargetSalesWan) * 100) / 100;
              const pDiff = Math.round((sfc.totHorizonProfitWan - sfc.horizonTargetProfitWan) * 100) / 100;
              const needUnits = sDiff < 0 ? Math.ceil((Math.abs(sDiff) * 10000) / (120.6 * (gs.fcScen === 'cons' ? 0.75 : gs.fcScen === 'opt' ? 0.92 : 0.85))) : 0;
              return '<div class="card c-pad">'
                + '<div class="row-b"><span class="sub b">🧭 未来4月备货盈缺诊断</span><span class="tag ' + (sDiff >= 0 ? 'tag-ok' : 'tag-wn') + ' tnum">' + (sDiff >= 0 ? ('盈余 +' + sDiff + '万') : ('缺口 ' + sDiff + '万')) + '</span></div>'
                + '<div class="tnum" style="margin-top:6px"><span style="font-size:24px;font-weight:800" class="' + (sDiff >= 0 ? 'tok' : 'tw') + '">' + (sDiff >= 0 ? '✅ 备货已覆目标' : ('需补 ~' + needUnits.toLocaleString('en-US') + ' 件')) + '</span></div>'
                + '<div class="sub tnum" style="margin-top:10px">1–4月毛利盈缺：<b class="' + (pDiff >= 0 ? 'tok' : 'tw') + '">' + (pDiff >= 0 ? '+' : '') + pDiff + '万</b>（目标 ' + sfc.horizonTargetProfitWan + '万）</div>'
                + '<div class="sub" style="margin-top:3px">场景：<b>' + (gs.fcScen === 'cons' ? '保守75%' : gs.fcScen === 'opt' ? '冲刺92%' : '基准85%') + '售罄</b> · 可在下方各季节自由调追加量</div>'
                + '</div>';
            })()
          : ('<div class="card c-pad">'
            + '<div class="row-b"><span class="sub b">⏱️ 进度节奏 &amp; 剩余缺口</span><span class="tag ' + (k.salesPaceDiffPct >= 0 ? 'tag-ok' : 'tag-dg') + ' tnum">' + (k.salesPaceDiffPct >= 0 ? '领先 +' : '落后 ') + k.salesPaceDiffPct + '%</span></div>'
            + '<div class="tnum" style="margin-top:6px"><span style="font-size:24px;font-weight:800" class="' + paceCls + '">' + (k.remainingMonths > 0 ? ('¥' + fWan(k.needPerMonthSalesWan) + '万/月') : (k.salesGapWan > 0 ? ('差¥' + fWan(k.salesGapWan) + '万') : '已收官')) + '</span></div>'
            + '<div class="sub tnum" style="margin-top:10px">截至今日应达成 <b>¥' + fWan(k.ytdTargetSalesWan) + '万</b> (' + k.timeProgressPct + '%) · 剩余 <b>' + k.remainingMonths + '</b> 月</div>'
            + '<div class="sub tnum" style="margin-top:3px">' + (k.totalCommissionRmb > 0 ? ('已录入实发提成累计 <b class="tok">' + fRmb0(k.totalCommissionRmb) + '</b>') : ('剩余毛利缺口 <b>¥' + fWan(k.profitGapWan) + '万</b>' + (k.remainingMonths > 0 ? (' · 需 ¥' + fWan(k.needPerMonthProfitWan) + '万/月') : ''))) + '</div>'
            + '</div>'))
        + '</div>';

      // Interactive High-Clarity SVG Visualization (Monthly Bars + Cumulative Curve + 4-Month Stock Projection)
      const activeMonths = months.filter(function (m) { return !m.preOnboard; });
      const chartMode = gs.metric || 'sales'; // sales | profit | cum_sales | cum_profit
      const isCumMode = chartMode === 'cum_sales' || chartMode === 'cum_profit';
      const isSalesMetric = chartMode === 'sales' || chartMode === 'cum_sales';
      const unitLbl = '万';

      // Build merged view value per month (actual/lingxing -> else 4-month seasonal stock forecast if inHorizon & linkFc)
      let runProjSales = 0, runProjProfit = 0;
      const monthVis = {};
      activeMonths.forEach(function (m) {
        const fcM = sfc.byMonth[m.month];
        const useStockFc = linkFc && m.source === 'empty' && fcM && fcM.inHorizon;
        const vSales = useStockFc ? fcM.salesWan : m.salesWan;
        const vProfit = useStockFc ? fcM.profitWan : m.finalProfitWan;
        if (m.source !== 'empty' || useStockFc) {
          runProjSales = Math.round((runProjSales + vSales) * 100) / 100;
          runProjProfit = Math.round((runProjProfit + vProfit) * 100) / 100;
        }
        monthVis[m.month] = {
          useStockFc: useStockFc,
          beyondHorizon: linkFc && m.source === 'empty' && (!fcM || !fcM.inHorizon),
          salesWan: vSales,
          profitWan: vProfit,
          salesAchPct: m.targetSalesWan > 0 ? Math.round((vSales / m.targetSalesWan) * 1000) / 10 : null,
          profitAchPct: m.targetProfitWan > 0 ? Math.round((vProfit / m.targetProfitWan) * 1000) / 10 : null,
          cumProjSalesWan: runProjSales,
          cumProjProfitWan: runProjProfit,
          fcM: fcM,
        };
      });

      const niceMax = function (rawMax) {
        const m = Math.max(rawMax || 1, 1);
        const exp = Math.pow(10, Math.floor(Math.log10(m)));
        const frac = m / exp;
        const nice = frac <= 1.2 ? 1.2 : frac <= 1.5 ? 1.5 : frac <= 2 ? 2 : frac <= 2.5 ? 2.5 : frac <= 3 ? 3 : frac <= 4 ? 4 : frac <= 5 ? 5 : frac <= 6 ? 6 : frac <= 8 ? 8 : 10;
        const top = nice * exp;
        return top < rawMax * 1.12 ? Math.ceil((rawMax * 1.18) / (exp * 0.5)) * (exp * 0.5) : top;
      };

      const rawMax = isCumMode
        ? Math.max(
            isSalesMetric ? k.salesTargetWan : k.profitTargetWan,
            ...activeMonths.map(function (m) {
              const mv = monthVis[m.month];
              return isSalesMetric ? Math.max(m.cumActualSalesWan, mv.cumProjSalesWan) : Math.max(m.cumActualProfitWan, mv.cumProjProfitWan);
            })
          )
        : Math.max(
            isSalesMetric ? 15 : 3,
            ...activeMonths.map(function (m) {
              const mv = monthVis[m.month];
              return Math.max(
                isSalesMetric ? m.targetSalesWan : m.targetProfitWan,
                isSalesMetric ? mv.salesWan : mv.profitWan
              );
            })
          );
      const yMax = niceMax(rawMax);
      const yTicks = [0, 0.25, 0.5, 0.75, 1].map(function (r) {
        const v = Math.round(yMax * r * 10) / 10;
        return { ratio: r, val: v };
      });

      const W = 1040, H = 290;
      const padL = 54, padR = 24, padT = 30, padB = 64;
      const plotW = W - padL - padR;
      const plotH = H - padT - padB;
      const yOf = function (v) { return padT + plotH - (Math.max(0, Number(v) || 0) / yMax) * plotH; };
      const baseY = padT + plotH;

      const estAccent = isSalesMetric ? '#EA580C' : '#0D9488';
      const estLight = isSalesMetric ? '#FDBA74' : '#5EEAD4';
      const estMid = isSalesMetric ? '#F59E0B' : '#14B8A6';

      const svgDefs = '<defs>'
        + '<pattern id="goalEstPat" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">'
        + '<rect width="7" height="7" fill="' + estMid + '" />'
        + '<line x1="0" y1="0" x2="0" y2="7" stroke="' + estLight + '" stroke-width="2.6" />'
        + '</pattern>'
        + '<pattern id="goalStockPat" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">'
        + '<rect width="7" height="7" fill="#6366F1" />'
        + '<line x1="0" y1="0" x2="0" y2="7" stroke="#A5B4FC" stroke-width="2.6" />'
        + '</pattern>'
        + '<linearGradient id="goalExcelGrad" x1="0" y1="0" x2="0" y2="1">'
        + '<stop offset="0%" stop-color="#10B981" /><stop offset="100%" stop-color="#047857" />'
        + '</linearGradient>'
        + '<linearGradient id="goalCumArea" x1="0" y1="0" x2="0" y2="1">'
        + '<stop offset="0%" stop-color="#059669" stop-opacity="0.20" /><stop offset="100%" stop-color="#059669" stop-opacity="0.02" />'
        + '</linearGradient>'
        + '</defs>';

      const gridSvg = yTicks.map(function (tk) {
        const y = Math.round(padT + plotH * (1 - tk.ratio));
        const isZero = tk.ratio === 0;
        return '<line x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y + '" stroke="' + (isZero ? '#94A3B8' : '#E2E8F0') + '" stroke-width="' + (isZero ? '1.3' : '1') + '"' + (isZero ? '' : ' stroke-dasharray="4 4"') + ' />'
          + '<text x="' + (padL - 8) + '" y="' + (y + 4) + '" text-anchor="end" fill="#64748B" font-size="11.5" font-weight="600">' + (tk.val === 0 ? '0' : (tk.val + unitLbl)) + '</text>';
      }).join('');

      let plotBodySvg = '';
      const nCols = Math.max(1, activeMonths.length);
      const colW = plotW / nCols;

      if (!isCumMode) {
        const barW = Math.min(28, Math.max(16, Math.floor(colW * 0.27)));
        const gap = 5;
        plotBodySvg = activeMonths.map(function (m, idx) {
          const mv = monthVis[m.month];
          const cx = padL + colW * (idx + 0.5);
          const tVal = isSalesMetric ? m.targetSalesWan : m.targetProfitWan;
          const aVal = isSalesMetric ? mv.salesWan : mv.profitWan;
          const tY = yOf(tVal);
          const aY = yOf(aVal);
          const tH = Math.max(tVal > 0 ? 3 : 0, baseY - tY);
          const aH = Math.max(aVal > 0 ? 3 : 0, baseY - aY);
          const tX = cx - barW - gap / 2;
          const aX = cx + gap / 2;
          const ach = isSalesMetric ? mv.salesAchPct : mv.profitAchPct;
          const hasData = m.source !== 'empty' || mv.useStockFc;
          const isSel = gs.expYm === m.ym || gs.editYm === m.ym;

          const fillAct = m.source === 'excel' ? 'url(#goalExcelGrad)'
            : (m.source === 'lingxing_est' ? 'url(#goalEstPat)'
            : (mv.useStockFc ? 'url(#goalStockPat)' : '#CBD5E1'));
          const strokeAct = m.source === 'excel' ? '#047857'
            : (m.source === 'lingxing_est' ? estAccent
            : (mv.useStockFc ? '#4338CA' : '#94A3B8'));
          const lblColor = m.source === 'excel' ? '#047857'
            : (m.source === 'lingxing_est' ? (isSalesMetric ? '#C2410C' : '#0F766E')
            : (mv.useStockFc ? '#4338CA' : '#94A3B8'));

          // Achievement badge colors
          let pillBg = '#F1F5F9', pillFg = '#64748B', pillTxt = mv.beyondHorizon ? '超4月窗' : (tVal > 0 ? ('目' + tVal + '万') : (m.rangeHint || '无指标'));
          if (hasData && ach !== null) {
            pillTxt = ach.toFixed(0) + '%';
            if (mv.useStockFc) {
              if (ach >= 100) { pillBg = '#E0E7FF'; pillFg = '#3730A3'; }
              else if (ach >= 75) { pillBg = '#EEF2FF'; pillFg = '#4338CA'; }
              else { pillBg = '#FEF3C7'; pillFg = '#B45309'; }
            } else if (ach >= 100) { pillBg = '#DCFCE7'; pillFg = '#15803D'; }
            else if (ach >= 85) { pillBg = '#CCFBF1'; pillFg = '#0F766E'; }
            else if (ach >= 65) { pillBg = '#FEF3C7'; pillFg = '#B45309'; }
            else { pillBg = '#FEE2E2'; pillFg = '#B91C1C'; }
          }

          return '<g style="cursor:pointer" onclick="S.goals.expYm=(S.goals.expYm===\'' + m.ym + '\'?\'\':\'' + m.ym + '\');render()">'
            + '<title>' + esc(m.ym + (mv.useStockFc ? ' [4月备货推演]' : '') + ' · 目标 ' + tVal + '万 · ' + (mv.useStockFc ? '备货预估 ' : '实绩/预估 ') + aVal + '万' + (ach !== null && hasData ? (' (' + ach + '%)') : '')) + '</title>'
            + (isSel ? ('<rect x="' + (cx - colW * 0.44) + '" y="' + (padT - 8) + '" width="' + (colW * 0.88) + '" height="' + (plotH + 56) + '" rx="8" fill="#F0FDFA" stroke="#5EEAD4" stroke-width="1" />') : '')
            + (mv.useStockFc && !isSel ? ('<rect x="' + (cx - colW * 0.45) + '" y="' + (padT - 6) + '" width="' + (colW * 0.90) + '" height="' + (plotH + 6) + '" rx="6" fill="#EEF2FF" fill-opacity="0.45" />') : '')
            // Target bar + direct top label
            + (tH > 0 ? (
                '<rect x="' + tX + '" y="' + (baseY - tH) + '" width="' + barW + '" height="' + tH + '" rx="4" fill="#E2E8F0" stroke="#94A3B8" stroke-width="1.2" />'
                + '<text x="' + (tX + barW / 2) + '" y="' + (baseY - tH - 6) + '" text-anchor="middle" fill="#475569" font-size="11" font-weight="600">' + (isSalesMetric ? tVal : tVal.toFixed(1)) + '</text>'
              ) : '')
            // Actual / Est / StockFc bar + direct top label
            + (aH > 0 && hasData ? (
                '<rect x="' + aX + '" y="' + (baseY - aH) + '" width="' + barW + '" height="' + aH + '" rx="4" fill="' + fillAct + '" stroke="' + strokeAct + '" stroke-width="1" />'
                + '<text x="' + (aX + barW / 2) + '" y="' + (baseY - aH - 6) + '" text-anchor="middle" fill="' + lblColor + '" font-size="12" font-weight="800">' + aVal.toFixed(1) + '</text>'
              ) : '<text x="' + (aX + barW / 2) + '" y="' + (baseY - 6) + '" text-anchor="middle" fill="#CBD5E1" font-size="10.5">—</text>')
            // Month X label
            + '<text x="' + cx + '" y="' + (baseY + 20) + '" text-anchor="middle" fill="' + (m.isCurrentMonth ? '#0D7A6F' : mv.useStockFc ? '#4338CA' : '#0F172A') + '" font-size="12.5" font-weight="' + (m.isCurrentMonth || m.highlight || mv.useStockFc ? '800' : '700') + '">' + m.label + (m.isCurrentMonth ? '*' : '') + '</text>'
            + (m.rangeHint ? ('<text x="' + cx + '" y="' + (baseY + 33) + '" text-anchor="middle" fill="#0F766E" font-size="9.5" font-weight="700">' + esc(m.rangeHint) + '</text>') : '')
            // Achievement rate pill
            + '<rect x="' + (cx - 25) + '" y="' + (baseY + (m.rangeHint ? 38 : 28)) + '" width="50" height="18" rx="9" fill="' + pillBg + '" />'
            + '<text x="' + cx + '" y="' + (baseY + (m.rangeHint ? 50 : 40)) + '" text-anchor="middle" fill="' + pillFg + '" font-size="10.5" font-weight="700">' + esc(pillTxt) + '</text>'
            + '</g>';
        }).join('');
      } else {
        // Cumulative Target vs Actual/Est + 4-Month Stock Projection Curve
        const tPts = activeMonths.map(function (m, idx) {
          return { x: padL + colW * (idx + 0.5), y: yOf(isSalesMetric ? m.cumTargetSalesWan : m.cumTargetProfitWan), v: isSalesMetric ? m.cumTargetSalesWan : m.cumTargetProfitWan, m: m };
        });
        const aPts = activeMonths.filter(function (m) { return m.source !== 'empty'; }).map(function (m) {
          const idx = activeMonths.indexOf(m);
          return { x: padL + colW * (idx + 0.5), y: yOf(isSalesMetric ? m.cumActualSalesWan : m.cumActualProfitWan), v: isSalesMetric ? m.cumActualSalesWan : m.cumActualProfitWan, m: m };
        });
        const fcPts = activeMonths.filter(function (m) { return monthVis[m.month].useStockFc; }).map(function (m) {
          const idx = activeMonths.indexOf(m);
          const mv = monthVis[m.month];
          const v = isSalesMetric ? mv.cumProjSalesWan : mv.cumProjProfitWan;
          return { x: padL + colW * (idx + 0.5), y: yOf(v), v: v, m: m };
        });
        const tPath = tPts.map(function (p, i) { return (i === 0 ? 'M' : 'L') + p.x.toFixed(1) + ',' + p.y.toFixed(1); }).join(' ');
        const aPath = aPts.map(function (p, i) { return (i === 0 ? 'M' : 'L') + p.x.toFixed(1) + ',' + p.y.toFixed(1); }).join(' ');
        const aArea = aPts.length ? (aPath + ' L' + aPts[aPts.length - 1].x.toFixed(1) + ',' + baseY + ' L' + aPts[0].x.toFixed(1) + ',' + baseY + ' Z') : '';
        const fcLinkPts = (aPts.length && fcPts.length) ? [aPts[aPts.length - 1]].concat(fcPts) : fcPts;
        const fcPath = fcLinkPts.length >= 2 ? fcLinkPts.map(function (p, i) { return (i === 0 ? 'M' : 'L') + p.x.toFixed(1) + ',' + p.y.toFixed(1); }).join(' ') : '';

        plotBodySvg = (aArea ? ('<path d="' + aArea + '" fill="url(#goalCumArea)" />') : '')
          + '<path d="' + tPath + '" fill="none" stroke="#94A3B8" stroke-width="2.2" stroke-dasharray="6 4" />'
          + (aPath ? ('<path d="' + aPath + '" fill="none" stroke="#059669" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />') : '')
          + (fcPath ? ('<path d="' + fcPath + '" fill="none" stroke="#6366F1" stroke-width="3" stroke-dasharray="7 4" stroke-linecap="round" />') : '')
          + tPts.map(function (p) {
            return '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="3.5" fill="#fff" stroke="#64748B" stroke-width="1.8" />'
              + '<text x="' + p.x.toFixed(1) + '" y="' + (p.y - 8).toFixed(1) + '" text-anchor="middle" fill="#64748B" font-size="10.5" font-weight="600">' + p.v.toFixed(isSalesMetric ? 0 : 1) + '</text>'
              + '<text x="' + p.x.toFixed(1) + '" y="' + (baseY + 20) + '" text-anchor="middle" fill="#0F172A" font-size="12.5" font-weight="700">' + p.m.label + (p.m.rangeHint ? '*' : '') + '</text>';
          }).join('')
          + aPts.map(function (p) {
            const isEx = p.m.source === 'excel';
            const dotColor = isEx ? '#059669' : '#D97706';
            const lblY = Math.abs(p.y - yOf(isSalesMetric ? p.m.cumTargetSalesWan : p.m.cumTargetProfitWan)) < 18 ? (p.y + 18) : (p.y - 10);
            return '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="5" fill="' + dotColor + '" stroke="#fff" stroke-width="2" />'
              + '<text x="' + p.x.toFixed(1) + '" y="' + lblY.toFixed(1) + '" text-anchor="middle" fill="' + dotColor + '" font-size="12" font-weight="800">' + p.v.toFixed(1) + '</text>';
          }).join('')
          + fcPts.map(function (p) {
            const lblY = Math.abs(p.y - yOf(isSalesMetric ? p.m.cumTargetSalesWan : p.m.cumTargetProfitWan)) < 18 ? (p.y + 18) : (p.y - 10);
            return '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="5" fill="#6366F1" stroke="#fff" stroke-width="2" />'
              + '<text x="' + p.x.toFixed(1) + '" y="' + lblY.toFixed(1) + '" text-anchor="middle" fill="#4338CA" font-size="12" font-weight="800">' + p.v.toFixed(1) + '</text>';
          }).join('');
      }

      const staleMar = months.find(function (m) { return m.lingxingMeta && m.lingxingMeta.staleRange; });
      const staleAlert = staleMar
        ? ('<div style="background:#FFF7ED;border:1px solid #FDBA74;border-radius:8px;padding:8px 12px;margin-bottom:10px" class="row-b">'
          + '<span class="sub" style="color:#9A3412">⚠️ 检测到 <b>' + staleMar.ym + '</b> 缓存区间为 ' + esc(staleMar.lingxingMeta.startDate + ' ~ ' + staleMar.lingxingMeta.endDate) + '（含 3.22 入职前数据），建议点右侧一键重拉 <b>3.22 起</b>准确数据。</span>'
          + '<button class="btn btn-sm btn-p" onclick="syncGoalsLingxing([' + staleMar.month + '],false)">🔄 重拉 ' + staleMar.ym + ' (3.22起)</button></div>')
        : '';

      const chartCard = '<div class="card c-pad">'
        + staleAlert
        + '<div class="row-b" style="margin-bottom:10px;flex-wrap:wrap;gap:8px">'
        + '<div class="row-w" style="gap:10px;flex-wrap:wrap"><h2 style="margin:0;font-size:15px">📊 ' + g.year + ' 目标 vs 实绩/预估走势' + (g.yearMeta.effectiveStartDate ? (' <span class="tag tag-ac" style="font-size:11px;font-weight:700">' + esc(g.yearMeta.effectiveStartDate) + ' 入职起算</span>') : '') + (linkFc ? (' <span class="tag tag-in" style="font-size:11px;font-weight:700">📦 联动备货推演: ' + esc(sfc.horizonLabel) + '</span>') : '') + '</h2>'
        + '<div class="seg" style="width:auto">'
        + '<button class="seg-b ' + (chartMode === 'sales' ? 'on' : '') + '" style="padding:4px 11px" onclick="S.goals.metric=\'sales\';render()">月度销售额</button>'
        + '<button class="seg-b ' + (chartMode === 'profit' ? 'on' : '') + '" style="padding:4px 11px" onclick="S.goals.metric=\'profit\';render()">月度净毛利(扣FBM)</button>'
        + '<button class="seg-b ' + (chartMode === 'cum_sales' ? 'on' : '') + '" style="padding:4px 11px" onclick="S.goals.metric=\'cum_sales\';render()">📈 累计销售曲线</button>'
        + '<button class="seg-b ' + (chartMode === 'cum_profit' ? 'on' : '') + '" style="padding:4px 11px" onclick="S.goals.metric=\'cum_profit\';render()">📈 累计毛利曲线</button>'
        + '</div></div>'
        + '<div class="row-w sub" style="gap:12px;font-size:12px">'
        + '<span><span style="display:inline-block;width:11px;height:11px;border-radius:2px;background:#E2E8F0;border:1.2px solid #94A3B8;vertical-align:-1px;margin-right:4px"></span>月目标</span>'
        + '<span><span style="display:inline-block;width:11px;height:11px;border-radius:2px;background:#059669;vertical-align:-1px;margin-right:4px"></span>实发Excel</span>'
        + '<span><span style="display:inline-block;width:11px;height:11px;border-radius:2px;background:' + estMid + ';vertical-align:-1px;margin-right:4px"></span>领星预估(扣FBM)</span>'
        + (linkFc ? '<span><span style="display:inline-block;width:11px;height:11px;border-radius:2px;background:#6366F1;vertical-align:-1px;margin-right:4px"></span>备货推演(≤4月)</span>' : '')
        + '</div></div>'
        + '<div style="width:100%;overflow-x:auto"><svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;min-width:680px;height:auto;display:block;font-family:system-ui,-apple-system,sans-serif">'
        + svgDefs + gridSvg + plotBodySvg
        + '</svg></div>'
        + '<div class="sub" style="margin-top:4px;text-align:right">💡 柱顶左侧灰字 = 月目标(万)，右侧彩字 = 实绩/预估/备货推演(万)，底部色标 = 当月达成率 · 当前备货最多预估未来 4 个月</div>'
        + '</div>';

      // Real-Time Seasonal Supply x Sales Cycle Forecast Card (Max 4 Months Forward!)
      let seasonFcCard = '';
      if (sfc.hasHorizonInYear) {
        const renderSeaRow = function (sr, isBeyond) {
          const distTags = sr.horizonDist.length
            ? sr.horizonDist.map(function (d) { return d.month + '月' + Math.round(d.weight * 100) + '%'; }).join(' · ')
            : Object.keys(sr.rawWeights || {}).map(function (mk) { return mk + '月' + Math.round(sr.rawWeights[mk] * 100) + '%'; }).slice(0, 4).join(' · ');
          return '<tr style="' + (isBeyond ? 'opacity:0.65;background:#F8FAFC;' : '') + '">'
            + '<td><div class="row-w" style="gap:6px"><span style="width:9px;height:9px;border-radius:50%;background:' + sr.color + ';display:inline-block"></span><b>' + esc(sr.name) + '</b> <span class="sub">(' + sr.skus + '款)</span></div>'
            + '<div class="sub">' + esc(sr.cycle + ' · ' + sr.peak) + (sr.horizonSharePct > 0 && sr.horizonSharePct < 100 ? (' · <b style="color:#4338CA">4月窗占' + sr.horizonSharePct + '%</b>') : '') + '</div></td>'
            + '<td class="tnum"><b style="font-size:13px">' + sr.liveSupply.toLocaleString('en-US') + ' 件</b>'
            + '<div class="sub">在库' + sr.fbaAvail + ' · 在途' + sr.fbaInb + ' · 国内' + sr.localDom + ' · 待到' + sr.poWait + '</div></td>'
            + '<td>' + (isBeyond ? '<span class="sub">超4月未到备货期</span>' : ('<input id="gfc_add_' + sr.id + '" type="number" step="100" min="0" class="ctl tnum" style="width:82px;padding:3px 6px" value="' + sr.addQty + '" />')) + '</td>'
            + '<td class="tnum">' + (isBeyond ? '<span class="sub">—</span>' : ('<input id="gfc_st_' + sr.id + '" type="number" min="10" max="100" class="ctl tnum" style="width:56px;padding:3px 5px" value="' + sr.sellThroughPct + '" />%')) + '</td>'
            + '<td class="tnum">' + (isBeyond ? '<span class="sub">¥' + sr.avgPriceRmb + ' / ' + sr.marginPct + '%</span>' : ('<div class="row-w" style="gap:4px"><input id="gfc_pr_' + sr.id + '" type="text" inputmode="decimal" class="ctl tnum" style="width:58px;padding:3px 5px" value="' + sr.avgPriceRmb + '" /><input id="gfc_mg_' + sr.id + '" type="text" inputmode="decimal" class="ctl tnum" style="width:48px;padding:3px 5px" value="' + sr.marginPct + '" />%</div>')) + '</td>'
            + '<td class="tnum b">' + (isBeyond ? '<span class="sub">—</span>' : (sr.horizonUnits.toLocaleString('en-US') + ' 件')) + '</td>'
            + '<td class="tnum">' + (isBeyond ? '<span class="sub">不计入4月窗</span>' : ('<b style="color:#4338CA;font-size:13px">¥' + fWan(sr.horizonSalesWan) + '万</b>')) + '</td>'
            + '<td class="tnum">' + (isBeyond ? '<span class="sub">—</span>' : ('<b class="tok" style="font-size:13px">¥' + fWan(sr.horizonProfitWan) + '万</b>')) + '</td>'
            + '<td class="sub" style="max-width:165px;white-space:normal">' + esc(distTags || '—') + '</td></tr>';
        };

        seasonFcCard = '<div class="card" style="overflow:hidden;border:1.5px solid #C7D2FE">'
          + '<div class="c-head" style="background:#EEF2FF;flex-wrap:wrap;gap:8px">'
          + '<div><h2 style="color:#3730A3;margin:0">📦 实时联动：各季节备货数量 × 销售周期预估 <span class="tag tag-in" style="font-size:11px">最多预估未来 4 个月：' + esc(sfc.horizonLabel) + '</span></h2>'
          + '<div class="sub" style="margin-top:3px">实时读取领星「车翠婷」各季节美加 FBA 在库 + 在途 + 国内惠州仓 + 工厂采购待到货，按各节日真实流量周期铺入未来 4 个月（5–12月尚未到主备货期，不混入4月覆盖率）。</div></div>'
          + '<div class="row-w" style="gap:6px;flex-wrap:wrap">'
          + '<div class="seg" style="width:auto">'
          + '<button class="seg-b ' + (gs.fcScen === 'cons' ? 'on' : '') + '" style="padding:3px 9px" onclick="S.goals.fcScen=\'cons\';render()">保守 75%售罄</button>'
          + '<button class="seg-b ' + (gs.fcScen === 'base' ? 'on' : '') + '" style="padding:3px 9px" onclick="S.goals.fcScen=\'base\';render()">基准 85%售罄</button>'
          + '<button class="seg-b ' + (gs.fcScen === 'opt' ? 'on' : '') + '" style="padding:3px 9px" onclick="S.goals.fcScen=\'opt\';render()">冲刺 92%售罄</button>'
          + '</div>'
          + '<label class="row-w sub" style="gap:4px;cursor:pointer"><input type="checkbox"' + (gs.fcIncludeIg !== false ? ' checked' : '') + ' onchange="S.goals.fcIncludeIg=this.checked;render()" />含IG未建品新采</label>'
          + '<button class="btn btn-sm btn-soft" onclick="applyGoalSeasonInputs()">🔄 立即重算</button>'
          + '<button class="btn btn-sm btn-p" onclick="saveGoalSeasonPlan()">💾 保存方案</button>'
          + '<button class="btn btn-sm btn-ghost" onclick="resetGoalSeasonAdd()">↩ 清空追加</button>'
          + '</div></div>'
          + '<div class="tw"><table class="ct"><thead><tr>'
          + '<th>在窗季节 / 销售周期</th><th class="tnum">现有实时供给 (库+途+国内+待到)</th><th>追加备货(件)</th><th class="tnum">售罄率</th><th class="tnum">均价(¥) / 毛利%</th><th class="tnum">4月窗预计售出</th><th class="tnum">预计销售额</th><th class="tnum">预计净毛利</th><th>铺入月份权重</th>'
          + '</tr></thead><tbody>'
          + sfc.inHorizonSeasons.map(function (sr) { return renderSeaRow(sr, false); }).join('')
          + '<tr style="background:#EEF2FF;font-weight:800;border-top:2px solid #C7D2FE">'
          + '<td>未来 4 个月窗口合计</td>'
          + '<td class="tnum">' + sfc.totLiveSupply.toLocaleString('en-US') + ' 件</td>'
          + '<td class="tnum">+' + sfc.totAddQty.toLocaleString('en-US') + ' 件</td>'
          + '<td class="sub tnum">' + (gs.fcScen === 'cons' ? '75%' : gs.fcScen === 'opt' ? '92%' : '85%') + '</td>'
          + '<td class="sub tnum">均毛利 ' + (sfc.totHorizonSalesWan > 0 ? ((sfc.totHorizonProfitWan / sfc.totHorizonSalesWan) * 100).toFixed(1) : '0.0') + '%</td>'
          + '<td class="tnum">' + sfc.totHorizonUnits.toLocaleString('en-US') + ' 件</td>'
          + '<td class="tnum" style="color:#4338CA">¥' + fWan(sfc.totHorizonSalesWan) + '万 <span class="tag tag-in">' + sfc.horizonSalesCovPct + '%</span></td>'
          + '<td class="tnum tok">¥' + fWan(sfc.totHorizonProfitWan) + '万 <span class="tag tag-ok">' + sfc.horizonProfitCovPct + '%</span></td>'
          + '<td class="sub">对照1–4月目标 ' + sfc.horizonTargetSalesWan + '万/' + sfc.horizonTargetProfitWan + '万</td>'
          + '</tr></tbody></table></div>'
          + '<div style="padding:8px 14px;background:#F8FAFC;border-top:1px solid var(--line)" class="row-b">'
          + '<span class="sub">🗓️ 超 4 个月季节（' + sfc.beyondSeasons.map(function (x) { return x.name + (x.liveSupply > 0 ? (' 现' + x.liveSupply + '件') : ''); }).join(' · ') + '）尚未到主备货期，不计入4个月覆盖率。</span>'
          + '<button class="btn btn-sm btn-ghost" onclick="S.goals.fcShowBeyond=!S.goals.fcShowBeyond;render()">' + (gs.fcShowBeyond ? '收起超4月季节 ▲' : '查看超4月季节 ▼') + '</button>'
          + '</div>'
          + (gs.fcShowBeyond ? ('<div class="tw"><table class="ct"><tbody>' + sfc.beyondSeasons.map(function (sr) { return renderSeaRow(sr, true); }).join('') + '</tbody></table></div>') : '')
          + '</div>';
      }

      // 12-Month Detailed Ledger Table
      const ledgerRows = months.map(function (m) {
        if (m.preOnboard) {
          return '<tr style="background:#F8FAFC;opacity:0.58">'
            + '<td><div class="b">' + m.label + '</div><div class="sub">' + esc(m.seasonNote || '入职前') + '</div></td>'
            + '<td><span class="tag tag-n">⛔ 入职前 · 不计入</span></td>'
            + '<td class="tnum sub">/</td><td class="tnum sub">—</td><td class="tnum sub">/</td><td class="tnum sub">—</td><td class="tnum sub">—</td><td class="tnum sub">—</td>'
            + '<td class="sub">3.22 起算</td></tr>';
        }

        const mv = monthVis[m.month] || {};
        const useFc = Boolean(mv.useStockFc);
        const fcTopSeasons = useFc && mv.fcM && mv.fcM.seasons.length
          ? mv.fcM.seasons.slice(0, 3).map(function (x) { return x.name.split('/')[0].trim() + ' ' + x.salesWan.toFixed(1) + '万'; }).join(' · ')
          : '';

        const srcBadge = m.source === 'excel'
          ? '<span class="tag tag-ok">✅ 实发Excel</span>'
          : m.source === 'lingxing_est'
            ? ('<span class="tag tag-wn">🔮 领星预估' + (m.lingxingMeta && m.lingxingMeta.isPartial ? (' · ' + m.lingxingMeta.startDate.slice(5) + '~' + m.lingxingMeta.endDate.slice(5)) : '') + '</span>'
              + (m.lingxingMeta && m.lingxingMeta.staleRange ? ' <span class="tag tag-dg" style="font-size:10px">含3.22前</span>' : ''))
            : useFc
              ? '<span class="tag tag-in">📦 备货周期推演(≤4月)</span>'
              : (mv.beyondHorizon ? '<span class="tag tag-n">🗓️ 超4月未备货</span>' : (m.expectedSettled ? '<span class="tag tag-dg">📤 待传实发表</span>' : (m.isPastOrCurrent ? '<span class="tag tag-n">待拉领星</span>' : '<span class="tag tag-n">⏳ 待发生</span>')));

        const srcSub = m.source === 'excel' && m.settlementMeta
          ? (esc(m.settlementMeta.fileName || '') + (m.lxCompare ? (' · 比领星 ' + (m.lxCompare.profitDiffWan >= 0 ? '+' : '') + m.lxCompare.profitDiffWan + '万') : ''))
          : m.source === 'lingxing_est' && m.lingxingMeta
            ? (m.lingxingMeta.skuCount + ' SKU · ' + m.volume + '件(FBM ' + m.mfnVolume + ')')
            : useFc
              ? (esc(fcTopSeasons || '现有备货按周期分摊') + (mv.fcM ? (' · ' + mv.fcM.units.toLocaleString('en-US') + '件') : ''))
              : esc(m.seasonNote || '');

        const rowBg = m.isCurrentMonth
          ? 'background:#F0FDFA;'
          : useFc
            ? 'background:#F5F3FF;'
            : (m.highlight ? 'background:#FFFBEB;' : '');

        const salesCell = m.source !== 'empty'
          ? ('<b style="font-size:13px">' + fWan(m.salesWan) + '万</b>'
            + (m.salesAchPct !== null ? (' <span class="tag ' + (m.salesAchPct >= 100 ? 'tag-ok' : m.salesAchPct >= 80 ? 'tag-ac' : 'tag-wn') + '" style="font-size:10px;padding:1px 5px">' + m.salesAchPct + '%</span>') : ''))
          : useFc
            ? ('<b style="font-size:13px;color:#4338CA">' + fWan(mv.salesWan) + '万</b>'
              + (mv.salesAchPct !== null ? (' <span class="tag ' + (mv.salesAchPct >= 100 ? 'tag-ok' : mv.salesAchPct >= 75 ? 'tag-in' : 'tag-wn') + '" style="font-size:10px;padding:1px 5px">' + mv.salesAchPct + '%</span>') : '')
              + (m.targetSalesWan > 0 ? ('<div class="sub">' + (mv.salesWan >= m.targetSalesWan ? ('超额 +' + fWan(mv.salesWan - m.targetSalesWan) + '万') : ('缺口 -' + fWan(m.targetSalesWan - mv.salesWan) + '万')) + '</div>') : ''))
            : '<span class="sub">—</span>';

        const fbmCell = m.source === 'lingxing_est'
          ? ('<div class="b" style="color:#B45309">-' + fRmb0(m.fbmDeductRmb) + (m.fbmDetail.isManualOverride ? ' <span class="tag tag-in" style="font-size:9.5px;padding:0 4px">实付</span>' : '') + '</div>'
            + '<div class="sub">' + m.mfnVolume + '单(美' + m.mfnUsVolume + '/加' + m.mfnCaVolume + ')' + (m.mfnVolume > 0 ? (' · 均¥' + m.fbmDetail.avgUnitFbmRmb) : '') + '</div>')
          : (m.fbmDeductRmb > 0 ? ('<span class="sub">表含 -' + fRmb0(m.fbmDeductRmb) + '</span>') : '<span class="sub">—</span>');

        const finalProfCell = m.source !== 'empty'
          ? ('<b style="font-size:13px;color:' + (m.finalProfitWan >= 0 ? '#047857' : '#DC2626') + '">' + fWan(m.finalProfitWan) + '万</b>'
            + '<div class="sub">毛利率 <b>' + m.marginPct + '%</b>' + (m.profitAchPct !== null ? (' · 达成 ' + m.profitAchPct + '%') : '') + '</div>')
          : useFc
            ? ('<b style="font-size:13px;color:#4338CA">' + fWan(mv.profitWan) + '万</b>'
              + '<div class="sub">覆盖 <b>' + (mv.profitAchPct != null ? (mv.profitAchPct + '%') : '—') + '</b> · 毛利率 ' + (mv.salesWan > 0 ? ((mv.profitWan / mv.salesWan) * 100).toFixed(1) : '0.0') + '%</div>')
            : '<span class="sub">—</span>';

        let mainTr = '<tr style="' + rowBg + '">'
          + '<td><div class="b">' + m.label + (m.rangeHint ? (' <span class="tag tag-ac" style="font-size:10px">' + esc(m.rangeHint) + '</span>') : '') + (m.isCurrentMonth ? ' <span class="tag tag-ac" style="font-size:10px">本月</span>' : '') + (m.highlight ? ' <span class="tag tag-wn" style="font-size:10px">重点</span>' : '') + '</div>'
          + '<div class="sub" style="max-width:165px;white-space:normal">' + esc(m.seasonNote || '') + '</div></td>'
          + '<td>' + srcBadge + '<div class="sub" style="margin-top:2px;max-width:210px;white-space:normal">' + srcSub + '</div></td>'
          + '<td class="tnum">' + (m.targetSalesWan > 0 ? ('<b>' + m.targetSalesWan + '万</b>') : '<span class="sub">/</span>') + '</td>'
          + '<td class="tnum">' + salesCell + '</td>'
          + '<td class="tnum">' + (m.targetProfitWan > 0 ? (m.targetProfitWan + '万') : '<span class="sub">/</span>') + '</td>'
          + '<td class="tnum">' + (m.lingxingMeta ? ('<span>' + fWan(m.rawProfitWan) + '万</span><div class="sub">' + fRmb0(m.rawProfitRmb) + '</div>') : '<span class="sub">—</span>') + '</td>'
          + '<td class="tnum">' + fbmCell + '</td>'
          + '<td class="tnum">' + finalProfCell + '</td>'
          + '<td><div class="row-w" style="gap:4px;flex-wrap:wrap">'
          + '<button class="btn btn-sm" style="padding:3px 7px;font-size:11px" onclick="openGoalUpload(\'' + m.ym + '\')" title="上传本月真实业绩Excel">📤 传表</button>'
          + '<button class="btn btn-sm ' + (gs.editYm === m.ym ? 'btn-soft' : '') + '" style="padding:3px 7px;font-size:11px" onclick="S.goals.editYm=(S.goals.editYm===\'' + m.ym + '\'?\'\':\'' + m.ym + '\');render()">✏️ 录入</button>'
          + (m.lingxingMeta ? ('<button class="btn btn-sm ' + (gs.expYm === m.ym ? 'btn-soft' : '') + '" style="padding:3px 7px;font-size:11px" onclick="S.goals.expYm=(S.goals.expYm===\'' + m.ym + '\'?\'\':\'' + m.ym + '\');render()">🔍 FBM明细</button>') : '')
          + (!m.lingxingMeta && useFc && mv.fcM && mv.fcM.seasons.length ? ('<button class="btn btn-sm ' + (gs.expYm === m.ym ? 'btn-soft' : '') + '" style="padding:3px 7px;font-size:11px" onclick="S.goals.expYm=(S.goals.expYm===\'' + m.ym + '\'?\'\':\'' + m.ym + '\');render()">🔍 季节构成</button>') : '')
          + (m.isPastOrCurrent ? ('<button class="btn btn-sm btn-ghost" style="padding:3px 6px;font-size:11px" onclick="syncGoalsLingxing([' + m.month + '],false)" title="单独重拉本月领星订单利润">🔄</button>') : '')
          + '</div></td></tr>';

        // Inline manual edit row
        if (gs.editYm === m.ym) {
          mainTr += '<tr style="background:#F0FDF4"><td colspan="9" style="padding:12px 14px">'
            + '<div class="row-b" style="margin-bottom:8px"><div class="b" style="color:#065F46">✏️ 录入 / 核对 ' + m.ym + ' 实发业绩（保存后将锁定为实发值，不再被领星预估覆盖）</div>'
            + '<button class="btn btn-sm btn-ghost" onclick="S.goals.editYm=\'\';render()">收起</button></div>'
            + '<div class="g4" style="gap:10px">'
            + '<label class="sub b">实发销售额 (万元)<input id="gm_sales_' + m.ym + '" type="text" inputmode="decimal" class="ctl tnum" style="width:100%;margin-top:3px" value="' + esc(m.source !== 'empty' ? m.salesWan : '') + '" placeholder="如 42.65" /></label>'
            + '<label class="sub b">实发毛利额 (万元)<input id="gm_prof_' + m.ym + '" type="text" inputmode="decimal" class="ctl tnum" style="width:100%;margin-top:3px" value="' + esc(m.source !== 'empty' ? m.finalProfitWan : '') + '" placeholder="如 8.35" /></label>'
            + '<label class="sub">实发提成 (人民币元 · 可选)<input id="gm_comm_' + m.ym + '" type="text" inputmode="decimal" class="ctl tnum" style="width:100%;margin-top:3px" value="' + esc(m.commissionRmb || '') + '" placeholder="如 4180" /></label>'
            + '<label class="sub">备注<input id="gm_note_' + m.ym + '" class="ctl" style="width:100%;margin-top:3px" value="' + esc(m.settlementMeta ? m.settlementMeta.note : '') + '" placeholder="如 已扣FBM实付运费" /></label>'
            + '</div>'
            + '<div class="row-b" style="margin-top:10px">'
            + (m.source === 'excel' ? ('<button class="btn btn-sm" style="color:#DC2626;border-color:#FCA5A5" onclick="clearGoalMonth(\'' + m.ym + '\')">↩ 清除实发记录，退回领星预估</button>') : '<span class="sub">提示：也可以点左侧「📤 传表」直接上传财务 Excel 自动解析。</span>')
            + '<button class="btn btn-p btn-sm" onclick="saveGoalMonthEdit(\'' + m.ym + '\')">💾 保存实发业绩</button>'
            + '</div></td></tr>';
        }

        // Inline FBM SKU breakdown & actual freight override row
        if (gs.expYm === m.ym && m.lingxingMeta) {
          const items = m.fbmDetail.items || [];
          const shops = m.lingxingMeta.byShop || [];
          mainTr += '<tr style="background:#FFFBEB"><td colspan="9" style="padding:12px 14px">'
            + '<div class="row-b" style="margin-bottom:8px;flex-wrap:wrap;gap:8px">'
            + '<div class="b" style="color:#92400E">🔍 ' + m.ym + ' 领星订单利润 &amp; FBM 运费扣减明细（区间 ' + esc(m.lingxingMeta.startDate + ' ~ ' + m.lingxingMeta.endDate) + '）</div>'
            + '<button class="btn btn-sm btn-ghost" onclick="S.goals.expYm=\'\';render()">收起明细</button></div>'
            + '<div class="row-w" style="gap:8px;margin-bottom:10px;flex-wrap:wrap">'
            + shops.map(function (sh) {
              return '<span class="tag tag-n tnum"><b>' + esc(sh.shop) + '</b>：销售 ¥' + fWan(sh.salesRmb / 10000) + '万 · 领星毛利 ¥' + fWan(sh.rawGpRmb / 10000) + '万 · FBA ' + sh.afnVol + ' / FBM ' + sh.mfnVol + '</span>';
            }).join('')
            + '</div>'
            + '<div class="row-b" style="background:#fff;padding:8px 10px;border-radius:8px;border:1px solid #FDE68A;margin-bottom:10px;flex-wrap:wrap;gap:8px">'
            + '<div class="sub">' + (isHistMode ? ('按领星历史实收单价核算 FBM 运费（命中 ' + (m.fbmDetail.histMatchedCount || 0) + '/' + items.length + ' 款实收）：') : '自动按公式估算 FBM 运费：') + '<b>' + fRmb0(m.fbmDetail.estFbmShipRmb) + '</b>' + (m.mfnLogisticsAlreadyRmb > 0 ? ('（领星内部另已计默认头程 ' + fRmb0(m.mfnLogisticsAlreadyRmb) + ' · 买家付FBM运费收入 ' + fRmb0(m.buyerShipRevRmb) + '）') : '') + '</div>'
            + '<div class="row-w" style="gap:6px">'
            + '<input id="gfbm_ov_' + m.ym + '" type="text" inputmode="decimal" class="ctl tnum" style="width:120px;padding:3px 7px" value="' + esc(m.fbmDetail.isManualOverride ? m.fbmDeductRmb : '') + '" placeholder="填实付运费(元)" />'
            + '<input id="gfbm_note_' + m.ym + '" class="ctl" style="width:130px;padding:3px 7px" value="' + esc(m.fbmDetail.overrideNote || '') + '" placeholder="运费账单备注" />'
            + '<button class="btn btn-sm btn-p" onclick="saveGoalFbmOverride(\'' + m.ym + '\',false)">改用实付运费</button>'
            + (m.fbmDetail.isManualOverride ? ('<button class="btn btn-sm" onclick="saveGoalFbmOverride(\'' + m.ym + '\',true)">恢复自动算</button>') : '')
            + '</div></div>'
            + (items.length ? (
              '<div class="tw" style="max-height:240px;background:#fff;border-radius:8px;border:1px solid #FDE68A"><table class="ct"><thead><tr>'
              + '<th>SKU / 型号 / 品名</th><th>店铺/站点</th><th class="tnum">FBM件数</th><th class="tnum">本地毛重</th><th class="tnum">单件运费 / 来源</th><th class="tnum">扣减FBM运费</th><th class="tnum">买家付运费收入</th><th class="tnum">领星原毛利</th>'
              + '</tr></thead><tbody>'
              + items.map(function (it) {
                return '<tr>'
                  + '<td><b>' + esc(it.localSku) + '</b> <span class="sub">' + esc(it.asin) + '</span><div class="sub">' + esc(it.name) + '</div></td>'
                  + '<td><span class="tag ' + (it.site === 'CA' ? 'tag-wn' : 'tag-ac') + '">' + esc(it.shop) + '</span></td>'
                  + '<td class="tnum b">' + it.mfnVol + ' 件</td>'
                  + '<td class="tnum">' + it.weightG + ' g</td>'
                  + '<td class="tnum"><b>¥' + Number(it.unitFbmRmb).toFixed(2) + '</b>' + (it.fbmRateSrc ? ('<div class="sub" style="' + (it.isHistReal ? 'color:#0F766E' : '') + '">' + esc(it.fbmRateSrc) + '</div>') : '') + '</td>'
                  + '<td class="tnum b" style="color:#B45309">-' + fRmb0(it.netDeductRmb) + '</td>'
                  + '<td class="tnum tok">+' + fRmb0(it.mfnShipRevRmb) + '</td>'
                  + '<td class="tnum">' + fRmb0(it.rawGpRmb) + '</td></tr>';
              }).join('') + '</tbody></table></div>'
            ) : '<div class="sub">本月无 FBM 自发货出单（全量 FBA 发货，无需扣减 FBM 运费）。</div>')
            + '</td></tr>';
        } else if (gs.expYm === m.ym && useFc && mv.fcM && mv.fcM.seasons.length) {
          mainTr += '<tr style="background:#EEF2FF"><td colspan="9" style="padding:12px 14px">'
            + '<div class="row-b" style="margin-bottom:8px"><div class="b" style="color:#3730A3">📦 ' + m.ym + ' 备货周期推演 · 季节构成明细（合计 ' + mv.fcM.units.toLocaleString('en-US') + ' 件 · 预计销售 ¥' + fWan(mv.salesWan) + '万 · 预计毛利 ¥' + fWan(mv.profitWan) + '万）</div>'
            + '<button class="btn btn-sm btn-ghost" onclick="S.goals.expYm=\'\';render()">收起明细</button></div>'
            + '<div class="row-w" style="gap:8px;flex-wrap:wrap">'
            + mv.fcM.seasons.map(function (sn) {
              const pct = mv.salesWan > 0 ? Math.round((sn.salesWan / mv.salesWan) * 100) : 0;
              return '<div class="stat-box" style="padding:7px 11px;min-width:170px;background:#fff;border:1px solid #C7D2FE">'
                + '<div class="row-w" style="gap:6px"><span style="width:8px;height:8px;border-radius:50%;background:' + sn.color + ';display:inline-block"></span><b style="font-size:12px">' + esc(sn.name) + '</b> <span class="sub tnum">' + pct + '%</span></div>'
                + '<div class="tnum" style="margin-top:4px"><b style="color:#4338CA">¥' + fWan(sn.salesWan) + '万</b> · <span class="tok b">毛利 ¥' + fWan(sn.profitWan) + '万</span></div>'
                + '<div class="sub tnum">预计出货 ' + sn.units.toLocaleString('en-US') + ' 件</div></div>';
            }).join('')
            + '</div></td></tr>';
        }

        return mainTr;
      }).join('');

      const ledgerCard = '<div class="card" style="overflow:hidden">'
        + '<div class="c-head"><h2>📋 ' + g.year + ' 月度目标达成与 FBM 运费扣减台账</h2>'
        + '<span class="sub">合计：销售额 <b class="tnum">¥' + fWan(linkFc ? projSalesTotalWan : k.totalSalesWan) + '万</b> / ' + k.salesTargetWan + '万 · 净毛利 <b class="tnum tok">¥' + fWan(linkFc ? projProfitTotalWan : k.totalProfitWan) + '万</b> / ' + k.profitTargetWan + '万' + (k.totalFbmDeductRmb > 0 ? (' · 已扣FBM运费 <b class="tnum tw">-' + fRmb0(k.totalFbmDeductRmb) + '</b>') : '') + '</span></div>'
        + '<div class="tw"><table class="ct"><thead><tr>'
        + '<th>月份 &amp; 季节节奏</th><th>数据来源</th><th class="tnum">销售目标</th><th class="tnum">实绩/预估销售</th><th class="tnum">毛利目标</th><th class="tnum">领星原毛利</th><th class="tnum">扣减FBM运费</th><th class="tnum">最终净毛利</th><th>操作</th>'
        + '</tr></thead><tbody>'
        + ledgerRows
        + '<tr style="background:#F8FAFC;font-weight:800;border-top:2px solid var(--line)">'
        + '<td>全年合计' + (linkFc ? ' (含4月备货)' : '') + '</td>'
        + '<td class="sub">实发 ' + k.settledMonthsCount + '月 + 预估 ' + k.estMonthsCount + '月' + (linkFc ? (' + 备货推演 ' + sfc.horizonMonthsInYear.length + '月') : '') + '</td>'
        + '<td class="tnum">' + k.salesTargetWan + '万</td>'
        + '<td class="tnum">¥' + fWan(linkFc ? projSalesTotalWan : k.totalSalesWan) + '万 <span class="tag tag-ac">' + (linkFc ? projSalesPct : k.salesPct) + '%</span></td>'
        + '<td class="tnum">' + k.profitTargetWan + '万</td>'
        + '<td class="tnum sub">—</td>'
        + '<td class="tnum" style="color:#B45309">' + (k.totalFbmDeductRmb > 0 ? ('-' + fRmb0(k.totalFbmDeductRmb)) : '—') + '</td>'
        + '<td class="tnum tok">¥' + fWan(linkFc ? projProfitTotalWan : k.totalProfitWan) + '万 <span class="tag tag-ok">' + (linkFc ? projProfitPct : k.profitPct) + '%</span></td>'
        + '<td class="sub">净利率 ' + (projSalesTotalWan > 0 ? ((projProfitTotalWan / projSalesTotalWan) * 100).toFixed(1) : k.overallMarginPct) + '%</td>'
        + '</tr></tbody></table></div></div>';

      // 2027 Model Reference Card (from 车翠婷2027年目标拆分表.xlsx)
      let modelRefCard = '';
      if (g.yearMeta.modelRef) {
        const mr = g.yearMeta.modelRef;
        modelRefCard = '<div class="card c-pad">'
          + '<div class="row-b" style="cursor:pointer" onclick="S.goals.modelRefOpen=!S.goals.modelRefOpen;render()">'
          + '<div class="b">🎯 2027 年度 500万 / 110万毛利 · S/A 级产品款数反推模型（来自《车翠婷2027年目标拆分表》）</div>'
          + '<span class="sub">' + (gs.modelRefOpen ? '收起 ▲' : '展开 ▼') + '</span></div>'
          + (gs.modelRefOpen ? (
            '<div class="g3" style="margin-top:10px;gap:10px">'
            + '<div class="stat-box"><div class="l">🌟 S级标杆产品（目标 ' + mr.sGrade.needCount + ' 款 · 约10-11款）</div>'
            + '<div class="v tnum tok">均款 ¥' + mr.sGrade.avgSalesWan + '万 / 毛利 ¥' + mr.sGrade.avgProfitWan + '万</div>'
            + '<div class="sub">单款预估 ' + mr.sGrade.avgUnits + ' 件 · 毛利率 ' + mr.sGrade.marginPct + '% · 贡献毛利 ¥' + mr.sGrade.needProfitWan + '万</div></div>'
            + '<div class="stat-box"><div class="l">💎 A级腰部主力（目标 ' + mr.aGrade.needCount + ' 款）</div>'
            + '<div class="v tnum tt">均款 ¥' + mr.aGrade.avgSalesWan + '万 / 毛利 ¥' + mr.aGrade.avgProfitWan + '万</div>'
            + '<div class="sub">单款预估 ' + mr.aGrade.avgUnits + ' 件 · 毛利率 ' + mr.aGrade.marginPct + '% · 贡献毛利 ¥' + mr.aGrade.needProfitWan + '万</div></div>'
            + '<div class="stat-box"><div class="l">🌿 全年销量 &amp; 四季独立赛道</div>'
            + '<div class="v tnum">' + mr.totalEstUnits.toLocaleString('en-US') + ' 件 · 均价 ¥' + mr.avgPriceRmb + '</div>'
            + '<div class="sub">' + esc(mr.evergreenNote) + '</div></div>'
            + '</div>'
          ) : '')
          + '</div>';
      }

      return '<div class="stack">' + topBar + cfgPanel + targetPanel + importPanel + kpiCards + chartCard + seasonFcCard + ledgerCard + modelRefCard + '</div>';
    }

