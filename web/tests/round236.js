/* 第236轮：本批改动的整体回归 —— 之前几批的修复没被破坏 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第236轮 整体回归');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

  // 上一批：音质回退
  ck.ok(/function getQualityOrder\(/.test(app), 'getQualityOrder 仍在');
  ck.ok(/getQualityOrder\(base, qualityMissingMode\)/.test(app), '接线仍在');
  // 上一批：歌词语义
  ck.ok(/if \(!r\.lyric && r\.error\)/.test(app), '歌词失败态分支仍在');
  // 上上批：CORS 判据
  ck.ok(/sameOrigin/.test(src), 'CORS host 判据仍在');
  // 上上批：静态直访不再 immutable
  ck.ok(!/max-age=31536000, immutable/.test(src), '直访不再标 immutable');
  // 上上批：R2 白名单
  ck.ok(!/"r2\.cloudflarestorage\.com"/.test(src.slice(src.indexOf('const DEFAULT_PROXY_HOSTS'), src.indexOf('function isAllowedProxyHost'))), 'R2 根域不在泛白名单');
  // 上上批：_allFailed
  ck.ok(/!data\._allFailed/.test(src), '_allFailed 拒收仍在');
  // 本批：插件刷新按钮
  ck.ok(/pluginRefreshBtn/.test(app), '插件刷新按钮仍在');
  // 本批：存储健壮
  ck.ok(/return false/.test(src.slice(src.indexOf('function saveStorage'), src.indexOf('const pluginStorage'))), 'saveStorage 返回失败标志');
  // 服务可用
  const v = await (await fetch(BASE + '/api/version')).json();
  ck.ok(/^[a-f0-9]{8}-/.test(v.version), '服务正常', v.version);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
