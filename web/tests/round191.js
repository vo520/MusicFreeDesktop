/* 第191轮：翻页飞行中切页，旧页结果不得覆盖新页面 */
'use strict';
const { Checks, openPage, closeTarget, resetState, collectErrors, sleep, waitFor } = require('./cdp-lib');

(async () => {
  const ck = new Checks('第191轮 翻页视图归属');
  const { cdp, target } = await openPage('http://127.0.0.1:8080/');
  await resetState(cdp);
  const errors = collectErrors(cdp);
  await cdp.evaluate(`(() => {
    window.__origApi = api;
    window.__resolveMore = null;
    const page1 = { data:[{ platform:'P', isEnd:false, data:[{ id:'p1', title:'第一页歌', artist:'甲', platform:'P' }] }], allEnd:false };
    window.api = (url, opts, o) => {
      if (String(url).includes('/api/search')) {
        if (String(url).includes('page=2')) {
          return new Promise((r) => { window.__resolveMore = () => r({
            data:[{ platform:'P', isEnd:true, data:[{ id:'p2', title:'第二页歌', artist:'乙', platform:'P' }] }],
            allEnd:true,
          }); });
        }
        return Promise.resolve(page1);
      }
      return window.__origApi(url, opts, o);
    };
    document.querySelector('#searchInput').value = '翻页竞态';
    doSearch();
  })()`);
  ck.ok(await waitFor(cdp, `!!document.querySelector('.load-more-btn')`), '第一页出现加载更多');
  await cdp.evaluate(`document.querySelector('.load-more-btn').click()`);
  await sleep(120);
  await cdp.evaluate(`switchView('latest')`);
  await sleep(200);
  await cdp.evaluate(`window.__resolveMore && window.__resolveMore()`);
  await sleep(500);

  ck.ok(!await cdp.evaluate(`document.querySelector('#content').textContent.includes('第二页歌')`), '第二页没有画到最新歌曲页');
  ck.ok(await cdp.evaluate(`searchMoreState.page === 1`), '过期翻页没有推进页码');
  ck.ok(await cdp.evaluate(`searchMoreState.groups.length === 1 && searchMoreState.groups[0].data.length === 1`), '旧分组未被污染');
  const real = errors.filter((e) => !/favicon|net::ERR|Failed to load resource/i.test(e));
  ck.ok(real.length === 0, '翻页竞态无浏览器异常', real.slice(0, 3).join(' | '));
  await cdp.evaluate(`window.api = window.__origApi`);
  await closeTarget(target);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
