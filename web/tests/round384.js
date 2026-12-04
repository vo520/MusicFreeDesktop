/* 第384轮：媒体详情分页与错误态的浏览器实测（CDP） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第384轮 媒体详情分页与错误态实测');
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 拦截媒体详情接口：可切换成功/失败，用于验证分页与错误态
    await cdp.evaluate(`(() => {
      window.__pages = { artist: 0 };
      window.__mode = 'ok';
      const orig = window.fetch;
      window.fetch = function(u, o) {
        const url = String(typeof u === 'string' ? u : (u && u.url) || '');
        if (url.includes('/api/artist')) {
          window.__pages.artist++;
          if (window.__mode === 'fail') {
            return Promise.resolve(new Response(JSON.stringify({ error:'上游炸了', status:502 }), { status:502, headers:{'Content-Type':'application/json'} }));
          }
          const p = Number((url.match(/page=(\\d+)/)||[])[1] || 1);
          const isAlbum = url.includes('type=album');
          const data = p === 1
            ? [{ id:'s1', title:'曲一', artist:'甲', platform:'test' }, { id:'s2', title:'曲二', artist:'甲', platform:'test' }]
            : [{ id:'s3', title:'曲三', artist:'甲', platform:'test' }];
          return Promise.resolve(new Response(JSON.stringify({ data, isEnd: p >= 2 }), { status:200, headers:{'Content-Type':'application/json'} }));
        }
        return orig.call(window, u, o);
      };
    })()`);

    // ── 1. 歌手「歌曲」Tab 现在有分页 ──────────────────────
    await cdp.evaluate(`loadArtistDetail({ platform:'test', id:'ar1', name:'测试歌手' }, 'music')`);
    await sleep(700);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`) === 2, '歌手歌曲首屏 2 首');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#artistSongMore')`) === true, '歌手歌曲 Tab 有加载更多按钮');
    ck.ok(String(await cdp.evaluate(`document.querySelector('#artistSongMore').textContent`)).includes('第 2 页'), '按钮标页码');

    await cdp.evaluate(`document.querySelector('#artistSongMore').click()`);
    await sleep(800);
    ck.ok(await cdp.evaluate(`window.__pages.artist`) === 2, '歌手歌曲请求了第 2 页');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`) === 3, '加载更多后 3 首');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#artistSongMore')`) === false, '已到底时无加载更多按钮');
    ck.ok(String(await cdp.evaluate(`document.querySelector('#content .bottom-loading-state.reached-end')?.textContent`)).includes('已到底'), '显示已到底');

    // ── 2. 翻页失败 → 底栏常驻失败 + 重试 ────────────────
    await cdp.evaluate(`window.__mode = 'fail'`);
    await cdp.evaluate(`loadArtistDetail({ platform:'test', id:'ar2', name:'失败歌手' }, 'music')`);
    await sleep(700);
    // 上面这次是首屏就失败 → 走统一错误态
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .error-state')`) === true, '首屏失败显示错误态');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .retry-btn')`) === true, '错误态有重试按钮');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .loading-state')`) === false, '错误态不留 loading 框');

    // ── 3. 重试按钮可点且能恢复 ───────────────────────────
    await cdp.evaluate(`window.__mode = 'ok'`);
    await cdp.evaluate(`document.querySelector('#content .retry-btn').click()`);
    await sleep(700);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`) === 2, '重试后正常渲染');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .error-state')`) === false, '重试后错误态消失');

    // ── 4. 空结果给空态而不是骨架页 ──────────────────────
    await cdp.evaluate(`(() => {
      const orig = window.fetch;
      window.fetch = function(u, o) {
        const url = String(typeof u === 'string' ? u : (u && u.url) || '');
        if (url.includes('/api/artist')) {
          return Promise.resolve(new Response(JSON.stringify({ data:[], isEnd:true }), { status:200, headers:{'Content-Type':'application/json'} }));
        }
        return orig.call(window, u, o);
      };
    })()`);
    await cdp.evaluate(`loadArtistDetail({ platform:'test', id:'ar3', name:'空歌手' }, 'music')`);
    await sleep(700);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .empty-state')`) === true, '空结果显示空态');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`) === 0, '空结果无歌曲行');

    // ── 5. 错误态清空播放队列 ────────────────────────────
    ck.ok(await cdp.evaluate(`(window.__songs||[]).length`) === 0, '空态后播放队列已清空');

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
