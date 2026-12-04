/* 第375轮：榜单广场的聚合与失效标记（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第375轮 榜单广场回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function loadToplists(');
  const seg = app.slice(s, s + 4200);
  // 内存缓存
  ck.ok(/if \(fresh \|\| !allToplistData\.length\)/.test(seg), '内存缓存优先');
  ck.ok(/allToplistData = r\.data/.test(seg), '缓存赋值');
  // 按源过滤
  ck.ok(/const filter = \$\("toplistSource"\)\.value/.test(seg), '读源筛选');
  ck.ok(/allToplistData\.filter\(\(s\) => s\.platform === filter\)/.test(seg), '按平台过滤');
  // 失效榜单标记
  ck.ok(/t\.available === false/.test(seg), '识别失效榜单');
  ck.ok(/接口失效/.test(seg), '失效有文案');
  ck.ok(/该榜单音源接口已失效/.test(seg), '点击时给出提示');
  // 错误态有重试
  ck.ok(/retry-btn" onclick="loadToplists\(true\)"/.test(seg), '失败有重试按钮');
  // 键盘可达
  ck.ok(/card\.onkeydown/.test(seg), '卡片支持键盘');
  ck.ok(/role="button"/.test(seg), '卡片 role=button');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
