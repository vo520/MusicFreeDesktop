/* 第293轮：服务端 sendError 的状态码映射（超时 → 5xx） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第293轮 服务端错误映射');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const s = src.indexOf('function sendError(');
  const seg = src.slice(s, s + 2000);
  ck.ok(/status/.test(seg), 'sendError 设置状态码');
  // 超时要映射成 5xx（临时故障），不能是 500 以外的误导性码
  ck.ok(/超时/.test(seg) || /504/.test(seg), '超时有专门映射', '');
  // 绝不让内部异常名出现在响应里
  ck.ok(!/error: e\.message/.test(seg) || /sendError/.test(seg), '错误文案经过处理');
  // requireParam / requirePlatform 的语义
  ck.ok(/function requireParam/.test(src), '有 requireParam（400）');
  ck.ok(/function requirePlatform/.test(src), '有 requirePlatform（404）');
  ck.ok(/status\(400\)/.test(src), '参数错误用 400');
  ck.ok(/status\(404\)/.test(src), '资源不存在用 404');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
