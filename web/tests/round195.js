/* 第195轮：点「清除接口缓存」后，后续请求真的绕开浏览器 HTTP 缓存 */
'use strict';
const { Checks, openPage, closeTarget, resetState, sleep, waitFor } = require('./cdp-lib');

(async () => {
  const ck = new Checks('第195轮 清缓存链路');
  const { cdp, target } = await openPage('http://127.0.0.1:8080/');
  await resetState(cdp);
  await cdp.evaluate(`switchView('settings')`);
  ck.ok(await waitFor(cdp, `!!document.querySelector('#clearCacheBtn')`), '设置页渲染出清缓存按钮');

  await cdp.evaluate(`(() => {
    window.__origFetch = window.fetch;
    window.__calls = [];
    window.fetch = (url, opts) => {
      window.__calls.push({ url:String(url), opts:opts || {} });
      return window.__origFetch(url, opts);
    };
    document.querySelector('#clearCacheBtn').click();
  })()`);
  await sleep(600);
  ck.ok(await cdp.evaluate(`!Object.keys(localStorage).some((k) => k.startsWith('mf_api_'))`), '浏览器侧 API 缓存被清空');

  await cdp.evaluate(`api('/api/plugins')`);
  await sleep(500);
  const call = await cdp.evaluate(`window.__calls.find((c) => c.url.includes('/api/plugins')) || null`);
  ck.ok(!!call, '清缓存后请求确实回源');
  ck.ok(call && call.opts.cache === 'no-store', '回源请求绕开浏览器 HTTP 缓存', JSON.stringify(call && call.opts));

  await cdp.evaluate(`window.fetch = window.__origFetch`);
  await closeTarget(target);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
