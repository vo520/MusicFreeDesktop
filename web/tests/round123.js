/* 第123轮：播放条展开详情面板（空态复位 / 收藏同步 / 评论能力） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState, text } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第123轮 播放条详情面板');
  const noSongBlock = APP.slice(APP.indexOf('function updateFavBtn()'), APP.indexOf('$("favBtn").onclick'));
  const syncFn = APP.slice(APP.indexOf('function syncTrackDetailPanel('), APP.indexOf('function toggleTrackDetail('));
  ck.ok(/toggleTrackDetail\(false\)/.test(syncFn), '无歌时收起详情面板');
  ck.ok(/trackDetailFav/.test(noSongBlock), '空列表时同步展开面板收藏按钮');
  ck.ok(/if \(open && !currentSong\) return/.test(APP.slice(APP.indexOf('function toggleTrackDetail('), APP.indexOf('function toggleTrackDetail(') + 900)), '无歌不能展开空面板');
  ck.ok(/const support = song && plugins\.some/.test(APP), '评论能力判定使用传入歌曲');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 准备一首带评论能力的歌并展开面板
    await cdp.evaluate(`(() => {
      const song = { title: '详情测试歌', artist: '测试歌手', platform: 'Z·网易云', id: 'd1', album: '测试专辑', duration: 210, artwork: '' };
      playlist = [song]; currentIndex = 0; currentSong = song;
      favorites = [song];
      syncTrackDetailPanel(song); updateFavBtn();
      toggleTrackDetail(true);
    })()`);
    await sleep(150);
    ck.ok(!(await cdp.evaluate(`document.querySelector('#trackDetailPanel').hidden`)), '有歌时面板可展开');
    ck.ok(await cdp.evaluate(`document.querySelector('#trackDetailToggle').getAttribute('aria-expanded')`) === 'true', 'aria-expanded 同步');
    ck.ok((await text(cdp, '#trackDetailTitle')).includes('详情测试歌'), '详情标题同步');
    ck.ok((await text(cdp, '#trackDetailSub')).includes('测试歌手'), '详情歌手同步');
    ck.ok((await text(cdp, '#trackDetailFav')).includes('已收藏'), '详情收藏态同步');
    ck.ok(await cdp.evaluate(`document.querySelector('#trackDetailFav').getAttribute('aria-pressed')`) === 'true', '收藏 aria-pressed 同步');

    // 不支持评论的音源：评论按钮禁用
    await cdp.evaluate(`(() => { currentSong = { ...currentSong, platform: '未知音源' }; syncTrackDetailPanel(currentSong); })()`);
    ck.ok(await cdp.evaluate(`document.querySelector('#trackDetailComment').disabled`), '不支持评论的音源禁用评论按钮');

    // 清空播放状态：面板必须收起，收藏按钮复位，展开按钮禁用
    await cdp.evaluate(`(() => {
      playlist = []; currentIndex = -1; currentSong = null; favorites = [];
      resetPlayerUI();
    })()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`document.querySelector('#trackDetailPanel').hidden`), '清空后详情面板收起');
    ck.ok(await cdp.evaluate(`document.querySelector('#trackDetailToggle').getAttribute('aria-expanded')`) === 'false', '清空后 aria-expanded 复位');
    ck.ok(await cdp.evaluate(`document.querySelector('#trackDetailToggle').disabled`), '无歌时展开按钮禁用');
    ck.ok((await text(cdp, '#trackDetailFav')).includes('收藏') && !(await text(cdp, '#trackDetailFav')).includes('已收藏'), '无歌时详情收藏按钮复位');
    ck.ok(await cdp.evaluate(`document.querySelector('#trackDetailFav').getAttribute('aria-pressed')`) === 'false', '无歌时收藏 aria 复位');
    ck.ok((await text(cdp, '#trackDetailTitle')).includes('未选歌曲'), '无歌时详情标题复位');

    // 空态下强制展开不能出现空白面板
    await cdp.evaluate(`toggleTrackDetail(true)`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`document.querySelector('#trackDetailPanel').hidden`), '无歌时强制展开被拒绝');

    // 重新放歌后，详情面板的操作按钮必须全部恢复可用
    await cdp.evaluate(`(() => {
      const song = { title: '再来一首', artist: '乙', platform: 'Z·网易云', id: 'd2' };
      playlist = [song]; currentIndex = 0; currentSong = song; favorites = [];
      syncTrackDetailPanel(song); updateFavBtn();
    })()`);
    ck.ok(!(await cdp.evaluate(`document.querySelector('#trackDetailFav').disabled`)), '重新放歌后收藏按钮恢复可用');
    ck.ok(!(await cdp.evaluate(`document.querySelector('#trackDetailDownload').disabled`)), '重新放歌后下载按钮恢复可用');

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
