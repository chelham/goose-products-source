(() => {
  'use strict';
  const el=id=>document.getElementById('system'+id);
  const dialog=el('Panel');
  const time=ms=>ms ? new Date(ms).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}) : '暂无';
  const text=(id,value)=>{ el(id).textContent=value; };
  const types={change:'保存前',manual:'手动',day:'每日',week:'每周',month:'每月',restore:'恢复前'};
  let busy=false;

  function describe(row) {
    if(row.source==='unknown' || row.copy==='unknown') return ['无法读取','warn'];
    if(row.source==='invalid') return ['原文件异常','warn'];
    if(row.copy==='invalid') return ['备份异常','warn'];
    if(row.source==='missing') return row.count ? ['原文件缺失','warn'] : ['暂无数据',''];
    if(row.copy==='current') return ['与当前一致','good'];
    return row.copy==='previous' ? ['有新变化',''] : ['尚未备份','warn'];
  }
  function backups(rows) {
    const list=el('Copies');
    list.replaceChildren();
    let problems=0, current=0, active=0;
    for(const row of rows) {
      const [state,tone]=describe(row);
      if(tone==='warn') problems++;
      if(row.copy==='current') current++;
      if(row.source==='valid') active++;
      const div=document.createElement('div');
      div.className='sys-row';
      const label=document.createElement('div');
      label.textContent=row.label;
      const date=document.createElement('p');
      date.textContent=row.time ? time(row.time)+' · '+(types[row.type]||'备份')+' · 共 '+row.count+' 份' : '无备份记录';
      const badge=document.createElement('span');
      badge.textContent=state;
      badge.className=tone;
      label.append(date);
      div.append(label,badge);
      list.append(div);
    }
    text('Summary',problems ? problems+' 类数据需检查，展开查看详情' :
      active ? current+' / '+active+' 类与最新备份一致' : '暂时没有已保存的业务文件');
    if(problems) el('Details').open=true;
    el('Backup').disabled=!active;
  }
  function showSync(s) {
    const warnings=s.warningCount ?? s.warnings?.length ?? 0;
    const mode=s.enabled ? '每 '+s.intervalMinutes+' 分钟' : '自动同步已暂停';
    const when=s.lastSyncAtMs ? '上次同步 '+time(s.lastSyncAtMs) : '尚无同步记录';
    text('Sync',!s.configured ? '请先填写领星 MCP 配置' :
      s.syncing ? '同步中 · '+s.progressPct+'%' : when+' · '+mode+(s.enabled && s.nextSyncAtMs ? ' · 下次 '+time(s.nextSyncAtMs) : ''));
    el('Progress').hidden=!s.syncing;
    el('Progress').value=s.progressPct || 0;
    el('SyncNow').disabled=!s.configured || s.syncing;
    const note=s.lastSyncError ? '本次同步失败，请查看工作台顶部的提示。' :
      warnings ? '有 '+warnings+' 项同步提示，请在工作台查看。' : '';
    el('SyncNote').hidden=!note;
    text('SyncNote',note);
  }
  function paint(data) {
    const minutes=Math.floor(data.uptime/60);
    text('Version','GooseOps '+data.version);
    text('Runtime','服务在线 · 已运行 '+(minutes ? (minutes>=60 ? Math.floor(minutes/60)+' 小时 ' : '')+minutes%60+' 分钟' : '不足 1 分钟'));
    el('Update').hidden=!data.pendingUpdate;
    showSync(data.sync);
    text('Network',(data.mobile.verified?'外网链接已验证':'暂无已验证的外网链接')+
      (data.mobile.protected?' · 已设口令':' · 未设口令'));
    backups(data.backups);
    text('Checked','状态检查于 '+time(data.checkedAt));
    el('Content').hidden=false;
  }
  async function request(route,write=false) {
    const ctrl=new AbortController();
    const timeout=setTimeout(()=>ctrl.abort(),15000);
    try {
      const r=await fetch('/api/system/'+route,{cache:'no-store',signal:ctrl.signal,
        ...(write?{method:'POST',headers:{'X-Goose-Action':'backup'}}:{})});
      if(r.status===401) throw Error('登录已过期，请刷新后重新登录。');
      if(r.status===429) throw Error('请等待 30 秒再备份。');
      if(!r.ok) throw Error('请求失败，请检查本机服务。');
      return await r.json();
    } finally { clearTimeout(timeout); }
  }
  async function refresh(action) {
    if(busy) return;
    busy=true;
    el('Reload').disabled=true;
    el('Content').inert=true;
    let message='';
    text('Feedback',action==='backup'?'正在备份…':action==='sync'?'正在请求同步…':'正在检查…');
    try {
      if(action==='backup') {
        const result=await request('backup',true);
        message='已备份 '+result.count+' 个文件'+(result.failed?'，另有 '+result.failed+' 个文件失败，请检查备份详情。':'。');
      }
      if(action==='sync' && await triggerManualSync()===false) message='未能启动同步，请检查领星配置和本机连接。';
      const data=await request('status');
      paint(data);
      text('Feedback',message);
    } catch(e) {
      el('Content').hidden=true;
      text('Feedback',message+(e.name==='AbortError'||e instanceof TypeError ?
        '未收到服务确认，请刷新状态后核对。' : e.message));
    } finally {
      busy=false;
      el('Reload').disabled=false;
      el('Content').inert=false;
    }
  }
  el('Open').onclick=()=>{
    closeMobNav();
    dialog.showModal();
    if(!busy) {
      el('Content').hidden=true;
      el('Details').open=false;
      refresh();
    }
  };
  el('Close').onclick=()=>dialog.close();
  window.updateSystemSync=state=>{ if(dialog.open && !busy) showSync(state); };
  dialog.onclick=e=>{if(e.target===dialog) dialog.close();};
  el('Mobile').onclick=()=>{dialog.close();openMobileModal();};
  el('Reload').onclick=()=>refresh();
  el('SyncNow').onclick=()=>refresh('sync');
  el('Backup').onclick=()=>{
    if(confirm('备份服务器上已保存的业务文件？未提交的草稿不会写入备份。')) refresh('backup');
  };
})();
