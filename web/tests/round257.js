/* 第257轮：removeFromQueue 必须迁移多选索引（否则批量操作作用到错的歌） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { selectionHelperSrc } = require('./cdp-lib');

(async () => {
  const ck = new Checks('第257轮 移除后多选迁移');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function removeFromQueue(index)');
  const e = app.indexOf('/** 自动下一首的目标索引', s);
  const fnSrc = app.slice(s, e);
  const HELPERS = selectionHelperSrc(app);

  const A = { id: 'a' }, B = { id: 'b' }, C = { id: 'c' }, D = { id: 'd' };
  const ctx = {
    playlist: [A, B, C, D], window: { __songs: [] },
    currentIndex: 3, queueSelection: new Set([1, 2, 3]), lastQueueSelected: 3,
    renderQueue: () => {},
  };
  vm.runInNewContext(HELPERS + fnSrc + '\nthis.removeFromQueue = removeFromQueue;this.__sel = () => queueSelection;this.__anchor = () => lastQueueSelected;', ctx);

  // 移除第 0 项：后面的索引全部前移
  ctx.removeFromQueue(0);
  ck.ok(ctx.playlist.length === 3, '队列少一项', String(ctx.playlist.length));
  ck.ok(ctx.playlist[0] === B && ctx.playlist[1] === C && ctx.playlist[2] === D, '剩余项顺序正确');
  const sel = [...ctx.__sel()].sort((a, b) => a - b);
  ck.ok(JSON.stringify(sel) === JSON.stringify([0, 1, 2]), '选中索引已前移', JSON.stringify(sel));
  // 关键：选中项仍指向原来的歌 B、C、D
  ck.ok(ctx.playlist[0] === B && ctx.playlist[1] === C && ctx.playlist[2] === D, '选中项仍对应原歌');
  ck.ok(ctx.__anchor() === 2, '锚点已前移', String(ctx.__anchor()));
  ck.ok(ctx.currentIndex === 2, '当前歌索引已前移', String(ctx.currentIndex));

  // 移除被选中的那一项本身：它要从选区里去掉
  const ctx2 = {
    playlist: [A, B, C], window: { __songs: [] },
    currentIndex: -1, queueSelection: new Set([0, 1, 2]), lastQueueSelected: 1,
    renderQueue: () => {},
  };
  vm.runInNewContext(HELPERS + fnSrc + '\nthis.removeFromQueue = removeFromQueue;this.__sel = () => queueSelection;this.__anchor = () => lastQueueSelected;', ctx2);
  ctx2.removeFromQueue(1);
  const sel2 = [...ctx2.__sel()].sort((a, b) => a - b);
  ck.ok(JSON.stringify(sel2) === JSON.stringify([0, 1]), '被移除项从选区去掉，其余前移', JSON.stringify(sel2));
  ck.ok(ctx2.__anchor() === -1, '锚点指向被移除项时归零', String(ctx2.__anchor()));
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
