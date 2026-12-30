// The template is inert. Use classic scripts so existing HTML event handlers
// still see global functions. Only the currently selected tab may repaint.
const workbenchPages = (() => {
  const groups = new Map();
  const pending = new Map();
  for (const node of document.getElementById('pageAssets').content.querySelectorAll('script')) {
    const tab = node.dataset.page;
    if (!groups.has(tab)) groups.set(tab, []);
    groups.get(tab).push({src:node.getAttribute('src'), entry:node.dataset.entry});
  }

  const loaded = asset => typeof window[asset.entry] === 'function';
  function load(asset) {
    return new Promise((resolve,reject) => {
      const script = document.createElement('script');
      script.dataset.lazyPage = '1';
      script.async = false;
      script.src = asset.src;
      script.onload = () => {
        if (loaded(asset)) resolve();
        else script.onerror();
      };
      script.onerror = () => { script.remove(); reject(Error('页面文件未加载')); };
      document.head.appendChild(script);
    });
  }

  function ready(tab,root,header) {
    const assets=groups.get(tab);
    if (!assets || assets.every(loaded)) return true;
    root.innerHTML=header+'<div class="card c-pad empty" role="status">正在加载页面…</div>';
    if (!pending.has(tab)) {
      const task=Promise.allSettled(assets.filter(a=>!loaded(a)).map(load));
      pending.set(tab,task);
      task.then(()=>{
        pending.delete(tab);
        if (S.tab!==tab) return;
        if (assets.every(loaded)) return render();
        root.innerHTML=header+'<div class="card c-pad empty" role="alert">页面加载失败，请检查网络。 <button class="btn btn-sm" onclick="render()">重新加载</button></div>';
      });
    }
    return false;
  }
  return {ready};
})();
