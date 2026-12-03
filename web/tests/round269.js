/* 第269轮：mini-window.js 的 proxy 必须挡 data:image/svg+xml（与 app.js 对齐） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第269轮 迷你窗口 SVG 拦截');
  const mini = fs.readFileSync(path.join(__dirname, '..', 'public', 'mini-window.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

  // app.js 早就有这条 —— 迷你窗口是复制品，必须同样有
  ck.ok(/data:\(text\\\/html\|text\\\/javascript\|application\\\/javascript\|image\\\/svg\\\+xml\)/.test(app),
    'app.js 挡 svg+xml');
  ck.ok(/data:image\\\/svg\\\+xml/.test(mini), 'mini-window.js 也挡 svg+xml');

  // 顺序：svg 判断必须在 data:image/ 放行之前，否则永远命中不到
  const s = mini.indexOf('function proxy(');
  const seg = mini.slice(s, s + 900);
  const svgPos = seg.indexOf('svg');
  const imgPos = seg.indexOf('data:image\\/');
  ck.ok(svgPos > 0 && imgPos > 0 && svgPos < imgPos, 'SVG 判断在 data:image/ 放行之前');
  // 其它协议也要挡
  ck.ok(/javascript\|vbscript\|file/.test(seg), '伪协议被挡');
  ck.ok(/data:/.test(seg) && /return "";/.test(seg), '非图片 data: 返回空');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
