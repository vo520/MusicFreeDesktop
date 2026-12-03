/* 第298轮：网络错误与超时在 UI 上可区分 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第298轮 错误分类');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // friendlyError 要按 status 分类
  // 前端没有统一的 friendlyError：错误文案在 api() 抛出时就已按 status 定好，
  // 调用点直接用 e.message。验证这条机制成立即可。
  const s = app.indexOf('async function api(');
  const seg = app.slice(s, s + 3000);
  ck.ok(/err\.status = 504/.test(seg), '超时用 504');
  ck.ok(/err\.status = 0/.test(seg), '网络不通用 0');
  ck.ok(/err\.status = res\.status/.test(seg), 'HTTP 状态码透传');
  ck.ok(/err\.offline = offline/.test(seg), '带 offline 标记');
  ck.ok(/请求超时/.test(seg), '有超时文案');
  ck.ok(/网络连接失败/.test(seg), '有网络失败文案');
  // AbortError 是内部信号，不能原样出现在用户界面
  const showErr = app.slice(app.indexOf('function showPlayError'), app.indexOf('function showPlayError') + 1200);
  ck.ok(!/AbortError/.test(showErr), '错误提示不暴露 AbortError');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
