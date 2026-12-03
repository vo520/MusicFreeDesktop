/* 第240轮：_origIndex 的 NaN 兜底 —— 不得静默变成 0 挤到最前 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

(async () => {
  const ck = new Checks('第240轮 _origIndex 兜底');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function sortSongRows(');
  const e = app.indexOf('function applyListView(', s);
  const fnSrc = app.slice(s, e);

  const mkRow = (song, i, orig) => ({
    _song: song, dataset: { i: String(i) }, _origIndex: orig,
    classList: { contains: () => false },
    querySelector: () => null, querySelectorAll: () => [],
  });
  const A = { title: 'a', id: 'a' }, B = { title: 'b', id: 'b' };
  const rows = [mkRow(A, 0, 0), mkRow(B, 1, 1)];
  const list = {
    _rows: rows,
    querySelectorAll: (sel) => (sel === '.song-row' ? list._rows : []),
    appendChild(r) { list._rows.splice(list._rows.indexOf(r), 1); list._rows.push(r); },
    _tableHead: { querySelectorAll: () => [] },
  };
  const ctx = {
    window: { __songs: [A, B] }, document: { querySelectorAll: () => [list] },
    SORT_LABELS: { title: '标题' }, announce: () => {},
    currentSong: null, favKey: (x) => x.id, playlist: [], $: () => null,
    renumberAfterSort: () => {},
  };
  vm.runInNewContext(fnSrc + '\nthis.sortSongRows = sortSongRows;', ctx);

  // 把某行的 _origIndex 置为 NaN（模拟 dataset.i 缺失）
  rows[1]._origIndex = NaN;
  // 排序到「恢复原序」状态：点三次
  ctx.sortSongRows(list, 'title');
  ctx.sortSongRows(list, 'title');
  ctx.sortSongRows(list, 'title');
  ck.ok(list._rows.length === 2, '行数不变');
  ck.ok(list._rows.every((r) => r._song), '每行仍挂着自己的歌');
  // 源码守卫：必须用 Number.isFinite 而不是 || 0
  ck.ok(/Number\.isFinite\(r\._origIndex\)/.test(fnSrc), '用 Number.isFinite 判 NaN');
  ck.ok(!/\(a\._origIndex \|\| 0\)/.test(fnSrc), '不再用 || 0 兜底');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
