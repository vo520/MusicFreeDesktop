/* 第317轮：导入的音频类型过滤 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第317轮 导入类型过滤');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function importLocalFiles(');
  const seg = app.slice(s, s + 900);
  ck.ok(/f\.type\.startsWith\("audio\/"\)/.test(seg), '接受 audio/* MIME');
  ck.ok(/mp3\|m4a\|flac\|wav\|ogg\|aac/.test(seg), '接受常见音频扩展名');
  ck.ok(/没有可导入的音频文件/.test(seg), '无可导入文件时给出提示');
  ck.ok(/当前浏览器不支持本地文件存储/.test(seg), '不支持 IndexedDB 时给出提示');
  // 过滤后要判空
  ck.ok(/if \(!list\.length\) return toast/.test(seg), '过滤后为空则提示');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
