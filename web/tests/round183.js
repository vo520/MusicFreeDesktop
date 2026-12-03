/* 第183轮：翻页按钮的重复点击与状态归属守卫 */
'use strict';
const fs = require('fs');
const path = require('path');
const { Checks, openPage, closeTarget, resetState, sleep } = require('./cdp-lib');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第183轮 翻页守卫');
  for (const fn of ['loadMoreRecommendSheets', 'loadMoreSheetSongs']) {
    const a = APP.indexOf(`async function ${fn}`);
    const block = APP.slice(a, a + 320);
    ck.ok(/st\.loading/.test(block), `${fn} 有 loading 守卫`);
    ck.ok(/st\.isEnd/.test(block), `${fn} 有 isEnd 守卫`);
    ck.ok(/isViewStale\(st\.vt\)/.test(block), `${fn} 有视图过期守卫`);
    ck.ok(/window\.__sheet(More|Detail) !== st/.test(block), `${fn} 有状态归属守卫`);
  }

  const { cdp, target } = await openPage('http://127.0.0.1:8080/');
  await resetState(cdp);
  await cdp.evaluate(`(() => {
    window.__origApi = api;
    window.__calls = 0;
    window.api = (url) => {
      const page = Number((url.match(/page=(\\d+)/) || [])[1] || 1);
      if (page === 1) return Promise.resolve({ data:[{ id:'a', title:'A', platform:'P' }], isEnd:false });
      window.__calls++;
      return new Promise((r) => setTimeout(() => r({ data:[{ id:'b', title:'B', platform:'P' }], isEnd:true }), 250));
    };
    loadRecommendSheets({ title:'守卫测试', platform:'P' });
  })()`);
  await sleep(350);
  await cdp.evaluate(`(() => {
    const b = document.querySelector('#sheetMoreBtn');
    b.click(); b.click(); b.click();
  })()`);
  await sleep(600);
  ck.ok(await cdp.evaluate(`window.__calls === 1`), '连点三次只发一个翻页请求', String(await cdp.evaluate(`window.__calls`)));
  ck.ok(await cdp.evaluate(`document.querySelectorAll('.sheet-card').length === 2`), '结果只追加一次');

  await cdp.evaluate(`window.api = window.__origApi`);
  await closeTarget(target);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
