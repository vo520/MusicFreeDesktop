/* 第371轮：实测——收藏歌单的返回按钮指向收藏列表 */
'use strict';
const { Checks } = require('./cdp-lib');
const { openPage, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第371轮 返回按钮实测');
  const { cdp } = await openPage(URL);
  try {
    await resetState(cdp);
    await cdp.navigate(URL); await cdp.waitReady(600);
    await sleep(500);
    const r = JSON.parse(await cdp.evaluate(`(async () => {
      const orig = window.api;
      window.api = async function(u) {
        if (String(u).includes('/api/sheet')) return { data: [{id:'s1',title:'歌1',artist:'甲',platform:'test'}], isEnd:true };
        return orig.apply(this, arguments);
      };
      starredSheets = [{ platform:'test', id:'x1', title:'收藏的歌单' }];
      persistStarred();
      await openStarredSheet('test::x1');
      await new Promise(r=>setTimeout(r,600));
      const btn = document.querySelector('.back-bar .text-btn');
      return JSON.stringify({
        view: currentView,
        label: btn ? btn.textContent : null,
        onclick: btn ? btn.getAttribute('onclick') : null,
      });
    })()`));
    ck.ok(r.view === 'starredSheet', '当前视图是收藏歌单', r.view);
    ck.ok(/返回我的收藏/.test(r.label || ''), '返回文案指向收藏', r.label);
    ck.ok(/switchView\('favorites'\)/.test(r.onclick || ''), '返回动作指向收藏列表', r.onclick);
    ck.ok(!(r.onclick || '').includes('switchView("'), 'onclick 属性没被双引号截断', r.onclick);
  } finally {
    process.exit(ck.report() ? 0 : 1);
  }
})().catch((e) => { console.error(e); process.exit(1); });
