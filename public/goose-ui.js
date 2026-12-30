// The application rebuilds #app on every filter change. Keep navigation feedback
// independent of its data, requests, and rendering code.
(() => {
  'use strict';
  const app = document.getElementById('app');
  const side = document.getElementById('sideBar');
  if (!app || !side) return;

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let previousTab;
  let previousSection;
  let previousRow;
  function updateTableTrack(box) {
    const width = box.scrollWidth;
    const visible = box.clientWidth;
    const wide = visible > 0 && width > visible + 1;
    box.classList.toggle('table-pan',wide);
    if (!wide) {
      if (box.dataset.panFocus) {
        box.removeAttribute('tabindex');
        delete box.dataset.panFocus;
      }
      return;
    }
    if (!box.hasAttribute('tabindex')) {
      box.tabIndex = 0;
      box.dataset.panFocus = '1';
    }
    const left = Math.max(0,Math.min(width-visible,box.scrollLeft));
    box.style.setProperty('--pan-start',100*left/width+'%');
    box.style.setProperty('--pan-end',100*(left+visible)/width+'%');
  }

  const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(entries => {
    const boxes = new Set(entries.map(({target}) =>
      target.tagName === 'TABLE' ? target.parentElement : target));
    for (const box of boxes) if (box?.isConnected) updateTableTrack(box);
  });
  function watchTables() {
    sizes?.disconnect();
    if (!app.classList.contains('ops-view')) return;
    for (const table of app.querySelectorAll('div.tw > table.ct,div.tw > table.mx')) {
      const box = table.parentElement;
      if (sizes) {
        sizes.observe(box);
        sizes.observe(table);
      } else updateTableTrack(box);
    }
  }
  app.addEventListener('scroll',({target}) => {
    if (target.classList?.contains('table-pan')) updateTableTrack(target);
  },{capture:true,passive:true});


  function updateNavigation() {
    watchTables();
    const section = side.querySelector('.nav-i.on');
    const sectionLabel = section?.querySelector('.nav-l')?.textContent;
    if (section) {
      section.setAttribute('aria-current', 'page');
      // The side menu is recreated by render(). Animate only its selection plate.
      const rows = side.querySelectorAll('.nav-i');
      const current = Array.prototype.indexOf.call(rows,section);
      const old = rows[previousRow];
      if (old && current !== previousRow && !reducedMotion.matches) {
        section.style.setProperty('--nav-dy',(old.offsetTop-section.offsetTop)+'px');
        section.classList.add('nav-shift');
      }
      previousRow = current;
    }
    for (const control of side.querySelectorAll('.scope-box .seg-b')) {
      control.setAttribute('aria-pressed', String(control.classList.contains('on')));
    }

    const tab = app.querySelector('.hub-tab.on');
    if (tab) {
      tab.setAttribute('aria-current', 'page');
      const strip = tab.parentElement;
      // Restore the selected tab after the strip is replaced, without scrolling the page.
      if (strip.scrollWidth > strip.clientWidth) {
        const fromLeft = tab.getBoundingClientRect().left - strip.getBoundingClientRect().left;
        strip.scrollLeft += fromLeft - (strip.clientWidth - tab.offsetWidth) / 2;
      }

      // Start at the old button's location in the new layout. This also works
      // when badge counts change or the viewport has been resized.
      const old = strip.children[previousTab];
      if (old && old !== tab && previousSection === sectionLabel
          && !reducedMotion.matches) {
        const before = old.getBoundingClientRect();
        const after = tab.getBoundingClientRect();
        if (after.width && Math.abs(before.left - after.left) < strip.clientWidth) {
          tab.style.setProperty('--go-x', (before.left - after.left) + 'px');
          tab.style.setProperty('--go-scale', String(before.width / after.width));
          tab.classList.add('slide');
        }
      }
      previousTab = Array.prototype.indexOf.call(strip.children, tab);
    } else {
      previousTab = undefined;
    }
    previousSection = sectionLabel;
  }

  updateNavigation();
  new MutationObserver(updateNavigation).observe(app, { childList: true });
})();

// These containers persist while the workbench replaces the content behind them.
(() => {
  const layers = Array.from(document.querySelectorAll('.db, .lb'));
  const origins = new Map();
  function syncLayers() {
    const visible = layers.filter(layer => layer.classList.contains('open'));
    const top = visible[visible.length-1];
    let restore;
    for (const [layer,origin] of origins) {
      if (visible.includes(layer)) continue;
      origins.delete(layer);
      if (origin?.isConnected && !origin.closest('.db:not(.open), .lb:not(.open)')) restore = origin;
    }
    if (top && !origins.has(top)) {
      origins.set(top,restore || document.activeElement);
      top.querySelector('.dp, .lbc').scrollTop = 0;
      top.querySelector('.dh button, .lbc button')?.focus({preventScroll:true});
    } else if (restore && (!top || top.contains(restore))) {
      restore.focus({preventScroll:true});
    } else if (top && !top.contains(document.activeElement)) {
      top.querySelector('.dh button, .lbc button')?.focus({preventScroll:true});
    }
  }
  const observer = new MutationObserver(syncLayers);
  for (const layer of layers) observer.observe(layer,{attributeFilter:['class']});

  const header = document.querySelector('.topbar');
  if (header && typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => {
      document.documentElement.style.setProperty('--bar-offset',header.offsetHeight+8+'px');
    }).observe(header);
  }
})();
