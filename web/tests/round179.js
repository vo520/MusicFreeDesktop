/* 第179轮：不返回 isEnd 的插件不再让第二页消失（前后端语义对齐） */
'use strict';
const fs = require('fs');
const path = require('path');
const { Checks } = require('./cdp-lib');
const ROOT = path.join(__dirname, '..');
const SERVER = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');

function block(startMarker, endMarker) {
  const a = SERVER.indexOf(startMarker);
  return SERVER.slice(a, SERVER.indexOf(endMarker, a));
}

(async () => {
  const ck = new Checks('第179轮 isEnd 缺省语义');
  const tags = block('app.get("/api/recommend-sheets"', '/** 榜单列表 */');
  ck.ok(/isEnd: r\?\.isEnd \?\? false/.test(tags), '推荐歌单缺省视为还有下一页');
  const comments = block('app.get("/api/comment"', 'app.get("/api/album"');
  ck.ok(/isEnd: r\?\.isEnd \?\? false/.test(comments), '评论缺省视为还有下一页');
  const sheet = block('app.get("/api/sheet"', '/**\n * 专辑 / 歌手详情');
  ck.ok(/isEnd: r\?\.isEnd \?\? false/.test(sheet), '歌单详情向前端提供 isEnd');
  ck.ok(/const r = await withTimeout\(\s*plugin\.instance\.getMusicSheetInfo/.test(sheet), '仍调用插件歌单能力');

  ck.ok(/window\.__sheetMore = \{/.test(APP), '推荐歌单保存分页状态');
  ck.ok(/window\.__sheetDetail = \{/.test(APP), '歌单详情保存分页状态');
  ck.ok(/page=\$\{next\}`, undefined, \{ fresh: true \}/.test(APP), '翻页绕过缓存');
  ck.ok(/setCurrentList\(st\.songs\)/.test(APP), '歌单翻页同步播放队列');

  // 参数语义不能因为分页改动而回退
  const r = await fetch((process.env.MF_URL || 'http://127.0.0.1:8080') + '/api/recommend-sheets');
  let body = null; try { body = await r.json(); } catch {}
  ck.ok(r.status === 400, '推荐歌单缺 tag 仍为 400', String(r.status));
  ck.ok(Array.isArray(body?.data), '错误响应仍带 data 数组');

  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
