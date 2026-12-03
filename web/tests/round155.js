/* 第159轮：静态资源通道与版本自检 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';
const PUB = path.join(__dirname, '..', 'public');

async function get(p) {
  const r = await fetch(BASE + p);
  const text = await r.text();
  return { status: r.status, text, headers: r.headers, buf: Buffer.from(text) };
}

(async () => {
  const ck = new Checks('第159轮 静态资源与版本');

  // 1) 静态资源通道：只接受白名单 key
  const appjs = await get('/api/static/app');
  ck.ok(appjs.status === 200, 'app 可取', String(appjs.status));
  ck.ok(/no-store/.test(appjs.headers.get('cache-control') || ''), '静态通道 no-store', appjs.headers.get('cache-control'));

  const unknown = await get('/api/static/notexist');
  ck.ok(unknown.status === 404, '未知 key 返回 404', String(unknown.status));

  // 2) 不能通过 key 穿越目录
  for (const k of ['..%2Fapp.js', 'app.js', 'lyricjs/../../server.js']) {
    const r = await get('/api/static/' + k);
    ck.ok(r.status === 404 || r.status === 403, `key「${k}」被拒`, String(r.status));
  }

  // 3) 内容与源文件一致（版本自检的前提）
  const localApp = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
  const localCss = fs.readFileSync(path.join(PUB, 'style.css'), 'utf8');
  ck.ok(appjs.text === localApp, 'app 内容与源文件一致', `${appjs.text.length} vs ${localApp.length}`);
  const css = await get('/api/static/style');
  ck.ok(css.text === localCss, 'style 内容与源文件一致', `${css.text.length} vs ${localCss.length}`);

  // 4) version 的哈希必须等于源文件内容的哈希（md5 前 8 位）
  const ver = await get('/api/version');
  const v = JSON.parse(ver.text);
  const h = (s) => crypto.createHash('md5').update(s).digest('hex').slice(0, 8);
  ck.ok(v.appJs === h(localApp), 'version.appJs 等于 app.js 内容哈希', `${v.appJs} vs ${h(localApp)}`);
  ck.ok(v.styleCss === h(localCss), 'version.styleCss 等于 style.css 内容哈希', `${v.styleCss} vs ${h(localCss)}`);

  // 5) version 接口自身不缓存
  ck.ok(/no-store/.test(ver.headers.get('cache-control') || ''), 'version 接口 no-store', ver.headers.get('cache-control'));

  // 6) 歌词窗/迷你窗页面可用且引用走 /api/static
  const lw = await get('/api/lyric-window');
  ck.ok(lw.status === 200, '歌词窗页面可取', String(lw.status));
  ck.ok(lw.text.includes('/api/static/lyricjs'), '歌词窗 JS 走无缓存通道');
  ck.ok(lw.text.includes('/api/static/lyriccss'), '歌词窗 CSS 走无缓存通道');
  ck.ok(!/["']desktop-lyric\.js["']/.test(lw.text), '歌词窗不再直引 desktop-lyric.js');

  const mw = await get('/api/mini-window');
  ck.ok(mw.status === 200, '迷你窗页面可取', String(mw.status));
  ck.ok(mw.text.includes('/api/static/mini'), '迷你窗资源走无缓存通道');

  // 7) 歌词窗引用的 JS 内容也要一致
  const ljs = await get('/api/static/lyricjs');
  ck.ok(ljs.status === 200, '歌词窗 JS 可取', String(ljs.status));
  ck.ok(ljs.text === fs.readFileSync(path.join(PUB, 'desktop-lyric.js'), 'utf8'), '歌词窗 JS 内容一致');

  // 8) 首页 HTML 引用被改写成 /api/static/*
  const home = await get('/');
  ck.ok(home.status === 200, '首页可取', String(home.status));
  ck.ok(home.text.includes('/api/static/app"') || home.text.includes("/api/static/app'"), '首页 app.js 走无缓存通道');
  ck.ok(home.text.includes('/api/static/style"') || home.text.includes("/api/static/style'"), '首页 style.css 走无缓存通道');
  ck.ok(!/src=["']app\.js["']/.test(home.text), '首页不再直引 app.js');

  // 9) 首页含版本自检注入
  ck.ok(/__MF_VER__/.test(home.text), '首页注入 __MF_VER__ 版本标记');

  process.exit(ck.report() ? 0 : 1);
})();
