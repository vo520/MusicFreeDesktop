/* 第277轮：桌面歌词窗的配置控件与白名单对齐 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第277轮 歌词窗控件白名单');
  const dl = fs.readFileSync(path.join(__dirname, '..', 'public', 'desktop-lyric.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'desktop-lyric.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

  // 字号范围：JS 里的 sanitize 与 HTML 的 range 必须一致
  const m = html.match(/id="dlSize"[^>]*min="(\d+)"[^>]*max="(\d+)"/);
  ck.ok(!!m, 'HTML 有 dlSize 范围');
  if (m) {
    ck.ok(/num\(c\.size, 16, 80, DEFAULT_CFG\.size\)/.test(dl), 'sanitizeCfg 的字号范围与 HTML 一致 (' + m[1] + '-' + m[2] + ')');
  }
  const m2 = html.match(/id="dlStrokeWidth"[^>]*min="(\d+)"[^>]*max="(\d+)"/);
  ck.ok(!!m2, 'HTML 有 dlStrokeWidth 范围');
  if (m2) {
    ck.ok(/num\(c\.strokeWidth, 0, 8, DEFAULT_CFG\.strokeWidth\)/.test(dl), '描边范围与 HTML 一致 (' + m2[1] + '-' + m2[2] + ')');
  }
  // 字体白名单与 select 的 option 必须一致
  const fopts = [...html.matchAll(/<option value="([^"]*)"/g)].map((x) => x[1]);
  const wlist = dl.slice(dl.indexOf('const FONT_CHOICES'), dl.indexOf('const HEX_COLOR'));
  ck.ok(fopts.length > 0, 'HTML 有字体选项');
  for (const o of fopts) {
    ck.ok(wlist.includes('"' + o + '"') || o === '', '白名单含字体选项: ' + (o || '(空)'));
  }
  // 主窗的副本白名单也要一致
  const mw = app.slice(app.indexOf('const DL_FONT_CHOICES'), app.indexOf('function sanitizeDlConfig('));
  for (const o of fopts) {
    ck.ok(mw.includes('"' + o + '"') || o === '', '主窗白名单含: ' + (o || '(空)'));
  }
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
