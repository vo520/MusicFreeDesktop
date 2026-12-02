/* 第68轮：下载管理与本地音乐边界——HLS 下载 / 记录 / 本地三视图 */
'use strict';
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const PATCH = `
window.__downloads = [];
const __ac = HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click = function() {
  window.__downloads.push({download: this.download, href: this.href});
};
window.__urlResp = null;
const __fetch = window.fetch;
window.fetch = function(input, init) {
  const u = typeof input === 'string' ? input : (input && input.url) || '';
  if (u.includes('/api/url') && window.__urlResp) {
    return Promise.resolve(new Response(JSON.stringify(window.__urlResp),
      {status:200, headers:{'Content-Type':'application/json'}}));
  }
  return __fetch.apply(this, arguments);
};
`;

(async () => {
  const ck = new Checks('第68轮 下载与本地音乐');
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: PATCH });
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_nav_state', JSON.stringify({view:'search'}));
      localStorage.removeItem('mf_downloads');
    })()`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 1. 普通 MP3 下载：扩展名正确
    await cdp.evaluate(`window.__urlResp = {url:'https://example.com/audio.mp3?token=1',headers:{}}`);
    await cdp.evaluate(`downloadSong({title:'测试歌',artist:'A',platform:'猫耳FM',id:'d1'})`);
    await sleep(300);
    const d1 = await cdp.evaluate(`window.__downloads[window.__downloads.length-1]`);
    ck.ok(/\.mp3$/.test(d1.download), 'MP3 下载扩展名正确', JSON.stringify(d1));

    // 2. HLS(m3u8) 下载：不得伪装成 .m4a
    await cdp.evaluate(`window.__urlResp = {url:'https://example.com/sound/hls.m3u8?sound_id=1',headers:{}}`);
    await cdp.evaluate(`downloadSong({title:'HLS歌',artist:'B',platform:'猫耳FM',id:'d2'})`);
    await sleep(300);
    const d2 = await cdp.evaluate(`window.__downloads[window.__downloads.length-1]`);
    ck.ok(!/\.m4a$/.test(d2.download), 'HLS 下载不伪装成 m4a', JSON.stringify(d2));
    const toastTxt = await cdp.evaluate(`document.querySelector('#toast').textContent`);
    ck.ok(/m3u8|HLS|播放列表|不支持/.test(toastTxt), 'HLS 下载给出明确提示', toastTxt);

    // 3. 下载失败记录状态为 fail
    await cdp.evaluate(`window.__urlResp = {error:'该歌曲暂无音源'}`);
    await cdp.evaluate(`downloadSong({title:'失败歌',artist:'C',platform:'X',id:'d3'})`);
    await sleep(300);
    const recs = JSON.parse(await cdp.evaluate(`localStorage.getItem('mf_downloads')||'[]'`));
    ck.ok(recs.some((r) => r.title === '失败歌' && r.status === 'fail'), '失败下载记录状态正确', JSON.stringify(recs.slice(0,3)));

    // 4. 下载视图：记录展示与单项删除
    // 下载页现在分「已下载 / 下载中」两个 Tab，默认只列已完成的记录
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="download"]').click()`);
    await sleep(250);
    const doneRows = await cdp.evaluate(`document.querySelectorAll('#content .download-row').length`);
    ck.ok(doneRows === 1, '已下载 Tab 只列成功记录', String(doneRows));
    const allRows = await cdp.evaluate(`(() => {
      const t = document.querySelector('#content .download-tab[data-dtab="pending"]');
      if (t) t.click();
      return document.querySelectorAll('#content .download-row').length;
    })()`);
    ck.ok(allRows === 2, '下载中 Tab 列未完成记录', String(allRows));
    await cdp.evaluate(`document.querySelector('#content .download-row [data-remove]').click()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .download-row').length`) === 1, '单项删除记录生效');

    // 5. 本地音乐三视图与删除
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="local"]').click()`);
    await waitFor(cdp, `!!document.querySelector('#content [data-mode]')`, 6000);
    const modes = await cdp.evaluate(`[...document.querySelectorAll('#content [data-mode]')].map(x=>x.dataset.mode).join(',')`);
    ck.ok(modes === 'list,artist,album', '本地音乐三视图齐全', modes);
    await cdp.evaluate(`(() => { const b=[...document.querySelectorAll('#content [data-mode]')].find(x=>x.dataset.mode==='artist'); if(b)b.click(); })()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`document.querySelector('#content [data-mode="artist"]').getAttribute('aria-selected')`) === 'true', '歌手视图切换生效');
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_local_view')||'"list"')`) === 'artist', '视图模式持久化');

    // 6. 本地文件导入（构造 File）→ 播放 URL → 删除释放
    const imported = await cdp.evaluate(`(async () => {
      const f = new File([new Uint8Array([0,1,2,3])], '周杰伦 - 晴天.mp3', {type:'audio/mpeg'});
      await importLocalFiles([f]);
      return JSON.stringify(localTracks.map(t=>({key:t.key,title:t.title,artist:t.artist,size:t.size})));
    })()`);
    const tr = JSON.parse(imported);
    ck.ok(tr.length === 1 && tr[0].title === '晴天' && tr[0].artist === '周杰伦', '本地文件按「歌手 - 标题」解析', imported);
    const url = await cdp.evaluate(`(async()=>localPlayUrl({id:${JSON.stringify(tr[0].key)}}))()`);
    ck.ok(/^blob:/.test(url), '本地文件生成 blob 播放地址', url);
    await cdp.evaluate(`(async()=>deleteLocalTrack(${JSON.stringify(tr[0].key)}))()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`localTracks.length`) === 0, '删除本地文件后列表清空');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0,3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
