/* 第290轮：换源流程的失败与超时收敛 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第290轮 换源流程收敛');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function findAlternatives(');
  const seg = app.slice(s, s + 4000);
  ck.ok(/token/.test(seg), '换源带 token 守卫');
  ck.ok(/altFailTries/.test(app), '有尝试次数上限（全局变量）');
  ck.ok(/ALT_MAX_TRIES/.test(app), '上限常量已定义');
  ck.ok(/failedAltUrls/.test(seg), '记录失败过的 URL');
  // 换源结果应用时也要校验 token（过期结果不能污染当前歌）
  ck.ok(/token !== playToken/.test(seg), '过期换源结果被丢弃');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
