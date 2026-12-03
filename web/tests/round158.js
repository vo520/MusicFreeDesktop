/* 第162轮：源站基础安全响应头 */
'use strict';
const fs = require('fs');
const path = require('path');
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

(async () => {
  const ck = new Checks('第162轮 源站安全响应头');
  ck.ok(/X-Content-Type-Options/i.test(SERVER), '源码设置 nosniff');
  ck.ok(/Referrer-Policy/i.test(SERVER), '源码设置 Referrer-Policy');
  ck.ok(/X-Frame-Options/i.test(SERVER), '源码设置 X-Frame-Options');

  for (const [p, label] of [['/', '首页'], ['/api/version', '接口'], ['/api/static/app', '静态资源']]) {
    const r = await fetch(BASE + p);
    const h = r.headers;
    ck.ok((h.get('x-content-type-options') || '') === 'nosniff', `${label} 带 nosniff`, String(h.get('x-content-type-options')));
    ck.ok(!!h.get('referrer-policy'), `${label} 带 Referrer-Policy`, String(h.get('referrer-policy')));
    ck.ok(!!h.get('x-frame-options'), `${label} 带 X-Frame-Options`, String(h.get('x-frame-options')));
    ck.ok(!!h.get('permissions-policy'), `${label} 带 Permissions-Policy`, String(h.get('permissions-policy')));
  }
  process.exit(ck.report() ? 0 : 1);
})();
