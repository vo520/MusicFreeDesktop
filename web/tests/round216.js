/* 第216轮：版本自检链路端到端——HTML 注入版本号与 /api/version 一致 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第216轮 版本自检链路');
  const pub = path.join(__dirname, '..', 'public');
  const md5 = (f) => crypto.createHash('md5').update(fs.readFileSync(path.join(pub, f))).digest('hex').slice(0, 8);
  const expectVer = `${md5('app.js')}-${md5('style.css')}`;
  const v = await (await fetch(`${BASE}/api/version`)).json();
  ck.ok(v.version === expectVer, '/api/version 与本地文件 hash 一致', v.version + ' vs ' + expectVer);

  // HTML 注入的 __MF_VER__ 必须与之一致（否则 ver.js 会误判版本不一致而反复刷新）
  const html = await (await fetch(`${BASE}/api/home`)).text();
  const m = html.match(/window\.__MF_VER__\s*=\s*"([^"]+)"/);
  ck.ok(!!m, 'HTML 注入 __MF_VER__');
  if (m) ck.ok(m[1] === v.version, '注入版本号与 /api/version 一致', m[1] + ' vs ' + v.version);

  // ver.js 走无缓存通道且内容非空
  const verJs = await fetch(`${BASE}/api/static/ver`);
  const text = await verJs.text();
  ck.ok(verJs.status === 200 && text.includes('__MF_VER__'), 'ver.js 可取且含自检逻辑');
  ck.ok(String(verJs.headers.get('cache-control') || '').includes('no-store'), 'ver.js no-store');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
