/* 第392轮：hash 深链不能劫持子页面恢复（详情页刷新恢复的前置条件） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第392轮 hash 深链不劫持子页面');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

  // 静态：init() 里 hash 优先的条件要排除「有 sub」的导航状态
  const init = app.slice(app.indexOf('init().then(() => {'), app.indexOf('init().then(() => {') + 1400);
  ck.ok(/if \(hashBtn && !\(nav && nav\.sub\)\)/.test(init), '有 sub 时不让 hash 劫持');
  ck.ok(/if \(nav\) restoreNav\(\);/.test(init), '有导航状态时执行 restoreNav');
  ck.ok(/saveNav\(\{ sub: null \}\);/.test(init), '深链进顶层视图时清掉旧 sub');
  ck.ok(/saveNav\(\{ sub: null \}\);[\s\S]{0,80}hashBtn\.click\(\)/.test(init), '先清 sub 再 click（saveNav 是合并写）');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 拦截 /api/sheet：假 id 打真实接口会产生 404 console 错误，
    // 污染后续脚本的「无真实 console 错误」断言（浏览器实例共享）。
    await cdp.evaluate(`(() => {
      const orig = window.fetch;
      window.fetch = function(u, o) {
        const url = String(typeof u === 'string' ? u : (u && u.url) || '');
        if (/\\/api\\/sheet(\\?|&|$)/.test(url)) {
          return Promise.resolve(new Response(JSON.stringify({
            data: [{ id:'x1', title:'哈希测试歌', artist:'甲', platform:'test' }],
            isEnd: true
          }), { status:200, headers:{'Content-Type':'application/json'} }));
        }
        return orig.call(window, u, o);
      };
    })()`);

    // 造一个「从搜索页点开歌单详情」的导航状态：view=search + sub=sheetSongs + hash=#search
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_nav_state', JSON.stringify({
        view: 'search',
        keyword: '测试',
        searchType: 'song',
        sub: { type: 'sheetSongs', sheet: { id:'s-hash', platform:'test', title:'哈希测试歌单' }, platform: 'test' }
      }));
      history.replaceState(null, '', location.pathname + '#search');
    })()`);

    // 注意：必须导航到「不同 URL」才会真正重新加载。
    // 同一 URL 只改 hash 不会重跑 init()，restoreNav 也就不会执行。
    await cdp.navigate(URL + '?r=' + Date.now() + '#search'); await cdp.waitReady(800);
    // 等 app.js 执行完（顶层 let 才有值）：sourceList 可能被旧页面残留满足
    await waitFor(cdp, `typeof currentView === 'string'`, 12000);
    // 页面重载会丢掉注入的拦截器，重新注入
    // 拦截 /api/sheet：假 id 打真实接口会产生 404 console 错误，
    // 污染后续脚本的「无真实 console 错误」断言（浏览器实例共享）。
    await cdp.evaluate(`(() => {
      const orig = window.fetch;
      window.fetch = function(u, o) {
        const url = String(typeof u === 'string' ? u : (u && u.url) || '');
        if (/\\/api\\/sheet(\\?|&|$)/.test(url)) {
          return Promise.resolve(new Response(JSON.stringify({
            data: [{ id:'x1', title:'哈希测试歌', artist:'甲', platform:'test' }],
            isEnd: true
          }), { status:200, headers:{'Content-Type':'application/json'} }));
        }
        return orig.call(window, u, o);
      };
    })()`);
    await sleep(2500);

    // 关键：hash 是 #search，但 nav 有 sub → 必须恢复歌单详情，而不是切回空搜索页。
    // 测试用的歌单 id 不存在 → 走 404 空态（合法终态）。
    // 判据是「不是空搜索页（emptyHome）+ 有返回出口」。
    const after = await cdp.evaluate(`({
      view: typeof currentView === 'string' ? currentView : '',
      hash: location.hash,
      hasHeader: !!document.querySelector('#content .media-header'),
      rows: document.querySelectorAll('#content .song-row').length,
      isEmptyHome: !!document.querySelector('#content #emptyHome'),
      back: document.querySelector('#content .back-bar .text-btn')?.textContent || ''
    })`);
    ck.ok(after.view === 'search', '视图仍是 search', after.view);
    ck.ok(!after.isEmptyHome, '不是空搜索页（已恢复到详情/失效态）', JSON.stringify(after));
    ck.ok(after.hasHeader || after.rows > 0 || after.back.includes('返回'),
      '恢复的是歌单详情态', JSON.stringify(after));
    ck.ok(after.back.includes('返回'), '有返回出口', after.back);

    // 对照：无 sub 时 hash 仍应优先（分享链接场景）
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_nav_state', JSON.stringify({ view: 'search', keyword: 'x' }));
      history.replaceState(null, '', location.pathname + '#theme');
    })()`);
    await cdp.navigate(URL + '?r=' + Date.now() + '#theme'); await cdp.waitReady(800);
    await waitFor(cdp, `typeof currentView === 'string'`, 12000);
    await sleep(1500);
    const deep = await cdp.evaluate(`({ view: typeof currentView === 'string' ? currentView : '', nav: JSON.parse(localStorage.getItem('mf_nav_state')||'{}').view, sub: JSON.parse(localStorage.getItem('mf_nav_state')||'{}').sub })`);
    ck.ok(deep.view === 'theme', '无 sub 时 hash 深链优先', deep.view);
    ck.ok(!deep.sub, '深链后清掉了旧 sub', JSON.stringify(deep));

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
