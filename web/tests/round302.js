/* 第302轮：withTimeout 不会泄漏定时器（高并发下不堆积） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第302轮 withTimeout 定时器');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const s = src.indexOf('const withTimeout =');
  const seg = src.slice(s, s + 400);
  ck.ok(/Promise\.race/.test(seg), '用 race 实现');
  ck.ok(/reject\(new Error\("超时"\)\)/.test(seg), '超时 reject');
  ck.ok(/\.finally\(\(\) => clearTimeout\(timer\)\)/.test(seg), 'finally 清定时器');
  // reject 的 Error 要能被上层识别（不能直接暴露给用户）
  ck.ok(/sendError/.test(src), '有 sendError 兜底');
  const se = src.slice(src.indexOf('function sendError('), src.indexOf('function sendError(') + 2500);
  ck.ok(/status\(50\d/.test(se) || /status >= 500/.test(se) || /502/.test(se), '内部错误映射到 5xx', '');
  // withTimeout 抛的是普通 Error（无 status），sendError 必须兜住成 5xx：
  // 它是错误处理函数，负责把任意异常转成规范响应
  ck.ok(/res\.status|statusCode/.test(se), 'sendError 设置状态码');
  ck.ok(/json\(\{ error/.test(se), 'sendError 返回 JSON 错误体');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
