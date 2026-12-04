/* 第382轮：媒体详情分页一致性（歌手歌曲 Tab 补分页 + 各路径分页守卫） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第382轮 媒体详情分页一致性');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

  // 1. 歌手「歌曲」Tab 必须有分页（之前完全没有，isEnd 被丢弃）
  ck.ok(/let artistSongPaging = null;/.test(app), '存在歌手歌曲分页状态');
  const lad = app.slice(app.indexOf('async function loadArtistDetail('), app.indexOf('async function loadArtistDetail(') + 3000);
  ck.ok(/artistSongPaging = \{ item, type, page: 1, isEnd: r\.isEnd !== false, songs: songs\.slice\(\), loading: false \}/.test(lad),
    '歌手歌曲 Tab 消费服务端 isEnd');
  ck.ok(/renderArtistSongs\(artistSongPaging\)/.test(lad), '歌手歌曲 Tab 走统一渲染');
  ck.ok(/async function loadMoreArtistSongs\(/.test(app), '存在 loadMoreArtistSongs');

  const lmas = app.slice(app.indexOf('async function loadMoreArtistSongs('), app.indexOf('async function loadMoreArtistSongs(') + 2000);
  ck.ok(/if \(!st \|\| st\.loading \|\| st\.isEnd\) return;/.test(lmas), '分页守卫：并发/结束保护');
  ck.ok(/artistSongPaging !== st/.test(lmas), '分页守卫：状态对象替换保护');
  ck.ok(/isViewStale\(vt\)/.test(lmas), '分页守卫：视图过期保护');
  ck.ok(/page=\$\{st\.page \+ 1\}/.test(lmas), '请求下一页页码');  ck.ok(/type=music/.test(lmas), '请求带 type=music');
  ck.ok(/\{ fresh: true \}/.test(lmas), '用 fresh 绕过缓存');
  ck.ok(/freshPagedItems\(st\.songs, r\.data\)/.test(lmas), '按 favKey 去重');
  ck.ok(/pagedEnd\(r, more\.length\)/.test(lmas), '空页兜底判结束');
  ck.ok(/setCurrentList\(st\.songs\)/.test(lmas), '分页后同步播放队列');

  // 2. Tab 切换时互斥清理：两个 Tab 的分页请求不能互相覆盖
  ck.ok(/artistSongPaging = null;/.test(lad.slice(lad.indexOf('if (isAlbum)'))), '切专辑 Tab 清歌曲分页状态');
  ck.ok(/artistAlbumPaging = null;/.test(lad), '切歌曲 Tab 清专辑分页状态');

  // 3. 渲染函数必须给出加载更多按钮
  ck.ok(/function renderArtistSongs\(st\)/.test(app), '存在 renderArtistSongs');
  const ras = app.slice(app.indexOf('function renderArtistSongs('), app.indexOf('function renderArtistSongs(') + 2000);
  ck.ok(/id="artistSongMore"/.test(ras), '渲染出加载更多按钮');
  ck.ok(/已到底 · 共 \$\{songs\.length\} 首/.test(ras), '到底态显示总数');
  ck.ok(/btn\.onclick = loadMoreArtistSongs/.test(ras), '按钮绑定翻页');

  // 4. 五条媒体详情路径的渲染函数都要给出分页按钮
  //    （按钮在 render* 里，不在 load* 里 —— load* 只负责取数据与设状态）
  for (const [fn, id] of [
    ['renderSheetDetailPage', 'sheetSongMoreBtn'],
    ['renderAlbumDetail', 'albumMore'],
    ['renderToplistDetail', 'toplistMore'],
    ['renderArtistSongs', 'artistSongMore'],
    ['renderRecommendSheetsPage', 'sheetMoreBtn'],
  ]) {
    const i = app.indexOf('function ' + fn + '(');
    ck.ok(i > 0, fn + ' 存在');
    if (i < 0) continue;
    const seg = app.slice(i, i + 2500);
    ck.ok(seg.includes(id), fn + ' 有分页按钮 ' + id);
  }

  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
