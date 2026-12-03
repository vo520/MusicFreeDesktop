/* 第168轮：自动换源候选必须保留插件私有字段（B站 bvid/cid 不能丢） */
'use strict';
const fs = require('fs');
const path = require('path');
const { Checks } = require('./cdp-lib');
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第168轮 换源候选私有字段');
  const start = SERVER.indexOf('app.post("/api/url-alt"');
  const end = SERVER.indexOf('/** 获取歌词 */', start);
  const block = SERVER.slice(start, end);
  ck.ok(/song:\s*keepPluginFields\(c\.song,/.test(block), '候选 song 走 keepPluginFields 保留私有字段');
  ck.ok(!/song:\s*\{\s*\n\s*id:\s*c\.song\.id/.test(block), '不再手工挑字段丢掉 bvid/cid');
  ck.ok(/bvid/.test(block), '注释明确说明 B站字段依赖');

  // keepPluginFields 本身仍要挡危险键
  const kp = SERVER.slice(SERVER.indexOf('function keepPluginFields'), SERVER.indexOf('const LIST_TTL'));
  ck.ok(/__proto__/.test(kp) && /constructor/.test(kp), '保留私有字段的同时过滤原型污染键');

  // 接口参数语义：缺 title 必须是 400，不能泄露内部异常
  const r = await fetch(`${BASE}/api/url-alt`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}),
  });
  let body = null; try { body = await r.json(); } catch {}
  ck.ok(r.status === 400, '缺 title 返回 400', String(r.status));
  ck.ok(Array.isArray(body?.data), '错误响应仍带 data 数组');
  ck.ok(!/at |Cannot read|undefined/.test(JSON.stringify(body)), '错误文案不含内部堆栈');

  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
