/* 第273轮：桌面歌词窗的 bindConfig 推出去前先 sanitize */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第273轮 歌词窗推送前校验');
  const dl = fs.readFileSync(path.join(__dirname, '..', 'public', 'desktop-lyric.js'), 'utf8');
  const s = dl.indexOf('function bindConfig(');
  const seg = dl.slice(s, s + 800);
  ck.ok(/cfg = sanitizeCfg\(next\)/.test(seg), '推送前经过 sanitizeCfg');
  ck.ok(!/cfg\[key\] = parse \? parse\(el\.value\) : el\.value;/.test(seg), '不再直接赋值原始输入');
  ck.ok(/saveCfg\(\)/.test(seg), '仍会落盘');
  ck.ok(/send\(\{ type: "config", cfg \}\)/.test(seg), '仍会推给主窗');
  ck.ok(/applyCfg\(\)/.test(seg), '仍会应用配置');
  // 五个控件都要绑定
  for (const id of ['dlSize', 'dlFont', 'dlColor', 'dlStroke', 'dlStrokeWidth']) {
    ck.ok(dl.includes(`bindConfig("${id}"`), '绑定 ' + id);
  }
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
