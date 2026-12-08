/* 第237轮：多分组列表排序 —— data-i 必须与 window.__songs 严格对应 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { selectionHelperSrc } = require('./cdp-lib');

// 用最小 DOM 替身跑 renumberAfterSort，验证多分组场景
function makeDom() {
  const mkRow = (song, i) => ({
    _song: song,
    dataset: { i: String(i) },
    classList: { contains: () => false },
    querySelector: (sel) => (sel === ".row-fav" ? { dataset: {} } : sel === ".song-index" ? { textContent: "" } : null),
  });
  const mkList = (songs, offset) => ({
    _rows: songs.map((s, k) => mkRow(s, offset + k)),
    querySelectorAll: (sel) => (sel === ".song-row" ? this._rows : []),
  });
  return { mkRow, mkList };
}

(async () => {
  const ck = new Checks('第237轮 多分组排序索引一致');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function renumberAfterSort(');
  const e = app.indexOf('function sortSongRows(', s);
  const fnSrc = app.slice(s, e);
  const HELPERS = selectionHelperSrc(app);

  const A = { title: 'a', id: 'a' }, B = { title: 'b', id: 'b' }, C = { title: 'c', id: 'c' };
  // 两个分组：list1 = [A,B], list2 = [C]
  const rowA = { _song: A, dataset: { i: '0' }, classList: { contains: () => false },
    querySelector: (sel) => (sel === '.row-fav' ? { dataset: {} } : sel === '.song-index' ? { textContent: '' } : null) };
  const rowB = { _song: B, dataset: { i: '1' }, classList: { contains: () => false },
    querySelector: (sel) => (sel === '.row-fav' ? { dataset: {} } : sel === '.song-index' ? { textContent: '' } : null) };
  const rowC = { _song: C, dataset: { i: '2' }, classList: { contains: () => false },
    querySelector: (sel) => (sel === '.row-fav' ? { dataset: {} } : sel === '.song-index' ? { textContent: '' } : null) };
  const list1 = { _rows: [rowA, rowB], querySelectorAll: (sel) => (sel === '.song-row' ? list1._rows : []) };
  const list2 = { _rows: [rowC], querySelectorAll: (sel) => (sel === '.song-row' ? list2._rows : []) };

  const ctx = {
    document: { querySelectorAll: () => [list1, list2] },
    window: { __songs: [A, B, C] },
    currentSong: null, favKey: (x) => x.id,
    playlist: [], $: () => null,
  };
  vm.runInNewContext(HELPERS + fnSrc + '\nthis.renumberAfterSort = renumberAfterSort;', ctx);

  // 模拟：第二个分组被排序（C 移到最前）—— 第一个分组 DOM 顺序不变
  list2._rows = [rowC];
  ctx.renumberAfterSort(list2);

  ck.ok(ctx.window.__songs.length === 3, '窗口歌曲数不变', String(ctx.window.__songs.length));
  // 第一个分组的行 data-i 必须仍指向 A、B
  ck.ok(rowA.dataset.i === '0' && ctx.window.__songs[+rowA.dataset.i] === A, '第一组首行仍指向 A', rowA.dataset.i);
  ck.ok(rowB.dataset.i === '1' && ctx.window.__songs[+rowB.dataset.i] === B, '第一组次行仍指向 B', rowB.dataset.i);
  ck.ok(rowC.dataset.i === '2' && ctx.window.__songs[+rowC.dataset.i] === C, '第二组行仍指向 C', rowC.dataset.i);
  // 一致性：每行的 data-i 都能取回它自己挂的歌
  const allRows = [...list1._rows, ...list2._rows];
  ck.ok(allRows.every((r) => ctx.window.__songs[+r.dataset.i] === r._song), '每行 data-i 都指向自己挂的歌');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
