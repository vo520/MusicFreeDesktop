/* 第184轮：源站响应形状与分页字段回归 */
'use strict';
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第184轮 源站响应形状');
  const s = await fetch(`${BASE}/api/search?keyword=%E6%B5%8B%E8%AF%95&page=1`);
  const sd = await s.json();
  ck.ok(s.status === 200, '搜索接口 200', String(s.status));
  ck.ok(Array.isArray(sd.data), '搜索 data 是数组');
  ck.ok(typeof sd.allEnd === 'boolean', '搜索返回布尔 allEnd', JSON.stringify(sd.allEnd));
  ck.ok(typeof sd._allFailed === 'boolean', '_allFailed 仍是布尔');
  ck.ok(!sd.error, '正常搜索无 error');

  const p = await fetch(`${BASE}/api/plugins`);
  const pd = await p.json();
  ck.ok(Array.isArray(pd.plugins) && pd.plugins.length > 0, '插件列表结构正确');

  // 缺 platform 时现有语义是「音源不存在」404（对象 JSON 里可能自带 platform），
  // 不能期待 400；真正缺 id 要用合法平台测。
  const plat = encodeURIComponent('Z·网易云');
  const cases = [
    ['/api/comment', 404],
    ['/api/sheet', 404],
    [`/api/comment?platform=${plat}`, 400],
    [`/api/sheet?platform=${plat}`, 400],
    ['/api/album?platform=__nope__&id=x', 404],
    ['/api/artist?platform=__nope__&id=x', 404],
  ];
  for (const [path, expected] of cases) {
    const r = await fetch(BASE + path);
    let body = null; try { body = await r.json(); } catch {}
    ck.ok(r.status === expected, `${path} 返回 ${expected}`, String(r.status));
    ck.ok(typeof body?.error === 'string', `${path} 有错误文案`);
  }

  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
