/* 第386轮：分页三态一致性 + 首屏错误态覆盖的静态断言 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第386轮 分页三态与错误态覆盖');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

  function grab(name) {
    const i = app.indexOf('function ' + name);
    if (i < 0) return '';
    let d = 0, started = false;
    for (let k = i; k < app.length; k++) {
      if (app[k] === '{') { d++; started = true; }
      else if (app[k] === '}') { d--; if (started && d === 0) return app.slice(i, k + 1); }
    }
    return '';
  }

  // 1. 六条渲染路径必须三态齐全
  for (const [fn, id] of [
    ['renderSheetDetailPage', 'sheetSongMoreBtn'],
    ['renderRecommendSheetsPage', 'sheetMoreBtn'],
    ['renderAlbumDetail', 'albumMore'],
    ['renderToplistDetail', 'toplistMore'],
    ['renderArtistSongs', 'artistSongMore'],
    ['renderArtistAlbumGrid', 'artistAlbumMore'],
  ]) {
    const b = grab(fn);
    ck.ok(b.length > 0, fn + ' 存在');
    ck.ok(/正在加载第/.test(b), fn + ' 有加载中态');
    ck.ok(/bottom-loading-state error/.test(b), fn + ' 有失败态');
    ck.ok(/reached-end/.test(b), fn + ' 有已到底态');
    ck.ok(b.includes(id), fn + ' 按钮 id 为 ' + id);
    ck.ok(/重试 · 第/.test(b), fn + ' 失败态有重试按钮');
  }

  // 2. 成功路径渲染前必须先清 loading（三态引入后的新坑）
  for (const [fn, flag] of [
    ['loadMoreAlbum', 'paging'],
    ['loadMoreToplist', 'paging'],
    ['loadMoreArtistSongs', 'st'],
    ['loadMoreArtistAlbums', 'st'],
  ]) {
    const i = app.indexOf('async function ' + fn + '(');
    const seg = app.slice(i, app.indexOf('\n}', i));
    // 取 try 块（第一次出现 render 之前）
    const tryIdx = seg.indexOf('try {');
    const renderIdx = seg.indexOf('render');
    const tryBlock = seg.slice(tryIdx, renderIdx);
    ck.ok(new RegExp(flag + '\\.loading = false;').test(tryBlock), fn + ' 渲染前清 loading');
  }

  // 3. 首屏错误态：五条路径都要走统一组件
  for (const [fn, label] of [
    ['loadSheetSongs', '歌单详情'],
    ['loadRecommendSheets', '推荐歌单'],
    ['loadAlbumDetail', '专辑详情'],
    ['loadToplistDetail', '榜单详情'],
    ['loadArtistDetail', '歌手详情'],
  ]) {
    const i = app.indexOf('async function ' + fn + '(');
    const seg = app.slice(i, app.indexOf('\n}', i));
    ck.ok(/showMediaError\(/.test(seg), label + ' 用统一错误态');
    ck.ok(/window\.__\w+Retry = /.test(seg), label + ' 重试参数挂 window');
  }

  // 4. 空结果：必须给空态而不是骨架页
  for (const [fn, label] of [
    ['loadSheetSongs', '歌单详情'],
    ['loadRecommendSheets', '推荐歌单'],
    ['loadAlbumDetail', '专辑详情'],
    ['loadToplistDetail', '榜单详情'],
    ['loadArtistDetail', '歌手详情'],
  ]) {
    const i = app.indexOf('async function ' + fn + '(');
    const seg = app.slice(i, app.indexOf('\n}', i));
    ck.ok(/if \(!\w+\.length\)/.test(seg) || /if \(!songs\.length\)/.test(seg), label + ' 有空结果判断');
    ck.ok(/emptyResult\(|emptyHtml\(/.test(seg), label + ' 空结果给空态');
  }

  // 5. 翻页失败必须写 error 并重新渲染（不能只改按钮文案）
  for (const [fn, label] of [
    ['loadMoreSheetSongs', '歌单详情'],
    ['loadMoreRecommendSheets', '推荐歌单'],
    ['loadMoreAlbum', '专辑详情'],
    ['loadMoreToplist', '榜单详情'],
    ['loadMoreArtistSongs', '歌手歌曲Tab'],
    ['loadMoreArtistAlbums', '歌手专辑Tab'],
  ]) {
    const i = app.indexOf('async function ' + fn + '(');
    const seg = app.slice(i, app.indexOf('\n}', i));
    const catchIdx = seg.indexOf('} catch');
    const catchBlock = seg.slice(catchIdx);
    ck.ok(/\.error = e\.message \|\| "加载失败";/.test(catchBlock), label + ' 翻页失败写 error');
    ck.ok(/render[A-Z]\w*\(/.test(catchBlock), label + ' 翻页失败重新渲染');
    // 旧的「只改按钮文案」写法必须已消失
    ck.ok(!/btn\.textContent = `加载更多/.test(catchBlock), label + ' 不再只改按钮文案');
  }

  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
