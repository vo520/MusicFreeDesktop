/* 第85轮：推荐歌单分类标签对齐桌面端 recommend-sheets-view */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

(async () => {
  const ck = new Checks('第85轮 推荐分类');
  ck.ok(/id="tagPanel"/.test(APP), '分类面板存在');
  ck.ok(/id="tagCurrent"/.test(APP), '当前分类按钮存在');
  ck.ok(/class="tag-panel-item"/.test(APP), '面板内分类项存在');
  ck.ok(/aria-expanded/.test(APP), '面板开合有 ARIA 状态');
  ck.ok(/\.tag-panel/.test(CSS) && /\.tag-current/.test(CSS), '分类栏有样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 用假数据走真实渲染路径
    await cdp.evaluate(`(() => {
      window.__origApi = window.api;
      window.api = async function(url) {
        if (String(url).includes('/api/recommend-tags')) {
          return { data: [{ platform: 'test', groups: [
            { title: '语种', platform: 'test', data: [
              { id: 't1', title: '华语', platform: 'test' },
              { id: 't2', title: '流行', platform: 'test' }
            ]},
            { title: '场景', platform: 'test', data: [
              { id: 't3', title: '夜晚', platform: 'test' }
            ]}
          ]}]};
        }
        return { data: [] };
      };
      // select 里必须真的有这个 option：直接赋 value 不会创建选项，值会被置空
      const sel = document.querySelector('#recommendSource');
      if (![...sel.options].some(o => o.value === 'test')) {
        const opt = document.createElement('option'); opt.value = 'test'; opt.textContent = 'test';
        sel.appendChild(opt);
      }
      sel.value = 'test';
    })()`);
    await cdp.evaluate(`loadRecommendTags()`);
    await waitFor(cdp, `!!document.querySelector('#tagCurrent')`, 8000);
    ck.ok(await cdp.evaluate(`!!document.querySelector('#tagCurrent')`), '渲染当前分类按钮');
    if (!await cdp.evaluate(`!!document.querySelector('#tagCurrent')`)) { ck.report(); return; }

    ck.ok(await cdp.evaluate(`!!document.querySelector('#tagCurrent')`), '渲染当前分类按钮');
    ck.ok(await cdp.evaluate(`document.querySelector('#tagCurrent .tag-current-label')?.textContent`) === '华语', '默认显示第一个分类');
    ck.ok(await cdp.evaluate(`document.querySelector('#tagPanel').hasAttribute('hidden')`), '分类面板默认收起');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#tagPanel .tag-panel-item').length`) === 3, '面板内含全部分类');

    // 打开面板
    await cdp.evaluate(`document.querySelector('#tagCurrent').click()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`!document.querySelector('#tagPanel').hasAttribute('hidden')`), '点击展开分类面板');
    ck.ok(await cdp.evaluate(`document.querySelector('#tagCurrent').getAttribute('aria-expanded')`) === 'true', '展开时 aria-expanded=true');

    // 选中一个分类 → 当前标签更新 + 触发加载歌单
    let called = null;
    await cdp.evaluate(`(() => {
      window.__lastReq = null;
      window.api = async function(url) {
        window.__lastReq = String(url);
        if (String(url).includes('/api/recommend-tags')) {
          return { data: [{ platform: 'test', groups: [
            { title: '语种', platform: 'test', data: [ { id: 't1', title: '华语', platform: 'test' } ] },
            { title: '场景', platform: 'test', data: [ { id: 't3', title: '夜晚', platform: 'test' } ] }
          ]}]};
        }
        return { data: [{ title: '歌单A', id: 's1', platform: 'test', artwork: '' }] };
      };
      document.querySelector('#tagPanel .tag-panel-item[data-g="1"][data-t="0"]').click();
    })()`);
    await sleep(400);
    ck.ok(await cdp.evaluate(`document.querySelector('#tagCurrent .tag-current-label').textContent`) === '夜晚', '选中分类后当前标签更新');
    ck.ok(await cdp.evaluate(`document.querySelector('#tagPanel').hasAttribute('hidden')`), '选中后面板自动收起');
    const req = String(await cdp.evaluate(`window.__lastReq`));
    ck.ok(req.includes('/api/recommend-sheets'), '选中分类后请求对应歌单', req);

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
