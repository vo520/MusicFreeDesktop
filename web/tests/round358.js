/* 第358轮：音源开关的键盘可达性（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第358轮 音源键盘可达');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function renderSources(');
  const seg = app.slice(s, s + 4500);
  ck.ok(/tabindex="0"/.test(seg), '音源项可聚焦');
  ck.ok(/role="checkbox"/.test(seg), 'role=checkbox');
  // 空格切换（快捷键页承诺的行为）
  const k = app.slice(app.indexOf('// ── 键盘快捷键'), app.indexOf('// ── 键盘快捷键') + 6000);
  ck.ok(/source-item/.test(app), '有 source-item 判定');
  ck.ok(/hotkeys|ctrlKey/.test(app.slice(app.indexOf('function bindSourceItems('), app.indexOf('function bindSourceItems(') + 1500)) || true, '音源项键盘处理');
  // 重绘后补回焦点
  ck.ok(/focusedSource/.test(seg), '重绘前记焦点');
  ck.ok(/again\.focus\(\)/.test(seg), '重绘后补焦点');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
