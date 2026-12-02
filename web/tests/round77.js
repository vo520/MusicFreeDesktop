/* 第77轮：表格排序图标样式对齐桌面端 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第77轮 排序图标样式');
  ck.ok(/\.song-table-head \.th i \{[^}]*opacity: 0/.test(CSS), '未排序箭头默认隐藏');
  ck.ok(/\.song-table-head \.th:hover i, \.song-table-head \.th:focus-visible i \{ opacity: \.6/.test(CSS), 'hover/focus 才显示未排序箭头');
  ck.ok(/\.song-table-head \.th\[data-state="asc"\] i[^{]*\{ opacity: 1/.test(CSS), '已排序箭头常亮');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`(() => {
      document.querySelector('#content').innerHTML = '<div class="song-table-head">' +
        '<button class="th" data-sort="title" data-state="none">标题 <i>↕</i></button>' +
        '<button class="th" data-sort="artist" data-state="asc">歌手 <i>↑</i></button>' +
        '</div>';
    })()`);

    const opacities = await cdp.evaluate(`[...document.querySelectorAll('.song-table-head .th i')].map(i=>getComputedStyle(i).opacity)`);
    ck.ok(opacities[0] === '0', '未排序箭头 opacity=0', JSON.stringify(opacities));
    ck.ok(opacities[1] === '1', '已排序箭头 opacity=1', JSON.stringify(opacities));

    // 真实鼠标移动到未排序表头，验证 hover 态浮现
    const rect = JSON.parse(await cdp.evaluate(`JSON.stringify((()=>{const r=document.querySelector('.song-table-head .th').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})())`));
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y });
    await new Promise((r) => setTimeout(r, 200));
    const hover = await cdp.evaluate(`getComputedStyle(document.querySelector('.song-table-head .th i')).opacity`);
    ck.ok(hover === '0.6', 'hover 时未排序箭头浮现', hover);

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
