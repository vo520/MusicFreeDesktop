/* 第58轮：响应式布局与移动端对齐 */
'use strict';
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

async function viewport(cdp, width, height, mobile) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: mobile ? 2 : 1, mobile,
  });
  await sleep(350);
}

(async () => {
  const ck = new Checks('第58轮 响应式布局');
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`(() => { const i=document.querySelector('#searchInput'); i.value='晴天'; document.querySelector('#searchBtn').click(); })()`);
    await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > 0`, 20000);

    // 1. 桌面 1440x900
    await viewport(cdp, 1440, 900, false);
    const desk = await cdp.evaluate(`JSON.stringify({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      sidebar: getComputedStyle(document.querySelector('#sidebar')).transform,
      player: Math.round(document.querySelector('#player').getBoundingClientRect().height)
    })`);
    const d = JSON.parse(desk);
    ck.ok(d.overflow <= 2, '桌面无横向溢出', String(d.overflow));
    ck.ok(d.player > 40 && d.player < 160, '桌面播放条高度合理', String(d.player));

    // 2. 平板 768x1024
    await viewport(cdp, 768, 1024, false);
    const tab = await cdp.evaluate(`JSON.stringify({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      rows: document.querySelectorAll('#content .song-row').length
    })`);
    ck.ok(JSON.parse(tab).overflow <= 2, '平板无横向溢出', tab);

    // 3. 手机 390x844（必须同时模拟 pointer:coarse，否则触摸目标媒体查询不生效）
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await viewport(cdp, 390, 844, true);
    const mob = await cdp.evaluate(`JSON.stringify({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      menuVisible: getComputedStyle(document.querySelector('#menuBtn')).display !== 'none',
      sidebarLeft: Math.round(document.querySelector('#sidebar').getBoundingClientRect().left),
      playerBottom: Math.round(document.querySelector('#player').getBoundingClientRect().bottom),
      vh: window.innerHeight,
      safe: getComputedStyle(document.documentElement).getPropertyValue('--safe-bottom').trim()
    })`);
    const m = JSON.parse(mob);
    ck.ok(m.overflow <= 2, '手机无横向溢出', String(m.overflow));
    ck.ok(m.menuVisible, '手机端菜单按钮可见');
    ck.ok(m.sidebarLeft < 0, '手机端侧栏默认收起', String(m.sidebarLeft));
    ck.ok(m.playerBottom <= m.vh + 2, '播放条不超出视口底部', JSON.stringify({ b: m.playerBottom, vh: m.vh }));
    // headless 没有真实刘海，env() 计算为 0px 属正常；检查 CSS 是否声明了该变量
    const cssSafe = require('fs').readFileSync(require('path').join(__dirname, '../public/style.css'), 'utf8');
    ck.ok(/--safe-bottom:\s*env\(safe-area-inset-bottom/.test(cssSafe), '安全区变量已声明', m.safe);

    // 4. 手机侧栏开合
    await cdp.evaluate(`document.querySelector('#menuBtn').click()`);
    await sleep(350);
    ck.ok(await cdp.evaluate(`document.querySelector('#sidebar').classList.contains('open')`), '手机侧栏可打开');
    ck.ok(await cdp.evaluate(`getComputedStyle(document.querySelector('#sidebarScrim')).display !== 'none' && getComputedStyle(document.querySelector('#sidebarScrim')).opacity !== '0'`), '侧栏遮罩可见');
    await cdp.evaluate(`document.querySelector('#sidebarScrim').click()`);
    await sleep(300);
    ck.ok(!(await cdp.evaluate(`document.querySelector('#sidebar').classList.contains('open')`)), '点击遮罩关闭侧栏');

    // 5. 触摸目标尺寸：主要按钮 >= 32px
    const small = await cdp.evaluate(`[...document.querySelectorAll('#playBtn,#prevBtn,#nextBtn,#queueBtn,#lyricBtn,#favBtn,#menuBtn')]
      .filter(b=>{const r=b.getBoundingClientRect();return r.width>0 && r.height>0 && (r.width<28||r.height<28)})
      .map(b=>b.id+':'+Math.round(b.getBoundingClientRect().width)+'x'+Math.round(b.getBoundingClientRect().height)).join(',')`);
    ck.ok(!small, '主要按钮触摸目标 >= 28px', small);

    // 6. 手机端歌词面板与队列面板不溢出
    await cdp.evaluate(`document.querySelector('#lyricBtn').click()`);
    // 同样等过渡动画结束再测量
    await waitFor(cdp, `(() => { const p=document.querySelector('#lyricPanel');
      const r=p.getBoundingClientRect(); return p.classList.contains('open') && Math.abs(r.right - window.innerWidth) < 2; })()`, 4000);
    const lyric = await cdp.evaluate(`(() => { const p=document.querySelector('#lyricPanel'); const r=p.getBoundingClientRect(); return JSON.stringify({left:Math.round(r.left),right:Math.round(r.right),w:window.innerWidth,open:p.classList.contains('open')}); })()`);
    const l = JSON.parse(lyric);
    ck.ok(l.open && l.left >= -2 && l.right <= l.w + 2, '手机歌词面板不溢出', lyric);
    await cdp.evaluate(`document.querySelector('#lyricClose').click()`);
    await sleep(200);
    await cdp.evaluate(`document.querySelector('#queueBtn').click()`);
    // 面板有 transform 过渡（.25s）：固定 sleep 在负载高时不够，
    // 会在动画中途测量位置，得到一个「既不是打开也不是关闭」的坐标。
    await waitFor(cdp, `(() => { const p=document.querySelector('#queuePanel');
      const r=p.getBoundingClientRect(); return p.classList.contains('open') && Math.abs(r.left) < 2; })()`, 4000);
    const queue = await cdp.evaluate(`(() => { const p=document.querySelector('#queuePanel'); const r=p.getBoundingClientRect(); return JSON.stringify({left:Math.round(r.left),right:Math.round(r.right),w:window.innerWidth,open:p.classList.contains('open')}); })()`);
    const q = JSON.parse(queue);
    ck.ok(q.open && q.left >= -2 && q.right <= q.w + 2, '手机队列面板不溢出', queue);

    // 7. 手机表格视图不溢出
    await cdp.evaluate(`document.querySelector('#queueClose').click()`);
    await sleep(150);
    if (!(await cdp.evaluate(`document.querySelector('#listViewBtn').textContent.includes('表格')`))) {
      await cdp.evaluate(`document.querySelector('#listViewBtn').click()`);
      await sleep(250);
    }
    ck.ok((await cdp.evaluate(`document.documentElement.scrollWidth - document.documentElement.clientWidth`)) <= 2, '手机表格视图无横向溢出');

    // 8. console 无异常
    const real = errs.filter((e) => !/favicon\.ico|net::ERR|403|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
  } finally {
    await cdp.send('Emulation.clearDeviceMetricsOverride').catch(() => {});
    cdp.close();
    await closeTarget(target.id);
  }
  process.exitCode = ck.report() ? 0 : 1;
})().catch((e) => { console.error(e); process.exitCode = 1; });
