/* 第352轮：全选/全不选按钮的判定要用交集，不能比总数 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第352轮 全选按钮判定');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function renderSources(');
  const seg = app.slice(s, s + 4000);
  ck.ok(/const aliveEnabled = searchable\.filter\(\(p\) => enabledSources\.has\(p\.name\)\)\.length/.test(seg),
    '算出生效且已启用的数量');
  ck.ok(/aliveEnabled === searchable\.length && searchable\.length > 0/.test(seg),
    '全选判定用交集且非空');
  ck.ok(!/enabledSources\.size === searchable\.length/.test(seg), '不再直接比总数');
  // 全选/全不选的行为
  ck.ok(/toggleAllSources/.test(seg), '有全选按钮');
  ck.ok(/enabledSources = new Set\(\[\]|enabledSources\.clear\(\)/.test(app), '全不选会清空');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
