// Write one version at a time. A tab never replaces another tab's draft.
function createOpsSaver(state, notify) {
  const prefix = 'goose_ops_pending_v1:';
  const key = prefix + Date.now() + '-' + Math.random().toString(36).slice(2);
  const panel = document.createElement('div');
  panel.id = 'opsSaveStatus';
  panel.setAttribute('role','status');
  panel.style.cssText = 'position:fixed;bottom:max(16px,env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);max-width:94vw;width:max-content;z-index:110;border-radius:16px;padding:10px 14px;background:#fff;color:#243249;border:1px solid #dce3ee;box-shadow:0 6px 26px #18335826;display:none';
  document.body.appendChild(panel);
  let revision, pending, busy=false, timer, successTimer, blocked=false, attempts=0, persisted=false;
  let lastMessage, generation=0;

  function show(label, actions={}) {
    clearTimeout(successTimer);
    panel.textContent = label;
    panel.style.display = label ? 'block' : 'none';
    for (const [title,action] of Object.entries(actions)) {
      const b = document.createElement('button');
      b.className = 'btn btn-sm btn-soft';
      b.style.margin = '3px 0 3px 8px';
      b.textContent = title;
      b.onclick = action;
      panel.appendChild(b);
    }
  }
  function download(draft) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(draft,null,2)],{type:'application/json'}));
    link.download = 'GooseOps-draft-' + Date.now() + '.json';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  }
  function otherDrafts() {
    try {
      const id = Object.keys(localStorage).find(k=>k.startsWith(prefix) && k!==key);
      if (!id) return show('');
      const raw = localStorage.getItem(id);
      const draft = JSON.parse(raw);
      const actions = { '导出草稿':()=>download(draft) };
      if (draft.baseRevision && draft.baseRevision === revision) {
        actions['载入草稿'] = () => {
          if (localStorage.getItem(id)!==raw) return otherDrafts();
          if (!confirm('将载入此草稿并尝试保存至服务器，确认继续？')) return;
          const {baseRevision,...ops} = draft;
          state.ops = ops;
          save('草稿已保存');
          if (persisted && localStorage.getItem(id)===raw) localStorage.removeItem(id);
          render();
        };
      }
      actions['移除'] = () => {
        if (confirm('请先确认其他窗口已关闭且已导出草稿。仅删除此份浏览器草稿？') && localStorage.getItem(id)===raw)
          localStorage.removeItem(id);
        otherDrafts();
      };
      actions['稍后'] = ()=>show('');
      show('发现其他窗口的待保存草稿' + (draft.baseRevision===revision?'':'，版本不同，请导出核对'),actions);
    } catch { show('浏览器草稿不可用，请保持页面打开',{'知道了':()=>show('')}); }
  }
  function persist() {
    try { localStorage.setItem(key,JSON.stringify(pending)); persisted=true; }
    catch { persisted=false; }
  }
  function failure(message) {
    const actions = { '导出草稿':()=>download(pending) };
    if (!blocked) actions['重试'] = retry;
    show(message + (persisted?' · 已暂存本机':' · 草稿仅在当前窗口，请立即导出'),actions);
  }
  function save(message,delay=0) {
    generation++;
    pending = {...state.ops,baseRevision:revision};
    lastMessage=message;
    persist();
    clearTimeout(timer);
    if (blocked || !revision) return failure('版本不一致，请导出后刷新核对');
    if (!busy) {
      attempts=0;
      show('正在保存…');
      timer=setTimeout(flush,delay);
    }
  }
  function retry() {
    if (!pending || busy || blocked || !revision) return;
    clearTimeout(timer);
    attempts=0;
    flush();
  }
  async function flush() {
    if (!pending || busy || blocked) return;
    busy=true;
    const sent=pending;
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),12000);
    show('正在保存…');
    try {
      const res=await fetch('/api/ops-v4',{method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify(sent),signal:controller.signal});
      if (res.status===409) {
        blocked=true;
        return failure('其他页面已更新，请导出后刷新核对');
      }
      if (!res.ok) throw Error('HTTP '+res.status);
      const result=await res.json();
      if (!result.ok || !result.revision) throw Error('未收到保存确认');
      revision=result.revision;
      attempts=0;
      if (pending!==sent) {
        pending.baseRevision=revision;
        persist();
        timer=setTimeout(flush,0);
        return;
      }
      pending=null;
      try {
        localStorage.removeItem(key);
        localStorage.setItem('goose_v4_ops',JSON.stringify(state.ops));
      } catch { /* server already acknowledged the write */ }
      if (lastMessage) { show(''); notify(lastMessage); }
      else {
        show('已保存 · '+new Date().toLocaleTimeString('zh-CN'));
        successTimer=setTimeout(()=>show(''),1800);
      }
    } catch (err) {
      if (!pending) return;
      if (attempts<2 && navigator.onLine!==false) {
        timer=setTimeout(flush,[1200,3500][attempts++]);
        show('未收到确认，正在重试…');
      } else failure('保存失败，服务器尚未确认');
    } finally { clearTimeout(timeout); busy=false; }
  }
  window.addEventListener('online',retry);
  window.addEventListener('beforeunload', e=>{
    if (pending) { e.preventDefault(); e.returnValue=''; }
  });
  return {
    save,
    get generation() { return generation; },
    hydrate(bundle,cached,startedAt) {
      // Never rebase a stale cached edit onto a newer server version.
      if (pending || generation!==startedAt || !bundle.opsV4) return;
      state.ops=Object.assign({tasks:[],lp:{},shipTd:{},done:{},poTrack:{},adSnaps:[]},bundle.opsV4);
      revision=bundle.opsRevision;
      if (!cached) otherDrafts();
    }
  };
}
