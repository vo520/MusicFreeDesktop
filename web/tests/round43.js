/* 第43轮：HTML 入口 CDN 缓存与静态资源版本自检验证 */
'use strict';
const crypto = require('crypto');
const { openPage, closeTarget, waitFor, sleep, Checks, collectErrors, resetState} = require('./cdp-lib');
const LOCAL = 'http://127.0.0.1:8080';
const PUB = 'https://music.ytn520.top';
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 12);
async function get(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  return { r, text: await r.text() };
}
(async () => {
  const ck = new Checks('第43轮 CDN 缓存与版本自检');
  const keys = ['app', 'style', 'hls', 'ver', 'lyricjs', 'lyriccss', 'mini', 'minicss'];
  const lv = JSON.parse((await get(LOCAL + '/api/version')).text);
  const pv = JSON.parse((await get(PUB + '/api/version')).text);
  ck.ok(lv.version === pv.version && lv.appJs === pv.appJs, '本地/公网 version 一致', `${lv.version} ${lv.appJs} / ${pv.version} ${pv.appJs}`);

  for (const k of keys) {
    try {
      const [l, p] = await Promise.all([get(`${LOCAL}/api/static/${k}`), get(`${PUB}/api/static/${k}`)]);
      const hl = hash(l.text), hp = hash(p.text);
      ck.ok(l.r.status === 200 && hl === hp, `静态资源 ${k} 本地/公网一致`, `${l.r.status}/${p.r.status} ${hl}/${hp}`);
      if (k === 'app') {
        ck.ok(/no-store/.test(l.r.headers.get('cache-control') || ''), 'app 响应 Cache-Control no-store', l.r.headers.get('cache-control'));
        ck.ok(/no-store/.test(p.r.headers.get('cdn-cache-control') || p.r.headers.get('cache-control') || ''), '公网 CDN-Cache-Control no-store', p.r.headers.get('cdn-cache-control'));
      }
    } catch (e) { ck.ok(false, `静态资源 ${k} 可访问`, e.message); }
  }

  // HTML 改写：即使入口被 CDN 缓存，JS/CSS 也必须指向无缓存通道
  const [lh, ph] = await Promise.all([get(LOCAL + '/'), get(PUB + '/')]);
  for (const [name, html] of [['本地', lh.text], ['公网', ph.text]]) {
    ck.ok(/src="\/api\/static\/app"/.test(html) && /href="\/api\/static\/style"/.test(html), `${name} HTML 资源走 /api/static`, '');
    ck.ok(!/(?:src|href)="(?:app\.js|style\.css|hls\.min\.js)"/.test(html), `${name} HTML 无裸资源引用`, '');
    ck.ok(/window\.__MF_VER__="/.test(html), `${name} HTML 注入版本号`, '');
    ck.ok(/src="\/api\/static\/ver"/.test(html), `${name} HTML 加载独立自检脚本`, '');
  }
  // 带 cache-busting 参数的入口仍走同一改写逻辑
  const bust = await get(LOCAL + '/?_r=' + Date.now());
  ck.ok(/src="\/api\/static\/app"/.test(bust.text), 'cache-busting 入口仍指向无缓存通道', '');

  // 浏览器实测：自检脚本不应造成无限刷新
  const { cdp, target } = await openPage(PUB + '/');
  const errs = collectErrors(cdp);
  try {
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 15000);
    const st = await cdp.evaluate(`JSON.stringify({ver:window.__MF_VER__, checked:sessionStorage.getItem('mf_ver_checked'), href:location.href, scripts:[...document.scripts].map(s=>s.src).filter(Boolean).map(s=>s.replace(location.origin,''))})`);
    const o = JSON.parse(st);
    ck.ok(o.ver === pv.version, '浏览器内版本号与服务端一致', `${o.ver} / ${pv.version}`);
    ck.ok(o.checked === '1', '自检脚本已标记版本一致', String(o.checked));
    ck.ok(o.scripts.some((s) => s === '/api/static/app') && o.scripts.some((s) => s === '/api/static/ver'), '浏览器实际加载无缓存通道', JSON.stringify(o.scripts));
    await sleep(2500);
    ck.ok(!/_r=/.test(await cdp.evaluate(`location.href`)), '自检未触发强制刷新（无版本漂移）');
    const real = errs.filter((e) => !/favicon\.ico|net::ERR/i.test(e));
    ck.ok(real.length === 0, '公网页面无 console 错误', real.slice(0, 3).join(' | '));
  } finally { cdp.close(); await closeTarget(target.id); }
  ck.report();
})().catch((e) => { console.error('测试崩溃:', e); process.exitCode = 1; });
