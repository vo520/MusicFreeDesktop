/* 第188轮：专辑/歌手详情的 isEnd 缺省必须与其它分页接口一致 */
'use strict';
const { Checks, openPage, closeTarget, resetState, collectErrors, sleep } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第188轮 分页缺省信号');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  ck.ok(!/isEnd: r\?\.isEnd \?\? true/.test(src), '源站不再把缺省当已到底');
  ck.ok((src.match(/isEnd: r\?\.isEnd \?\? false/g) || []).length >= 5, '至少五处分页接口统一缺省 false');

  const { cdp, target } = await openPage('http://127.0.0.1:8080/');
  await resetState(cdp);
  const errors = collectErrors(cdp);
  await cdp.evaluate(`(() => {
    window.__origApi = api;
    window.api = async (url) => {
      if (url.includes('/api/album')) return { data: [{ id:'s1', title:'专辑曲', artist:'甲', platform:'P' }], album: { id:'a1', title:'专辑A', platform:'P' }, isEnd:false };
      if (url.includes('/api/artist')) return { data: [{ id:'al1', title:'专辑B', artist:'乙', platform:'P' }], isEnd:false };
      return { data:[] };
    };
    loadAlbumDetail({ id:'a1', platform:'P', title:'专辑A' });
  })()`);
  await sleep(400);
  ck.ok(await cdp.evaluate(`!!document.querySelector('#albumMore')`), '专辑详情有加载更多入口');

  await cdp.evaluate(`loadArtistDetail({ id:'r1', platform:'P', name:'歌手R' }, 'album')`);
  await sleep(400);
  ck.ok(await cdp.evaluate(`!!document.querySelector('#artistAlbumMore')`), '歌手专辑 Tab 有加载更多入口');

  const real = errors.filter((e) => !/favicon|net::ERR|Failed to load resource/i.test(e));
  ck.ok(real.length === 0, '专辑/歌手渲染无异常', real.slice(0, 3).join(' | '));
  await cdp.evaluate(`window.api = window.__origApi`);
  await closeTarget(target);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
