/* 第197轮：R2 白名单——只有 validator.<bucket>.r2.cloudflarestorage.com 放行，任意 bucket 拒绝 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

// 源码必须不在泛匹配白名单里放 r2 根域（否则精确正则成死代码）
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

// 提取 isAllowedProxyHost + 常量，用 vm 精确验证判据，不依赖真实 DNS
function makeChecker() {
  const block = src.slice(src.indexOf('const PROXY_ALLOWED_HOSTS'), src.indexOf('function isPrivateAddress'));
  const ctx = { process: { env: {} } };
  vm.runInNewContext(block + '\nthis.check = isAllowedProxyHost;', ctx);
  return ctx.check;
}

(async () => {
  const ck = new Checks('第197轮 R2 白名单收窄');
  const check = makeChecker();
  ck.ok(check('validator.d8v3abc.r2.cloudflarestorage.com') === true, '合法 validator 子域放行');
  ck.ok(check('validator.my-bucket-9.r2.cloudflarestorage.com') === true, '合法 validator 连字符 bucket 放行');
  ck.ok(check('evil-bucket.r2.cloudflarestorage.com') === false, '伪造 bucket 被拒');
  ck.ok(check('attacker.r2.cloudflarestorage.com') === false, '任意 R2 bucket 被拒');
  ck.ok(check('validator.evil.other.r2.cloudflarestorage.com') === false, '多段前缀不满足精确正则被拒');
  ck.ok(check('r2.cloudflarestorage.com') === false, 'R2 根域本身被拒');
  ck.ok(!/"r2\.cloudflarestorage\.com"/.test(
    src.slice(src.indexOf('const DEFAULT_PROXY_HOSTS'), src.indexOf('function isAllowedProxyHost'))
  ), '泛匹配白名单未包含 r2 根域（源码守卫）');

  // HTTP 实测：伪造 bucket 立即 403（进不到 DNS 请求阶段）
  for (const host of ['evil-bucket.r2.cloudflarestorage.com', 'attacker.r2.cloudflarestorage.com']) {
    const r = await fetch(`${BASE}/api/proxy?url=${encodeURIComponent('https://' + host + '/x.mp3')}`);
    ck.ok(r.status === 403, 'HTTP 拒绝 ' + host, String(r.status));
    await r.arrayBuffer().catch(() => {});
  }
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
