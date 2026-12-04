/* 第333轮：有 id 的歌曲收藏切换（回归——不能被本次改动破坏） */
'use strict';
const { Checks } = require('./cdp-lib');
const { openPage, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第333轮 有 id 收藏切换回归');
  const { cdp } = await openPage(URL);
  try {
    await resetState(cdp);
    await cdp.navigate(URL); await cdp.waitReady(600);
    await sleep(400);
    const seq = JSON.parse(await cdp.evaluate(`(() => {
      const song = { platform:'测试源', id:'song-1', title:'有ID歌', artist:'甲', album:'乙', artwork:'' };
      const out = [];
      toggleFavorite(song); out.push(JSON.parse(localStorage.getItem('mf_favorites')||'[]').length);
      toggleFavorite(song); out.push(JSON.parse(localStorage.getItem('mf_favorites')||'[]').length);
      toggleFavorite(song); out.push(JSON.parse(localStorage.getItem('mf_favorites')||'[]').length);
      return JSON.stringify(out);
    })()`));
    ck.ok(seq[0] === 1, '收藏成功', seq.join(','));
    ck.ok(seq[1] === 0, '取消成功', seq.join(','));
    ck.ok(seq[2] === 1, '再次收藏成功', seq.join(','));
  } finally {
    process.exit(ck.report() ? 0 : 1);
  }
})().catch((e) => { console.error(e); process.exit(1); });
