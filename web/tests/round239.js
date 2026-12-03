/* 第239轮：排序三态与 _origIndex 恢复原序 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

(async () => {
  const ck = new Checks('第239轮 排序三态');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function sortSongRows(');
  const e = app.indexOf('function applyListView(', s);
  const fnSrc = app.slice(s, e);

  // 最小行替身：支持 dataset / _song / _origIndex / appendChild
  const mkRow = (song, i) => {
    const r = {
      _song: song, dataset: { i: String(i) }, _origIndex: i,
      classList: { contains: () => false },
      querySelector: (sel) => (sel === '.row-fav' ? { dataset: {} } : sel === '.song-index' ? { textContent: '' } : null),
      querySelectorAll: () => [],
    };
    return r;
  };
  const A = { title: 'b', id: 'a' }, B = { title: 'a', id: 'b' }, C = { title: 'c', id: 'c' };
  const rows = [mkRow(A, 0), mkRow(B, 1), mkRow(C, 2)];
  const list = {
    _rows: rows,
    querySelectorAll: (sel) => (sel === '.song-row' ? list._rows : []),
    appendChild(r) { list._rows.splice(list._rows.indexOf(r), 1); list._rows.push(r); },
    _tableHead: { querySelectorAll: () => [] },
  };
  const ctx = {
    window: { __songs: [A, B, C] },
    document: { querySelectorAll: () => [list] },
    SORT_LABELS: { title: '标题' },
    announce: () => {},
    currentSong: null, favKey: (x) => x.id, playlist: [], $: () => null,
    renumberAfterSort: () => {},
  };
  vm.runInNewContext(fnSrc + '\nthis.sortSongRows = sortSongRows;', ctx);

  ctx.sortSongRows(list, 'title');
  ck.ok(list._rows[0]._song === B, '第一次按标题升序 → a 在前', list._rows.map((r) => r._song.title).join(','));
  ck.ok(list._sortState.dir === 1, '方向为升序');
  ctx.sortSongRows(list, 'title');
  ck.ok(list._sortState.dir === -1, '第二次为降序');
  ck.ok(list._rows[0]._song === C, '降序 → c 在前', list._rows.map((r) => r._song.title).join(','));
  ctx.sortSongRows(list, 'title');
  ck.ok(list._sortState.dir === 0, '第三次恢复原序');
  ck.ok(list._rows.map((r) => r._song.id).join(',') === 'a,b,c', '恢复原序正确', list._rows.map((r) => r._song.id).join(','));
  ctx.sortSongRows(list, 'title');
  ck.ok(list._sortState.dir === 1, '第四次能重新升序（不卡在原序）');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
