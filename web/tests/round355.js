/* 第355轮：音源排序的持久化（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第355轮 音源排序回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  ck.ok(/function sortPluginsByOrder\(/.test(app), '有排序函数');
  const s = app.indexOf('function sortPluginsByOrder(');
  const seg = app.slice(s, s + 900);
  ck.ok(/pluginOrder\(\)/.test(seg), '按已存顺序排');
  ck.ok(/new Map\(order\.map\(\(name, i\) => \[name, i\]\)\)/.test(seg), '用 Map 定位（O(1)）');
  // 顺序持久化
  ck.ok(/mf_plugin_order|pluginOrder/.test(app), '顺序有持久化键');
  ck.ok(/saveJSON\(ORDER_KEY|saveJSON\("mf_plugin_order"/.test(app), '排序落盘');
  // 拖拽绑定
  ck.ok(/function bindSourceDrag\(/.test(app), '有音源拖拽绑定');
  ck.ok(/bindSourceDrag\(\)/.test(app), '渲染后绑定拖拽');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
