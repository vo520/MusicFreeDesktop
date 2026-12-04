/* 第389轮：歌单详情刷新后回到详情页（浏览器实测） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState, navigateReady } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第389轮 歌单详情刷新恢复');
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await navigateReady(cdp, URL);

    // 拦截 /api/sheet：让歌单详情页有稳定的可识别内容
    await cdp.evaluate(`(() => {
      const orig = window.fetch;
      window.__origFetch = orig;
      window.fetch = function(u, o) {
        const url = String(typeof u === 'string' ? u : (u && u.url) || '');
        if (/\\/api\\/sheet(\\?|&|$)/.test(url)) {
          return Promise.resolve(new Response(JSON.stringify({
            data: [{ id:'x1', title:'恢复测试歌', artist:'甲', platform:'test' }],
            isEnd: true
          }), { status:200, headers:{'Content-Type':'application/json'} }));
        }
        return orig.call(window, u, o);
      };
    })()`);

    // 从搜索视图打开歌单详情
    await cdp.evaluate(`currentView = 'search'; loadSheetSongs({ id:'s9', platform:'test', title:'恢复测试歌单' })`);
    await sleep(1000);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .media-header')`) === true, '详情页已打开');
    // 断言内存状态而不是 localStorage：localStorage 跨脚本共享，
    // 会被其它 target 的异步写回污染（浏览器实例里可能有没关干净的页面）。
    const mem = await cdp.evaluate(`({
      from: (window.__sheetDetail || {}).from || '',
      view: typeof currentView === 'string' ? currentView : ''
    })`);
    ck.ok(mem.from === 'search' && mem.view === 'search', '详情页已打开并记住来源', JSON.stringify(mem));

    // 刷新页面（拦截器随页面一起没了，需要重新注入）
    await navigateReady(cdp, URL);
    await cdp.evaluate(`(() => {
      const orig = window.fetch;
      window.fetch = function(u, o) {
        const url = String(typeof u === 'string' ? u : (u && u.url) || '');
        if (/\\/api\\/sheet(\\?|&|$)/.test(url)) {
          return Promise.resolve(new Response(JSON.stringify({
            data: [{ id:'x1', title:'恢复测试歌', artist:'甲', platform:'test' }],
            isEnd: true
          }), { status:200, headers:{'Content-Type':'application/json'} }));
        }
        return orig.call(window, u, o);
      };
    })()`);

    // 等待恢复完成
    await waitFor(cdp, `!!document.querySelector('#content .media-header')`, 10000).catch(() => {});
    await sleep(800);

    const after = await cdp.evaluate(`({
      view: typeof currentView === 'string' ? currentView : '',
      hasHeader: !!document.querySelector('#content .media-header'),
      title: document.querySelector('#content .media-header-title')?.textContent || '',
      rows: document.querySelectorAll('#content .song-row').length,
      back: document.querySelector('#content .back-bar .text-btn')?.textContent || '',
    })`);
    ck.ok(after.hasHeader, '刷新后回到歌单详情页', JSON.stringify(after));
    ck.ok(after.title.includes('恢复测试歌单'), '刷新后标题正确', after.title);
    ck.ok(after.rows > 0, '刷新后有歌曲行', String(after.rows));
    ck.ok(after.back.includes('返回搜索'), '刷新后返回按钮仍是返回搜索', after.back);
    ck.ok(after.view === 'search', '刷新后视图仍是 search', after.view);

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
