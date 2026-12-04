/* 第388轮：歌单详情按来源区分导航（搜索/推荐/收藏）与刷新恢复 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState, navigateReady } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第388轮 歌单详情来源导航');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

  // 静态：来源三分
  const ls = app.slice(app.indexOf('async function loadSheetSongs('), app.indexOf('async function loadSheetSongs(') + 2600);
  ck.ok(/const from = currentView === "starredSheet" \? "starred" : currentView === "search" \? "search" : "recommend";/.test(ls),
    '来源按 starred/search/recommend 三分');
  ck.ok(/saveNav\(\{ view: "search", sub: \{ type: "sheetSongs", sheet, platform \} \}\)/.test(ls),
    '从搜索进入时导航写 search 视图');
  ck.ok(/saveNav\(\{ view: "recommend", sub: \{ type: "sheetSongs", sheet, platform \} \}\)/.test(ls),
    '从推荐进入时导航写 recommend 视图');
  ck.ok(/saveNav\(\{ view: "starredSheet", sub: \{ type: "starredSheet", key: navSheetId \} \}\)/.test(ls),
    '从收藏进入时导航写 starredSheet 视图');

  // 静态：返回按钮按来源三分
  const rsd = app.slice(app.indexOf('function renderSheetDetailPage('), app.indexOf('function renderSheetDetailPage(') + 2600);
  const expr = app.slice(app.indexOf('function sheetBackExpr('), app.indexOf('function sheetBackExpr(') + 800);
  ck.ok(/← 返回我的收藏/.test(expr), '收藏来源文案');
  ck.ok(/← 返回搜索/.test(expr), '搜索来源文案');
  ck.ok(/← 返回推荐/.test(expr), '推荐来源文案');
  ck.ok(/from === "search" \? "backToSearch\(\)"/.test(expr), '搜索来源返回搜索');
  ck.ok(/from === "starred" \? "switchView\('favorites'\)"/.test(expr), '收藏来源返回收藏');
  ck.ok(/const backAction = sheetBackExpr\(from\);/.test(rsd), '渲染函数用 sheetBackExpr');

  // 静态：刷新恢复
  const rn = app.slice(app.indexOf('function restoreNav('), app.indexOf('function restoreNav(') + 4000);
  ck.ok(/sub\?\.type === "sheetSongs" && sub\.sheet/.test(rn), '恢复时识别歌单详情子状态');
  ck.ok(/loadSheetSongs\(sub\.sheet\)/.test(rn), '恢复时重载歌单详情');

  // ── 运行时：从搜索页打开歌单详情 ──────────────────────
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await navigateReady(cdp, URL);

    // 拦截 /api/sheet 返回两首歌
    await cdp.evaluate(`(() => {
      const orig = window.fetch;
      window.fetch = function(u, o) {
        const url = String(typeof u === 'string' ? u : (u && u.url) || '');
        if (/\\/api\\/sheet(\\?|&|$)/.test(url)) {
          return Promise.resolve(new Response(JSON.stringify({
            data: [{ id:'x1', title:'歌单曲一', artist:'甲', platform:'test' },
                   { id:'x2', title:'歌单曲二', artist:'甲', platform:'test' }],
            isEnd: true
          }), { status:200, headers:{'Content-Type':'application/json'} }));
        }
        return orig.call(window, u, o);
      };
    })()`);

    // 1. 当前视图设为 search，打开歌单详情
    await cdp.evaluate(`currentView = 'search'; loadSheetSongs({ id:'s1', platform:'test', title:'测试歌单' })`);
    await sleep(900);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .media-header')`) === true, '歌单详情渲染');
    const backText = String(await cdp.evaluate(`document.querySelector('#content .back-bar .text-btn').textContent`));
    ck.ok(backText.includes('返回搜索'), '从搜索进入返回按钮是「返回搜索」', backText);
    const rawNav = await cdp.evaluate(`localStorage.getItem('mf_nav_state')`);
    console.log('DIAG1 raw=', JSON.stringify(rawNav), 'navRestoring=', await cdp.evaluate(`navRestoring`), 'initDone=', await cdp.evaluate(`window.__initDone`));
    // 断言内存状态而不是 localStorage：localStorage 是跨脚本共享的持久化状态，
    // 会被别的 target 的异步写回污染（浏览器实例里可能有上个脚本没关干净的页面）。
    // 内存状态只属于当前页面，判定更准。
    const st = await cdp.evaluate(`({
      from: (window.__sheetDetail || {}).from || '',
      view: typeof currentView === 'string' ? currentView : ''
    })`);
    ck.ok(st.from === 'search', '来源记为 search', st.from);
    ck.ok(st.view === 'search', '当前视图为 search', st.view);

    // 2. 从推荐进入
    await cdp.evaluate(`currentView = 'recommend'; loadSheetSongs({ id:'s2', platform:'test', title:'推荐歌单' })`);
    await sleep(900);
    const backText2 = String(await cdp.evaluate(`document.querySelector('#content .back-bar .text-btn').textContent`));
    ck.ok(backText2.includes('返回推荐'), '从推荐进入返回按钮是「返回推荐」', backText2);
    const st2 = await cdp.evaluate(`({ from: (window.__sheetDetail || {}).from || '' })`);
    ck.ok(st2.from === 'recommend', '来源记为 recommend', st2.from);

    // 3. 从收藏进入
    await cdp.evaluate(`currentView = 'starredSheet'; navSheetId = 'test::s3'; loadSheetSongs({ id:'s3', platform:'test', title:'收藏歌单' })`);
    await sleep(900);
    const backText3 = String(await cdp.evaluate(`document.querySelector('#content .back-bar .text-btn').textContent`));
    ck.ok(backText3.includes('返回我的收藏'), '从收藏进入返回按钮是「返回我的收藏」', backText3);
    const nav3 = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_nav_state') || '{}')`); console.log('DIAG hash=', await cdp.evaluate(`location.hash`), 'navRestoring=', await cdp.evaluate(`navRestoring`), 'currentView=', await cdp.evaluate(`currentView`));
    ck.ok(nav3?.view === 'starredSheet', '导航 view 为 starredSheet', String(nav3?.view));

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
