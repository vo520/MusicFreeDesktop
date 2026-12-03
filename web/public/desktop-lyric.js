/**
 * 桌面歌词窗口。
 *
 * 浏览器没有 Electron 的透明置顶无边框窗口，这里用 popup + 透明 body 逼近：
 * 控制条默认隐藏、hover 唤回、锁定后延迟 1 秒唤回，字体/字号/颜色/描边可配。
 * 与主窗口通过 BroadcastChannel 同步：主窗口广播歌曲/歌词/进度/播放态，
 * 本窗口只发控制命令（上一首/播放/下一首）与关闭通知。
 */
(function () {
  "use strict";
  const CHANNEL = "musicfree-desktop-lyric";
  const CFG_KEY = "mf_dl_config";
  // 主窗口实例 ID：BroadcastChannel 会把所有本站标签页的消息广播过来，
  // 只认打开自己的那个主窗口，避免两个标签页同时播歌时歌词来回跳。
  const FROM = new URLSearchParams(location.search).get("from") || "";
  const $ = (id) => document.getElementById(id);
  const channel = "BroadcastChannel" in window ? new BroadcastChannel(CHANNEL) : null;

  const DEFAULT_CFG = {
    size: 48, font: "", color: "#ffffff", stroke: "#000000", strokeWidth: 3, locked: false,
  };
  // 合法取值与 desktop-lyric.html 的输入控件严格对齐：range 的 min/max、select 的 option、
  // color input 的 #rrggbb。备份恢复或手工编辑可能带来结构不对的配置，
  // 直接 Object.assign 会让 size="huge" 变成 --dl-size:hugepx（CSS 无效且永不自愈）。
  const FONT_CHOICES = ["", "PingFang SC, -apple-system, sans-serif", "Microsoft YaHei, sans-serif",
    "Songti SC, serif", "KaiTi, serif", "Arial, sans-serif"];
  const HEX_COLOR = /^#[0-9a-f]{6}$/i;
  function sanitizeCfg(raw) {
    const c = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const num = (v, min, max, def) => {
      // Number(null) === 0，不能让它冒充合法值 0（描边宽度 0 有自己的语义）
      if (v === null || v === undefined || v === "") return def;
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def;
    };
    const color = (v, def) => (typeof v === "string" && HEX_COLOR.test(v) ? v : def);
    return {
      size: num(c.size, 16, 80, DEFAULT_CFG.size),
      font: FONT_CHOICES.indexOf(c.font) >= 0 ? c.font : DEFAULT_CFG.font,
      color: color(c.color, DEFAULT_CFG.color),
      stroke: color(c.stroke, DEFAULT_CFG.stroke),
      strokeWidth: num(c.strokeWidth, 0, 8, DEFAULT_CFG.strokeWidth),
      locked: typeof c.locked === "boolean" ? c.locked : DEFAULT_CFG.locked,
    };
  }
  function loadCfg() {
    let raw;
    try { raw = JSON.parse(localStorage.getItem(CFG_KEY) || "{}"); }
    catch { raw = {}; }
    return sanitizeCfg(raw);
  }
  let cfg = loadCfg();
  let state = { title: "", artist: "", lines: [], active: -1, playing: false };
  let renderKey = "";

  function saveCfg() {
    try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch { /* 隐私模式忽略 */ }
  }
  function send(msg) { if (channel) channel.postMessage({ ...msg, from: FROM }); }

  function applyCfg() {
    const root = document.documentElement;
    root.style.setProperty("--dl-size", cfg.size + "px");
    root.style.setProperty("--dl-font", cfg.font || "inherit");
    root.style.setProperty("--dl-color", cfg.color);
    root.style.setProperty("--dl-stroke", cfg.stroke);
    root.style.setProperty("--dl-sw", cfg.strokeWidth + "px");
    $("dlWrap").classList.toggle("locked", !!cfg.locked);
    $("dlLock").textContent = cfg.locked ? "🔒" : "🔓";
    // 锁定态统一在这里收敛：从存储加载、收到主窗 config、点击锁定按钮三条路径都生效。
    // 之前只有后两条手动隐藏设置面板，刷新后按钮仍是可点的（锁了个寂寞）。
    const setBtn = $("dlSetting");
    if (setBtn) setBtn.disabled = !!cfg.locked;
    // 锁定时收起面板；解锁时恢复 —— 只在锁定态设 none 的话，
    // 解锁后面板仍留在隐藏态，用户要点两次设置按钮才看得到（内联 display 覆盖了 CSS 的 flex）。
    // 但解锁时只在「面板是被锁定藏起来的」状态下恢复：
    // 用户自己点设置按钮关闭的面板，不能被异步的 config 推送顶开。
    const panel = $("dlSettings");
    if (panel) {
      if (cfg.locked) { panel.style.display = "none"; panel.dataset.hiddenByLock = "1"; }
      else if (panel.dataset.hiddenByLock === "1") {
        panel.style.display = "flex";
        delete panel.dataset.hiddenByLock;
      }
    }
    $("dlSize").value = cfg.size;
    $("dlSizeVal").textContent = cfg.size;
    // select 只能接受白名单里的值：赋一个不存在的值会把 select 置空（选项不匹配）
    const fontEl = $("dlFont");
    if (fontEl) fontEl.value = FONT_CHOICES.indexOf(cfg.font) >= 0 ? cfg.font : "";
    $("dlColor").value = cfg.color;
    $("dlStroke").value = cfg.stroke;
    $("dlStrokeWidth").value = cfg.strokeWidth;
    $("dlStrokeVal").textContent = cfg.strokeWidth;
  }

  function render() {
  // 外层是数组不代表元素可用：一个 [null] 就能让 .content 抛异常、歌词窗白屏
  const lines = Array.isArray(state.lines)
    ? state.lines.filter((l) => l && typeof l.content === "string") : [];
  const i = state.active;
    const current = i >= 0 && lines[i] ? lines[i].content : "";
    const previous = i > 0 && lines[i - 1] ? lines[i - 1].content : "";
    const next = i >= 0 && lines[i + 1] ? lines[i + 1].content : "";
    // renderKey 必须包含「实际渲染的三行文本」：关联歌词替换后行数、标题、
    // 进度都可能相同，只比行数会误判为无变化，歌词永远停在旧内容。
    const key = [state.title, state.artist, i, state.playing, current, previous, next].join("|");
    if (key === renderKey) return; // 进度每 250ms 广播一次，无变化就别重设文本（会闪烁）
    renderKey = key;
    $("dlCurrent").textContent = current || (
      state.title ? state.title + (state.artist ? " - " + state.artist : "") : "♪"
    );
    $("dlPrevLine").textContent = previous;
    $("dlNextLine").textContent = next;
    $("dlPlay").textContent = state.playing ? "⏸" : "▶";
    document.title = state.title ? "桌面歌词 · " + state.title : "桌面歌词";
  }

  if (channel) {
    channel.onmessage = (e) => {
      const msg = e.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.from !== FROM) return; // 忽略其他标签页主窗口推来的状态
      if (msg.type === "state") {
        state = {
          title: msg.title || "", artist: msg.artist || "",
          lines: Array.isArray(msg.lines) ? msg.lines : [],
          active: Number.isFinite(msg.active) ? msg.active : -1,
          playing: !!msg.playing,
        };
        render();
      } else if (msg.type === "bye") {
        // 主窗口关闭/退出桌面歌词模式时，本窗口自行关闭
        try { window.close(); } catch { /* 浏览器可能拒绝脚本关闭非脚本打开的窗口 */ }
      } else if (msg.type === "config" && msg.cfg && typeof msg.cfg === "object") {
        // 主窗口设置页改了歌词配色/锁定，推过来同步
        if (typeof msg.cfg.color === "string" && /^#[0-9a-fA-F]{6}$/.test(msg.cfg.color)) cfg.color = msg.cfg.color;
        if (typeof msg.cfg.stroke === "string" && /^#[0-9a-fA-F]{6}$/.test(msg.cfg.stroke)) cfg.stroke = msg.cfg.stroke;
        if (typeof msg.cfg.locked === "boolean") cfg.locked = msg.cfg.locked;
        saveCfg();
        applyCfg(); // 锁定态的按钮/面板/把手状态统一在 applyCfg 收敛
      }
    };
  } else {
    $("dlCurrent").textContent = "当前浏览器不支持跨窗口歌词同步";
  }

  // 控制命令
  $("dlPrev").onclick = () => send({ type: "command", action: "prev" });
  $("dlPlay").onclick = () => send({ type: "command", action: "toggle" });
  $("dlNext").onclick = () => send({ type: "command", action: "next" });
  $("dlClose").onclick = () => { send({ type: "command", action: "close" }); try { window.close(); } catch {} };

  $("dlSetting").onclick = () => {
    if (cfg.locked) return;
    const box = $("dlSettings");
    box.style.display = box.style.display === "none" ? "flex" : "none";
  };
  $("dlLock").onclick = () => {
    cfg.locked = !cfg.locked;
    saveCfg();
    applyCfg();
    send({ type: "config", cfg });
  };

  function bindConfig(id, key, parse) {
    const el = $(id);
    if (!el) return;
    el.oninput = () => {
      const next = { ...cfg };
      next[key] = parse ? parse(el.value) : el.value;
      // 推出去前先过一遍 sanitizeCfg：主窗口会把收到的 cfg 直接落盘到 mf_dl_config。
      // 原始输入绕过校验的话（Number("") → 0、select 值被外部改成白名单外），
      // 坏值会写进主窗口的配置，桌面歌词窗自己下次加载能自愈，主窗口读到的却是坏的。
      cfg = sanitizeCfg(next);
      saveCfg();
      applyCfg();
      send({ type: "config", cfg });
    };
  }
  bindConfig("dlSize", "size", Number);
  bindConfig("dlFont", "font");
  bindConfig("dlColor", "color");
  bindConfig("dlStroke", "stroke");
  bindConfig("dlStrokeWidth", "strokeWidth", Number);

  // 右下角把手：拖动调整窗口大小（popup 允许 resizeTo，被浏览器拒绝时静默降级）
  (() => {
    const handle = $("dlResize");
    let drag = null;
    handle.addEventListener("pointerdown", (e) => {
      // 锁定态禁用缩放：锁定就是「别动我的窗口」，缩放把手不该还能拖
      if (cfg.locked) return;
      drag = { x: e.clientX, y: e.clientY, w: window.outerWidth, h: window.outerHeight };
      handle.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    handle.addEventListener("pointermove", (e) => {
      if (!drag) return;
      try {
        window.resizeTo(
          Math.max(420, drag.w + e.clientX - drag.x),
          Math.max(120, drag.h + e.clientY - drag.y),
        );
      } catch { /* Safari 等浏览器不允许脚本改窗口尺寸 */ }
    });
    handle.addEventListener("pointerup", () => { drag = null; });
  })();

  window.addEventListener("beforeunload", () => send({ type: "bye" }));
  // 打开瞬间主动打招呼，主窗口收到后立刻推一次当前状态（避免等到下一次进度广播）
  send({ type: "hello" });
  applyCfg();
  render();
})();
