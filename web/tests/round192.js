/* 第192轮：搜索失败时切页，错误页不得覆盖新页面 */
'use strict';
const { Checks, openPage, closeTarget, resetState, collectErrors, sleep } = require('./cdp-lib');

(async () => {
  const ck = new Checks('第192轮 搜索失败视图归属');
  const { cdp, target } = await openPage('http://127.0.0.1:8080/');
  await resetState(cdp);
  const errors = collectErrors(cdp);
  await cdp.evaluate(`(() => {
    window.__origApi = api;
    let rejectSearch = null;
    window.__rejectSearch = () => rejectSearch(new Error('测试用上游故障'));
    window.api = (url, opts, o) => {
      if (String(url).includes('/api/search')) return new Promise((_, rej) => { rejectSearch = rej; });
      return window.__origApi(url, opts, o);
    };
    document.querySelector('#searchInput').value = '失败竞态';
    doSearch();
  })()`);
  await sleep(120);
  await cdp.evaluate(`switchView('settings')`);
  await sleep(200);
  await cdp.evaluate(`window.__rejectSearch()`);
  await sleep(500);

  ck.ok(!await cdp.evaluate(`document.querySelector('#content').textContent.includes('测试用上游故障')`), '失败页没有覆盖设置页');
  ck.ok(!await cdp.evaluate(`!!document.querySelector('#content .error-state .retry-btn[onclick*="doSearch"]')`), '设置页没有搜索重试按钮');
  ck.ok(await cdp.evaluate(`!!document.querySelector('#clearCacheBtn')`), '仍停留在设置页');
  const real = errors.filter((e) => !/favicon|net::ERR|Failed to load resource/i.test(e));
  ck.ok(real.length === 0, '失败竞态无浏览器异常', real.slice(0, 3).join(' | '));
  await cdp.evaluate(`window.api = window.__origApi`);
  await closeTarget(target);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
