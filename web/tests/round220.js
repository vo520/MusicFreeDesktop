/* 第220轮：QUALITY_LABELS 定义在使用点之前且无重复定义 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第220轮 QUALITY_LABELS 声明位置');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const defs = [...app.matchAll(/const QUALITY_LABELS\s*=/g)];
  ck.ok(defs.length === 1, 'QUALITY_LABELS 只定义一次', '共 ' + defs.length + ' 次');
  const defPos = defs[0].index;
  // 首次「代码引用」：排除注释行（注释里提到名字不算使用）
  const lines = app.split('\n');
  let firstUse = -1;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*(\/\/|\*|\/\*)/.test(l)) continue;
    if (l.includes('QUALITY_LABELS') && !/^\s*const QUALITY_LABELS/.test(l)) { firstUse = i; break; }
  }
  const defLine = app.slice(0, defPos).split('\n').length;
  ck.ok(firstUse > defLine, '定义在首次代码引用之前', `def行=${defLine} use行=${firstUse + 1}`);
  // QUALITY_ORDER 同理
  const od = app.indexOf('const QUALITY_ORDER');
  ck.ok(od >= 0 && od < defPos, 'QUALITY_ORDER 在 QUALITY_LABELS 之前');
  // 四档齐全
  const block = app.slice(defPos, defPos + 400);
  for (const k of ['low', 'standard', 'high', 'super']) {
    ck.ok(block.includes(k + ':'), '含 ' + k + ' 档');
  }
  // 四档都有 full 与 short
  ck.ok((block.match(/full:/g) || []).length === 4, '四档都有 full 文案');
  ck.ok((block.match(/short:/g) || []).length === 4, '四档都有 short 文案');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
