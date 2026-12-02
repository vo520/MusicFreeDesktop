/* 第63轮：迷你窗口交互深度对齐——伪协议/渲染边界/命令生命周期 */
'use strict';
const { attach, newTarget, closeTarget, waitFor, sleep, Checks, collectErrors, resetState} = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080/';
const PATCH = `
window.__opened = [];
const __oo = window.open;
window.open = function(u){ window.__opened.push(String(u)); return {closed:false, focus(){}, close(){this.closed=true;}}; };
`;
const sendMini = (state) => `(() => {
  const from = new URLSearchParams(location.search).get('from');
  const ch = new BroadcastChannel('musicfree-mini');
  ch.postMessage(Object.assign({type:'state', from}, ${JSON.stringify(state)}));
  ch.close();
})()`;

(async () => {
  const ck = new Checks('第63轮 迷你窗口深度对齐');
  const t = await newTarget('about:blank');
  const { cdp } = await attach(t);
  const errs = collectErrors(cdp);
  let miniTarget = null, mini = null;
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: PATCH });
    await cdp.navigate(BASE); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`(() => { const i=document.querySelector('#searchInput'); i.value='晴天'; document.querySelector('#searchBtn').click(); })()`);
    await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > 0`, 20000);
    await cdp.evaluate(`document.querySelector('#content .song-row').click()`);
    await waitFor(cdp, `document.querySelector('#trackTitleText').textContent !== '未选歌曲'`, 10000);

    // 打开迷你窗口
    await cdp.evaluate(`document.querySelector('#openMini').click()`);
    await sleep(200);
    const opened = await cdp.evaluate(`window.__opened`);
    ck.ok(opened.some(u=>u.includes('/api/mini-window?from=')), '迷你窗口 URL 带归属', JSON.stringify(opened));
    const url = opened.find(u=>u.includes('/api/mini-window'));
    miniTarget = await newTarget(new URL(url, BASE).href);
    const attached = await attach(miniTarget);
    mini = attached.cdp;
    await mini.waitReady(400);
    const miniErrs = collectErrors(mini);

    // 1. 状态渲染
    await mini.evaluate(sendMini({title:'测试歌',artist:'测试歌手',artwork:'',line:'当前歌词行',playing:true,progress:42}));
    await sleep(200);
    const s = JSON.parse(await mini.evaluate(`JSON.stringify({
      line:document.querySelector('#miniLine').textContent,
      play:document.querySelector('#miniPlay').textContent,
      fill:document.querySelector('#miniProgressFill').style.width,
      title:document.title
    })`));
    ck.ok(s.line === '当前歌词行' && s.play === '⏸' && s.fill === '42%' && /测试歌/.test(s.title), '状态四项渲染正确', JSON.stringify(s));

    // 2. 进度钳制：负数与超上限
    await mini.evaluate(sendMini({title:'测试歌',line:'',progress:-20}));
    await sleep(120);
    ck.ok(await mini.evaluate(`document.querySelector('#miniProgressFill').style.width`) === '0%', '负进度钳到 0%');
    await mini.evaluate(sendMini({title:'测试歌',line:'',progress:180}));
    await sleep(120);
    ck.ok(await mini.evaluate(`document.querySelector('#miniProgressFill').style.width`) === '100%', '超上限进度钳到 100%');

    // 3. 伪协议封面不得产生代理请求
    const proxyReqs = [];
    await mini.send('Network.enable');
    mini.on('Network.requestWillBeSent', (p) => { if (/api\/proxy/.test(p.request.url)) proxyReqs.push(p.request.url); });
    await mini.evaluate(sendMini({title:'测试歌',artist:'A',artwork:'javascript:alert(1)',line:'',progress:0}));
    await sleep(500);
    const artSrc = await mini.evaluate(`document.querySelector('#miniArt').getAttribute('src')||''`);
    ck.ok(!/javascript:/i.test(artSrc) && proxyReqs.length === 0, '伪协议封面不生成代理请求', JSON.stringify({artSrc,proxyReqs}));

    // 4. data: 图片封面允许直连
    await mini.evaluate(sendMini({title:'测试歌',artist:'A',artwork:'data:image/png;base64,iVBORw0KGgo=',line:'',progress:0}));
    await sleep(250);
    ck.ok((await mini.evaluate(`document.querySelector('#miniArt').getAttribute('src')||''`)).startsWith('data:image/'), 'data: 封面直连放行');

    // 5. 反向控制：上一首/下一首/播放暂停
    const before = await cdp.evaluate(`document.querySelector('#trackArtist').textContent`);
    await mini.evaluate(`document.querySelector('#miniNext').click()`);
    const switched = await waitFor(cdp, `document.querySelector('#trackArtist').textContent !== ${JSON.stringify(before)}`, 12000);
    ck.ok(switched, '迷你窗口下一首控制主窗口', `${before} -> ${await cdp.evaluate(`document.querySelector('#trackArtist').textContent`)}`);
    // 解析音源时 aria-label 恒为「正在解析音源」，用 click 计数验证控制分发
    await cdp.evaluate(`window.__playClicks=0; document.querySelector('#playBtn').addEventListener('click',()=>window.__playClicks++)`);
    await mini.evaluate(`document.querySelector('#miniPlay').click()`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`window.__playClicks`) === 1, '迷你窗口播放/暂停控制主窗口', String(await cdp.evaluate(`window.__playClicks`)));

    // 6. 双击封面回主窗口（focus 命令，不应报错）
    const reqBefore = proxyReqs.length;
    await mini.evaluate(`document.querySelector('#miniArt').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
    await sleep(150);
    ck.ok(proxyReqs.length === reqBefore, '双击封面不产生额外网络请求', `${reqBefore} -> ${proxyReqs.length}`);

    // 7. 重复打开聚焦已有窗口
    const n1 = await cdp.evaluate(`window.__opened.length`);
    await cdp.evaluate(`document.querySelector('#openMini').click()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`window.__opened.length`) === n1, '重复打开聚焦已有窗口，不新建');

    // 8. 关闭后残留命令被主窗口忽略（双重保险）
    // 用消息模拟 close，不点按钮触发 window.close（headless 下会销毁 target 断开 CDP）
    await mini.evaluate(`(() => { const from=new URLSearchParams(location.search).get('from');
      const ch=new BroadcastChannel('musicfree-mini'); ch.postMessage({type:'command',action:'close',from}); ch.close(); })()`);
    await sleep(200);
    const beforeClose = await cdp.evaluate(`document.querySelector('#trackArtist').textContent`);
    await mini.evaluate(`(() => { const from=new URLSearchParams(location.search).get('from');
      const ch=new BroadcastChannel('musicfree-mini'); ch.postMessage({type:'command',action:'next',from}); ch.close(); })()`);
    await sleep(600);
    ck.ok(await cdp.evaluate(`document.querySelector('#trackArtist').textContent`) === beforeClose, '关窗后残留命令不触发切歌');

    const real = [...errs, ...miniErrs].filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '两个窗口无真实 console 错误', real.slice(0,3).join(' | '));
    ck.report();
  } finally {
    if (mini) mini.close();
    cdp.close();
    if (miniTarget) await closeTarget(miniTarget.id);
    await closeTarget(t.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
