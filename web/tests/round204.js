/* 第204轮：isPrivateAddress 不被 R2 改动影响——内网与伪 R2 域名仍拦截 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const s = src.indexOf('function isPrivateAddress(');
const e = src.indexOf('\n/**', s + 10);
const ctx = {};
vm.runInNewContext(src.slice(s, e) + '\nthis.check = isPrivateAddress;', ctx);
const check = ctx.check;

(async () => {
  const ck = new Checks('第204轮 内网拦截回归');
  for (const h of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '169.254.169.254', '[::1]', 'localhost']) {
    ck.ok(check(h) === true, '拦截内网 ' + h);
  }
  for (const h of ['validator.abc.r2.cloudflarestorage.com', 'music.163.com', '8.8.8.8']) {
    ck.ok(check(h) === false, '不误伤公网 ' + h);
  }
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
