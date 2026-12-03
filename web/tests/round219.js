/* 第219轮：resolveMediaUrl 必须使用 getQualityOrder（不能再内联 slice/reverse） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第219轮 回退顺序接线');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function resolveMediaUrl');
  const seg = app.slice(s, s + 900);
  ck.ok(/getQualityOrder\(base, qualityMissingMode\)/.test(seg), 'resolveMediaUrl 调用 getQualityOrder');
  ck.ok(!/QUALITY_ORDER\.slice\(0,/.test(seg), '不再内联 slice 反序实现');
  ck.ok(!/QUALITY_ORDER\.slice\(QUALITY_ORDER\.indexOf/.test(seg), '不再内联单向 slice 实现');
  // getQualityOrder 函数体存在且在 resolveMediaUrl 之前定义
  const g = app.indexOf('function getQualityOrder(');
  ck.ok(g > 0 && g < s, 'getQualityOrder 定义在 resolveMediaUrl 之前');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
