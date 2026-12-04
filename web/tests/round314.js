/* 第314轮：本地音乐 blob URL 的生命周期（创建与释放） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第314轮 本地 blob URL 生命周期');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // 创建
  ck.ok(/URL\.createObjectURL\(t\.blob\)/.test(app), '按需创建 blob URL');
  ck.ok(/localObjectUrls\[song\.id\]/.test(app), '缓存 blob URL');
  // 命中缓存不重复创建
  const s = app.indexOf('async function localPlayUrl(');
  const seg = app.slice(s, s + 600);
  ck.ok(/if \(localObjectUrls\[song\.id\]\) return localObjectUrls\[song\.id\]/.test(seg), '命中缓存直接返回');
  // 释放
  ck.ok(/URL\.revokeObjectURL\(localObjectUrls\[key\]\)/.test(app), '删除时释放 blob URL');
  ck.ok(/delete localObjectUrls\[key\]/.test(app), '删除缓存项');
  // 文件不存在时报错
  ck.ok(/if \(!t \|\| !t\.blob\) throw new Error/.test(seg), '文件缺失时抛错');
  // 切歌时也要释放旧的 blob URL，否则内存泄漏（只增不减）
  const lu = app.slice(app.indexOf('async function localPlayUrl('), app.indexOf('async function localPlayUrl(') + 900);
  ck.ok(/URL\.revokeObjectURL\(localObjectUrls\[k\]\)/.test(lu), '换歌时释放旧 blob URL');
  ck.ok(/delete localObjectUrls\[k\]/.test(lu), '释放后清缓存项');
  ck.ok(/k === song\.id/.test(lu), '不释放正在用的那首');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
