/* 第190轮：搜索飞行中切页，旧结果不得覆盖新页面 */
'use strict';
const { Checks, openPage, closeTarget, resetState, collectErrors, sleep, waitFor } = require('./cdp-lib');

(async () => {
  const ck = new Checks('第190轮 搜索视图归属');
  const { cdp, target } = await openPage('http://127.0.0.1:8080/');
  await resetState(cdp);
  const errors = collectErrors(cdp);
  await cdp.evaluate(`(() => {
    window.__origApi = api;
    window.__resolveSearch = null;
    window.api = (url, opts, o) => {
      if (String(url).includes('/api/search')) {
        return new Promise((r) => {
          window.__resolveSearch = () => r({
            data: [{ platform:'P', isEnd:true, data:[{ id:'race1', title:'竞态歌曲甲', artist:'甲', platform:'P' }] }],
            allEnd: true,
          });
        });
      }
      return window.__origApi(url, opts, o);
    };
    document.querySelector('#searchInput').value = '视图竞态';
    doSearch();
  })()`);
  await sleep(120);
  await cdp.evaluate(`switchView('plugins')`);
  await sleep(200);
  await cdp.evaluate(`window.__resolveSearch && window.__resolveSearch()`);
  await sleep(500);

  ck.ok(!await cdp.evaluate(`document.querySelector('#content').textContent.includes('竞态歌曲甲')`), '旧搜索结果没有画到音源管理页');
  ck.ok(await cdp.evaluate(`!!document.querySelector('.nav-item.active[data-view="plugins"]')`), '仍停留在音源管理页');
  ck.ok(await cdp.evaluate(`searchMoreState === null`), '过期响应没有写入搜索状态');

  const real = errors.filter((e) => !/favicon|net::ERR|Failed to load resource/i.test(e));
  ck.ok(real.length === 0, '竞态路径无浏览器异常', real.slice(0, 3).join(' | '));
  await cdp.evaluate(`window.api = window.__origApi`);
  await closeTarget(target);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
