/* 第255轮：HLS 拒绝下载的语义保持 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

(async () => {
  const ck = new Checks('第255轮 HLS 拒绝下载');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function performDownload');
  const seg = app.slice(s, s + 1500);
  ck.ok(/\.m3u8/.test(seg), '识别 m3u8');
  ck.ok(/HLS/.test(seg) && /无法直接下载/.test(seg), '给出 HLS 人话提示');
  ck.ok(/请用支持 HLS 的工具下载/.test(seg), '给出了可执行的替代方案');
  ck.ok(/throw new Error/.test(seg), 'HLS 走失败路径而不是产出坏文件');

  // 实测：m3u8 的记录应为 fail
  const bs = app.indexOf('let downloads = loadArrJSON("mf_downloads");');
  const be = app.indexOf('/**\n * 刷新行内下载标记', bs);
  const block = app.slice(bs, be);
  const ctx = {
    downloads: [], currentView: 'search', favKey: (x) => x.id,
    loadArrJSON: () => [],
    saveJSON: () => true, toast: () => {}, invalidateDownloadedKeys: () => {},
    downloadStateCache: null, renderDownloads: () => {}, refreshDownloadMarks: () => {},
    resolveMediaUrl: async () => ({ url: 'https://x.test/a.m3u8' }),
    proxy: (u) => u,
    document: { createElement: () => ({ click() {}, remove() {}, style: {}, set href(v) { this._h = v; } }), body: { appendChild() {} } },
    console,
  };
  vm.runInNewContext(block + '\nthis.enqueueDownloads = enqueueDownloads;this.__q = () => downloadQueue;this.__dl = () => downloads;', ctx);
  ctx.enqueueDownloads([{ id: 'a', title: 'A' }]);
  for (let i = 0; i < 100 && ctx.__q().length; i++) await new Promise((r) => setTimeout(r, 10));
  await new Promise((r) => setTimeout(r, 50));
  ck.ok(ctx.__dl()[0].status === 'fail', 'HLS 记录为 fail', ctx.__dl()[0].status);
  ck.ok(/HLS/.test(ctx.__dl()[0].error || ''), '错误信息含 HLS', ctx.__dl()[0].error);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
