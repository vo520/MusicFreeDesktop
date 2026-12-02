/* 第89轮：媒体详情头部对齐桌面端 MusicSheetlikeView Header */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第89轮 媒体头部');
  ck.ok(/function mediaHeaderHtml\(/.test(APP), '媒体头部组件存在');
  ck.ok(/class="media-header-tag"/.test(APP), '平台标签存在');
  ck.ok(/mediaHeaderDesc/.test(APP), '描述可折叠');
  ck.ok(/创建于/.test(APP) && /播放量/.test(APP), '统计信息齐全');
  ck.ok(/\.media-header \{/.test(CSS) && /\.media-header-title/.test(CSS), '头部有样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 直接渲染头部，检查结构
    await cdp.evaluate(`(() => {
      document.querySelector('#content').innerHTML = mediaHeaderHtml({
        title: '测试歌单', platform: 'Z·网易云', artwork: '',
        description: '一段很长的歌单描述'.repeat(20), artist: '某歌手',
        playCount: 12345, createAt: 1700000000000, count: 8, countLabel: '曲目'
      });
      bindMediaHeaderDesc();
    })()`);
    await sleep(150);

    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .media-header')`), '渲染媒体头部');
    ck.ok(await cdp.evaluate(`document.querySelector('#content .media-header-title').textContent`) === '测试歌单', '标题正确');
    ck.ok(await cdp.evaluate(`document.querySelector('#content .media-header-tag').textContent`) === 'Z·网易云', '平台标签正确');
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .media-header-art.media-header-art-ph')`), '无封面时有占位块');
    const stats = await cdp.evaluate(`document.querySelector('#content .media-header-stats').textContent`);
    ck.ok(String(stats).includes('播放量 12345'), '显示播放量', String(stats));
    // 日期按本地时区渲染（本机 GMT+8），不能写死 UTC 值
    const expectDate = await cdp.evaluate(`(() => {
      const d = new Date(1700000000000);
      return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
    })()`);
    ck.ok(String(stats).includes('创建于 ' + expectDate), '显示创建日期', `${stats} / 期望 ${expectDate}`);
    ck.ok(String(stats).includes('歌手 某歌手'), '显示歌手', String(stats));
    ck.ok(String(stats).includes('曲目 8'), '显示曲目数', String(stats));

    // 描述折叠：默认 2 行，点击展开
    const clampBefore = await cdp.evaluate(`getComputedStyle(document.querySelector('#mediaHeaderDesc')).webkitLineClamp`);
    ck.ok(clampBefore === '2', '描述默认两行截断', clampBefore);
    await cdp.evaluate(`document.querySelector('#mediaHeaderDesc').click()`);
    await sleep(120);
    const foldState = await cdp.evaluate(`document.querySelector('#mediaHeaderDesc').dataset.fold`);
    ck.ok(foldState === 'false', '点击后展开描述', String(foldState));

    // 专辑/歌手详情走同一条渲染路径
    await cdp.evaluate(`(() => {
      window.api = async function(url) {
        if (String(url).includes('/api/album')) return { data: [{title:'a1',artist:'x',platform:'test',id:'1'}], album: { title:'测试专辑', artist:'某歌手', platform:'test', artwork:'', playCount: 999, createAt: 1700000000 } };
        if (String(url).includes('/api/artist')) return { data: [{title:'a1',artist:'x',platform:'test',id:'1'}] };
        return { data: [] };
      };
    })()`);
    await cdp.evaluate(`loadAlbumDetail({ platform:'test', id:'al1', title:'测试专辑' })`);
    await sleep(400);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .media-header')`), '专辑详情有媒体头部');
    ck.ok(await cdp.evaluate(`document.querySelector('#content .media-header-title')?.textContent`) === '测试专辑', '专辑头部标题正确');

    await cdp.evaluate(`loadArtistDetail({ platform:'test', id:'ar1', name:'测试歌手' })`);
    await sleep(400);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#content .media-header')`), '歌手详情有媒体头部');
    ck.ok(await cdp.evaluate(`document.querySelector('#content .media-header-title')?.textContent`) === '测试歌手', '歌手头部标题正确');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
