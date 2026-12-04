/* 第332轮：实测——无 id 的歌曲再点一次收藏必须能取消 */
'use strict';
const { Checks } = require('./cdp-lib');
const { openPage, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第332轮 无 id 歌曲收藏切换');
  const { cdp } = await openPage(URL);
  try {
    await resetState(cdp);
    await cdp.navigate(URL); await cdp.waitReady(600);
    await sleep(400);
    // 收藏无 id 的歌
    const r1 = JSON.parse(await cdp.evaluate(`(() => {
      const song = { platform:'测试源', title:'无ID歌', artist:'某歌手', album:'某专辑', artwork:'' };
      toggleFavorite(song);
      const favs = JSON.parse(localStorage.getItem('mf_favorites')||'[]');
      return JSON.stringify({ count: favs.length, stored: favs[0] || null });
    })()`));
    ck.ok(r1.count === 1, '首次收藏成功', String(r1.count));
    ck.ok(r1.stored && r1.stored.album === '某专辑', '收藏记录含 album', JSON.stringify(r1.stored));
    // 再点一次 → 必须取消（count 回到 0，而不是变成 2）
    const r2 = JSON.parse(await cdp.evaluate(`(() => {
      const song = { platform:'测试源', title:'无ID歌', artist:'某歌手', album:'某专辑', artwork:'' };
      toggleFavorite(song);
      const favs = JSON.parse(localStorage.getItem('mf_favorites')||'[]');
      return JSON.stringify({ count: favs.length });
    })()`));
    ck.ok(r2.count === 0, '再次点击取消收藏（不重复收藏）', String(r2.count));
    // 第三次 → 又变回 1（可反复切换）
    const r3 = JSON.parse(await cdp.evaluate(`(() => {
      const song = { platform:'测试源', title:'无ID歌', artist:'某歌手', album:'某专辑', artwork:'' };
      toggleFavorite(song);
      const favs = JSON.parse(localStorage.getItem('mf_favorites')||'[]');
      return JSON.stringify({ count: favs.length });
    })()`));
    ck.ok(r3.count === 1, '可反复切换收藏状态', String(r3.count));
  } finally {
    process.exit(ck.report() ? 0 : 1);
  }
})().catch((e) => { console.error(e); process.exit(1); });
