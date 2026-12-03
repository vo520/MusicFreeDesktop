/* 第245轮：本批与前几批改动的整体回归 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第245轮 整体回归');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

  // 第24批：插件刷新
  ck.ok(/pluginRefreshBtn/.test(app), '插件刷新按钮仍在');
  ck.ok(/api\("\/api\/plugins", undefined, \{ fresh: true \}\)/.test(app), 'fresh 拉取仍在');
  // 第24批：备份形状
  ck.ok(/BACKUP_SHAPE/.test(app), '备份形状校验仍在');
  // 第23批：音质回退
  ck.ok(/function getQualityOrder\(/.test(app), 'getQualityOrder 仍在');
  // 第23批：歌词语义
  ck.ok(/if \(!r\.lyric && r\.error\)/.test(app), '歌词失败态仍在');
  // 第22批：CORS / 静态
  ck.ok(/sameOrigin/.test(src), 'CORS host 判据仍在');
  ck.ok(!/max-age=31536000, immutable/.test(src), '直访不标 immutable 仍在');
  // 第21批：R2 白名单 / _allFailed
  ck.ok(/!data\._allFailed/.test(src), '_allFailed 拒收仍在');
  // 第20批：缓存头
  ck.ok(/res\.setHeader\("Cache-Control", cacheable \? "public, max-age=600" : "no-store"\)/.test(src), '缓存头分流仍在');
  // 服务可用
  const v = await (await fetch(BASE + '/api/version')).json();
  ck.ok(/^[a-f0-9]{8}-/.test(v.version), '服务正常', v.version);
  const pl = await (await fetch(BASE + '/api/plugins')).json();
  ck.ok(Array.isArray(pl.plugins) && pl.plugins.length > 0, '插件接口正常');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
