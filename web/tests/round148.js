/* 第152轮：前端对源站错误状态码的适配 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState, text } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第152轮 前端错误码适配');
  const apiBlock = APP.slice(APP.indexOf('async function api('), APP.indexOf('async function api(') + 2200);
  ck.ok(/err\.status = res\.status/.test(apiBlock), 'api() 把状态码带在错误对象上');
  ck.ok(/d\.error \|\| msg/.test(apiBlock), 'api() 读取服务端 error 文案');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`switchView('search')`);

    // 404 必须带上 status，前端才能区分「音源不支持」与「临时故障」
    const e404 = await cdp.evaluate(`(async () => {
      try { await api('/api/toplist?platform=NotExist&id=1'); return 'NO_THROW'; }
      catch (e) { return JSON.stringify({ status: e.status, msg: e.message }); }
    })()`);
    const s404 = JSON.parse(e404);
    ck.ok(s404.status === 404, '404 的 status 传给调用方', e404);
    ck.ok(/不存在|不支持/.test(s404.msg), '404 有可读文案', e404);

    // 400 同样
    const e400 = await cdp.evaluate(`(async () => {
      try { await api('/api/toplist?platform=Z·网易云'); return 'NO_THROW'; }
      catch (e) { return JSON.stringify({ status: e.status, msg: e.message }); }
    })()`);
    const s400 = JSON.parse(e400);
    ck.ok(s400.status === 400, '400 的 status 传给调用方', e400);
    ck.ok(/缺少参数/.test(s400.msg), '400 指出缺哪个参数', e400);

    // 网络失败：status=0 + 人话
    const e0 = await cdp.evaluate(`(async () => {
      try { await api('http://127.0.0.1:9/nope'); return 'NO_THROW'; }
      catch (e) { return JSON.stringify({ status: e.status, msg: e.message }); }
    })()`);
    const s0 = JSON.parse(e0);
    ck.ok(s0.status === 0, '网络失败 status=0', e0);
    ck.ok(/网络|离线/.test(s0.msg), '网络失败是人话', e0);

    // 404 不能被前端缓存成「空结果」
    const cached = await cdp.evaluate(`(async () => {
      try { await api('/api/album?platform=Z·网易云'); } catch {}
      const keys = Object.keys(localStorage).filter(k => k.startsWith('mf_api_') && k.includes('/api/album'));
      return JSON.stringify(keys);
    })()`);
    ck.ok(!JSON.parse(cached).length, '404 结果不写入前端缓存', cached);

    // 详情页遇到 404 要显示「已失效」而不是空白
    await cdp.evaluate(`(() => { switchView('album'); })()`);
    await sleep(200);
    await cdp.evaluate(`(async () => {
      try { await loadAlbumDetail({ platform:'NotExist', id:'x', title:'测试' }); } catch {}
    })()`);
    await sleep(400);
    const content = await text(cdp, '#content');
    ck.ok(content.length > 0, '专辑详情 404 后页面有内容', content.slice(0, 80));

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
