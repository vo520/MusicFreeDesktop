/* 第511轮：/api/url-alt 返回对象不得引用未声明变量（曾因 `size` 未定义吞掉全部候选） */
'use strict';
const fs = require('fs');
const path = require('path');
const { Checks } = require('./cdp-lib');
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

(async () => {
  const ck = new Checks('第511轮 换源候选返回对象变量作用域');

  const start = SERVER.indexOf('app.post("/api/url-alt"');
  const end = SERVER.indexOf('/** 获取歌词 */', start);
  const block = SERVER.slice(start, end);

  // 主路由用 `const size = probe.size`，url-alt 里探测结果只存在 probe.size。
  // 曾在 url-alt 的返回对象里写 `fileSize: size || undefined` —— size 在该作用域
  // 未声明 → ReferenceError 被 candidates.map 的 catch 吞掉 → 每个通过试听判定
  // 的候选都被静默丢弃（换源恒 0 候选、_allFailed=true，用户看到「没有可用音源」）。
  ck.ok(/const probe = await withTimeout\(probeAudioInfo/.test(block), '换源候选有音频探测');
  ck.ok(/fileSize:\s*probe\.size\s*\|\|\s*undefined/.test(block), 'fileSize 用 probe.size（作用域内已声明）');
  ck.ok(!/fileSize:\s*size\s*\|\|/.test(block), '不再引用未声明的裸 size');

  // 对照：主路由确实声明了 size，所以那处的 `size || undefined` 是合法的，别误改回去。
  const urlStart = SERVER.indexOf('app.post("/api/url"');
  const urlBlock = SERVER.slice(urlStart, SERVER.indexOf('app.post("/api/url-alt"', urlStart));
  ck.ok(/const size = probe\.size;/.test(urlBlock), '主路由声明了 size（对照合法用法）');

  // 通用防护：用 no-undef 扫整个 server.js，确保没有其它未声明变量。
  // 这类 bug 的共同点是「被 catch 吞掉、功能静默失效」，静态断言逐个列举会漏，
  // 因此直接用 eslint 的 no-undef 规则兜底（eslint 来自 npx 缓存，找不到就跳过此项）。
  {
    const { execFileSync } = require('child_process');
    const os = require('os');
    const npxRoots = path.join(os.homedir(), '.npm', '_npx');
    let eslintBin = '';
    let globalsDir = '';
    try {
      for (const d of fs.readdirSync(npxRoots)) {
        const bin = path.join(npxRoots, d, 'node_modules', '.bin', 'eslint');
        const gd = path.join(npxRoots, d, 'node_modules', 'globals');
        if (fs.existsSync(bin) && fs.existsSync(gd)) { eslintBin = bin; globalsDir = path.join(npxRoots, d); break; }
      }
    } catch {}
    if (eslintBin) {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-noundef-'));
      fs.copyFileSync(path.join(__dirname, '..', 'server.js'), path.join(tmp, 'server.js'));
      // config 必须放在能就近解析 globals 的目录里（ESM import 不走 NODE_PATH）。
      fs.writeFileSync(path.join(globalsDir, '.mf-noundef.config.mjs'),
        "import globals from 'globals';\nexport default [{ files: ['**/*.js'], languageOptions: { ecmaVersion: 2022, sourceType: 'commonjs', globals: { ...globals.node } }, rules: { 'no-undef': 'error' } }];\n");
      const cfg = path.join(globalsDir, '.mf-noundef.config.mjs');
      let out = '', rc = 0;
      try {
        out = execFileSync(eslintBin, ['--config', cfg, path.join(tmp, 'server.js')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (e) { rc = e.status || 1; out = (e.stdout || '') + (e.stderr || ''); }
      ck.ok(rc === 0, 'server.js 无 no-undef 错误', out.slice(0, 300));
      fs.rmSync(tmp, { recursive: true, force: true });
      try { fs.unlinkSync(cfg); } catch {}
    }
  }

  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
