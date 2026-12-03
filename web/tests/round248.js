/* 第248轮：下载队列的串行性实测（vm）—— 并发数必须为 1 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

(async () => {
  const ck = new Checks('第248轮 队列串行实测');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('let downloads = loadArrJSON("mf_downloads");');
  const e = app.indexOf('/**\n * 刷新行内下载标记', s);
  const block = app.slice(s, e);

  let active = 0, maxActive = 0, order = [];
  const ctx = {
    downloads: [], currentView: 'search',
    favKey: (x) => x.id,
    loadArrJSON: () => [],
    saveJSON: () => true, toast: () => {}, invalidateDownloadedKeys: () => {},
    downloadStateCache: null, renderDownloads: () => {}, refreshDownloadMarks: () => {},
    resolveMediaUrl: async (song) => {
      active++; maxActive = Math.max(maxActive, active);
      order.push(song.id);
      await new Promise((r) => setTimeout(r, 10));
      active--;
      return { url: 'https://x.test/' + song.id + '.mp3' };
    },
    proxy: (u) => u,
    document: {
      createElement: () => ({ click() {}, remove() {}, style: {}, set href(v) { this._h = v; } }),
      body: { appendChild() {} },
    },
    console,
  };
  vm.runInNewContext(block + '\nthis.enqueueDownloads = enqueueDownloads;this.__q = () => downloadQueue;this.__dl = () => downloads;', ctx);

  const songs = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C' }];
  ctx.enqueueDownloads(songs);
  ck.ok(ctx.__dl().length === 3, '三条记录一次落地', String(ctx.__dl().length));
  ck.ok(ctx.__dl().map((r) => r.title).join(',') === 'A,B,C', '记录顺序与入队顺序一致', ctx.__dl().map((r) => r.title).join(','));
  // 等队列跑完
  for (let i = 0; i < 100 && ctx.__q().length; i++) await new Promise((r) => setTimeout(r, 10));
  await new Promise((r) => setTimeout(r, 80));
  ck.ok(maxActive === 1, '并发下载数始终为 1（串行）', 'maxActive=' + maxActive);
  ck.ok(order.join(',') === 'a,b,c', '按入队顺序执行', order.join(','));
  ck.ok(ctx.__dl().every((r) => r.status === 'done'), '全部完成', ctx.__dl().map((r) => r.status).join(','));
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
