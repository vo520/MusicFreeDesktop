/* 第313轮：toast 支持常驻时长（向后兼容） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

(async () => {
  const ck = new Checks('第313轮 toast 常驻');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function toast(');
  const seg = app.slice(s, s + 700);
  ck.ok(/function toast\(msg, type = "", ms = 2600\)/.test(seg), 'toast 有可选时长参数');
  ck.ok(/if \(ms > 0\)/.test(seg), 'ms=0 时不设定时器（常驻）');
  ck.ok(/setTimeout\(\(\) => t\.classList\.remove\("show"\), ms\)/.test(seg), '按 ms 计时');
  ck.ok(/clearTimeout\(toast\._t\)/.test(seg), '每次重置计时器');
  // 向后兼容：老调用只有两个参数
  ck.ok(/toast\([^,)]+\)/.test(app), '存在单参数调用');
  // 实测
  // 抽取 toast 函数体：按大括号配对（函数头没有默认参数对象，indexOf 安全）
  const fStart = app.indexOf('function toast(');
  let d = 0, fEnd = -1;
  for (let i = app.indexOf('{', fStart); i < app.length; i++) {
    if (app[i] === '{') d++;
    else if (app[i] === '}') { d--; if (d === 0) { fEnd = i + 1; break; } }
  }
  const fnSrc = app.slice(fStart, fEnd);
  // 沙箱需要 $（toast 内部用 $("toast") 取元素）
  const el = { textContent: "", className: "", classList: { remove() {} } };
  const ctx = {
    document: { getElementById: () => el },
    $: () => el,
    setTimeout, clearTimeout, console,
  };
  vm.runInNewContext(fnSrc + '\nglobalThis.toast = toast;', ctx);
  ctx.toast("普通提示");
  ck.ok(el.textContent === "普通提示", '文案已写入');
  ctx.toast("常驻", "", 0);
  ck.ok(el.textContent === "常驻", '常驻提示已写入');
  ck.ok(/show/.test(el.className), 'toast 处于显示态');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
