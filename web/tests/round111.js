/* 第113轮：专辑与榜单详情分页（对齐桌面端 MusicSheetlikeView onLoadMore） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

(async () => {
  const ck = new Checks('第113轮 专辑与榜单详情分页');
  ck.ok(/async function loadMoreAlbum\(/.test(APP), '专辑加载更多函数存在');
  ck.ok(/async function loadMoreToplist\(/.test(APP), '榜单加载更多函数存在');
  ck.ok(/function renderToplistDetail\(/.test(APP), '榜单详情渲染函数存在');
  ck.ok(/isEnd: r\?\.isEnd \?\? false/.test(SERVER), '榜单接口返回 isEnd');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 拦截 album/toplist 接口做分页验证
    await cdp.evaluate(`(() => {
      window.__pages = { album: 0, toplist: 0 };
      const orig = window.fetch;
      window.fetch = function(u, o) {
        const url = String(typeof u === 'string' ? u : (u && u.url) || '');
        if (url.includes('/api/album')) {
          window.__pages.album++;
          const p = Number((url.match(/page=(\\d+)/)||[])[1] || 1);
          const data = p === 1
            ? [{ id:'a1', title:'曲一', artist:'甲', platform:'test' }, { id:'a2', title:'曲二', artist:'甲', platform:'test' }]
            : [{ id:'a3', title:'曲三', artist:'甲', platform:'test' }];
          return Promise.resolve(new Response(JSON.stringify({ data, album:{ title:'测试专辑', artist:'甲' }, isEnd: p >= 2 }), { status:200, headers:{'Content-Type':'application/json'} }));
        }
        if (url.includes('/api/toplist')) {
          window.__pages.toplist++;
          const p = Number((url.match(/page=(\\d+)/)||[])[1] || 1);
          const data = p === 1
            ? [{ id:'t1', title:'榜一', artist:'甲', platform:'test' }]
            : [{ id:'t2', title:'榜二', artist:'甲', platform:'test' }];
          return Promise.resolve(new Response(JSON.stringify({ data, isEnd: p >= 2 }), { status:200, headers:{'Content-Type':'application/json'} }));
        }
        return orig.call(window, u, o);
      };
    })()`);

    // 1. 专辑详情：显示加载更多按钮
    await cdp.evaluate(`loadAlbumDetail({ platform:'test', id:'al1', title:'测试专辑' })`);
    await sleep(700);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`) === 2, '首屏渲染 2 首');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#albumMore')`) === true, '有加载更多按钮');
    ck.ok(String(await cdp.evaluate(`document.querySelector('#albumMore').textContent`)).includes('第 2 页'), '按钮标页码');

    // 2. 点加载更多 → 追加
    await cdp.evaluate(`document.querySelector('#albumMore').click()`);
    await sleep(800);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`) === 3, '加载更多后 3 首');
    ck.ok(await cdp.evaluate(`window.__pages.album`) === 2, '请求了第 2 页');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#albumMore')`) === false, '已到底时无加载更多按钮');
    ck.ok(String(await cdp.evaluate(`document.querySelector('#content .bottom-loading-state.reached-end')?.textContent`)).includes('已到底'), '显示已到底');

    // 3. 专辑详情有媒体头部
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .media-header')`) === true, '专辑详情有媒体头部');
    ck.ok(await cdp.evaluate(`document.querySelector('#content .media-header-title').textContent`) === '测试专辑', '头部标题为专辑名');

    // 4. 榜单详情：媒体头部 + 分页
    await cdp.evaluate(`loadToplistDetail({ title:'测试榜单', artwork:'' }, 'test')`);
    await sleep(700);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .media-header')`) === true, '榜单详情有媒体头部');
    ck.ok(await cdp.evaluate(`document.querySelector('#content .media-header-title').textContent`) === '测试榜单', '头部标题为榜单名');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#toplistMore')`) === true, '榜单有加载更多按钮');

    await cdp.evaluate(`document.querySelector('#toplistMore').click()`);
    await sleep(800);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`) === 2, '榜单加载更多后 2 首');
    ck.ok(await cdp.evaluate(`window.__pages.toplist`) === 2, '榜单请求了第 2 页');

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
