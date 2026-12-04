/* 第389轮：歌单详情刷新后回到详情页（浏览器实测） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第389轮 歌单详情刷新恢复');
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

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
    const nav = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_nav_state') || '{}')`);
    ck.ok(nav?.view === 'search' && nav?.sub?.type === 'sheetSongs', '导航状态已写入', JSON.stringify(nav?.sub));

    // 刷新页面（拦截器随页面一起没了，需要重新注入）
    await cdp.navigate(URL); await cdp.waitReady(800);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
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
      hasHeader: !!document.querySelector('#content .media-header'),
      title: document.querySelector('#content .media-header-title')?.textContent || '',
      rows: document.querySelectorAll('#content .song-row').length,
      back: document.querySelector('#content .back-bar .text-btn')?.textContent || '',
      nav: JSON.parse(localStorage.getItem('mf_nav_state') || '{}')?.view
    })`);
    ck.ok(after.hasHeader, '刷新后回到歌单详情页', JSON.stringify(after));
    ck.ok(after.title.includes('恢复测试歌单'), '刷新后标题正确', after.title);
    ck.ok(after.rows > 0, '刷新后有歌曲行', String(after.rows));
    ck.ok(after.back.includes('返回搜索'), '刷新后返回按钮仍是返回搜索', after.back);
    ck.ok(after.nav === 'search', '刷新后导航 view 仍是 search', String(after.nav));

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
