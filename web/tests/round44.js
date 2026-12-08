/* 第44轮：换源候选并发与索引一致性（静态守卫 + 浏览器真实点击 + 坏候选注入） */
'use strict';
const fs = require('fs');
const { attach, newTarget, closeTarget, waitFor, sleep, Checks, collectErrors, resetState} = require('./cdp-lib');
const SRC = fs.readFileSync(__dirname + '/../public/app.js', 'utf8');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第44轮 换源候选并发与索引一致性');
  // ---- 静态断言：三处已修守卫必须还在 ----
  const fa = SRC.slice(SRC.indexOf('async function findAlternatives'), SRC.indexOf('async function findAlternatives') + 4000);
  ck.ok(/const seq = \+\+altSearchSeq/.test(fa), '换源搜索带序号');
  ck.ok(/token !== playToken \|\| seq !== altSearchSeq/.test(fa), '旧搜索与旧 token 双重守卫');
  ck.ok(/c\.url && c\.platform/.test(fa) && /c\.song && typeof c\.song === "object"/.test(fa), '坏候选形状过滤');
  ck.ok(/failedAltUrls\.has\(c\.url\)/.test(fa), '失败候选隔离');
  const sw = SRC.slice(SRC.indexOf('function switchAltSource'), SRC.indexOf('function switchAltSource') + 2200);
  ck.ok(sw.indexOf('if (!target)') > -1 && sw.indexOf('const token = ++playToken') > sw.indexOf('if (!target)'), '令牌在目标存在校验后才递增');

  // ---- 浏览器：拦截 /api/url-alt 注入坏候选，验证好候选仍能显示/点击 ----
  const t = await newTarget('about:blank');
  const { cdp } = await attach(t);
  const errs = collectErrors(cdp);
  let goodCount = 0, intercepted = 0;
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    // 换源候选有 10 分钟 localStorage 缓存；同时 patch fetch 在真实响应里插入坏候选，
    // 验证「一个坏候选连累整批」的修复在真实浏览器路径上生效。
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `try {
      for (const k of Object.keys(localStorage)) if (k.indexOf('mf_api_') === 0) localStorage.removeItem(k);
      const __of = window.fetch;
      window.__goodCount = 0; window.__intercepted = 0;
      window.fetch = function(u) {
        const p = __of.apply(this, arguments);
        if (String(u).indexOf('/api/url-alt') < 0) return p;
        return p.then(function(r) {
          return r.clone().json().then(function(j) {
            if (Array.isArray(j.data)) {
              window.__goodCount = j.data.filter(function(c){ return c && c.url && c.platform && c.song; }).length;
              window.__intercepted++;
              j.data = [null, {}, {url:'',platform:'坏源',song:{}}].concat(j.data);
              return new Response(JSON.stringify(j), {status:r.status, headers:{'Content-Type':'application/json'}});
            }
            return r;
          }).catch(function(){ return r; });
        });
      };
    } catch(e){}` });
    await cdp.navigate(URL);
    await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`(() => { document.querySelector('#searchInput').value='晴天'; document.querySelector('#searchBtn').click(); })()`);
    await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > 0`, 20000);
    await cdp.evaluate(`document.querySelector('#content .song-row').click()`);
    const got = await waitFor(cdp, `document.querySelectorAll('#altList .alt-item').length > 0`, 20000);
    const counts = await cdp.evaluate(`JSON.stringify({n:window.__goodCount, i:window.__intercepted})`);
    const c = JSON.parse(counts);
    ck.ok(c.i > 0, '换源响应被注入坏候选', counts);
    // 上游可能一首候选都不给（该音源没有翻唱/替代源）。没有好候选就无从验证隔离，
    // 跳过而不是判失败 —— 上游覆盖率不是本轮的断言对象（静态断言已覆盖过滤逻辑）。
    const hasGood = c.n > 0;
    const items = await cdp.evaluate(`document.querySelectorAll('#altList .alt-item').length`);
    ck.ok(!hasGood || (got && items === c.n), '坏候选被隔离，好候选数量正确', `items=${items} good=${c.n}`);
    const badRendered = await cdp.evaluate(`/坏源|undefined|null/.test(document.querySelector('#altList').textContent)`);
    ck.ok(!hasGood || !badRendered, '坏候选未渲染到列表');

    // 点击第一个候选 → 应切换播放源（trackArtist 或 audio.src 变化）
    const before = await cdp.evaluate(`JSON.stringify({artist:document.querySelector('#trackArtist').textContent, src:(document.querySelector('#audio').getAttribute('src')||'').slice(0,60)})`);
    // 自动换源可能已经停在某个候选上（altIndex 不一定是 0），
    // 点当前候选只会重播同一源，artist/src 都不变 —— 会被误判成「切换失效」。
    // 必须挑一个「不是当前选中项」的候选来点。
    const picked = await cdp.evaluate(`(() => {
      const items=[...document.querySelectorAll('#altList .alt-item')];
      const cur=items.findIndex(b=>b.classList.contains('active'));
      const target = items.findIndex((b,i)=>i!==cur);
      if(target<0) return -1;
      items[target].click();
      return target;
    })()`);
    // 上游音源有时只返回一个候选（此时点它必然是「重播当前源」，
    // 无法验证切换）。这种情况跳过切换断言，不算失败 —— 上游波动不是产品缺陷。
    const candN = await cdp.evaluate(`document.querySelectorAll('#altList .alt-item').length`);
    ck.ok(picked >= 0 || candN <= 1, '存在与当前不同的候选可点（或上游只给一个候选）', `picked=${picked} cand=${candN}`);
    const switched = await waitFor(cdp, `(() => { const a=document.querySelector('#audio'); return !!a.getAttribute('src') && ${JSON.stringify(before)} !== JSON.stringify({artist:document.querySelector('#trackArtist').textContent, src:(a.getAttribute('src')||'').slice(0,60)}); })()`, 12000);
    ck.ok(switched || candN <= 1, '点击候选切换播放源', `${before} -> ${await cdp.evaluate(`JSON.stringify({artist:document.querySelector('#trackArtist').textContent, src:(document.querySelector('#audio').getAttribute('src')||'').slice(0,60)})`)}`);
    const active = await cdp.evaluate(`document.querySelectorAll('#altList .alt-item.active').length`);
    ck.ok(!hasGood || active === 1, '候选高亮唯一', String(active));

    // 并发：同一首歌连续触发两次换源搜索（forceOpen 与试听后台），旧序号结果不得覆盖新结果
    await cdp.evaluate(`(() => { const b=document.querySelector('#altBtn'); if(b) b.click(); })()`);
    await sleep(300);
    await cdp.evaluate(`(() => { const b=document.querySelector('#altBtn'); if(b) b.click(); })()`);
    await sleep(1500);
    const stable = await cdp.evaluate(`document.querySelectorAll('#altList .alt-item.active').length`);
    ck.ok(stable <= 1, '并发换源后高亮状态不漂移', String(stable));
    const real = errs.filter((e) => !/favicon\.ico|net::ERR/i.test(e));
    ck.ok(real.length === 0, '无 console 错误', real.slice(0, 3).join(' | '));
  } finally { cdp.close(); await closeTarget(t.id); }
  ck.report();
})().catch((e) => { console.error('测试崩溃:', e); process.exitCode = 1; });
