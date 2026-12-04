/* 第391轮：专辑/歌手详情刷新后返回搜索，搜索词与分类要恢复 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第391轮 专辑歌手返回搜索恢复');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

  // 静态：restoreNav 的 album/artist 分支要恢复搜索词与分类
  const rn = app.slice(app.indexOf('function restoreNav('), app.indexOf('function restoreNav(') + 6000);
  const albumBranch = rn.slice(rn.indexOf('view === "album" || view === "artist"'));
  ck.ok(/if \(nav\.keyword\) \$?\("searchInput"\)\.value = nav\.keyword;/.test(albumBranch),
    '恢复专辑/歌手时恢复搜索词');
  ck.ok(/if \(nav\.searchType && nav\.searchType !== searchType\)/.test(albumBranch),
    '恢复专辑/歌手时恢复搜索分类');
  ck.ok(/loadAlbumDetail : loadArtistDetail/.test(albumBranch), '仍加载对应详情');
  ck.ok(!/switchView\("search", \{ restore: true, skipLoad: true \}\)/.test(albumBranch),
    'album/artist 恢复不调 switchView（会改 hash，破坏刷新恢复）');
  ck.ok(/currentView = view;/.test(albumBranch), '手工设置 currentView');
  // init() 里 hash 与 nav 的宿主视图比较
  const initSeg = app.slice(app.indexOf('init().then(() => {'), app.indexOf('init().then(() => {') + 1600);
  ck.ok(/const hostView = \(v\) => \(v === "album" \|\| v === "artist"\) \? "search" : v;/.test(initSeg),
    'album/artist 的宿主视图归一为 search');
  ck.ok(/hostView\(nav\.view\) === hashView/.test(initSeg), '按宿主视图比较 hash 与 nav');

  // 静态：backToSearch 在结果不在内存时补搜
  const bts = app.slice(app.indexOf('function backToSearch('), app.indexOf('function backToSearch(') + 700);
  ck.ok(/const kw = \(\$?\("searchInput"\)\?\.value \|\| ""\)\.trim\(\);/.test(bts), 'backToSearch 取输入框关键词');
  ck.ok(/if \(kw\) \{ doSearch\(\); return; \}/.test(bts), '有关键词时补搜');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 拦截 /api/album：测试用的假 id 打真实接口会产生 404 console 错误，
    // 污染后续脚本的「无真实 console 错误」断言（浏览器实例是共享的）。
    await cdp.evaluate(`(() => {
      const orig = window.fetch;
      window.fetch = function(u, o) {
        const url = String(typeof u === 'string' ? u : (u && u.url) || '');
        if (/\\/api\\/album(\\?|&|$)/.test(url)) {
          return Promise.resolve(new Response(JSON.stringify({
            data: [{ id:'al-test', title:'测试专辑', artist:'甲', platform:'Z·网易云' }],
            album: { id:'al-test', title:'测试专辑', artist:'甲', platform:'Z·网易云' },
            isEnd: true
          }), { status:200, headers:{'Content-Type':'application/json'} }));
        }
        return orig.call(window, u, o);
      };
    })()`);

    // 造一个「从搜索结果点开专辑」的导航状态：view=album + keyword + searchType
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_nav_state', JSON.stringify({
        view: 'album',
        keyword: '周杰伦',
        searchType: 'album',
        sub: { type: 'album', item: { id:'al-test', platform:'Z·网易云', title:'测试专辑' } }
      }));
    })()`);

    await cdp.navigate(URL + '?r=' + Date.now()); await cdp.waitReady(800);
    await waitFor(cdp, `typeof currentView === 'string'`, 12000);
    // 页面重载会丢掉注入的拦截器，重新注入
    await cdp.evaluate(`(() => {
      const orig = window.fetch;
      window.fetch = function(u, o) {
        const url = String(typeof u === 'string' ? u : (u && u.url) || '');
        if (/\\/api\\/album(\\?|&|$)/.test(url)) {
          return Promise.resolve(new Response(JSON.stringify({
            data: [{ id:'al-test', title:'测试专辑', artist:'甲', platform:'Z·网易云' }],
            album: { id:'al-test', title:'测试专辑', artist:'甲', platform:'Z·网易云' },
            isEnd: true
          }), { status:200, headers:{'Content-Type':'application/json'} }));
        }
        return orig.call(window, u, o);
      };
    })()`);
    await sleep(2500);

    const after = await cdp.evaluate(`({
      kw: document.querySelector('#searchInput')?.value || '',
      tab: document.querySelector('.search-tab.active')?.dataset.type || '',
      hasHeader: !!document.querySelector('#content .media-header'),
      hasEmpty: !!document.querySelector('#content .empty-state'),
      hasErr: !!document.querySelector('#content .error-state'),
      loading: !!document.querySelector('#content .loading-state'),
      back: document.querySelector('#content .back-bar .text-btn')?.textContent || '',
      nav: localStorage.getItem('mf_nav_state')
    })`);
    ck.ok(after.kw === '周杰伦', '刷新后搜索词恢复', after.kw);
    ck.ok(after.tab === 'album', '刷新后搜索分类恢复', after.tab);
    // 测试用的专辑 id 不存在 → 走 404 空态（合法终态）。
    // 关键断言是「不留 loading 框」且「有返回出口」。
    ck.ok(after.hasHeader || after.hasEmpty || after.hasErr, '刷新后有明确终态', JSON.stringify(after));
    ck.ok(!after.loading, '刷新后不留 loading 框', JSON.stringify(after));
    ck.ok(after.back.includes('返回搜索'), '返回按钮是「返回搜索」', after.back);

    // ── 带 hash 的场景：用户在搜索页点开专辑，hash 仍是 #search ──
    // 刷新后必须回到专辑详情，不能被 hash 深链劫持到搜索页。
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_nav_state', JSON.stringify({
        view: 'album', keyword: '周杰伦', searchType: 'album',
        sub: { type: 'album', item: { id:'al-test', platform:'Z·网易云', title:'测试专辑' } }
      }));
    })()`);
    // 用 addScriptToEvaluateOnNewDocument 注入：只对**后续导航**生效，
    // 导航后再注入就晚了 —— init() → restoreNav → loadAlbumDetail 的首个请求
    // 已经打到真实接口（404），页面停在失效空态。
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `
      (() => {
        const orig = window.fetch;
        window.fetch = function(u, o) {
          const url = String(typeof u === 'string' ? u : (u && u.url) || '');
          if (/\\/api\\/album(\\?|&|$)/.test(url)) {
            return Promise.resolve(new Response(JSON.stringify({
              data: [{ id:'al-test', title:'测试专辑', artist:'甲', platform:'Z·网易云' }],
              album: { id:'al-test', title:'测试专辑', artist:'甲', platform:'Z·网易云' },
              isEnd: true
            }), { status:200, headers:{'Content-Type':'application/json'} }));
          }
          return orig.call(window, u, o);
        };
      })();
    ` });
    await cdp.navigate(URL + '?r=' + Date.now() + '#search'); await cdp.waitReady(800);
    await waitFor(cdp, `typeof currentView === 'string'`, 12000);
    await sleep(2500);
    const withHash = await cdp.evaluate(`({
      view: typeof currentView === 'string' ? currentView : '',
      hash: location.hash,
      title: document.querySelector('#content .media-header-title')?.textContent || 'NONE', h: !!document.querySelector('#content .media-header'), rows: document.querySelectorAll('#content .song-row').length,
      back: document.querySelector('#content .back-bar .text-btn')?.textContent || '',
      nav: localStorage.getItem('mf_nav_state')
    })`);
    ck.ok(withHash.view === 'album', '带 hash 时仍回到专辑详情（不被深链劫持）', JSON.stringify(withHash));
    ck.ok(withHash.title.includes('测试专辑'), '带 hash 时专辑标题正确', withHash.title);
    ck.ok(withHash.back.includes('返回搜索'), '带 hash 时返回按钮正确', withHash.back);

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
