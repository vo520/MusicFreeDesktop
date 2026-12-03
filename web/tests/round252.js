/* 第252轮：单首下载也走队列（与批量行为一致） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

(async () => {
  const ck = new Checks('第252轮 单首走队列');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function downloadSong(song)');
  const seg = app.slice(s, s + 400);
  ck.ok(/enqueueDownloads\(\[song\]\)/.test(seg), '单曲下载走入队');
  ck.ok(/toast\("已开始下载/.test(seg), '单曲下载有提示');
  // 单次提示，不刷屏：成功提示只在 downloadSong 里出现一次；
  // performDownload 内只保留「失败」提示（每首失败都该告知），不含成功提示。
  ck.ok((app.match(/已开始下载，浏览器下载列表可查看进度/g) || []).length === 1, '成功提示只出现一次');
  // performDownload 内不应有成功提示 —— 截到 downloadSong 定义之前，并排除注释行
  const pdStart = app.indexOf('async function performDownload');
  const pdEnd = app.indexOf('function downloadSong(song)');
  const pd = app.slice(pdStart, pdEnd);
  const pdCode = pd.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
  ck.ok(!/已开始下载/.test(pdCode), 'performDownload 内不再逐首成功 toast');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
