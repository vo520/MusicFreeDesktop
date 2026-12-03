/* 第136轮：窄屏布局与面板边界（375 / 320） */
'use strict';
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState, waitFor } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第136轮 窄屏布局');
  for (const [w, h] of [[375, 667], [320, 568]]) {
    const tag = `${w}x${h}`;
    const { cdp, target } = await openPage(URL);
    const errs = collectErrors(cdp);
    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true });
      await resetState(cdp);
      await cdp.evaluate(`switchView('search')`);
      await sleep(180);

      const base = await cdp.evaluate(`JSON.stringify({
        sw: document.documentElement.scrollWidth, iw: innerWidth,
        pt: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--player-total')) || 0,
        ph: document.querySelector('.player').getBoundingClientRect().height,
      })`);
      const b = JSON.parse(base);
      ck.ok(b.sw <= b.iw + 1, `${tag} 页面无横向溢出`, base);
      ck.ok(b.ph > 0, `${tag} 播放条可见`, base);

      const panels = [
        ['queuePanel', 'toggleQueuePanel(true)', 'queuePanel'],
        ['lyricPanel', 'toggleLyric()', 'lyricPanel'],
        ['commentPanel', 'openCommentPanel()', 'commentPanel'],
        ['sidebar', 'openSidebar()', 'sidebarScrim'],
      ];
      for (const [id, opener, scrimId] of panels) {
        await cdp.evaluate(`(() => { ${opener}; })()`);
        // transition 未结束时测量必然误判：等面板真正进入视口
        const isSidebar = id === 'sidebar';
        const expr = isSidebar
          ? `(() => { const r=document.querySelector('#sidebar').getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1; })()`
          : `(() => { const el=document.querySelector('#${id}'); const r=el.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1 && getComputedStyle(el).visibility !== 'hidden'; })()`;
        let entered = true;
        try { await waitFor(cdp, expr, 2500, 80); } catch { entered = false; }
        ck.ok(entered, `${tag} ${id} 打开后完整落在视口内`);
        const rect = await cdp.evaluate(`JSON.stringify((() => { const el=document.querySelector('#${id}'); const r=el.getBoundingClientRect(); return { left:Math.round(r.left), right:Math.round(r.right), bottom:Math.round(r.bottom), sw:document.documentElement.scrollWidth, pt:${b.pt} }; })())`);
        const r = JSON.parse(rect);
        ck.ok(r.sw <= w + 1, `${tag} ${id} 打开时不产生横向滚动`, rect);
        ck.ok(r.bottom <= h - b.pt + 2, `${tag} ${id} 不遮挡播放条`, rect);
        await cdp.evaluate(`(() => {
          const el = document.querySelector('#${id}');
          if (el) { el.classList.remove('open'); }
          const s = document.querySelector('#${scrimId}'); if (s) s.classList.remove('show');
          if (typeof closeSidebar === 'function') closeSidebar();
          if (typeof closeCommentPanel === 'function') closeCommentPanel();
        })()`);
        await sleep(120);
      }

      // 窄屏触摸目标
      const touch = await cdp.evaluate(`JSON.stringify((() => {
        const ids = ['playBtn','prevBtn','nextBtn','queueBtn'];
        return ids.map(id => { const e=document.getElementById(id); const r=e.getBoundingClientRect(); return { id, w:Math.round(r.width), h:Math.round(r.height) }; });
      })())`);
      JSON.parse(touch).forEach((t) => ck.ok(t.w >= 28 && t.h >= 28, `${tag} ${t.id} 触摸目标够大`, JSON.stringify(t)));

      const jsErrs = errs.filter((x) => /exception/.test(x));
      ck.ok(jsErrs.length === 0, `${tag} 无页面 JS 异常`, jsErrs.slice(0, 3).join(' | '));
    } finally {
      await cdp.send('Emulation.clearDeviceMetricsOverride').catch(() => {});
      await closeTarget(target);
    }
  }
  process.exit(ck.report() ? 0 : 1);
})();
