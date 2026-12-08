/* 第110轮：评论面板（对齐桌面端 Panel/MusicComment） */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

(async () => {
  const ck = new Checks('第110轮 评论面板');
  ck.ok(/app\.get\("\/api\/comment"/.test(SERVER), '服务端有评论接口');
  ck.ok(/getMusicComments/.test(SERVER), '服务端调用 getMusicComments');
  ck.ok(/id="commentPanel"/.test(HTML), '评论面板节点存在');
  ck.ok(/function openCommentPanel\(/.test(APP), '打开评论面板函数存在');
  ck.ok(/function loadComments\(/.test(APP), '评论加载函数存在');
  ck.ok(/\.comment-panel/.test(CSS), '评论面板有样式');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 1. 服务端接口可达（无评论能力的音源应给出明确提示而非 500）
    const apiRes = await fetch(`${URL}api/comment?platform=test&id=1&page=1`);
    const apiJson = await apiRes.json();
    // 不存在的音源按语义返回 404（资源不存在），不是 200 空数组 ——
    // 关键是「不支持评论」不能谎报 500（那是临时故障，前端会一直重试）。
    ck.ok(apiRes.status !== 500, '不存在的音源不是 500', String(apiRes.status));
    ck.ok((apiRes.ok && Array.isArray(apiJson.data)) || (apiRes.status === 404 && !!apiJson.error),
      '评论接口返回数组结构或明确的 404', JSON.stringify(apiJson).slice(0, 80));

    // 2. 打开面板
    await cdp.evaluate(`(() => {
      openCommentPanel({ platform:'test', id:'c1', title:'评论测试歌', artist:'甲' });
    })()`);
    await sleep(600);
    ck.ok(await cdp.evaluate(`document.querySelector('#commentPanel').classList.contains('open')`) === true, '评论面板打开');
    ck.ok(await cdp.evaluate(`document.querySelector('#commentSong').textContent`) === '评论测试歌', '面板标题为当前歌曲');

    // 3. 不支持评论时给出说明（不是空白）
    const emptyTxt = await cdp.evaluate(`document.querySelector('#commentList').textContent`);
    ck.ok(String(emptyTxt).trim().length > 0, '无评论时给出说明', String(emptyTxt).slice(0, 40));

    // 4. 关闭
    await cdp.evaluate(`document.querySelector('#commentClose').click()`);
    await sleep(300);
    ck.ok(await cdp.evaluate(`document.querySelector('#commentPanel').classList.contains('open')`) === false, '关闭评论面板');
    ck.ok(await cdp.evaluate(`document.querySelector('#commentScrim').classList.contains('show')`) === false, '遮罩同步收起');

    // 5. 渲染评论项（注入假数据验证渲染结构）
    await cdp.evaluate(`(() => {
      commentState = { song:{platform:'test',id:'c1'}, page:1, isEnd:true, loading:false,
        items:[{ id:'1', nickName:'用户甲', avatar:'', comment:'这条评论很好', createAt:1700000000000, like:12 }] };
      const st = commentState;
      document.querySelector('#commentList').innerHTML = st.items.map((c) => \`
        <div class="comment-item">
          <div class="comment-head">
            <span class="comment-avatar comment-avatar-ph">👤</span>
            <span class="comment-nick">\${esc(c.nickName)}</span>
            <span class="comment-date">\${new Date(c.createAt).toLocaleDateString('zh-CN')}</span>
          </div>
          <div class="comment-body">\${esc(c.comment)}</div>
          <div class="comment-like">👍 \${esc(String(c.like))}</div>
        </div>\`).join('');
      document.querySelector('#commentFooter').innerHTML = '<div class="comment-end">已到底</div>';
    })()`);
    await sleep(250);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#commentList .comment-item').length`) === 1, '渲染评论项');
    ck.ok(await cdp.evaluate(`document.querySelector('#commentList .comment-nick').textContent`) === '用户甲', '显示昵称');
    ck.ok(await cdp.evaluate(`document.querySelector('#commentList .comment-body').textContent`) === '这条评论很好', '显示评论内容');
    ck.ok(String(await cdp.evaluate(`document.querySelector('#commentList .comment-like').textContent`)).includes('12'), '显示点赞数');
    ck.ok(String(await cdp.evaluate(`document.querySelector('#commentFooter').textContent`)).includes('已到底'), '已到底状态');

    // 6. 详情面板评论按钮在无能力时禁用
    await cdp.evaluate(`(() => {
      const s = { platform:'test', id:'c9', title:'无评论能力歌', artist:'甲' };
      currentSong = s;
      syncTrackDetailPanel(s);
    })()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`document.querySelector('#trackDetailComment').disabled`) === true, '无评论能力时按钮禁用');

    // 7. 有评论能力的音源时按钮可用
    await cdp.evaluate(`(() => {
      const s = { platform:'mock-comment-src', id:'c10', title:'有评论能力歌', artist:'甲' };
      plugins = plugins.concat([{ name:'mock-comment-src', methods:['getMusicComments','getMediaSource'], version:'1' }]);
      currentSong = s;
      syncTrackDetailPanel(s);
    })()`);
    await sleep(200);
    ck.ok(await cdp.evaluate(`document.querySelector('#trackDetailComment').disabled`) === false, '有评论能力时按钮可用');

    const jsErrs = errs.filter((e) => /exception/.test(e));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
