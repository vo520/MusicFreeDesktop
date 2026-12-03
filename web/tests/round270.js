/* 第270轮：迷你窗口 proxy 的实际行为（vm 实测各协议） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

(async () => {
  const ck = new Checks('第270轮 迷你 proxy 实测');
  const mini = fs.readFileSync(path.join(__dirname, '..', 'public', 'mini-window.js'), 'utf8');
  const s = mini.indexOf('function proxy(');
  const e = mini.indexOf('function render(', s);
  const src = mini.slice(s, e);
  const ctx = { encodeURIComponent, console };
  vm.runInNewContext(src + '\nthis.proxy = proxy;', ctx);
  const p = ctx.proxy;

  ck.ok(p('javascript:alert(1)') === '', 'javascript: 返回空');
  ck.ok(p('java\tscript:alert(1)') === '', '带控制字符的 javascript: 返回空');
  ck.ok(p('vbscript:x') === '', 'vbscript: 返回空');
  ck.ok(p('file:///etc/passwd') === '', 'file: 返回空');
  ck.ok(p('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=') === '', 'data:image/svg+xml 返回空');
  ck.ok(p('data:image/png;base64,iVBORw0KGgo=') === 'data:image/png;base64,iVBORw0KGgo=', 'data:image/png 直通');
  ck.ok(p('data:text/html,<h1>x') === '', 'data:text/html 返回空');
  ck.ok(p('data:audio/mpeg;base64,AAA') === '', 'data:audio 返回空（非图片）');
  ck.ok(p('/api/static/app') === '/api/static/app', '本站路径直通');
  ck.ok(p('blob:http://x/y') === 'blob:http://x/y', 'blob 直通');
  ck.ok(p('') === '' && p(null) === '' && p(undefined) === '', '空值返回空串');
  ck.ok(p('https://example.com/a.png').startsWith('/api/proxy?url='), '外链走代理');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
