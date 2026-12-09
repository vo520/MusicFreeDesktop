/* round510: api() 的超时必须覆盖「读取响应体」这一段，而不只是 fetch 拿到响应头。
   服务端返回 200 但 body 半开（代理卡在转发、连接被中间设备挂住）时，
   如果 timer 在 fetch 返回后就 clear，await res.json() 会无限等待，
   「解析中」永不结束、用户看不到失败也点不了换源 —— 界面像死了。

   A/B 实测（压 45s 超时到 300ms 便于观测）：
   修复前 → settled=pending, aborted=0；修复后 → rejected「请求超时，请稍后重试」, aborted=1。
   同时保证 404 语义与网络失败语义不被新 catch 结构改变。 */
'use strict';
const { openPage, closeTarget, collectErrors, Checks, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const { cdp, target } = await openPage(URL);
  await resetState(cdp);
  const errs = collectErrors(cdp);
  const ck = new Checks('round510 API 超时覆盖响应体读取');

  const r = await cdp.evaluate(`(async () => {
    const out = {};
    const realST = window.setTimeout;
    // 只在测试期间把 45s 超时压到 300ms，其余 setTimeout 不动
    window.setTimeout = (fn, ms, ...a) => realST(fn, ms === 45000 ? 300 : ms, ...a);
    let aborted = 0, currentSignal = null;
    const RealAC = window.AbortController;
    window.AbortController = class extends RealAC {
      constructor(...a) { super(...a); currentSignal = this.signal; }
      abort(...a) { aborted++; return super.abort(...a); }
    };
    const origFetch = window.fetch;

    // ── 1. body 半开：200 响应头已到，但 body 永不 resolve，直到 signal abort
    window.fetch = async () => ({
      ok: true, status: 200,
      json: () => new Promise((resolve, reject) => {
        currentSignal.addEventListener('abort', () => {
          const e = new Error('aborted'); e.name = 'AbortError'; reject(e);
        });
      }),
    });
    let settled = 'pending', errMsg = '';
    const p = api('/api/search?ab=hang', undefined, { fresh: true })
      .then(() => { settled = 'resolved'; })
      .catch((e) => { settled = 'rejected'; errMsg = e.message; });
    await new Promise((res) => realST(res, 1200));
    out.hang = { settled, errMsg, aborted };

    // ── 2. 正常 200 + json：不能因为新的 catch 结构误伤
    window.fetch = async () => ({ ok: true, status: 200, json: async () => ({ data: [1] }) });
    try { out.normal = JSON.stringify(await api('/api/search?ab=ok', undefined, { fresh: true })); }
    catch (e) { out.normal = 'ERR:' + e.message; }

    // ── 3. 404 带 error 文案：status 与文案都要原样保留
    window.fetch = async () => ({ ok: false, status: 404, json: async () => ({ error: '资源不存在' }) });
    try { await api('/api/search?ab=404', undefined, { fresh: true }); out.notfound = 'NOERR'; }
    catch (e) { out.notfound = e.status + '|' + e.message; }

    // ── 4. fetch 抛错：network 失败 status=0，文案可读
    window.fetch = async () => { throw new Error('Failed to fetch'); };
    try { await api('/api/search?ab=net', undefined, { fresh: true }); out.net = 'NOERR'; }
    catch (e) { out.net = e.status + '|' + e.message; }

    window.fetch = origFetch;
    window.AbortController = RealAC;
    window.setTimeout = realST;
    return JSON.stringify(out);
  })()`);
  const o = JSON.parse(r);

  ck.ok(o.hang.settled === 'rejected', '半开 body 最终被中止而非无限挂起', o.hang.settled);
  ck.ok(o.hang.errMsg === '请求超时，请稍后重试', '中止转成可读超时文案', o.hang.errMsg);
  ck.ok(o.hang.aborted === 1, '超时确实调用了 abort', String(o.hang.aborted));
  ck.ok(o.normal === '{"data":[1]}', '正常 200 请求不受影响', o.normal);
  ck.ok(o.notfound === '404|资源不存在', '404 语义保留，不包成网络失败', o.notfound);
  ck.ok(o.net === '0|网络连接失败，请检查网络后重试', '网络失败语义保留', o.net);

  const real = errs.filter((e) => !/favicon\.ico|net::ERR|Failed to load resource/i.test(e));
  ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));

  ck.report();
  await closeTarget(target);
  cdp.close();
  process.exit(ck.items.every((i) => i.pass) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
