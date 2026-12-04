/* 第383轮：媒体详情空结果处理 + 分页失败底栏重试 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第383轮 空结果与分页失败重试');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

  // 1. 空结果必须有明确空态（不能渲染成「共 0 首」的骨架页）
  const la = app.slice(app.indexOf('async function loadAlbumDetail('), app.indexOf('async function loadAlbumDetail(') + 2200);
  ck.ok(/if \(!songs\.length\) return emptyResult\("📀", "该专辑暂无歌曲"/.test(la), '专辑空结果给空态');

  const lar = app.slice(app.indexOf('async function loadArtistDetail('), app.indexOf('async function loadArtistDetail(') + 2600);
  ck.ok(/if \(!songs\.length\)/.test(lar), '歌手空结果有判断');
  ck.ok(/emptyResult\(/.test(lar), '歌手空结果给空态');

  // 歌单/榜单/推荐路径的空态要保留
  const lst = app.slice(app.indexOf('async function loadSheetSongs('), app.indexOf('async function loadSheetSongs(') + 1800);
  ck.ok(/if \(!songs\.length\) return emptyResult\("📭", "歌单暂无歌曲"/.test(lst), '歌单空态保留');
  const lto = app.slice(app.indexOf('async function loadToplistDetail('), app.indexOf('async function loadToplistDetail(') + 1800);
  ck.ok(/if \(!songs\.length\) return emptyResult\("📭", "榜单暂无歌曲"/.test(lto), '榜单空态保留');

  // 2. 分页失败必须在底栏常驻「失败 + 重试」，不能只弹 toast
  const rrs = app.slice(app.indexOf('function renderRecommendSheetsPage('), app.indexOf('function renderRecommendSheetsPage(') + 2200);
  ck.ok(/st\.error/.test(rrs), '推荐歌单渲染读 st.error');
  ck.ok(/bottom-loading-state error/.test(rrs), '推荐歌单失败态有错误样式');
  ck.ok(/重试 · 第 \$\{st\.page \+ 1\} 页/.test(rrs), '推荐歌单失败态有重试按钮');

  const rsd = app.slice(app.indexOf('function renderSheetDetailPage('), app.indexOf('function renderSheetDetailPage(') + 2200);
  ck.ok(/st\.error/.test(rsd), '歌单详情渲染读 st.error');
  ck.ok(/重试 · 第 \$\{st\.page \+ 1\} 页/.test(rsd), '歌单详情失败态有重试按钮');

  // 3. 翻页失败要写入 st.error 并解锁
  const lmr = app.slice(app.indexOf('async function loadMoreRecommendSheets('), app.indexOf('async function loadMoreRecommendSheets(') + 2200);
  ck.ok(/st\.error = e\.message \|\| "加载失败";/.test(lmr), '推荐歌单翻页失败写 st.error');
  ck.ok(/st\.error = null;/.test(lmr), '推荐歌单翻页开始清 error');

  const lms = app.slice(app.indexOf('async function loadMoreSheetSongs('), app.indexOf('async function loadMoreSheetSongs(') + 2200);
  ck.ok(/st\.error = e\.message \|\| "加载失败";/.test(lms), '歌单详情翻页失败写 st.error');
  ck.ok(/st\.error = null;/.test(lms), '歌单详情翻页开始清 error');

  // 4. 错误样式类必须在样式表里存在
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
  ck.ok(/\.bottom-loading-state\.error/.test(css), '失败态样式存在');

  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
