/* 第194轮：代理的 206 分段响应不得被当完整资源长缓存 */
'use strict';
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';
const TARGET = 'https://archive.org/download/testmp3testfile/mpthreetest.mp3';

(async () => {
  const ck = new Checks('第194轮 代理分段缓存');
  const url = BASE + '/api/proxy?url=' + encodeURIComponent(TARGET);
  const partial = await fetch(url, { headers: { Range: 'bytes=0-15' } });
  const cc = String(partial.headers.get('cache-control') || '');
  ck.ok(partial.status === 206, '上游确实返回 206', String(partial.status));
  ck.ok(cc.includes('no-store') && !cc.includes('max-age'), '分段响应不缓存', cc);
  ck.ok(!!partial.headers.get('content-range'), 'Content-Range 仍透传');
  await partial.arrayBuffer().catch(() => {});

  const full = await fetch(url);
  const cc2 = String(full.headers.get('cache-control') || '');
  ck.ok(full.status === 200, '完整请求仍为 200', String(full.status));
  ck.ok(cc2.includes('max-age=300'), '完整音频仍短缓存', cc2);
  await full.arrayBuffer().catch(() => {});
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
