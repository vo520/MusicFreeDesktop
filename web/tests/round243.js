/* 第243轮：下载页的 download-row 不参与重编号 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

(async () => {
  const ck = new Checks('第243轮 下载行排除');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function renumberAfterSort(');
  const e = app.indexOf('function sortSongRows(', s);
  const fnSrc = app.slice(s, e);

  const songRow = (song, i) => ({
    _song: song, dataset: { i: String(i) },
    classList: { contains: (c) => c === 'download-row' },
    querySelector: (sel) => (sel === '.row-fav' ? { dataset: {} } : sel === '.song-index' ? { textContent: '' } : null),
  });
  const A = { id: 'a' };
  const dlRow = songRow({ id: 'dl' }, 5);
  dlRow.classList.contains = (c) => c === 'download-row';
  const rows = [songRow(A, 0), dlRow];
  const list = { querySelectorAll: (sel) => (sel === '.song-row' ? rows : []) };
  const ctx = {
    document: { querySelectorAll: () => [list] },
    window: { __songs: [A] },
    currentSong: null, favKey: (x) => x.id, playlist: [], $: () => null,
  };
  vm.runInNewContext(fnSrc + '\nthis.renumberAfterSort = renumberAfterSort;', ctx);
  ctx.renumberAfterSort(list);

  ck.ok(rows[0].dataset.i === '0', '歌曲行重新编号为 0', rows[0].dataset.i);
  ck.ok(rows[1].dataset.i === '5', '下载行不参与重编号（保持原值）', rows[1].dataset.i);
  ck.ok(ctx.window.__songs.length === 1, '窗口歌曲不含下载记录');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
