/* 第341轮：实测——activeElement 为 null 时按快捷键不崩 */
'use strict';
const { Checks } = require('./cdp-lib');
const { openPage, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第341轮 null 下快捷键不崩');
  const { cdp } = await openPage(URL);
  try {
    await resetState(cdp);
    await cdp.navigate(URL); await cdp.waitReady(600);
    await sleep(500);
    // 监听 window.onerror：事件监听器里的异常浏览器会捕获并报到这里
    const r = JSON.parse(await cdp.evaluate(`(() => {
      window.__errs = [];
      window.addEventListener('error', (e) => window.__errs.push(String(e.message)));
      Object.defineProperty(document, 'activeElement', { configurable:true, get: () => null });
      for (const k of ['/', 'ArrowRight', 'ArrowLeft', 'Escape']) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key:k, bubbles:true, cancelable:true }));
      }
      delete document.activeElement;
      return JSON.stringify({ errs: window.__errs });
    })()`));
    ck.ok(r.errs.length === 0, 'activeElement 为 null 时按快捷键无 JS 错误', JSON.stringify(r.errs));
  } finally {
    process.exit(ck.report() ? 0 : 1);
  }
})().catch((e) => { console.error(e); process.exit(1); });
