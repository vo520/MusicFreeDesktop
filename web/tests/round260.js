/* 第260轮：reorderQueue 的索引迁移（回归对照——它是写对的路径） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { selectionHelperSrc } = require('./cdp-lib');

(async () => {
  const ck = new Checks('第260轮 重排索引迁移回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function reorderQueue(from, to)');
  const e = app.indexOf('function clearQueueDropHint()', s);
  const fnSrc = app.slice(s, e);
  const HELPERS = selectionHelperSrc(app);

  const mk = (n) => Array.from({ length: n }, (_, i) => ({ id: String.fromCharCode(97 + i) }));
  // 向前拖：第 0 项拖到第 3 项之后（to=4）
  const ctx = {
    playlist: mk(5), window: { __songs: [] },
    currentIndex: 2, queueSelection: new Set([0, 1, 2]), lastQueueSelected: 1,
    renderQueue: () => {},
  };
  vm.runInNewContext(HELPERS + fnSrc + '\nthis.reorderQueue = reorderQueue;this.__sel = () => queueSelection;this.__anchor = () => lastQueueSelected;', ctx);
  ck.ok(ctx.reorderQueue(0, 4) === true, '重排成功');
  ck.ok(ctx.playlist.map((x) => x.id).join(',') === 'b,c,d,a,e', '顺序正确', ctx.playlist.map((x) => x.id).join(','));
  const sel = [...ctx.__sel()].sort((a, b) => a - b);
  ck.ok(JSON.stringify(sel) === JSON.stringify([0, 1, 3]), '选区索引已迁移', JSON.stringify(sel));
  // 选中的项仍是原来的 b、c、a
  ck.ok(ctx.playlist[0].id === 'b' && ctx.playlist[1].id === 'c' && ctx.playlist[3].id === 'a', '选中项仍对应原歌');
  ck.ok(ctx.__anchor() === 0, '锚点已迁移', String(ctx.__anchor()));
  ck.ok(ctx.currentIndex === 1, '当前歌索引已迁移', String(ctx.currentIndex));

  // 反向拖：最后一项拖到最前
  const ctx2 = {
    playlist: mk(5), window: { __songs: [] },
    currentIndex: 0, queueSelection: new Set([0, 4]), lastQueueSelected: 4,
    renderQueue: () => {},
  };
  vm.runInNewContext(HELPERS + fnSrc + '\nthis.reorderQueue = reorderQueue;this.__sel = () => queueSelection;this.__anchor = () => lastQueueSelected;', ctx2);
  ctx2.reorderQueue(4, 0);
  ck.ok(ctx2.playlist.map((x) => x.id).join(',') === 'e,a,b,c,d', '反向重排顺序正确', ctx2.playlist.map((x) => x.id).join(','));
  const sel2 = [...ctx2.__sel()].sort((a, b) => a - b);
  ck.ok(JSON.stringify(sel2) === JSON.stringify([0, 1]), '选区索引已迁移', JSON.stringify(sel2));
  ck.ok(ctx2.__anchor() === 0, '锚点已迁移', String(ctx2.__anchor()));
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
