/* 第291轮：HLS 降级路径的 loading 收尾 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第291轮 HLS 降级收尾');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function hlsDegrade(');
  const seg = app.slice(s, s + 2500);
  ck.ok(/setPlayLoading\(false\)/.test(seg), '降级时结束 loading');
  ck.ok(/showPlayError\(/.test(seg), '降级时给出错误提示');
  ck.ok(/stopHls\(\)/.test(seg), '降级时清理 HLS 实例');
  ck.ok(/releaseObjectURL|revokeObjectURL/.test(app), '释放 blob URL');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
