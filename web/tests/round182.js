/* 第182轮：翻页飞行中切换分类，旧响应不能覆盖新页面 */
'use strict';
const { Checks, openPage, closeTarget, resetState, waitFor, sleep } = require('./cdp-lib');

(async () => {
  const ck = new Checks('第182轮 翻页竞态隔离');
  const { cdp, target } = await openPage('http://127.0.0.1:8080/');
  await resetState(cdp);

  await cdp.evaluate(`(() => {
    window.__origApi = api;
    window.__pending = null;
    window.api = (url) => {
      const page = Number((url.match(/page=(\\d+)/) || [])[1] || 1);
      if (page === 1) return Promise.resolve({ data:[{ id:'a', title:'旧分类歌单', platform:'P' }], isEnd:false });
      return new Promise((r) => { window.__pending = () => r({ data:[{ id:'x', title:'过期结果', platform:'P' }], isEnd:true }); });
    };
    loadRecommendSheets({ title:'旧分类', platform:'P' });
  })()`);
  await waitFor(cdp, `!!document.querySelector('#sheetMoreBtn')`, 6000);
  await cdp.evaluate(`document.querySelector('#sheetMoreBtn').click()`);
  await sleep(150);
  ck.ok(await cdp.evaluate(`typeof window.__pending === 'function'`), '翻页请求处于飞行中');

  // 飞行中切到另一个分类：状态对象被替换
  await cdp.evaluate(`(() => {
    window.api = async () => ({ data:[{ id:'n', title:'新分类歌单', platform:'P' }], isEnd:true });
    loadRecommendSheets({ title:'新分类', platform:'P' });
  })()`);
  await waitFor(cdp, `document.querySelector('.sheet-title')?.textContent === '新分类歌单'`, 6000);

  await cdp.evaluate(`window.__pending()`);
  await sleep(400);
  const titles = await cdp.evaluate(`[...document.querySelectorAll('.sheet-title')].map(x=>x.textContent).join(',')`);
  ck.ok(!titles.includes('过期结果'), '旧分页响应未写回新页面', titles);
  ck.ok(titles === '新分类歌单', '新分类内容保持完整', titles);
  ck.ok(await cdp.evaluate(`window.__sheetMore.items.length === 1`), '状态对象未被旧响应污染');

  await cdp.evaluate(`window.api = window.__origApi`);
  await closeTarget(target);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
