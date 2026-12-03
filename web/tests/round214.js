/* 第214轮：CORS 中间件不再依赖 req.protocol（trust proxy=false 下恒为 http） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第214轮 CORS 判据源码守卫');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const seg = src.slice(src.indexOf('const CORS_ORIGIN'), src.indexOf('// 简单限流'));
  // 只看代码行：注释里提到 req.protocol 说明「为什么不能用它」，不该被当成使用
  const code = seg.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
  ck.ok(!/req\.protocol/.test(code), '同源判据代码不再使用 req.protocol');
  ck.ok(/sameOrigin/.test(code), '引入 sameOrigin 判据');
  ck.ok(/o\.host\.toLowerCase\(\) === host\.toLowerCase\(\)/.test(code), '按 host 比对且大小写无关');
  ck.ok(/new URL\(origin\)/.test(code), '用 URL 解析 Origin');
  ck.ok(/畸形 Origin/.test(seg), '畸形 Origin 有兜底说明');
  ck.ok(/allowed \? 204 : 403/.test(code), '预检按 allowed 分流');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
