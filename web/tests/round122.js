/* 第122轮：歌手专辑 Tab 分页与媒体卡片归属（服务端能力被前端消费） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState, text } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第122轮 歌手专辑分页');
  ck.ok(/artistAlbumPaging/.test(APP), '歌手专辑有独立分页状态');
  ck.ok(/artistAlbumMore/.test(APP), '歌手专辑有加载更多入口');
  ck.ok(/__mediaType = ""/.test(APP) || /__mediaType = null/.test(APP), '切回歌曲 Tab 清除媒体卡片类型');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    await cdp.evaluate(`(() => {
      window.__artistPage2Fail = true;
      window.api = async (url) => {
        const u = new URL(url, location.href);
        const page = Number(u.searchParams.get('page') || 1);
        const type = u.searchParams.get('type') || 'music';
        if (type === 'album') {
          if (page === 1) return { data: [
            { title: '专辑一', artist: '测试歌手', artwork: '' },
            { title: '专辑二', artist: '测试歌手', artwork: '' },
          ], isEnd: false };
          if (window.__artistPage2Fail) throw new Error('上游临时故障');
          return { data: [{ title: '专辑三', artist: '测试歌手', artwork: '' }], isEnd: true };
        }
        return { data: [{ title: '歌曲一', artist: '测试歌手', platform: 'test', id: 's1' }], isEnd: true };
      };
      window.__albumDetailCalls = 0;
      window.loadAlbumDetail = async () => { window.__albumDetailCalls++; };
    })()`);

    const artist = { platform: 'test', id: 'ar1', name: '测试歌手' };
    await cdp.evaluate(`loadArtistDetail(${JSON.stringify(artist)}, 'album')`);
    await waitFor(cdp, `document.querySelectorAll('#content .media-card.album').length === 2`, 6000);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .media-card.album').length`) === 2, '专辑首页渲染 2 张');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#artistAlbumMore')`), '未到底显示加载更多');

    // 第二页失败：保留已有卡片且按钮可重试
    await cdp.evaluate(`(() => { const b = document.querySelector('#artistAlbumMore'); if (b) b.click(); })()`);
    await sleep(400);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .media-card.album').length`) === 2, '翻页失败保留已加载专辑');
    ck.ok(await cdp.evaluate(`(() => { const b=document.querySelector('#artistAlbumMore'); return !!b && !b.disabled; })()`), '翻页失败后按钮可重试');

    // 重试成功追加
    await cdp.evaluate(`(() => { window.__artistPage2Fail = false; const b = document.querySelector('#artistAlbumMore'); if (b) b.click(); })()`);
    await waitFor(cdp, `document.querySelectorAll('#content .media-card.album').length === 3`, 6000);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .media-card.album').length`) === 3, '追加第 3 张专辑');
    ck.ok((await text(cdp, '#content')).includes('已到底'), '到底后显示已到底');
    ck.ok(await cdp.evaluate(`window.__mediaItems.length`) === 3, '卡片数据索引同步到 3 条');

    // 点第 3 张卡片应打开对应专辑（索引不能错位）
    await cdp.evaluate(`(() => { const c = document.querySelector('#content .media-card.album[data-i="2"]'); if (c) c.click(); })()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`window.__albumDetailCalls`) === 1, '点击卡片走专辑详情');

    // 切回歌曲 Tab：媒体卡片类型必须清空，否则之后点搜索卡片会误开专辑
    await cdp.evaluate(`document.querySelector('.artist-tab[data-mt="music"]').click()`);
    await waitFor(cdp, `!!document.querySelector('#content .song-list')`, 6000);
    const mt = await cdp.evaluate(`window.__mediaType || ''`);
    ck.ok(mt !== 'album', '切回歌曲 Tab 后不再标记为专辑', String(mt));

    // 此时点媒体卡片应走歌单详情，不是专辑
    await cdp.evaluate(`(() => {
      window.__sheetCalls = 0;
      window.loadSheetSongs = async () => { window.__sheetCalls++; };
      window.__mediaItems = [{ title: '某歌单', platform: 'test', id: 'x' }];
      window.__mediaType = '';
      const card = document.createElement('div');
      card.className = 'media-card'; card.dataset.i = '0';
      document.querySelector('#content').appendChild(card);
      card.click();
    })()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`window.__sheetCalls`) === 1, '普通媒体卡片不再误判为专辑');

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
