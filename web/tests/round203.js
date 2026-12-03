/* 第203轮：validator 正则本身——精确 bucket 结构，防多段/通配绕过 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const block = src.slice(src.indexOf('const PROXY_ALLOWED_HOSTS'), src.indexOf('function isPrivateAddress'));
const ctx = { process: { env: {} } };
vm.runInNewContext(block + '\nthis.check = isAllowedProxyHost;', ctx);
const check = ctx.check;

(async () => {
  const ck = new Checks('第203轮 validator 精确正则');
  // bucket 段只允许 [a-z0-9-]，且只能一段
  ck.ok(check('validator.abc123.r2.cloudflarestorage.com') === true, '小写数字 bucket 放行');
  ck.ok(check('validator.a-b-c.r2.cloudflarestorage.com') === true, '连字符 bucket 放行');
  // isAllowedProxyHost 先 toLowerCase()：DNS 域名大小写不敏感，大写 bucket 归一化后放行是正确的
  ck.ok(check('validator.ABC.r2.cloudflarestorage.com') === true, '大写 bucket 归一化后放行');
  ck.ok(check('validator.a_b.r2.cloudflarestorage.com') === false, '下划线 bucket 拒绝');
  ck.ok(check('validator..r2.cloudflarestorage.com') === false, '空 bucket 拒绝');
  ck.ok(check('xvalidator.abc.r2.cloudflarestorage.com') === false, '前缀污染拒绝');
  ck.ok(check('validator.abc.r2.cloudflarestorage.com.evil.com') === false, '后缀追加拒绝');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
