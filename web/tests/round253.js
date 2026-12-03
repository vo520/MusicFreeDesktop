/* 第253轮：队列在多次入队时不重复启动（重入保护） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

(async () => {
  const ck = new Checks('第253轮 队列重入保护');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const bs = app.indexOf('let downloads = loadArrJSON("mf_downloads");');
  const be = app.indexOf('/**\n * 刷新行内下载标记', bs);
  const block = app.slice(bs, be);

  let active = 0, maxActive = 0;
  const ctx = {
    downloads: [], currentView: 'search', favKey: (x) => x.id,
    loadArrJSON: () => [],
    saveJSON: () => true, toast: () => {}, invalidateDownloadedKeys: () => {},
    downloadStateCache: null, renderDownloads: () => {}, refreshDownloadMarks: () => {},
    resolveMediaUrl: async (song) => {
      active++; maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 15));
      active--;
      return { url: 'https://x.test/' + song.id + '.mp3' };
    },
    proxy: (u) => u,
    document: { createElement: () => ({ click() {}, remove() {}, style: {}, set href(v) { this._h = v; } }), body: { appendChild() {} } },
    console,
  };
  vm.runInNewContext(block + '\nthis.enqueueDownloads = enqueueDownloads;this.__q = () => downloadQueue;this.__dl = () => downloads;', ctx);

  // 连续三次入队
  ctx.enqueueDownloads([{ id: 'a', title: 'A' }]);
  ctx.enqueueDownloads([{ id: 'b', title: 'B' }]);
  ctx.enqueueDownloads([{ id: 'c', title: 'C' }]);
  ck.ok(ctx.__dl().length === 3, '三条记录', String(ctx.__dl().length));
  for (let i = 0; i < 100 && ctx.__q().length; i++) await new Promise((r) => setTimeout(r, 10));
  await new Promise((r) => setTimeout(r, 80));
  ck.ok(maxActive === 1, '多次入队仍保持串行', 'maxActive=' + maxActive);
  ck.ok(ctx.__dl().every((r) => r.status === 'done'), '全部完成', ctx.__dl().map((r) => r.status).join(','));
  // 既有 UX：最新加入的批次排在前面（unshift 语义），但**批内顺序按入队顺序**
  // 三次分别入队 → 列表顺序 C,B,A（后加入的批次在前）
  ck.ok(ctx.__dl().map((r) => r.title).join(',') === 'C,B,A', '多次入队按「最新在前」排列', ctx.__dl().map((r) => r.title).join(','));
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
