/* 第167轮：过期缓存返回旧数据时不得重置时间戳（后台刷新不能被饿死） */
'use strict';
const fs = require('fs');
const path = require('path');
const { Checks } = require('./cdp-lib');
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第167轮 缓存时间戳语义');
  const at = SERVER.indexOf('if (bgRefreshActive >= MAX_BG_REFRESH)');
  ck.ok(at > 0, '找到后台刷新并发闸门分支');
  const branch = SERVER.slice(at, at + 600);
  ck.ok(/returningCache\s*=\s*true/.test(branch),
    '并发满时返回旧缓存标记为 returningCache', branch.slice(0, 200).replace(/\s+/g, ' '));
  ck.ok(/return res\.json\(hit\.data\)/.test(branch), '并发满时仍把旧数据返回给用户');
  ck.ok(/bgRefreshActive >= MAX_BG_REFRESH/.test(branch), '闸门仍保留（不能靠去掉限流修 bug）');

  // 对照路径：正常过期分支也必须有同样的标记
  const normal = SERVER.slice(SERVER.indexOf('returningCache = true;\n      return res.json(hit.data);', at));
  ck.ok(normal.startsWith('returningCache = true;'), '正常过期分支同样标记旧数据');

  // 行为：fresh 穿透 + 普通请求应拿到同一份数据，且都是 200
  const u = `${BASE}/api/plugins?_t=${Date.now()}`;
  const r1 = await fetch(u, { cache: 'no-store' });
  const d1 = await r1.json();
  const r2 = await fetch(`${BASE}/api/plugins`, { cache: 'no-store' });
  const d2 = await r2.json();
  ck.ok(r1.status === 200 && r2.status === 200, '穿透与普通请求都返回 200', `${r1.status}/${r2.status}`);
  ck.ok(Array.isArray(d1.plugins) && Array.isArray(d2.plugins), '两次响应结构都合法');
  ck.ok(JSON.stringify(d1) === JSON.stringify(d2), '普通请求命中同一份缓存数据');

  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
