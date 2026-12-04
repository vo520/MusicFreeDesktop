/* 第374轮：推荐歌单分页（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第374轮 推荐歌单分页回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function loadMoreRecommendSheets(');
  const seg = app.slice(s, s + 2200);
  ck.ok(/if \(!st \|\| st\.loading \|\| st\.isEnd \|\| isViewStale\(st\.vt\) \|\| window\.__sheetMore !== st\) return;/.test(seg),
    '多重守卫');
  ck.ok(/page=\$\{next\}/.test(seg), '带页码');
  ck.ok(/\{ fresh: true \}/.test(seg), '用 fresh 绕过缓存');
  ck.ok(/const key = \(s\) => `\$\{s\.platform \|\| st\.platform\}::\$\{s\.id\}`/.test(seg), '去重键含 platform');
  ck.ok(/seen\.add\(k\)/.test(seg), '页内去重写回');
  ck.ok(/st\.isEnd = r\.isEnd === true \|\| fresh\.length === 0/.test(seg), '空页兜底');
  ck.ok(/st\.loading = false;/.test(seg), '解锁');
  // 详情页加载也要带 isEnd
  const ls = app.slice(app.indexOf('async function loadSheetSongs('), app.indexOf('async function loadSheetSongs(') + 1600);
  ck.ok(/isEnd: r\.isEnd === true/.test(ls), '歌单详情消费 isEnd');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
