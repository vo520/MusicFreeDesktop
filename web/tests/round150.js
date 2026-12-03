/* 第154轮：代理接口的白名单与错误语义 */
'use strict';
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

async function get(path) {
  const r = await fetch(BASE + path, { redirect: 'manual' });
  const text = await r.text();
  return { status: r.status, text, type: r.headers.get('content-type') || '', headers: r.headers };
}

(async () => {
  const ck = new Checks('第154轮 代理接口边界');

  // 1) 缺少 url 参数
  const noUrl = await get('/api/proxy');
  ck.ok(noUrl.status === 400, '缺 url 返回 400', `${noUrl.status} ${noUrl.text.slice(0, 60)}`);

  // 2) 伪协议（file:/javascript:）必须被拒
  for (const u of ['file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,x']) {
    const r = await get('/api/proxy?url=' + encodeURIComponent(u));
    ck.ok(r.status === 400, `伪协议 ${u.split(':')[0]}: 被拒`, `${r.status}`);
  }

  // 3) 内网地址必须被拒
  for (const u of ['http://127.0.0.1:8080/api/version', 'http://localhost/x', 'http://169.254.169.254/latest/meta-data/', 'http://10.0.0.1/']) {
    const r = await get('/api/proxy?url=' + encodeURIComponent(u));
    ck.ok(r.status === 403, `内网 ${new URL(u).hostname} 被拒`, `${r.status} ${r.text.slice(0, 50)}`);
  }

  // 4) 非白名单域名被拒
  const notAllowed = await get('/api/proxy?url=' + encodeURIComponent('http://example.com/x.png'));
  ck.ok(notAllowed.status === 403, '非白名单域名被拒', `${notAllowed.status} ${notAllowed.text.slice(0, 60)}`);

  // 5) 畸形百分号编码不能 500
  const badPct = await get('/api/proxy?url=%ZZ');
  ck.ok(badPct.status === 400 || badPct.status === 403, '畸形编码不 500', `${badPct.status}`);
  ck.ok(badPct.status < 500, '畸形编码返回 4xx', String(badPct.status));

  // 6) 白名单域名可以正常代理（用公开图床）
  const ok = await get('/api/proxy?url=' + encodeURIComponent('https://static.maoercdn.com/coversmini/201908/01/51d7c832ea39f7406ec35c9502072a77140225.jpg'));
  ck.ok(ok.status === 200, '白名单图床代理成功', `${ok.status} ${ok.text.slice(0, 60)}`);
  ck.ok(ok.type.includes('image/') || ok.type.includes('application/octet'), '代理返回图片类型', ok.type);

  // 7) 代理响应不应透传出站头泄露
  ck.ok(!/server:\s*express/i.test(JSON.stringify([...ok.headers.entries()])), '代理响应不含 Express 标识', JSON.stringify([...ok.headers.entries()]).slice(0, 200));

  // 8) 代理错误响应也要有状态码语义，不能一律 200
  ck.ok(noUrl.status !== 200 && notAllowed.status !== 200, '错误响应不是 200', `${noUrl.status}/${notAllowed.status}`);

  process.exit(ck.report() ? 0 : 1);
})();
