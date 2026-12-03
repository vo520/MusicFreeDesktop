/* 第176轮：源码 / 运行副本 / 本地 / 公网四方一致性 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Checks } = require('./cdp-lib');
const SRC = path.join(__dirname, '..');
const DST = '/Users/admin/.musicfree-web';
const LOCAL = process.env.MF_URL || 'http://127.0.0.1:8080';
const PUBLIC = process.env.MF_PUBLIC_URL || 'https://music.ytn520.top';

const md5 = (p) => crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex');

(async () => {
  const ck = new Checks('第176轮 部署一致性');
  for (const rel of ['server.js', 'public/app.js', 'public/style.css', 'public/index.html', 'public/desktop-lyric.js', 'public/mini-window.js']) {
    const a = md5(path.join(SRC, rel));
    const b = md5(path.join(DST, rel));
    ck.ok(a === b, `${rel} 源码与运行副本一致`, `${a.slice(0, 8)} / ${b.slice(0, 8)}`);
  }
  const local = await (await fetch(`${LOCAL}/api/version`)).json();
  const pubRes = await fetch(`${PUBLIC}/api/version`);
  const pub = await pubRes.json();
  ck.ok(local.version === pub.version, '本地与公网 version 一致', `${local.version} / ${pub.version}`);
  ck.ok(local.appJs === pub.appJs, '本地与公网 appJs 哈希一致');
  ck.ok(local.styleCss === pub.styleCss, '本地与公网 css 哈希一致');
  ck.ok(pubRes.headers.get('cf-cache-status') !== 'HIT', '版本入口未被 CDN 缓存', String(pubRes.headers.get('cf-cache-status')));

  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
