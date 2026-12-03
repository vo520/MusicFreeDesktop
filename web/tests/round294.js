/* 第294轮：批量下载队列的串行性（回归，不因超时改动而退化） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第294轮 下载队列回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  ck.ok(/const downloadQueue = \[\]/.test(app), '下载队列仍在');
  ck.ok(/let downloadRunning = false/.test(app), '运行标志仍在');
  ck.ok(/async function runDownloadQueue\(/.test(app), '消费函数仍在');
  ck.ok(/rid: `dl\$\{/.test(app), '唯一 rid 仍在');
  ck.ok(/downloadQueue\.findIndex\(\(q\) => q\.rid === removed\.rid\)/.test(app), '删记录时同步移除队列项');
  // 队列消费串行
  const s = app.indexOf('async function runDownloadQueue()');
  const seg = app.slice(s, s + 700);
  ck.ok(/while \(downloadQueue\.length\)/.test(seg), '循环消费队列');
  ck.ok(/await performDownload\(/.test(seg), '串行 await');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
