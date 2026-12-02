/* 第48轮：移动端视口与可访问性真实回归 */
'use strict';
const fs = require('fs');
const CSS = fs.readFileSync(__dirname + '/../public/style.css', 'utf8');
const { openPage, closeTarget, waitFor, sleep, Checks, collectErrors, resetState} = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080/';

const CONTRAST_FN = `
function __lum(c){ const m=c.match(/[\\d.]+/g); if(!m||m.length<3)return null;
  const [r,g,b]=m.slice(0,3).map(Number).map(v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)});
  return 0.2126*r+0.7152*g+0.0722*b; }
function __norm(c){ const d=document.createElement('div'); d.style.color=c; document.body.appendChild(d);
  const v=getComputedStyle(d).color; d.remove(); return v; }
function __bg(el){
  // 侧栏用的是 gradient（backgroundColor 为 transparent），不能用页面 --bg 当底色
  if (el.closest && el.closest('.sidebar')) {
    const sb=getComputedStyle(document.documentElement).getPropertyValue('--sidebar').trim();
    if (sb) return __norm(sb);
  }
  let n=el; while(n){ const c=getComputedStyle(n).backgroundColor;
  if(c && !/rgba\\(0, 0, 0, 0\\)|transparent/.test(c)) return c; n=n.parentElement; }
  // 页面底色来自 --bg 变量而非元素 backgroundColor；dark 主题下硬编码白色会误报低对比度
  const v=getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  return __norm(v || '#ffffff'); }
function __ratio(el){ const a=__lum(getComputedStyle(el).color), b=__lum(__bg(el));
  if(a===null||b===null)return null; const hi=Math.max(a,b), lo=Math.min(a,b); return (hi+0.05)/(lo+0.05); }
`;

(async () => {
  const ck = new Checks('第48轮 移动端与无障碍');
  const { cdp, target } = await openPage(BASE);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    // 折叠组状态会影响歌曲行的可见性（[hidden] → rect 全 0），先归零再测
    await cdp.evaluate(`localStorage.removeItem('mf_collapsed_groups')`);
    await cdp.navigate(BASE); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    // ---- 桌面：基础无障碍约定 ----
    ck.ok(await cdp.evaluate(`document.querySelector('meta[name=viewport]').content.includes('viewport-fit=cover')`), 'viewport-fit=cover');
    ck.ok(await cdp.evaluate(`(() => { const a=document.querySelector('#audio'); return a.hasAttribute('playsinline') && a.hasAttribute('webkit-playsinline'); })()`), 'audio 双 playsinline');
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('.toplist-source'), ':focus-visible').outlineStyle !== 'none'`), 'toplist-source 焦点环未被吃掉');
    ck.ok(await cdp.evaluate(`(() => { const p=document.querySelector('#lyricPanel'); p.classList.add('open');
      const v=getComputedStyle(p).visibility; p.classList.remove('open'); return v; })()`) === 'visible', '歌词面板打开时可见');
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#lyricPanel')).visibility === 'hidden'`), '歌词面板关闭时退出焦点序列');
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#queuePanel')).visibility === 'hidden'`), '队列面板关闭时退出焦点序列');
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#sidebarScrim')).visibility !== 'visible' || !document.querySelector('#sidebarScrim').classList.contains('show')`), '移动端遮罩默认不拦截');

    // 对比度（WCAG AA 正文 ≥4.5）
    const contrast = await cdp.evaluate(CONTRAST_FN + `(() => {
      // 选中态导航用 gradient 背景，纯色对比度算法读不到；测未选中态才是真正的灰色文本风险
      const sels=['.view-title','.nav-item:not(.active)','.track-title','.track-artist','.section-title','.sidebar-footer','.search-tab','.time-info'];
      return sels.map(s=>{ const e=document.querySelector(s); return {s, r:e?__ratio(e):null}; });
    })()`, { timeout: 10000 });
    const bad = contrast.filter((x) => x.r !== null && x.r < 4.5);
    ck.ok(bad.length === 0, '关键文本对比度 ≥4.5', JSON.stringify(bad));

    // ---- 手机视口 ----
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await sleep(500);
    const layout = await cdp.evaluate(`JSON.stringify({
      w: innerWidth, sw: document.documentElement.scrollWidth,
      player: !!document.querySelector('#player'), menu: getComputedStyle(document.querySelector('#menuBtn')).display,
      sidebar: getComputedStyle(document.querySelector('#sidebar')).transform
    })`);
    const lo = JSON.parse(layout);
    ck.ok(lo.sw <= lo.w + 2, '手机视口无横向溢出', layout);
    ck.ok(lo.menu !== 'none', '移动端菜单按钮可见', layout);
    // headless 无刘海，env() 计算值为 0px；只能在源码层验证定义是否齐全
    ck.ok(/--safe-bottom:\s*env\(safe-area-inset-bottom, 0px\)/.test(CSS)
      && /--player-total:\s*calc\(var\(--player-h\) \+ var\(--safe-bottom\)\)/.test(CSS), '底部播放器考虑安全区');

    // 侧栏开合：关闭时必须 visibility:hidden，不能只 transform 移走
    await cdp.evaluate(`document.querySelector('#menuBtn').click()`);
    await sleep(300);
    const opened = await cdp.evaluate(`JSON.stringify({open:document.querySelector('#sidebar').classList.contains('open'), vis:getComputedStyle(document.querySelector('#sidebar')).visibility})`);
    ck.ok(JSON.parse(opened).open && JSON.parse(opened).vis === 'visible', '移动端侧栏可打开', opened);
    await cdp.evaluate(`document.querySelector('#sidebarScrim').click()`);
    await sleep(400);
    const closed = await cdp.evaluate(`JSON.stringify({open:document.querySelector('#sidebar').classList.contains('open'), vis:getComputedStyle(document.querySelector('#sidebar')).visibility})`);
    ck.ok(!JSON.parse(closed).open && JSON.parse(closed).vis === 'hidden', '侧栏关闭后退出焦点序列', closed);

    // 触摸目标 ≥40px（导航项）
    const small = await cdp.evaluate(`[...document.querySelectorAll('.nav-item')].filter(b=>b.getBoundingClientRect().height<40).map(b=>b.textContent.trim()).slice(0,5)`);
    ck.ok(small.length === 0, '导航项触摸目标 ≥40px', JSON.stringify(small));

    // 搜索与播放行在手机视口仍可点
    await cdp.evaluate(`(() => { document.querySelector('#searchInput').value='晴天'; document.querySelector('#searchBtn').click(); })()`);
    const got = await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > 0`, 20000);
    ck.ok(got, '手机视口搜索可用');
    const rowRect = await cdp.evaluate(`(() => { const r=document.querySelector('#content .song-row').getBoundingClientRect(); return JSON.stringify({w:r.width,h:r.height,top:r.top}); })()`);
    ck.ok(JSON.parse(rowRect).w > 200, '歌曲行在手机视口有合理宽度', rowRect);

    const real = errs.filter((e) => !/favicon\.ico|net::ERR/i.test(e));
    ck.ok(real.length === 0, '无 console 错误', real.slice(0, 3).join(' | '));
  } finally {
    await cdp.send('Emulation.clearDeviceMetricsOverride').catch(() => {});
    ck.report(); cdp.close(); await closeTarget(target.id);
  }
})().catch((e) => { console.error('测试崩溃:', e); process.exitCode = 1; });
