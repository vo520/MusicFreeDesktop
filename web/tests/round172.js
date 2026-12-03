/* 第172轮：代理 URL 生成在 data: 直通前先挡可执行伪协议 */
'use strict';
const { Checks, openPage, closeTarget, resetState } = require('./cdp-lib');

(async () => {
  const ck = new Checks('第172轮 代理伪协议纵深防御');
  const { cdp, target } = await openPage('http://127.0.0.1:8080/');
  await resetState(cdp);

  const cases = [
    ['data:text/html,<script>alert(1)</script>', '', '文档型 data: 被挡住'],
    ['data:text/javascript,alert(1)', '', '脚本型 data: 被挡住'],
    ['data:image/svg+xml,<svg onload=alert(1)>', '', 'SVG 文档型 data: 被挡住'],
    ['java\tscript:alert(1)', '', '含空白的 javascript: 被挡住'],
    ['file:///etc/passwd', '', 'file: 被挡住'],
    ['data:audio/mpeg;base64,AAAA', 'data:audio/mpeg;base64,AAAA', '内联音频仍直通'],
    ['data:image/png;base64,AAAA', 'data:image/png;base64,AAAA', '内联图片仍直通'],
  ];
  for (const [input, expected, label] of cases) {
    const got = await cdp.evaluate(`proxy(${JSON.stringify(input)})`);
    ck.ok(got === expected, label, JSON.stringify(got));
  }
  const normal = await cdp.evaluate(`proxy('https://p1.music.126.net/a.jpg')`);
  ck.ok(String(normal).startsWith('/api/proxy?url='), '普通图片 URL 仍走代理');

  await closeTarget(target);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
