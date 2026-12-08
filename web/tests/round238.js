/* 第238轮：单列表排序 —— 排序后 window.__songs 与行顺序一致 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { selectionHelperSrc } = require('./cdp-lib');

(async () => {
  const ck = new Checks('第238轮 单列表排序一致');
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
    currentSong: null, favKey: (x) => x.id, playlist: [], $: () => null,
  };
  vm.runInNewContext(HELPERS + fnSrc + '\nthis.renumberAfterSort = renumberAfterSort;', ctx);

  // 排序后 DOM 顺序变成 C,A,B
  rows.splice(0, 3, rows[2], rows[0], rows[1]);
  ctx.renumberAfterSort(list);

  ck.ok(rows[0]._song === C && rows[0].dataset.i === '0', '排序后首行是 C 且 data-i=0', rows[0]._song.id + '/' + rows[0].dataset.i);
  ck.ok(ctx.window.__songs[0] === C, 'window.__songs 同步为新顺序', ctx.window.__songs.map((x) => x.id).join(','));
  ck.ok(rows.every((r, i) => ctx.window.__songs[+r.dataset.i] === r._song), '每行 data-i 与窗口歌曲一致');
  ck.ok(ctx.window.__songs.map((x) => x.id).join(',') === 'c,a,b', '整体顺序正确', ctx.window.__songs.map((x) => x.id).join(','));
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
