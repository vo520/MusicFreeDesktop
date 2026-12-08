/* 第242轮：当前播放歌曲在排序后的索引同步 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { selectionHelperSrc } = require('./cdp-lib');

(async () => {
  const ck = new Checks('第242轮 排序后当前歌索引');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function renumberAfterSort(');
  const e = app.indexOf('function sortSongRows(', s);
  const fnSrc = app.slice(s, e);
  const HELPERS = selectionHelperSrc(app);

  const mkRow = (song, i) => ({
    _song: song, dataset: { i: String(i) },
    classList: { contains: () => false },
    querySelector: (sel) => (sel === '.row-fav' ? { dataset: {} } : sel === '.song-index' ? { textContent: '' } : null),
  });
  const A = { id: 'a' }, B = { id: 'b' }, C = { id: 'c' };
  const rows = [mkRow(A, 0), mkRow(B, 1), mkRow(C, 2)];
  const list = { querySelectorAll: (sel) => (sel === '.song-row' ? rows : []) };
  const ctx = {
    document: { querySelectorAll: () => [list] },
    window: { __songs: [A, B, C] },
    currentSong: B, favKey: (x) => x.id, playlist: [], $: () => null,
  };
  vm.runInNewContext(HELPERS + fnSrc + '\nthis.renumberAfterSort = renumberAfterSort;', ctx);

  rows.splice(0, 3, rows[2], rows[1], rows[0]); // C,B,A
  ctx.renumberAfterSort(list);
  ck.ok(ctx.window.__songs.map((x) => x.id).join(',') === 'c,b,a', '窗口歌曲按新顺序', ctx.window.__songs.map((x) => x.id).join(','));
  // 当前播的是 B，排序后仍在 index 1 —— 语义正确
  ck.ok(ctx.window.__songs[1] === B, '当前歌 B 仍在位置 1');
  // favKey 查找应能定位
  const ni = ctx.window.__songs.findIndex((x) => ctx.favKey(x) === ctx.favKey(ctx.currentSong));
  ck.ok(ni === 1, '按 favKey 能定位当前歌', String(ni));
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
