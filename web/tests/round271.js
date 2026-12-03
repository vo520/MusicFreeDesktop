/* 第271轮：主窗口的 sanitizeDlConfig —— 桌面歌词配置落盘前的形状校验 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

(async () => {
  const ck = new Checks('第271轮 主窗配置校验');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function sanitizeDlConfig(');
  const e = app.indexOf('/** 把主窗的歌词字号/配色推给桌面歌词窗', s);
  const src = app.slice(s, e);
  const ctx = { console, DL_FONT_CHOICES: ['', 'PingFang SC, -apple-system, sans-serif', 'Microsoft YaHei, sans-serif', 'Songti SC, serif', 'KaiTi, serif', 'Arial, sans-serif'] };
  vm.runInNewContext(src + '\nthis.sanitizeDlConfig = sanitizeDlConfig;', ctx);
  const f = ctx.sanitizeDlConfig;

  // 坏值一律回落到默认值
  ck.ok(f(null).size === 48, 'null → 默认字号');
  ck.ok(f(undefined).locked === false, 'undefined → locked=false');
  ck.ok(f("huge").size === 48, '非数字字号 → 默认');
  ck.ok(f({ size: "huge" }).size === 48, 'size:"huge" → 默认');
  ck.ok(f({ size: 999 }).size === 80, '超上限 → 夹到 80');
  ck.ok(f({ size: 1 }).size === 16, '低于下限 → 夹到 16');
  ck.ok(f({ size: 40.6 }).size === 41, '小数 → 取整');
  ck.ok(f({ size: null }).size === 48, 'Number(null) 不能冒充 0');
  ck.ok(f({ size: "" }).size === 48, '空串 → 默认');
  ck.ok(f({ color: "red" }).color === "#ffffff", '非法颜色 → 默认');
  ck.ok(f({ color: "#FFF" }).color === "#ffffff", '3 位 hex → 默认（要求 6 位）');
  ck.ok(f({ color: "#aabbcc" }).color === "#aabbcc", '合法颜色保留');
  ck.ok(f({ stroke: "javascript:x" }).stroke === "#000000", '伪协议颜色 → 默认');
  ck.ok(f({ strokeWidth: -5 }).strokeWidth === 0, '负描边 → 0');
  ck.ok(f({ strokeWidth: 99 }).strokeWidth === 8, '超上限描边 → 8');
  ck.ok(f({ locked: "yes" }).locked === false, '非布尔 locked → false');
  ck.ok(f({ locked: true }).locked === true, '布尔 locked 保留');
  ck.ok(f({ font: "__proto__" }).font === "", '白名单外字体 → 空');
  ck.ok(f([]).size === 48, '数组 → 默认');
  ck.ok(f("x").size === 48, '字符串 → 默认');
  // 返回值必须是新对象，不能带 __proto__ 污染
  const r = f({ __proto__: { polluted: 1 }, size: 30 });
  ck.ok(r.size === 30 && r.polluted === undefined, '不继承 __proto__ 属性');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
