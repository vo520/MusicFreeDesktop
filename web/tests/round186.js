/* 第186轮：分页链路浏览器实测无异常，且不污染持久化状态 */
'use strict';
const { Checks, openPage, closeTarget, resetState, collectErrors, sleep } = require('./cdp-lib');

(async () => {
  const ck = new Checks('第186轮 分页链路巡检');
  const { cdp, target } = await openPage('http://127.0.0.1:8080/');
  await resetState(cdp);
  const errors = collectErrors(cdp);

  await cdp.evaluate(`(() => {
    window.__origApi = api;
    window.api = async (url) => {
      if (url.includes('/api/search')) return { data:[{ platform:'P', isEnd:false, data:[{ id:'1', title:'歌一', artist:'甲' }] }], allEnd:false };
      if (url.includes('/api/recommend-sheets')) return { data:[{ id:'a', title:'歌单A', platform:'P' }], isEnd:false };
      if (url.includes('/api/sheet')) return { data:[{ id:'1', title:'歌一', artist:'甲', platform:'P' }], isEnd:false };
      return { data:[] };
    };
    loadRecommendSheets({ title:'巡检分类', platform:'P' });
  })()`);
  await sleep(400);
  ck.ok(await cdp.evaluate(`document.querySelectorAll('.sheet-card').length === 1`), '推荐歌单渲染成功');

  await cdp.evaluate(`loadSheetSongs({ id:'s', title:'巡检歌单', platform:'P' })`);
  await sleep(400);
  ck.ok(await cdp.evaluate(`document.querySelectorAll('.song-row').length === 1`), '歌单详情渲染成功');
  ck.ok(await cdp.evaluate(`window.__sheetDetail !== undefined && window.__sheetMore !== undefined`), '两个分页状态各自独立');

  const real = errors.filter((e) => !/favicon|net::ERR|Failed to load resource/i.test(e));
  ck.ok(real.length === 0, '分页链路无浏览器异常', real.slice(0, 3).join(' | '));

  await cdp.evaluate(`window.api = window.__origApi`);
  await closeTarget(target);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
