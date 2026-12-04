#!/bin/zsh
# 全量回归：逐个跑 tests/round*.js，每脚本独立超时 + 节流，避免撞限流产生 429 假失败。
# 用法：bash tests/runall_media.sh [输出目录]
set -u
cd "$(dirname "$0")/.."
OUT="${1:-/tmp/mf-regress-media}"
mkdir -p "$OUT"
PASS=0; FAIL=0; FAILED=""
# 排除 *-diag*.js：那是排查具体问题时的一次性诊断脚本，不是回归用例。
# 它们会打真实接口、开页面，留着只会污染回归结果。
for f in $(ls tests/round*.js | grep -v -- '-diag' | sort -t d -k2 -n); do
  name=$(basename "$f" .js)
  timeout 90 node "$f" > "$OUT/$name.log" 2>&1
  rc=$?
  if [ $rc -eq 0 ]; then
    PASS=$((PASS+1))
  else
    FAIL=$((FAIL+1)); FAILED="$FAILED $name"
  fi
  sleep 0.25
done
echo "=== 全量回归完成: $PASS 通过 / $FAIL 失败 ==="
if [ -n "$FAILED" ]; then
  echo "失败脚本:$FAILED"
  for n in $FAILED; do
    echo "----- $n -----"
    tail -12 "$OUT/$n.log"
  done
fi
