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
PASS=0; FAIL=0; SKIP=0; FAILED=""
# 所有脚本默认打 8080（运行副本）；A/B 对比时在命令行显式覆盖 MF_URL。
export MF_URL="${MF_URL:-http://127.0.0.1:8080/}"
# 排除 *-diag*.js：那是排查具体问题时的一次性诊断脚本，不是回归用例。
# 它们会打真实接口、开页面，留着只会污染回归结果。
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
  timeout 90 node "$f" > "$log" 2>&1
  rc=$?
  if [ $rc -eq 0 ]; then
    PASS=$((PASS+1))
  else
    FAIL=$((FAIL+1)); FAILED="$FAILED $name"
  fi
  sleep 0.25
done
echo "=== 全量回归完成: ${PASS} 通过 / ${FAIL} 失败（跳过 ${SKIP}） ==="
if [ -n "$FAILED" ]; then
  echo "失败脚本:$FAILED"
  for n in $FAILED; do
    echo "----- $n -----"
    tail -12 "$OUT/$n.log"
  done
fi
