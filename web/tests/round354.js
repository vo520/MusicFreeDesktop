/* 第354轮：音源开关的持久化与多标签页安全（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第354轮 音源开关回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // 开关一个源
  ck.ok(/enabledSources\.add\(platform\)/.test(app), '开启音源');
  ck.ok(/enabledSources\.delete\(platform\)/.test(app), '关闭音源');
  ck.ok(/saveJSON\("mf_source_choice", \[\.\.\.enabledSources\]\)/.test(app), '开关后落盘');
  // 手动模式下关到 0 个时的处理
  ck.ok(/enabledSources\.size === 0|!enabledSources\.size/.test(app), '0 源有特殊处理');
  // 自动模式
  ck.ok(/function autoPickSources\(/.test(app), '有 autoPickSources');
  ck.ok(/autoSourceMode = !autoSourceMode/.test(app), '自动模式可切换');
  ck.ok(/saveJSON\("mf_auto_sources"/.test(app), '自动模式开关落盘');
  // 自动模式每次 init 重算
  const s = app.indexOf('async function init()');
  const seg = app.slice(s, s + 1200);
  ck.ok(/enabledSources = autoPickSources\(searchable\)/.test(seg), '自动模式每次 init 重算');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
