/* 第189轮：所有 API JSON 请求都绕开浏览器 HTTP 缓存 */
'use strict';
const { Checks, openPage, closeTarget, resetState, sleep } = require('./cdp-lib');

(async () => {
  const ck = new Checks('第189轮 API  fetch 缓存模式');
  const { cdp, target } = await openPage('http://127.0.0.1:8080/');
  await resetState(cdp);
  await cdp.evaluate(`(() => {
    window.__fetchCalls = [];
    window.__origFetch = window.fetch;
    window.fetch = (url, opts) => {
      window.__fetchCalls.push({ url: String(url), opts: opts || {} });
      return window.__origFetch(url, opts);
    };
    Object.keys(localStorage).filter((k) => k.startsWith('mf_api_')).forEach((k) => localStorage.removeItem(k));
  })()`);

  await cdp.evaluate(`api('/api/plugins')`);
  await sleep(500);
  const normal = await cdp.evaluate(`window.__fetchCalls.find((c) => c.url.includes('/api/plugins')) || null`);
  ck.ok(!!normal, '普通 API 请求发起了 fetch');
  ck.ok(normal && normal.opts.cache === 'no-store', '普通请求也带 no-store', JSON.stringify(normal && normal.opts));
  ck.ok(normal && !normal.url.includes('_t='), '普通请求不加时间戳');

  await cdp.evaluate(`api('/api/plugins', undefined, { fresh:true })`);
  await sleep(500);
  const fresh = await cdp.evaluate(`window.__fetchCalls.filter((c) => c.url.includes('/api/plugins')).pop() || null`);
  ck.ok(fresh && fresh.url.includes('_t='), 'fresh 请求仍加时间戳');
  ck.ok(fresh && fresh.opts.cache === 'no-store', 'fresh 请求带 no-store');

  const cached = await cdp.evaluate(`Object.keys(localStorage).some((k) => k.startsWith('mf_api_/api/plugins'))`);
  ck.ok(cached, 'localStorage 缓存仍正常写入');
  await cdp.evaluate(`window.fetch = window.__origFetch`);
  await closeTarget(target);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
