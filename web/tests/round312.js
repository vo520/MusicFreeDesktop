/* 第312轮：本地音乐导入分批 + 进度反馈 + 失败计数 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第312轮 本地导入分批');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function importLocalFiles(');
  const seg = app.slice(s, s + 3000);
  // 分批
  ck.ok(/const BATCH = \d+/.test(seg), '有批次大小常量');
  ck.ok(/list\.slice\(i, i \+ BATCH\)/.test(seg), '按批次切分');
  ck.ok(/for \(let i = 0; i < list\.length; i \+= BATCH\)/.test(seg), '循环按批次推进');
  // 一个事务写一批（不是每个文件一个事务）
  ck.ok(/db\.transaction\("files", "readwrite"\)/.test(seg), '使用事务');
  // 进度反馈
  ck.ok(/正在导入本地音乐/.test(seg), '有进度提示');
  ck.ok(/toast\(`正在导入本地音乐[^`]*`, "", 0\)/.test(seg), '进度提示常驻（不被 2.6s 计时器收走）');
  // 失败计数
  ck.ok(/failed \+= batch\.length - added/.test(seg), '统计失败数');
  ck.ok(/首失败/.test(seg), '结果里报失败数');
  // 异常兜底：常驻 toast 必须撤掉
  ck.ok(/catch \(e\)/.test(seg), '有异常处理');
  ck.ok(/导入本地音乐失败/.test(seg), '异常有明确文案');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
