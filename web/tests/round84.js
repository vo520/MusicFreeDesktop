/* 第84轮：媒体卡片信息与样式对齐桌面端 MusicSheetlikeItem */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第84轮 媒体卡片');
  ck.ok(/function mediaBadge\(/.test(APP), '角标生成函数存在');
  ck.ok(/media-badge-date/.test(APP) && /media-badge-plays/.test(APP), '日期与播放量角标都有');
  ck.ok(/class="media-art-wrap"/.test(APP), '封面有独立容器');
  ck.ok(/\.media-card:hover \.media-art \{ transform: scale/.test(CSS), '封面 hover 放大');
  ck.ok(/-webkit-line-clamp: 2/.test(CSS), '标题两行截断');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    // 归零大小写敏感：残留的 true 会把假数据全部过滤掉（关键词与标题不匹配）
    await cdp.evaluate(`localStorage.setItem('mf_case_sensitive', JSON.stringify(false))`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 用固定的假数据渲染，避免依赖外部音源
    await cdp.evaluate(`(() => {
      searchMoreState = {kw:'测试',page:1,type:'album',groups:[{platform:'test',isEnd:true,data:[
        {title:'有角标的专辑',artist:'某歌手',id:'a1',createAt:1700000000000,playCount:12345},
        {title:'只有日期',artist:'另一歌手',id:'a2',createAt:1700000000},
        {title:'什么都没有',artist:'未知',id:'a3'}
      ]}]};
      renderSearchResult(searchMoreState);
    })()`);
    await sleep(200);

    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .media-card').length`) === 3, '渲染三张卡片');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .media-art-wrap').length`) === 3, '每张卡片有封面容器');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .media-badge-info').length`) === 2, '只有带元数据的卡片有角标');
    const dateText = await cdp.evaluate(`document.querySelector('#content .media-badge-date').textContent`);
    ck.ok(/^\d{4}-\d{2}-\d{2}$/.test(String(dateText)), '日期格式正确', String(dateText));
    const playsText = String(await cdp.evaluate(`document.querySelector('#content .media-badge-plays').textContent`));
    ck.ok(playsText.includes('万'), '播放量大数显示为「万」', playsText);

    // 秒级时间戳也能正确换算（不能显示成 1970 年）
    const d2 = await cdp.evaluate(`[...document.querySelectorAll('#content .media-badge-date')].map(x=>x.textContent)`);
    ck.ok(!d2.some((x) => x.startsWith('1970')), '秒级时间戳换算正确', JSON.stringify(d2));

    // 标题两行截断：长标题不撑破卡片
    await cdp.evaluate(`(() => {
      searchMoreState = {kw:'测试',page:1,type:'album',groups:[{platform:'test',isEnd:true,data:[
        {title:'这是一个非常非常长的专辑名称用来测试两行截断是否生效',artist:'某歌手',id:'b1'}
      ]}]};
      renderSearchResult(searchMoreState);
    })()`);
    await sleep(150);
    const overflow = await cdp.evaluate(`(() => {
      const t = document.querySelector('#content .media-card-title');
      const cs = getComputedStyle(t);
      return JSON.stringify({h:t.getBoundingClientRect().height, clamp:cs.webkitLineClamp, overflow:cs.overflow});
    })()`);
    const o = JSON.parse(overflow);
    ck.ok(o.clamp === '2', '标题限制两行', overflow);
    ck.ok(o.overflow === 'hidden', '标题溢出隐藏', overflow);

    // 卡片可聚焦并有 role
    ck.ok(await cdp.evaluate(`document.querySelector('#content .media-card').getAttribute('role')`) === 'button', '卡片有 button 语义');
    ck.ok(await cdp.evaluate(`document.querySelector('#content .media-card').hasAttribute('tabindex')`), '卡片可聚焦');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
