/* 第381轮：媒体详情页错误态统一（常驻说明页 + 重试入口） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第381轮 媒体详情错误态统一');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

  // 统一错误态组件
  ck.ok(/function showMediaError\(title, message, retryExpr, status, backExpr\)/.test(app), '存在统一错误态组件');
  ck.ok(/setCurrentList\(\[\]\);/.test(app.slice(app.indexOf('function showMediaError('), app.indexOf('function showMediaError(') + 900)),
    '错误态清空播放队列');
  ck.ok(/class="retry-btn"/.test(app.slice(app.indexOf('function showMediaError('), app.indexOf('function showMediaError(') + 900)),
    '错误态带重试按钮');

  // 五条媒体详情路径都必须走统一错误态
  for (const [fn, label] of [
    ['loadRecommendSheets', '推荐歌单'],
    ['loadSheetSongs', '歌单详情'],
    ['loadAlbumDetail', '专辑详情'],
    ['loadArtistDetail', '歌手详情'],
    ['loadToplistDetail', '榜单详情'],
  ]) {
    const i = app.indexOf('async function ' + fn + '(');
    ck.ok(i > 0, fn + ' 存在');
    if (i < 0) continue;
    const seg = app.slice(i, app.indexOf('\n}', i));
    ck.ok(/showMediaError\(/.test(seg), label + ' 使用统一错误态');
  }

  // 之前只弹 toast 的路径必须已改掉
  ck.ok(!/toast\("加载歌手作品失败："/.test(app), '歌手详情不再只弹 toast');
  ck.ok(!/toast\("加载歌单失败："/.test(app), '歌单详情不再只弹 toast');
  ck.ok(!/toast\("加载歌单失败："/.test(app), '推荐歌单不再只弹 toast');

  // 重试参数必须挂在 window 上（内联 onclick 拿不到局部变量）
  ck.ok(/window\.__albumRetry = \{ item \}/.test(app), '专辑重试参数挂 window');
  ck.ok(/window\.__artistRetry = \{ item, type \}/.test(app), '歌手重试参数挂 window');
  ck.ok(/window\.__toplistRetry = \{ list, platform \}/.test(app), '榜单重试参数挂 window');
  ck.ok(/window\.__sheetRetry = \{ sheet, platform \}/.test(app), '歌单重试参数挂 window');
  ck.ok(/window\.__recommendRetry = \{ tag, platform \}/.test(app), '推荐重试参数挂 window');

  // 重试按钮的 onclick 必须能求值：showMediaError 把 retryExpr 拼进 onclick 属性，
  // 所以断言点在调用处（表达式是参数，不是 HTML 字面量）。
  ck.ok(/showMediaError\("加载专辑失败", e\.message, "loadAlbumDetail\(window\.__albumRetry\.item\)", e\.status, "backToSearch\(\)"\)/.test(app),
    '专辑重试动作可求值');
  ck.ok(/showMediaError\("加载榜单失败", e\.message, "loadToplistDetail\(window\.__toplistRetry\.list, window\.__toplistRetry\.platform\)", e\.status, "loadToplists\(\)"\)/.test(app),
    '榜单重试动作可求值');
  ck.ok(/showMediaError\("加载歌手作品失败", e\.message, "loadArtistDetail\(window\.__artistRetry\.item, window\.__artistRetry\.type\)", e\.status, "backToSearch\(\)"\)/.test(app),
    '歌手重试动作可求值');
  ck.ok(/showMediaError\("加载歌单失败", e\.message, "loadSheetSongs\(window\.__sheetRetry\.sheet\)", e\.status,/.test(app),
    '歌单重试动作可求值');
  ck.ok(/showMediaError\("加载歌单失败", e\.message, "loadRecommendSheets\(window\.__recommendRetry\.tag\)", e\.status, "loadRecommendTags\(\)"\)/.test(app),
    '推荐歌单重试动作可求值');

  // 404 与临时故障要分开：404 走「已失效」空态，其余走错误页
  const ls = app.slice(app.indexOf('async function loadSheetSongs('), app.indexOf('async function loadSheetSongs(') + 2000);
  ck.ok(/e\.status === 404/.test(ls), '歌单 404 单独处理');
  ck.ok(/歌单已失效或不存在/.test(ls), '歌单 404 文案');
  const la = app.slice(app.indexOf('async function loadAlbumDetail('), app.indexOf('async function loadAlbumDetail(') + 2000);
  ck.ok(/e\.status === 404/.test(la), '专辑 404 单独处理');
  ck.ok(/专辑已失效/.test(la), '专辑 404 文案');

  // 404 时重试按钮无意义（再点还是 404），必须不给
  const sme = app.slice(app.indexOf('function showMediaError('), app.indexOf('function showMediaError(') + 1600);
  ck.ok(/const canRetry = retryExpr && status !== 404;/.test(sme), '404 不给重试按钮');
  ck.ok(/status === 404[\s\S]{0,200}换个歌单或换个音源试试/.test(sme), '404 给出换源出路');
  ck.ok(/e\.status,/.test(app), '调用点传 status');
  // 错误态是常驻页，必须有返回出口，否则用户被困在这一页
  ck.ok(/const back = backExpr/.test(sme), '错误态支持返回出口');
  ck.ok(/class="back-bar"/.test(sme), '错误态渲染返回栏');
  ck.ok(/"backToSearch\(\)"/.test(app), '专辑/歌手错误态返回搜索');
  ck.ok(/"loadToplists\(\)"/.test(app), '榜单错误态返回榜单广场');
  ck.ok(/"loadRecommendTags\(\)"/.test(app), '推荐错误态返回分类');

  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
