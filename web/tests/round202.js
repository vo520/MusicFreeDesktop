/* 第202轮：R2 修复不误伤其它合法白名单域 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

function makeChecker() {
  const block = src.slice(src.indexOf('const PROXY_ALLOWED_HOSTS'), src.indexOf('function isPrivateAddress'));
  const ctx = { process: { env: {} } };
  vm.runInNewContext(block + '\nthis.check = isAllowedProxyHost;', ctx);
  return ctx.check;
}

(async () => {
  const ck = new Checks('第202轮 白名单无回归');
  const check = makeChecker();
  const allowed = [
    'music.163.com', 'image.126.net', 'hdslb.com', 'bilivideo.com',
    'audius.co', 'cdn.audius.co', 'archive.org', 'ia800504.us.archive.org',
    'jsdelivr.net', 'ytn520.top', 'imagedelivery.net', 'static.maoercdn.com',
  ];
  for (const host of allowed) ck.ok(check(host) === true, '仍放行 ' + host, String(check(host)));
  const blocked = [
    'evil.com', 'not audius.co.evil.com'.replace(' ', ''), 'cloudflarestorage.com',
    'validator.x.r2.cloudflarestorage.com.evil.com', 'localhost',
  ];
  for (const host of blocked) ck.ok(check(host) === false, '仍拒绝 ' + host, String(check(host)));
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
