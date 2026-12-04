/* 第340轮：全局快捷键的 activeElement 必须有 null 防御 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第340轮 activeElement 防御');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('// ── 键盘快捷键');
  const seg = app.slice(s, s + 3000);
  // 有保护的两种形式都算安全：
  //   document.activeElement ? document.activeElement.tagName : ""
  //   document.activeElement && document.activeElement.tagName === "BUTTON"
  // 逐行判断：含 activeElement && 或 activeElement ? 的行视为有守卫
  const unsafeLines = seg.split('\n').filter((l) =>
    /document\.activeElement\.[a-zA-Z]+/.test(l) && !/activeElement\s*(&&|\?)/.test(l));
  ck.ok(unsafeLines.length === 0, '快捷键处理器里不再裸取 activeElement 属性',
    unsafeLines.join(' | '));
  ck.ok(/document\.activeElement \? document\.activeElement\.tagName : ""/.test(seg), '有 null 兜底');
  // 全仓其它 activeElement 用法都要有防御
  // 允许形如 `document.activeElement && document.activeElement.classList && ... ? document.activeElement.dataset.x : null`
  // 的链式守卫 —— 只要整条表达式链上有 && 保护就是安全的。
  // 全仓按「语句」（分号分隔）检查：一个语句里出现过 activeElement && 或 activeElement ?
  // 即视为整条链有守卫 —— 守卫常写在链头，取值写在链尾（可能跨行）。
  const statements = app.split(';');
  const unprotected = statements.filter((st) =>
    /document\.activeElement\.[a-zA-Z]+/.test(st) && !/activeElement\s*(&&|\?)/.test(st));
  ck.ok(unprotected.length === 0, '全仓 activeElement 直接取属性都有防御',
    unprotected.map((st) => st.trim().replace(/\s+/g, ' ').slice(0, 70)).join(' | '));
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
