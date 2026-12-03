/* 第181轮：歌单详情翻页可用，队列同步扩展，重复歌曲不追加 */
'use strict';
const { Checks, openPage, closeTarget, resetState, waitFor } = require('./cdp-lib');

(async () => {
  const ck = new Checks('第181轮 歌单详情分页');
  const { cdp, target } = await openPage('http://127.0.0.1:8080/');
  await resetState(cdp);

  await cdp.evaluate(`(() => {
    window.__origApi = api;
    window.api = async (url) => {
      const page = Number((url.match(/page=(\\d+)/) || [])[1] || 1);
      const s1 = { id:'1', title:'歌一', artist:'甲', platform:'P' };
      const s2 = { id:'2', title:'歌二', artist:'乙', platform:'P' };
      const s3 = { id:'3', title:'歌三', artist:'丙', platform:'P' };
      return page === 1
        ? { data:[s1, s2], isEnd:false }
        : { data:[s2, s3], isEnd:true };
    };
    loadSheetSongs({ id:'sheet-1', title:'测试歌单', platform:'P' });
  })()`);
  await waitFor(cdp, `document.querySelectorAll('.song-row').length === 2`, 6000);
  ck.ok(await cdp.evaluate(`document.querySelectorAll('.song-row').length`) === 2, '首页两行歌曲');
  ck.ok(await cdp.evaluate(`!!document.querySelector('#sheetSongMoreBtn')`), 'isEnd=false 显示加载更多');
  ck.ok(await cdp.evaluate(`playlist.length === 2`), '首页队列有两首');

  await cdp.evaluate(`document.querySelector('#sheetSongMoreBtn').click()`);
  await waitFor(cdp, `document.querySelectorAll('.song-row').length === 3`, 6000);
  ck.ok(await cdp.evaluate(`document.querySelectorAll('.song-row').length`) === 3, '第二页新增一首且重复被去掉');
  ck.ok(await cdp.evaluate(`playlist.length === 3`), '播放队列同步扩展到三首');
  ck.ok((await cdp.evaluate(`document.querySelector('.bottom-loading-state')?.textContent||''`)).includes('已到底'),
    'isEnd=true 后显示已到底');

  await cdp.evaluate(`window.api = window.__origApi`);
  await closeTarget(target);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
