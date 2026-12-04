/* 第380轮：/api/toplist 未定义 platform 变量（P0）与内部异常名屏蔽 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第380轮 榜单详情 P0 修复');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

  // 1. 静态断言：toplist 路由体内不得出现裸的 `platform,` 字段赋值
  const i = src.indexOf('app.get("/api/toplist"');
  const j = src.indexOf('app.get(', i + 10);
  const seg = src.slice(i, j);
  ck.ok(!/\n\s+platform,\n/.test(seg), 'toplist 路由不再引用裸 platform 变量');
  ck.ok(/const ownerPlatform = plugin\.name;/.test(seg), 'toplist 用 plugin.name 作为音源');
  ck.ok(/platform: ownerPlatform/.test(seg), '歌曲 platform 取 ownerPlatform');

  // 2. 静态断言：内部 JS 错误不得透给用户
  ck.ok(/function isInternalJsError\(/.test(src), '存在内部 JS 错误判定');
  ck.ok(/isInternalJsError\(e, raw\)/.test(src), 'friendlyError 调用内部错误判定');
  ck.ok(/message = fallback;\s*\n\s*httpStatus = 500;/.test(src), '内部错误回落到通用文案');

  // 3. 运行时：榜单详情必须返回 200 且带 platform
  const list = await (await fetch(BASE + '/api/toplists?platform=' + encodeURIComponent('Z·网易云'))).json();
  const groups = list?.data?.[0]?.data || [];
  ck.ok(groups.length > 0, '拿到网易云榜单列表', String(groups.length));
  if (groups.length) {
    const sheet = groups[0];
    const id = encodeURIComponent(JSON.stringify({ id: sheet.id, platform: 'Z·网易云', title: sheet.title }));
    const r = await fetch(BASE + `/api/toplist?platform=${encodeURIComponent('Z·网易云')}&id=${id}&page=1`);
    const body = await r.json();
    ck.ok(r.status === 200, '榜单详情返回 200', String(r.status) + ' ' + JSON.stringify(body).slice(0, 120));
    ck.ok(!/is not defined/.test(JSON.stringify(body)), '响应不含 "is not defined"');
    ck.ok(Array.isArray(body.data), '返回 data 数组');
    if (Array.isArray(body.data) && body.data.length) {
      ck.ok(body.data[0].platform === 'Z·网易云', '歌曲带正确 platform', String(body.data[0].platform));
      ck.ok(!!body.data[0].id, '歌曲带 id');
    }
  }

  // 4. 运行时：上游 404 时不泄露内部异常名
  const bad = await fetch(BASE + `/api/toplist?platform=${encodeURIComponent('Z·网易云')}&id=${encodeURIComponent(JSON.stringify({ id: '不存在的榜单id', platform: 'Z·网易云' }))}&page=1`);
  const badBody = await bad.json();
  ck.ok(!/is not defined/.test(JSON.stringify(badBody)), '404 响应不含内部异常名', JSON.stringify(badBody).slice(0, 120));

  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
