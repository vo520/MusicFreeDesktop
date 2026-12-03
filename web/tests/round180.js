/* 第180轮：推荐歌单翻页可用，重复条目去重，空页收敛 */
'use strict';
const { Checks, openPage, closeTarget, resetState, waitFor } = require('./cdp-lib');

(async () => {
  const ck = new Checks('第180轮 推荐歌单分页');
  const { cdp, target } = await openPage('http://127.0.0.1:8080/');
  await resetState(cdp);

  await cdp.evaluate(`(() => {
    window.__origApi = api;
    window.api = async (url) => {
      const page = Number((url.match(/page=(\\d+)/) || [])[1] || 1);
      if (page === 1) return { data: [
        { id:'a', title:'歌单A', platform:'P' },
        { id:'b', title:'歌单B', platform:'P' },
      ], isEnd:false };
      return { data: [
        { id:'b', title:'歌单B', platform:'P' }, // 重复：必须被去掉
        { id:'c', title:'歌单C', platform:'P' },
      ], isEnd:true };
    };
    loadRecommendSheets({ title:'测试分类', platform:'P' });
  })()`);
  await waitFor(cdp, `document.querySelectorAll('.sheet-card').length === 2`, 6000);
  ck.ok(await cdp.evaluate(`document.querySelectorAll('.sheet-card').length`) === 2, '首页两张卡片');
  ck.ok(await cdp.evaluate(`!!document.querySelector('#sheetMoreBtn')`), 'isEnd=false 显示加载更多');

  await cdp.evaluate(`document.querySelector('#sheetMoreBtn').click()`);
  await waitFor(cdp, `document.querySelectorAll('.sheet-card').length === 3`, 6000);
  ck.ok(await cdp.evaluate(`document.querySelectorAll('.sheet-card').length`) === 3, '第二页新增歌单且重复项被去掉');
  ck.ok((await cdp.evaluate(`document.querySelector('.bottom-loading-state')?.textContent||''`)).includes('已到底'),
    'isEnd=true 后显示已到底');
  ck.ok(await cdp.evaluate(`window.__sheetMore.page === 2 && window.__sheetMore.isEnd === true`),
    '分页状态已同步');

  await cdp.evaluate(`window.api = window.__origApi`);
  await closeTarget(target);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
