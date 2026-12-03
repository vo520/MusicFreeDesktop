/* 第163轮：榜单聚合的部分失败降级与字段契约 */
'use strict';
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第163轮 榜单聚合降级契约');
  const r = await fetch(BASE + '/api/all-toplists');
  const body = await r.json();
  ck.ok(r.status === 200, '聚合接口返回 200', String(r.status));
  ck.ok(Array.isArray(body.data), 'data 是数组', JSON.stringify(body).slice(0, 80));
  ck.ok(body.data.length > 0, '至少有一个音源返回榜单', String(body.data.length));

  let shapeOk = true, countOk = true, availOk = true;
  for (const s of body.data) {
    if (typeof s.platform !== 'string' || !Array.isArray(s.groups)) shapeOk = false;
    if (typeof s.total !== 'number' || typeof s.usable !== 'number') countOk = false;
    if (s.usable > s.total) countOk = false;
    for (const g of s.groups) {
      if (typeof g.title !== 'string' || !Array.isArray(g.sheets)) shapeOk = false;
      for (const sheet of (g.sheets || [])) {
        if (typeof sheet.available !== 'boolean' || typeof sheet.songCount !== 'number') availOk = false;
      }
    }
  }
  ck.ok(shapeOk, '每个音源含 platform/groups 且分组结构正确');
  ck.ok(countOk, 'total/usable 是数字且 usable ≤ total');
  ck.ok(availOk, '每个榜单有 available 布尔与 songCount 数字');

  // 部分源失败时其它源仍可用（真实环境 Internet Archive 常不可用）
  const usable = body.data.reduce((n, s) => n + s.usable, 0);
  ck.ok(usable > 0, '至少有一个榜单可用', String(usable));
  const failed = body.data.filter((s) => s.usable === 0);
  ck.ok(failed.length < body.data.length, '不是全部音源都失败', `${failed.length}/${body.data.length}`);

  // 缓存命中：第二次请求应很快（聚合探测很贵，30 分钟缓存必须生效）
  const t0 = Date.now();
  const r2 = await fetch(BASE + '/api/all-toplists');
  await r2.json();
  const ms = Date.now() - t0;
  ck.ok(ms < 3000, '第二次请求命中缓存', `${ms}ms`);

  process.exit(ck.report() ? 0 : 1);
})();
