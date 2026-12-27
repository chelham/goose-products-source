// Session-only. Reuse the live forecast function, never the current product snapshot.
const GooseBacktest = (() => {
  const metrics = ['US销量','CA销量','US访客','US曝光','US点击率%','US自然单占比%','US广告费占比%','US广告前毛利率%','US期末可售'];
  const header = ['店铺','款号','季节','起广日','截单日','样本组','期间断货','截至截单累计销量',
    ...[7,14].flatMap(n => metrics.map(m => '前'+n+'天'+m))];
  const demo = [
    ['示例店','模拟01','圣诞节','2025-08-20','2025-12-18','验证','否',1600,21,2,175,12000,2.1,38,16,40,54,52,7,440,28000,2.3,50,14,41,30],
    ['示例店','模拟02','秋季','2025-07-20','2025-11-12','验证','否',320,6,1,85,5400,1.4,20,30,32,30,17,2,180,10000,1.5,26,25,33,20],
    ['示例店','模拟03','秋季','2025-07-20','2025-11-12','验证','是',120,7,1,60,5200,1.8,26,20,32,11,16,2,140,11000,1.7,38,18,31,2],
  ];
  function parse(text) {
    const lines = text.replace(/^\uFEFF/,'').trimEnd().split(/\r?\n/);
    const sep = lines[0].includes('\t') ? '\t' : ',';
    return lines.map((line,i) => {
      let value='', quoted=false, row=[];
      for (let j=0;j<line.length;j++) {
        const c=line[j];
        if (c==='"') {
          if (quoted && line[j+1]==='"') { value+='"'; j++; }
          else quoted=!quoted;
        } else if (!quoted && c===sep) { row.push(value.trim()); value=''; }
        else value+=c;
      }
      if (quoted) throw Error('第'+(i+1)+'行引号未闭合');
      return [...row,value.trim()];
    });
  }
  function day(str) {
    const dt=Date.parse(str+'T00:00:00Z');
    if (!Number.isFinite(dt) || new Date(dt).toISOString().slice(0,10)!==str) throw Error('日期请用 YYYY-MM-DD');
    return dt/86400000;
  }
  function numeric(v,percent=false) {
    const s=percent ? v.replace(/%$/,'') : v;
    if (!/^-?\d+(\.\d+)?$/.test(s) || !Number.isFinite(+s) ||
      (!percent && (!Number.isSafeInteger(+s) || +s<0))) throw Error('检查空值、件数及百分数');
    return +s;
  }
  function run(rows, seasons, predict, today) {
    const keys=new Set(), result=[];
    if (!rows.length) throw Error('没有样本行');
    rows.forEach((row,i)=>{
      try {
        if (row.length!==header.length) throw Error('列数与模板不一致');
        const [store,sku,season,start,end,group,out,total]=row;
        if (!store || !sku || /^[=+@-]/.test(store) || /^[=+@-]/.test(sku)) throw Error('请检查店铺与款号');
        const seasonId=Object.keys(seasons).find(k=>seasons[k].name===season || k===season);
        if (!seasonId) throw Error('无法识别季节 '+season);
        const span=day(end)-day(start)+1;
        if (span<=14 || day(end)>=day(today)) throw Error('仅接受已过截单日且超过14天的周期');
        if (!['验证','建模'].includes(group) || !['是','否','未知'].includes(out)) throw Error('请检查样本组和断货标记');
        const key=JSON.stringify([store,sku,start]);
        if (keys.has(key)) throw Error('重复的店铺、款号及起广日');
        keys.add(key);
        const actual=numeric(total);
        let prior;
        const windows=[7,14].map((n,j)=>{
          const values=row.slice(8+9*j,17+9*j).map((v,k)=>
            k===8 && !v && out!=='否' ? undefined : numeric(v,k>=4 && k<=7));
          const [usVol,caVol,sess,impr,ctr,nat,tacos,preM,usAvail]=values;
          if (ctr<0 || ctr>100 || nat<0 || nat>100 || tacos<0 || preM>100) throw Error('百分数超出范围');
          if (prior && values.slice(0,4).some((v,k)=>v<prior[k])) throw Error('14天累计值小于7天');
          prior=values;
          const sold=usVol+caVol;
          if (sold>actual) throw Error('窗口销量大于全季销量');
          // No final sales, stockout flag or later window is passed to the predictor.
          const ev=predict({seasonId,winDays:n,observedDays:n,dLeft:span-n,usVol,caVol,
            sess,impr,ctr,nat,tacos,preM,usAvail,rawCvr:sess?100*usVol/sess:0,
            scenFactor:1,uncensored:true});
          const forecast=ev.earlyTier==='WAIT'?null:ev.sugTotalQty;
          const remaining=actual-sold;
          return {tier:ev.earlyTier,score:ev.score,forecast,remaining,
            error:forecast===null?null:forecast-remaining,base:Math.round(sold/n*(span-n))};
        });
        const reason=out==='是'?'断货':out==='未知'?'库存未知':windows.some(w=>w.forecast===null)?'样本不足':'可比较';
        result.push({store,sku,season:seasons[seasonId].name,start,end,group,out,actual,windows,reason});
      } catch(err) {throw Error('第'+(i+2)+'行 · '+err.message);}
    });
    return result;
  }
  function summarize(rows,j) {
    const valid=rows.filter(r=>r.reason==='可比较');
    const sum=f=>valid.reduce((s,r)=>s+f(r.windows[j]),0);
    const actual=sum(w=>w.remaining), abs=sum(w=>Math.abs(w.error));
    return {n:valid.length,mae:valid.length?abs/valid.length:null,
      wape:actual?100*abs/actual:null,bias:actual?100*sum(w=>w.error)/actual:null,
      naive:actual?100*sum(w=>Math.abs(w.base-w.remaining))/actual:null};
  }

  let data=[], source='', message='', group='验证', season='全部';
  const lx={store:'Giga',season:'christmas',asin:'',start:'',end:'',group:'建模',stock:'未知',
    s7:'',s14:'',freight:'',usOnly:false,busy:false,notice:''};
  function choices() {
    return (DATA?.us?.products||[]).filter(p=>p.store===lx.store && p.seasonId===lx.season);
  }
  function selectProduct(asin) {
    const batch=asin.startsWith('batch:')?asin.slice(6):'';
    lx.asin=batch?'':asin;
    const p=choices().find(x=>x.asin===asin);
    lx.start=batch||p?.adStartDate||'';
    lx.end=lx.start?fcNextCutoffDays(FC_SEASON_META[lx.season].mmdd,lx.start).cutoffDate:'';
    lx.stock='未知'; lx.s7=''; lx.s14=''; lx.freight=''; lx.notice='';
    refresh();
  }
  function historyForm() {
    if(typeof DATA==='undefined' || !DATA?.us?.products) return '';
    const opts=(list,key)=>list.map(([v,n])=>`<option value="${esc(v)}" ${lx[key]===v?'selected':''}>${esc(n)}</option>`).join('');
    const field=(key,label,type='date')=>`<label>${label} <input class="ctl" type="${type}" step="any" value="${esc(lx[key])}" oninput="GooseBacktest.lx.${key}=this.value"></label>`;
    const list=choices();
    const batches=[...new Set(list.map(p=>p.adStartDate).filter(Boolean))].sort().reverse()
      .map(d=>['batch:'+d,d+' 同日批次 · '+list.filter(p=>p.adStartDate===d).length+'款']);
    return `<fieldset class="card c-pad" style="min-width:0;border:1px solid #bddbd6;margin:0 0 12px" ${lx.busy?'disabled':''}>
      <b>领星历史回测</b><p class="sub">使用本机服务已配置的领星连接。仅点击时拉取。起广日按广告活动、截单日按季节预填，请核对。整批只选起广和截单日期均相同的款。批量拉取保留已核实库存的单款结果。切换美加合计与仅美国站会替换下方结果。</p>
      <div class="row-w" style="gap:8px;flex-wrap:wrap">
      <select class="ctl" onchange="GooseBacktest.lx.store=this.value;GooseBacktest.selectProduct('')">${opts(['Giga','InGozen'].map(x=>[x,x]),'store')}</select>
      <select class="ctl" onchange="GooseBacktest.lx.season=this.value;GooseBacktest.selectProduct('')">${opts(Object.entries(FC_SEASON_META).map(([v,m])=>[v,m.name]),'season')}</select>
      <select class="ctl" style="max-width:100%" onchange="GooseBacktest.selectProduct(this.value)">${opts([['','同日起广批次 · 本季共 '+list.length+' 款'],...batches,...list.map(p=>[p.asin,(p.model||p.msku)+' · '+p.asin+' · '+(p.adStartDate||'起广日待填')])],'asin')}</select>
      ${field('start','起广日')}${field('end','截单日')}
      <select class="ctl" onchange="GooseBacktest.lx.group=this.value">${opts([['建模','建模组'],['验证','独立验证组']],'group')}</select>
      <label><input type="checkbox" ${lx.usOnly?'checked':''} onchange="GooseBacktest.lx.usOnly=this.checked"> 仅美国站（不计加拿大销量）</label></div>
      <p class="sub">历史库存无法从当前报表核实。未填写时按无低库存加成试算，不纳入准确率。单款可补填真实库存。FBM 订单需填当期平均单件运费。</p>
      <div class="row-w" style="gap:8px;flex-wrap:wrap">
      ${lx.asin?`<label>曾断货 <select class="ctl" onchange="GooseBacktest.lx.stock=this.value">${opts(['未知','是','否'].map(x=>[x,x]),'stock')}</select></label>
      ${field('s7','第7天可售','number')}${field('s14','第14天可售','number')}`:''}
      ${field('freight','FBM 运费 USD','number')}
      <button class="btn btn-p" onclick="GooseBacktest.pull()">${lx.busy?'正在拉取历史报表…':'从领星拉取并回测'}</button></div>
      <div role="status" style="margin-top:8px">${esc(lx.notice)}</div></fieldset>`;
  }
  async function pull() {
    if (lx.busy) return;
    lx.busy=true; lx.notice=''; refresh();
    try {
      const {start,end,store,usOnly,freight}=lx;
      if (!start || !end || day(end)-day(start)<14) throw Error('请核对起广日与截单日');
      if(lx.asin && [lx.s7,lx.s14].some(v=>v!=='' && (!Number.isInteger(+v)|| +v<0))) throw Error('可售库存应填非负整数');
      const selected=choices().filter(p=>lx.asin?p.asin===lx.asin:p.adStartDate===start);
      if (!selected.length) throw Error('没有匹配该起广日的商品，请选择具体款号');
      const issues=[];
      const items=selected.flatMap(p=>{
        const matches=(DATA.ca?.products||[]).filter(x=>x.store===store && x.asin===p.asin);
        const byModel=matches.length?matches:(DATA.ca?.products||[]).filter(x=>x.store===store && p.model && x.model===p.model);
        if(!usOnly && byModel.length!==1) {issues.push(p.asin+' 加拿大链接无法唯一匹配');return [];}
        return {us:p.asin,ca:byModel[0]?.asin};
      });
      if(!items.length) throw Error('加拿大链接无法唯一匹配，请核对或切换仅美国站');
      if(!usOnly && new Set(items.map(x=>x.ca)).size!==items.length) throw Error('多个美国款匹配同一个加拿大链接，请分款核对');
      const res=await fetch('/api/backtest/history',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({store,start,end,items,usOnly,freight})});
      const json=await res.json();
      if(!res.ok || !Array.isArray(json.records)) throw Error(json.error||'历史报表不可用，请检查服务版本');
      const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
      const good=[];
      for(const rec of json.records) {
        const p=selected.find(x=>x.asin===rec.asin);
        if(!p || rec.error) {issues.push(rec.asin+' '+(rec.error||'无法匹配'));continue;}
        try {
          const stock=lx.s7!=='' && lx.s14!=='' ? lx.stock : lx.stock==='是'?'是':'未知';
          const row=[store+(usOnly?' US':' US+CA'),(p.model||p.msku)+' / '+rec.asin,lx.season,start,end,lx.group,stock,rec.total,
            ...rec.values.flatMap((v,i)=>[...v,[lx.s7,lx.s14][i]])].map(String);
          const [r]=run([row],FC_SEASON_META,evaluateEarlyReaction,today);
          good.push(r);
        } catch(e) { issues.push(rec.asin+' '+e.message); }
      }
      const label=usOnly?'领星 · 仅美国站':'领星 · 美加合计';
      if(good.length) {
        const key=r=>JSON.stringify([r.store,r.sku,r.start]);
        const merged=new Map((source===label?data:[]).map(r=>[key(r),r]));
        good.forEach(r=>{
          const old=merged.get(key(r));
          if (!lx.asin && old && old.out!=='未知' && r.out==='未知') return;
          merged.set(key(r),r);
        });
        data=[...merged.values()]; source=label; group=lx.group; season='全部'; message='';
      }
      lx.notice='本次完成 '+good.length+' 款，跳过 '+issues.length+' 款。'+issues.join('；')+(good.length?'':'下方保留上次结果。');
    } catch(e) { lx.notice=e.message+'。本次未更新结果。'; }
    finally {lx.busy=false;refresh();}
  }
  function refresh(){ const el=document.getElementById('btPanel'); if(el) el.innerHTML=panel(); }
  function accept(rows,label) {
    if(lx.busy) return;
    lx.notice='';
    try {
      const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
      data=run(rows,FC_SEASON_META,evaluateEarlyReaction,today);
      group=data.some(r=>r.group==='验证')?'验证':'建模';
      season='全部'; source=label; message='';
    } catch(e) { data=[]; source=''; message=e.message; }
    refresh();
  }
  async function upload(file) {
    if (!file) return;
    try {
      if (file.size>5000000) throw Error('请分批导入，每次不超过5 MB');
      const [names,...rows]=parse(await file.text());
      if (JSON.stringify(names)!==JSON.stringify(header)) throw Error('请使用模板的列名和顺序，保存为 UTF-8 CSV');
      accept(rows.filter(row=>row.some(Boolean)),file.name);
    } catch(e) { data=[]; source=''; message=e.message; refresh(); }
  }
  const filtered=()=>data.filter(r=>r.group===group && (season==='全部'||r.season===season));
  function exportResults() {
    const head=['来源','店铺','款号','季节','起广日','截单日','样本组','断货','纳入状态','全季实销'];
    const fields=['等级','评分','预测剩余','实际剩余','误差','等速基线'];
    dlCsv('goose-backtest.csv',head.concat(...[7,14].map(n=>fields.map(f=>n+'天'+f))),
      filtered().map(r=>['文件 '+source,r.store,r.sku,r.season,r.start,r.end,r.group,r.out,r.reason,r.actual,
        ...r.windows.flatMap(w=>[w.tier,w.score,w.forecast,w.remaining,w.error,w.base])]));
  }
  const fmt=(x,unit='')=>x==null?'—':x.toFixed(1)+unit;
  function panel(){
    const rows=filtered(),valid=rows.filter(r=>r.reason==='可比较');
    const stats=[0,1].map(j=>summarize(rows,j));
    const options=(arr,current)=>arr.map(v=>'<option '+(v===current?'selected':'')+'>'+esc(v)+'</option>').join('');
    const table=(labels,body)=>'<div class="tw"><table class="ct"><thead><tr>'+labels.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+body.map(row=>'<tr>'+row.map(v=>'<td>'+esc(v??'—')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
    return `<div class="stack">${historyForm()}
      <div class="card c-pad"><div class="row-b"><b>新品备货回测 · 截单前剩余销量</b>
      <div class="row-w"><button class="btn" onclick="GooseBacktest.template()">下载空白模板</button>
      <button class="btn" onclick="GooseBacktest.example()">查看模拟案例</button>
      <label class="btn btn-p">导入 CSV<input hidden type="file" accept=".csv,.tsv" onchange="GooseBacktest.upload(this.files[0])"></label></div></div>
      <p class="sub">每行一个店铺、款号和销售季。只在本页内存中计算，刷新后清除。不会改动线上评分和采购。</p>
      <details ${data.length?'':'open'}><summary>填表与统计口径</summary>
      <p>日期填 YYYY-MM-DD。起广当天算第 1 天。分别填前 7 天、前 14 天累计值。销量填件数，累计实销包含起广日至截单日的美加销量。截单日须按当时计划填写。</p>
      <p>百分数填 12.5 表示 12.5%。US 广告前毛利率需扣除 FBM 运费，期末可售填对应窗口最后一天的库存。无加拿大销售填 0，数据缺失请勿填 0。</p>
      <p>样本组填「建模」或「验证」。原 51 款及调参用过的款放在建模组，验证组仅放独立新样本。期间断货填「是」「否」或「未知」。断货、库存未知、任一窗口样本不足均不参加两期对比。</p>
      <p>季节可填 ${Object.values(FC_SEASON_META).map(m=>esc(m.name)).join('、')}。使用标准情景的不断货模型。评估的是剩余销量，未评价实际采购数量或利润。</p></details>
      ${message?'<p class="td">'+esc(message)+'</p>':''}</div>
      ${data.length?`<div class="card c-pad"><div class="row-b"><b>${esc(source)} · 共 ${data.length} 款次</b>
      <div class="row-w"><select class="ctl" onchange="GooseBacktest.filter('group',this.value)">${options(['验证','建模'],group)}</select>
      <select class="ctl" onchange="GooseBacktest.filter('season',this.value)">${options(['全部',...new Set(data.map(r=>r.season))],season)}</select>
      <button class="btn" ${rows.length?'':'disabled'} onclick="GooseBacktest.exportResults()">导出当前明细</button>
      <button class="btn" onclick="GooseBacktest.clear()">清除</button></div></div>
      <p>${group==='建模'?'建模组仅供复盘，不能代表新款准确率。':''} 当前 ${rows.length} 款次，配对比较 ${valid.length}，排除 ${rows.length-valid.length}。</p>
      ${table(['观察窗口','平均绝对误差','加权绝对误差','整体偏差','等速基线误差'],stats.map((m,j)=>['前'+(j?14:7)+'天',fmt(m.mae,' 件'),fmt(m.wape,'%'),fmt(m.bias,'%'),fmt(m.naive,'%')]))}
      <p class="sub">误差 = 预测剩余 − 实际剩余。正值表示高估。加权绝对误差 = 绝对误差总和 ÷ 实际剩余总量。等速基线按窗口日均销量外推，使用相同误差口径。分母为零显示 —。</p></div>
      <div class="card c-pad"><b>按预测等级复盘</b>
      ${table(['窗口','等级','样本数','平均绝对误差','整体偏差'],[0,1].flatMap(j=>['S','A','B','C','TRAP'].flatMap(t=>{
        const m=summarize(valid.filter(r=>r.windows[j].tier===t),j);
        return m.n?[[j?14:7,t,m.n,fmt(m.mae,' 件'),fmt(m.bias,'%')]]:[];
      })))}</div>
      <div class="card c-pad"><b>逐款对比 · 预测 / 实际均为观察期之后的销量</b>
      ${table(['店铺','款号','起广日','季节','比较状态','7天等级','预测 / 实际','误差','14天等级','预测 / 实际','误差'],rows.map(r=>[r.store,r.sku,r.start,r.season,r.reason,...r.windows.flatMap(w=>[w.tier,(w.forecast??'—')+' / '+w.remaining,w.error])]))}</div>` : ''}
      </div>`;
  }
  return {lx,selectProduct,pull,parse,header,run,summarize,panel,upload,exportResults,
    filter(k,v){ if(k==='group')group=v;else season=v;refresh(); },
    clear(){if(lx.busy)return;lx.notice='';data=[];source='';message='';refresh();},
    example(){accept(demo.map(r=>r.map(String)),'模拟数据 · 非真实业绩');},
    template(){dlCsv('goose-backtest-template.csv',header,[]);}
  };
})();
