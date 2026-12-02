/* 第49轮：XSS / SSRF 输入边界再审计（新增代码路径） */
'use strict';
const fs = require('fs');
const { openPage, closeTarget, waitFor, sleep, Checks, collectErrors, resetState} = require('./cdp-lib');
const APP = fs.readFileSync(__dirname + '/../public/app.js', 'utf8');
const SRV = fs.readFileSync(__dirname + '/../server.js', 'utf8');
const BASE = 'http://127.0.0.1:8080';

(async () => {
  const ck = new Checks('第49轮 XSS/SSRF 安全边界');
  // ---- 静态：纵深防御必须仍在 ----
  ck.ok(/function escUrl\(u\)[\s\S]{0,600}java\\tscript|去空白与控制字符/.test(APP), 'escUrl 去空白与控制字符');
  ck.ok(/\/\^\(javascript\|vbscript\|file\):\//.test(APP), 'escUrl 挡伪协议');
  ck.ok(/\^data:image/.test(APP), 'escUrl 只放行图片 data:');
  ck.ok(/k === "__proto__"/.test(SRV) && /function keepPluginFields/.test(SRV), '插件私有字段保留但过滤 __proto__');
  ck.ok(/const safeItems = \(arr\) => \(Array\.isArray\(arr\) \? arr : \[\]\)\.filter\(\(x\) => x && typeof x === "object"\)/.test(SRV), '服务端元素级形状校验');
  ck.ok(/isPrivateAddress\(u\.hostname\)/.test(SRV) && /lookup: safeLookup/.test(SRV), '代理前私网 + DNS rebinding 双重校验');
  ck.ok(/isPrivateAddress\(next\.hostname\)/.test(SRV), '重定向链二次校验');
  ck.ok(/h\.endsWith\("\." \+ domain\)/.test(SRV), '白名单域名用一级后缀精确匹配');

  // ---- 动态：代理恶意 URL 必须被拒 ----
  const attacks = [
    'javascript:alert(1)', 'file:///etc/passwd', 'http://127.0.0.1:8080/',
    'http://169.254.169.254/latest/meta-data/', 'http://[::1]:8080/',
    'http://localhost:8080/', 'https://example.com.evil.com/',
  ];
  const results = [];
  for (const u of attacks) {
    const r = await fetch(BASE + '/api/proxy?url=' + encodeURIComponent(u), { signal: AbortSignal.timeout(8000) });
    results.push({ u, s: r.status, body: (await r.text()).slice(0, 60) });
  }
  ck.ok(results.every((x) => x.s >= 400 && x.s < 500), '恶意代理 URL 全部拒绝', JSON.stringify(results.map((x) => [x.u.slice(0, 25), x.s])));

  // ---- 动态：浏览器内注入恶意数据，验证 DOM 转义与伪协议过滤 ----
  const { cdp, target } = await openPage(BASE);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    const xss = await cdp.evaluate(`(() => {
      window.__xssFired = false;
      window.__xssProbe = () => { window.__xssFired = true; };
      const evil = '<img src=x onerror="window.__xssProbe()"><script>window.__xssProbe()<\\/script>';
      const payload = JSON.stringify([{platform:'Z·网易云', id:'evil', title:evil, artist:evil, artwork:'javascript:alert(1)', duration:1}]);
      localStorage.setItem('mf_favorites', payload);
      // 校验纯函数（从 UI 间接验证：收藏页渲染后不得出现可执行节点）
      document.querySelector('.nav-item[data-view="favorites"]').click();
      return true;
    })()`);
    await sleep(600);
    const dom = await cdp.evaluate(`JSON.stringify({
      fired: window.__xssFired,
      imgOnerror: document.querySelectorAll('#content img[onerror]').length,
      scriptNodes: document.querySelectorAll('#content script').length,
      jsSrc: [...document.querySelectorAll('#content img')].some(i=>/^javascript:/i.test(i.getAttribute('src')||'')),
      text: document.querySelector('#content').textContent.slice(0, 120)
    })`);
    const d = JSON.parse(dom);
    ck.ok(xss && !d.fired && d.scriptNodes === 0, '恶意歌曲名不触发脚本执行', dom);
    ck.ok(!d.jsSrc, '伪协议 artwork 未进入 img src', dom);

    // 关联歌词弹窗标题也要转义
    await cdp.evaluate(`(() => { const r=document.querySelector('#content .song-row');
      if(!r) return;
      r.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:100,clientY:100}));
      const b=[...document.querySelectorAll('#ctxMenu button')].find(x=>/详情/.test(x.textContent)); if(b) b.click();
    })()`);
    await sleep(250);
    const detail = await cdp.evaluate(`JSON.stringify({
      html: document.querySelector('#detailTitle').innerHTML.slice(0, 200),
      scripts: document.querySelectorAll('#detailBackdrop script').length
    })`);
    const dd = JSON.parse(detail);
    ck.ok(dd.scripts === 0 && !/<img/i.test(dd.html), '歌曲详情 DOM 转义', detail);

    const real = errs.filter((e) => !/favicon\.ico|net::ERR/i.test(e));
    ck.ok(real.length === 0, '无 console 错误', real.slice(0, 3).join(' | '));
  } finally { cdp.close(); await closeTarget(target.id); }
  ck.report();
})().catch((e) => { console.error('测试崩溃:', e); process.exitCode = 1; });
