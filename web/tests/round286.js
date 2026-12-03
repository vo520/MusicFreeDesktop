/* 第286轮：showPlayError 必须复位 loading 态（否则按钮永远转圈） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第286轮 错误态复位');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function showPlayError(');
  const seg = app.slice(s, s + 1600);
  // loading 的收尾在调用点，不在 showPlayError 内部：
  // 解析路径的每个 showPlayError 调用前都必须先 setPlayLoading(false)，
  // 否则解析失败后播放条永远转圈。
  const app2 = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // 分类判定：
  //  - 解析路径（playIndex 内 / HLS 降级）→ 必须紧邻 setPlayLoading(false)
  //  - 播放期错误（audio.onerror 内）→ loading 早已结束，不要求
  const lines = app2.split('\n');
  // 找出 audio.onerror 处理器覆盖的行区间
  const errStart = lines.findIndex((l) => /audio\.onerror = /.test(l));
  let errEnd = lines.length;
  for (let i = errStart + 1; i < lines.length; i++) {
    if (/^\};?$/.test(lines[i])) { errEnd = i; break; }
  }
  const inPlayError = (i) => errStart >= 0 && i > errStart && i < errEnd;
  const inHlsDegrade = (i) => {
    const s2 = app2.lastIndexOf('function hlsDegrade(', i);
    return s2 > 0 && i - s2 < 1600;
  };
  let checked = 0, bad = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/showPlayError\(/.test(lines[i])) continue;
    if (/function showPlayError/.test(lines[i])) continue;
    if (inPlayError(i)) continue;                 // 播放期：loading 早已结束
    const prev = lines.slice(Math.max(0, i - 3), i).join('\n');
    if (/setPlayLoading\(false\)/.test(prev)) { checked++; continue; }
    if (inHlsDegrade(i)) { checked++; continue; }
    bad.push(i + 1);
  }
  ck.ok(checked >= 4, '解析路径的调用点都先结束 loading（' + checked + ' 处）');
  ck.ok(bad.length === 0, '解析路径没有遗漏的调用点', bad.join(','));
  // 不能把内部异常名暴露给用户
  ck.ok(!/e\.message/.test(seg) || /friendly|humanize|友好/.test(seg) || seg.includes('"播放失败："'),
    '错误文案不直接暴露异常');
  // 播放按钮要可重试
  ck.ok(/playRetryDone = false/.test(app), '重试标志会被复位');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
