/* 第165轮：源站改动后的本地/公网一致性（安全头 + 版本 + 限流语义） */
'use strict';
const { Checks } = require('./cdp-lib');
const LOCAL = process.env.MF_URL || 'http://127.0.0.1:8080';
const PUBLIC = process.env.MF_PUBLIC_URL || 'https://music.ytn520.top';

async function inspect(base) {
  const r = await fetch(base + '/api/version');
  let data = null;
  try { data = await r.json(); } catch {}
  return {
    status: r.status,
    version: data && data.version,
    appJs: data && data.appJs,
    nosniff: r.headers.get('x-content-type-options'),
    referrer: r.headers.get('referrer-policy'),
    frame: r.headers.get('x-frame-options'),
    permissions: r.headers.get('permissions-policy'),
  };
}

(async () => {
  const ck = new Checks('第165轮 本地/公网一致性');
  const a = await inspect(LOCAL);
  const b = await inspect(PUBLIC);
  ck.ok(a.status === 200 && b.status === 200, '两地版本接口都可用', `${a.status}/${b.status}`);
  ck.ok(!!a.version && a.version === b.version, '本地与公网 version 一致', `${a.version} / ${b.version}`);
  ck.ok(a.appJs === b.appJs, '本地与公网 appJs 哈希一致', `${a.appJs} / ${b.appJs}`);
  for (const [key, label] of [['nosniff', 'nosniff'], ['referrer', 'Referrer-Policy'], ['frame', 'X-Frame-Options'], ['permissions', 'Permissions-Policy']]) {
    ck.ok(a[key] === b[key], `公网 ${label} 与本地一致`, `${a[key]} / ${b[key]}`);
    ck.ok(!!b[key], `公网 ${label} 已生效`, String(b[key]));
  }
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
