/* 第225轮：音质设置项三态与持久化键不变（回退顺序改动不影响设置项） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第225轮 音质设置项回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // 三个模式的 value 与文案
  for (const v of ['lower', 'higher', 'skip']) {
    ck.ok(app.includes(`value="${v}"`), '设置项含 ' + v);
  }
  ck.ok(/QUALITY_FALLBACK_MODES = \["lower", "higher", "skip"\]/.test(app), '回退模式集合未变');
  ck.ok(/mf_quality_missing/.test(app), '持久化键未变');
  ck.ok(/mf_quality"/.test(app), '默认音质键未变');
  // 坏持久化值回落
  ck.ok(/QUALITY_FALLBACK_MODES\.includes\(savedQualityMissing\) \? savedQualityMissing : "lower"/.test(app), '坏值回落到 lower');
  // 档位顺序未变
  ck.ok(/const QUALITY_ORDER = \["low", "standard", "high", "super"\]/.test(app), 'QUALITY_ORDER 未变');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
