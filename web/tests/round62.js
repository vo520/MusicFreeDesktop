/* 第62轮：桌面歌词窗口深度对齐——配置项逐项实测 + 渲染键边界 */
'use strict';
const { attach, newTarget, closeTarget, waitFor, sleep, Checks, collectErrors, resetState} = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080/';
const PATCH = `
window.__opened = [];
const __oo = window.open;
window.open = function(u){ window.__opened.push(String(u)); return {closed:false, focus(){}, close(){this.closed=true;}}; };
`;
const sendState = (title, lines, active) => `(() => {
  const from = new URLSearchParams(location.search).get('from');
  const ch = new BroadcastChannel('musicfree-desktop-lyric');
  ch.postMessage({type:'state', from, title:${JSON.stringify(title)}, artist:'测试歌手',
    lines:${JSON.stringify(lines)}, active:${active}, playing:true});
  ch.close();
})()`;

(async () => {
  const ck = new Checks('第62轮 桌面歌词深度对齐');
  const t = await newTarget('about:blank');
  const { cdp } = await attach(t);
  const errs = collectErrors(cdp);
  let lyricTarget = null, dl = null;
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: PATCH });
    await cdp.navigate(BASE); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 打开歌词窗口
    await cdp.evaluate(`document.querySelector('#openDesktopLyric').click()`);
    await sleep(200);
    const opened = await cdp.evaluate(`window.__opened`);
    ck.ok(opened.length === 1 && opened[0].includes('/api/lyric-window?from='), '歌词窗口打开且带归属', JSON.stringify(opened));
    lyricTarget = await newTarget(new URL(opened[0], BASE).href);
    const attached = await attach(lyricTarget);
    dl = attached.cdp;
    await dl.waitReady(400);
    const dlErrs = collectErrors(dl);

    // 1. 配置项与桌面端一致：字号范围、字体选项、颜色控件
    const controls = await dl.evaluate(`JSON.stringify({
      size: {min:document.querySelector('#dlSize').min,max:document.querySelector('#dlSize').max,step:document.querySelector('#dlSize').step},
      fonts: [...document.querySelector('#dlFont').options].map(o=>o.value),
      color: document.querySelector('#dlColor').type,
      stroke: document.querySelector('#dlStroke').type,
      sw: {min:document.querySelector('#dlStrokeWidth').min,max:document.querySelector('#dlStrokeWidth').max},
      lock: !!document.querySelector('#dlLock')
    })`);
    const c = JSON.parse(controls);
    ck.ok(c.size.min === '16' && c.size.max === '80', '字号范围 16–80 对齐桌面端', controls);
    ck.ok(c.fonts.length === 6 && c.fonts[0] === '', '字体选项 6 项与桌面端一致', controls);
    ck.ok(c.color === 'color' && c.stroke === 'color', '文字/描边均为取色器', controls);
    ck.ok(c.sw.min === '0' && c.sw.max === '8', '描边宽度 0–8', controls);

    // 2. 逐项修改并验证 CSS 变量 + 持久化
    const setInput = (id, value) => `(() => { const e=document.querySelector('#${id}'); e.value=${JSON.stringify(value)}; e.dispatchEvent(new Event('input',{bubbles:true})); })()`;
    await dl.evaluate(setInput('dlSize', '64'));
    await dl.evaluate(setInput('dlFont', 'KaiTi, serif'));
    await dl.evaluate(setInput('dlColor', '#ff0000'));
    await dl.evaluate(setInput('dlStroke', '#00ff00'));
    await dl.evaluate(setInput('dlStrokeWidth', '0'));
    await sleep(300);
    const applied = JSON.parse(await dl.evaluate(`JSON.stringify({
      size: getComputedStyle(document.documentElement).getPropertyValue('--dl-size').trim(),
      font: getComputedStyle(document.documentElement).getPropertyValue('--dl-font').trim(),
      color: getComputedStyle(document.documentElement).getPropertyValue('--dl-color').trim(),
      stroke: getComputedStyle(document.documentElement).getPropertyValue('--dl-stroke').trim(),
      sw: getComputedStyle(document.documentElement).getPropertyValue('--dl-sw').trim(),
      cfg: JSON.parse(localStorage.getItem('mf_dl_config')||'{}')
    })`));
    ck.ok(applied.size === '64px' && applied.cfg.size === 64, '字号修改即时生效并持久化', JSON.stringify(applied));
    ck.ok(applied.font === 'KaiTi, serif', '字体修改即时生效', applied.font);
    ck.ok(applied.color === '#ff0000' && applied.stroke === '#00ff00', '颜色修改即时生效', JSON.stringify(applied));
    ck.ok(applied.sw === '0px' && applied.cfg.strokeWidth === 0, '描边宽度 0 边界生效', JSON.stringify(applied));

    // 3. 歌词窗口改配置 → 主窗口收到并写回（跨窗口一致）
    await sleep(250);
    const mainCfg = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_dl_config')||'{}')`);
    ck.ok(mainCfg.size === 64 && mainCfg.color === '#ff0000', '主窗口收到歌词配置并同步', JSON.stringify(mainCfg));

    // 4. 边界钳制：超范围非法值自愈
    await dl.evaluate(`localStorage.setItem('mf_dl_config', JSON.stringify({size:999,font:' evil ',color:'red',stroke:'rgb(1,2,3)',strokeWidth:-5,locked:'yes'}))`);
    await dl.navigate(new URL(opened[0], BASE).href); await dl.waitReady(400);
    const san = JSON.parse(await dl.evaluate(`JSON.stringify({
      size: getComputedStyle(document.documentElement).getPropertyValue('--dl-size').trim(),
      font: getComputedStyle(document.documentElement).getPropertyValue('--dl-font').trim(),
      color: getComputedStyle(document.documentElement).getPropertyValue('--dl-color').trim(),
      stroke: getComputedStyle(document.documentElement).getPropertyValue('--dl-stroke').trim(),
      sw: getComputedStyle(document.documentElement).getPropertyValue('--dl-sw').trim(),
      locked: document.querySelector('#dlWrap').classList.contains('locked')
    })`));
    ck.ok(san.size === '80px', '超上限字号钳到 80', san.size);
    ck.ok(san.color === '#ffffff' && san.stroke === '#000000', '非法颜色回退默认值', JSON.stringify(san));
    ck.ok(san.sw === '0px' && san.locked === false, '负数描边与非布尔锁定自愈', JSON.stringify(san));
    await dl.evaluate(`localStorage.setItem('mf_dl_config', JSON.stringify({size:1,strokeWidth:99}))`);
    await dl.navigate(new URL(opened[0], BASE).href); await dl.waitReady(400);
    ck.ok(await dl.evaluate(`getComputedStyle(document.documentElement).getPropertyValue('--dl-size').trim()`) === '16px', '低于下限字号钳到 16');
    ck.ok(await dl.evaluate(`getComputedStyle(document.documentElement).getPropertyValue('--dl-sw').trim()`) === '8px', '超上限描边钳到 8');

    // 5. 渲染键边界：同标题、同行数、同进度，仅歌词内容变化（关联歌词场景）
    const a = Array.from({length:10}, (_,i)=>({content:'原歌词 第'+i+'行'}));
    const b = Array.from({length:10}, (_,i)=>({content:'关联歌词 第'+i+'行'}));
    await dl.evaluate(sendState('晴天', a, 0));
    await sleep(200);
    const before = await dl.evaluate(`document.querySelector('#dlCurrent').textContent`);
    ck.ok(before === '原歌词 第0行', '首份歌词渲染', before);
    await dl.evaluate(sendState('晴天', b, 0));
    await sleep(200);
    const after = await dl.evaluate(`document.querySelector('#dlCurrent').textContent`);
    ck.ok(after === '关联歌词 第0行', '同行数换歌词内容仍刷新（关联歌词场景）', `${before} -> ${after}`);

    // 6. 锁定后控制条隐藏
    await dl.evaluate(`document.querySelector('#dlLock').click()`);
    await sleep(200);
    const lock = await dl.evaluate(`JSON.stringify({cls:document.querySelector('#dlWrap').classList.contains('locked'),txt:document.querySelector('#dlLock').textContent,cfg:JSON.parse(localStorage.getItem('mf_dl_config')||'{}').locked})`);
    const lk = JSON.parse(lock);
    ck.ok(lk.cls && lk.txt === '🔒' && lk.cfg === true, '锁定状态三处一致', lock);

    const real = [...errs, ...dlErrs].filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '两个窗口无真实 console 错误', real.slice(0,3).join(' | '));
    ck.report();
  } finally {
    if (dl) dl.close();
    cdp.close();
    if (lyricTarget) await closeTarget(lyricTarget.id);
    await closeTarget(t.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
