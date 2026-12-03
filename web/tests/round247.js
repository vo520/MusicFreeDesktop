/* 第247轮：批量下载改为队列串行（对齐桌面端 downloadingQueue） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第247轮 下载队列串行');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // 存在队列基础设施
  ck.ok(/const downloadQueue = \[\]/.test(app), '有下载队列');
  ck.ok(/let downloadRunning = false/.test(app), '有运行标志');
  ck.ok(/function enqueueDownloads\(/.test(app), '有入队函数');
  ck.ok(/async function runDownloadQueue\(/.test(app), '有消费函数');
  // 消费循环是 while + await，必须串行
  const s = app.indexOf('async function runDownloadQueue()');
  const seg = app.slice(s, s + 700);
  ck.ok(/while \(downloadQueue\.length\)/.test(seg), '消费循环遍历队列');
  ck.ok(/await performDownload\(/.test(seg), '每次下载被 await（串行）');
  ck.ok(/downloadQueue\.shift\(\)/.test(seg), '逐个出队');
  ck.ok(/if \(downloadRunning\) return/.test(seg), '重入保护');
  // 批量操作不再 forEach 并发
  // 注意用 lastIndexOf：菜单模板里也有 "batch:download" 字样，取最后那个才是处理逻辑
  const bs = app.lastIndexOf('action === "batch:download"');
  const bseg = app.slice(bs, bs + 400);
  // 排除注释行：注释里写着「不再 forEach 并发」，不能当成代码
  const bcode = bseg.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
  ck.ok(bs > 0, '找到批量下载处理逻辑');
  ck.ok(!/forEach/.test(bcode), '批量下载不再 forEach');
  ck.ok(/enqueueDownloads\(targets\)/.test(bcode), '批量下载走入队');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
