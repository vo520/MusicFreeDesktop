/* 第385轮：真实接口的媒体详情页端到端（榜单/歌单/专辑/歌手） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState, navigateReady } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第385轮 真实接口媒体详情端到端');
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await navigateReady(cdp, URL);

    // ── 1. 榜单详情：真实接口，必须能打开（回归 /api/toplist 的 P0）──
    const toplistOk = await cdp.evaluate(`(async () => {
      const r = await fetch('/api/toplists?platform=' + encodeURIComponent('Z·网易云'));
      const j = await r.json();
      const sheet = j?.data?.[0]?.data?.[0];
      if (!sheet) return { ok:false, why:'no sheet' };
      const id = encodeURIComponent(JSON.stringify({ id: sheet.id, platform: 'Z·网易云', title: sheet.title }));
      const r2 = await fetch('/api/toplist?platform=' + encodeURIComponent('Z·网易云') + '&id=' + id + '&page=1');
      const j2 = await r2.json();
      return { ok: r2.status === 200 && Array.isArray(j2.data) && j2.data.length > 0, status:r2.status, n:j2.data?.length, why: JSON.stringify(j2).slice(0,120) };
    })()`);
    ck.ok(toplistOk.ok, '榜单详情真实接口可用', JSON.stringify(toplistOk));

    // ── 2. 前端打开榜单详情页 ─────────────────────────────
    await cdp.evaluate(`loadToplistDetail({ id:'3778678', platform:'Z·网易云', title:'热歌榜' }, 'Z·网易云')`);
    await sleep(2500);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .media-header')`) === true, '榜单详情页有媒体头部');
    const rows = await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`);
    ck.ok(rows > 0, '榜单详情有歌曲行', String(rows));
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .error-state')`) === false, '榜单详情不是错误态');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .loading-state')`) === false, '榜单详情不留 loading 框');
    // 底栏必须是「已到底」或「加载更多」，不能是空
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .load-more-wrap')`) === true, '榜单详情有分页底栏');
    // 播放队列与界面同步
    ck.ok(await cdp.evaluate(`(window.__songs||[]).length`) === rows, '播放队列与界面一致');

    // ── 3. 404 → 常驻说明页 ───────────────────────────────
    // 用拦截而不是真的打「不存在的音源」：真实 404 会产生 console 错误，
    // 污染后续脚本的「无真实 console 错误」断言（浏览器实例共享）。
    await cdp.evaluate(`(() => {
      const orig = window.fetch;
      window.fetch = function(u, o) {
        const url = String(typeof u === 'string' ? u : (u && u.url) || '');
        if (/\\/api\\/toplist(\\?|&|$)/.test(url)) {
          return Promise.resolve(new Response(JSON.stringify({ error:'内容不存在或已被删除', status:404 }), { status:404, headers:{'Content-Type':'application/json'} }));
        }
        return orig.call(window, u, o);
      };
    })()`);
    await cdp.evaluate(`loadToplistDetail({ id:'x', platform:'不存在的音源' }, '不存在的音源')`);
    await sleep(1500);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .error-state')`) === true, '音源不存在显示错误态');
    // 404 不给重试按钮：再点一次还是 404，重试没有意义（见 round387）
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .retry-btn')`) === false, '404 不给重试按钮');
    // 但必须有返回出口，否则用户被困在错误页
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .back-bar')`) === true, '错误态有返回出口');
    ck.ok(await cdp.evaluate(`(window.__songs||[]).length`) === 0, '错误态清空播放队列');

    // ── 4. 畸形参数 → 400 也是错误态而不是崩溃 ─────────────
    await cdp.evaluate(`loadAlbumDetail({ platform:'Z·网易云', id:'al1' })`);
    await sleep(2000);
    const albumState = await cdp.evaluate(`({
      err: !!document.querySelector('#content .error-state'),
      empty: !!document.querySelector('#content .empty-state'),
      loading: !!document.querySelector('#content .loading-state'),
      rows: document.querySelectorAll('#content .song-row').length
    })`);
    ck.ok(!albumState.loading, '专辑详情不留 loading 框', JSON.stringify(albumState));
    ck.ok(albumState.err || albumState.empty, '专辑详情有明确终态', JSON.stringify(albumState));

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
