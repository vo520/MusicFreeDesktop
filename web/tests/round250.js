/* 第250轮：清空记录时队列一并清空（否则记录又冒出来） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

(async () => {
  const ck = new Checks('第250轮 清空与队列');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('$("clearDownloads").onclick');
  const seg = app.slice(s, s + 900);
  ck.ok(/downloadQueue\.length = 0/.test(seg), '清空时清空队列');
  ck.ok(/downloads = \[\]/.test(seg), '清空记录');
  ck.ok(/downloadQueue\.length/.test(seg), '提示里说明队列情况');

  // 实测：队列里待处理的项在记录被删后应被跳过
  const bs = app.indexOf('let downloads = loadArrJSON("mf_downloads");');
  const be = app.indexOf('/**\n * 刷新行内下载标记', bs);
  const block = app.slice(bs, be);
  let performed = [];
  const ctx = {
    downloads: [], currentView: 'search', favKey: (x) => x.id,
    loadArrJSON: () => [],
    saveJSON: () => true, toast: () => {}, invalidateDownloadedKeys: () => {},
    downloadStateCache: null, renderDownloads: () => {}, refreshDownloadMarks: () => {},
    resolveMediaUrl: async (song) => { performed.push(song.id); return { url: 'https://x.test/a.mp3' }; },
    proxy: (u) => u,
    document: { createElement: () => ({ click() {}, remove() {}, style: {}, set href(v) { this._h = v; } }), body: { appendChild() {} } },
    console,
  };
  vm.runInNewContext(block + '\nthis.enqueueDownloads = enqueueDownloads;this.__q = () => downloadQueue;this.__dl = () => downloads;this.__clearDl = () => { downloads = []; };', ctx);
  ctx.enqueueDownloads([{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }]);
  // 等第一首开始并完成（队列一启动就会处理第一项，异步函数在第一个 await 让出），
  // 此时第二项还在队列里 —— 这时清空记录，验证第二项被跳过。
  for (let i = 0; i < 100 && performed.length < 1; i++) await new Promise((r) => setTimeout(r, 10));
  // 模拟：记录被删除（必须在 vm 内部清空，外部拿到的是函数返回值，赋不了值）
  ctx.__clearDl();
  for (let i = 0; i < 100 && ctx.__q().length; i++) await new Promise((r) => setTimeout(r, 10));
  await new Promise((r) => setTimeout(r, 50));
  ck.ok(performed.length === 1 && performed[0] === 'a', '记录已删除的后续队列项被跳过（只下载了第一首）', performed.join(','));
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
