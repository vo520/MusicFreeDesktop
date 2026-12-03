/* 第283轮：超时必须与「网络不通」区分开（AbortError → 504，不是 0） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第283轮 超时与断网区分');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function api(');
  const seg = app.slice(s, s + 3000);

  // 超时分支在网络错误分支之前
  const abortPos = seg.indexOf('AbortError');
  const offlinePos = seg.indexOf('navigator.onLine');
  ck.ok(abortPos > 0 && offlinePos > 0 && abortPos < offlinePos, '超时分支在网络错误分支之前');
  ck.ok(/e\.name === "AbortError"/.test(seg), '识别 AbortError');
  ck.ok(/err\.status = 504/.test(seg), '超时用 504（临时故障）');
  ck.ok(/err\.timeout = true/.test(seg), '打 timeout 标记');
  ck.ok(/err\.status = 0/.test(seg), '网络不通用 status=0');
  ck.ok(/err\.offline = offline/.test(seg), '网络不通打 offline 标记');
  // 超时的文案要说「超时」，不能报成网络失败
  ck.ok(/请求超时/.test(seg), '超时有专属文案');
  ck.ok(!/err\.offline = true[\s\S]{0,200}AbortError/.test(seg), '超时不混进 offline');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
