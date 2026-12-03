/* 第254轮：下载失败路径 —— 记录标 fail 且不阻断队列 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

(async () => {
  const ck = new Checks('第254轮 下载失败不阻断队列');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const bs = app.indexOf('let downloads = loadArrJSON("mf_downloads");');
  const be = app.indexOf('/**\n * 刷新行内下载标记', bs);
  const block = app.slice(bs, be);

  let done = [];
  const ctx = {
    downloads: [], currentView: 'search', favKey: (x) => x.id,
    loadArrJSON: () => [],
    saveJSON: () => true, toast: () => {}, invalidateDownloadedKeys: () => {},
    downloadStateCache: null, renderDownloads: () => {}, refreshDownloadMarks: () => {},
    resolveMediaUrl: async (song) => {
      if (song.id === 'b') throw new Error('该歌曲暂无音源');
      return { url: 'https://x.test/' + song.id + '.mp3' };
    },
    proxy: (u) => u,
    document: { createElement: () => ({ click() {}, remove() {}, style: {}, set href(v) { this._h = v; } }), body: { appendChild() {} } },
    console,
  };
  vm.runInNewContext(block + '\nthis.enqueueDownloads = enqueueDownloads;this.__q = () => downloadQueue;this.__dl = () => downloads;', ctx);
  ctx.enqueueDownloads([{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C' }]);
  for (let i = 0; i < 100 && ctx.__q().length; i++) await new Promise((r) => setTimeout(r, 10));
  await new Promise((r) => setTimeout(r, 80));

  const byTitle = Object.fromEntries(ctx.__dl().map((r) => [r.title, r]));
  ck.ok(byTitle.A && byTitle.A.status === 'done', 'A 成功', byTitle.A && byTitle.A.status);
  ck.ok(byTitle.B && byTitle.B.status === 'fail', 'B 标记为失败', byTitle.B && byTitle.B.status);
  ck.ok(byTitle.B && /暂无音源/.test(byTitle.B.error || ''), 'B 记录了错误原因', byTitle.B && byTitle.B.error);
  ck.ok(byTitle.C && byTitle.C.status === 'done', 'C 仍继续下载（失败不阻断队列）', byTitle.C && byTitle.C.status);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
