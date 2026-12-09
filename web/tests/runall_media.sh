#!/bin/zsh
# 全量回归：逐个跑 tests/round*.js，每脚本独立超时 + 节流，避免撞限流产生 429 假失败。
# 用法：bash tests/runall_media.sh [输出目录] [--resume]
#   --resume  跳过上次已通过的脚本（日志里有「通过 ===」且没有 ✗ 的）。
#             Chrome 会被回收导致回归中断时，用它接着跑，不用从头再来。
set -u
cd "$(dirname "$0")/.."
OUT="${1:-/tmp/mf-regress-media}"
RESUME=0
for a in "$@"; do
  if [ "$a" = "--resume" ]; then RESUME=1; fi
done
mkdir -p "$OUT"
PASS=0; FAIL=0; SKIP=0; FLAKY=0; FAILED=""; FLAKY_LIST=""
# 不要在这里 export MF_URL：脚本里两种写法并存 ——
# 有的用 `${BASE}api/x`（依赖尾斜杠），有的用 `${BASE}/api/x`（依赖无尾斜杠）。
# 统一注入任何一个值都会让另一半拼出 `//api/...`，整批 404（实测 23 个脚本假失败）。
# 端口默认值在各脚本里统一成 8080；A/B 对比时再按脚本写法自行覆盖。
# 排除 *-diag*.js：那是排查具体问题时的一次性诊断脚本，不是回归用例。
# 它们会打真实接口、开页面，留着只会污染回归结果。
# 跑一次并回收泄漏的 Chrome target；返回 node 的退出码。
run_one() {
  local f="$1" log="$2" rc
  timeout 90 node "$f" > "$log" 2>&1
  rc=$?
  # 崩溃的脚本不会关掉自己开的页面：target 会越积越多（实测跑到一半积到 200+），
  # 之后 Chrome 开始拒新建/超时，后续脚本集体假失败（CDP 已关闭 / 资源 503）。
  # 超过 30 个就回收一次，只留浏览器本身。
  local tcount
  tcount=$(curl -s -m 3 http://127.0.0.1:9222/json/list 2>/dev/null | grep -c '"type": "page"' || true)
  if [ "${tcount:-0}" -gt 30 ]; then
    curl -s -m 3 http://127.0.0.1:9222/json/list 2>/dev/null \
      | grep -o '"id": *"[^"]*"' | sed 's/.*"id": *"//;s/"$//' \
      | while read -r tid; do curl -s -m 3 "http://127.0.0.1:9222/json/close/$tid" >/dev/null 2>&1; done
    sleep 1
  fi
  return $rc
}

for f in $(ls tests/round*.js | grep -v -- '-diag' | sort -t d -k2 -n); do
  name=$(basename "$f" .js)
  log="$OUT/$name.log"
  if [ "$RESUME" = "1" ] && [ -f "$log" ]; then
    # 上次通过 = 日志里有「通过 ===」的结论行且没有 ✗
    if grep -q "通过 ===" "$log" 2>/dev/null && ! grep -q "✗" "$log" 2>/dev/null; then
      SKIP=$((SKIP+1))
      continue
    fi
  fi
  run_one "$f" "$log"
  rc=$?
  retried=0
  if [ $rc -ne 0 ]; then
    # 上游抖动（audius 503 / archive.org 带宽）会让脚本偶发失败：
    # 保留首跑现场，隔一下重跑一次。重跑通过 = flaky，不算失败；两次都挂才是真失败。
    cp "$log" "$OUT/$name.attempt1.log" 2>/dev/null || true
    retried=1
    sleep 2
    run_one "$f" "$log"
    rc=$?
  fi
  # 四类互斥：PASS + FLAKY + FAIL + SKIP = 脚本总数。
  if [ $rc -ne 0 ]; then
    FAIL=$((FAIL+1)); FAILED="$FAILED $name"
  elif [ "$retried" = "1" ]; then
    FLAKY=$((FLAKY+1)); FLAKY_LIST="$FLAKY_LIST $name"
  else
    PASS=$((PASS+1))
  fi
  sleep 0.25
done
echo "=== 全量回归完成: ${PASS} 通过 / ${FAIL} 失败 / ${FLAKY} 偶发通过（跳过 ${SKIP}） ==="
if [ -n "$FLAKY_LIST" ]; then
  echo "偶发通过（首跑失败、重跑通过，保留首跑日志 *.attempt1.log）:$FLAKY_LIST"
fi
if [ -n "$FAILED" ]; then
  echo "失败脚本:$FAILED"
  for n in $FAILED; do
    echo "----- $n -----"
    tail -12 "$OUT/$n.log"
  done
fi
