#!/usr/bin/env bash
# v8.53: run every test that can run now. Landmark data (eval/real) and the y4m fake-camera clips were deleted on purpose
# (Rune 30.11), so tests that need them are reported SKIP instead of failing. Usage: tools/test-all.sh [--no-e2e]
cd "$(dirname "$0")/.." || exit 2
pass=0; fail=0; skip=0; failed=()
data=0; [ -f eval/real/run.js ] && [ -f eval/real/manifest.json ] && data=1
for f in test*.js test-feedback-worker.mjs; do
  if [ $data = 0 ] && grep -q "eval/real" "$f"; then echo "SKIP $f (trenger strekdata i eval/real)"; skip=$((skip+1)); continue; fi
  if out=$(timeout 120 node "$f" 2>&1); then echo "ok   $f :: $(echo "$out" | tail -1 | cut -c1-80)"; pass=$((pass+1)); else echo "FAIL $f"; echo "$out" | tail -5; fail=$((fail+1)); failed+=("$f"); fi
done
if [ "${1:-}" != "--no-e2e" ]; then
  if out=$(timeout 400 node tests/e2e-v854.js 2>&1); then echo "ok   tests/e2e-v854.js :: $(echo "$out" | grep -c '^PASS') sjekker"; pass=$((pass+1)); else echo "FAIL tests/e2e-v854.js"; echo "$out" | grep -v '^PASS' | tail -8; fail=$((fail+1)); failed+=(tests/e2e-v854.js); fi
  if out=$(timeout 400 node tests/e2e-v855.js 2>&1); then echo "ok   tests/e2e-v855.js :: $(echo "$out" | grep -c '^PASS') sjekker"; pass=$((pass+1)); else echo "FAIL tests/e2e-v855.js"; echo "$out" | grep -v '^PASS' | tail -8; fail=$((fail+1)); failed+=(tests/e2e-v855.js); fi
  if out=$(timeout 400 node tests/e2e-teach.js 2>&1); then echo "ok   tests/e2e-teach.js :: $(echo "$out" | grep -c '^PASS') sjekker"; pass=$((pass+1)); else echo "FAIL tests/e2e-teach.js"; echo "$out" | grep -v '^PASS' | tail -8; fail=$((fail+1)); failed+=(tests/e2e-teach.js); fi
  if out=$(timeout 400 node tests/e2e-v856.js 2>&1); then echo "ok   tests/e2e-v856.js :: $(echo "$out" | grep -c '^PASS') sjekker"; pass=$((pass+1)); else echo "FAIL tests/e2e-v856.js"; echo "$out" | grep -v '^PASS' | tail -8; fail=$((fail+1)); failed+=(tests/e2e-v856.js); fi
  if out=$(timeout 400 node tests/e2e-v857.js 2>&1); then echo "ok   tests/e2e-v857.js :: $(echo "$out" | grep -c '^PASS') sjekker"; pass=$((pass+1)); else echo "FAIL tests/e2e-v857.js"; echo "$out" | grep -v '^PASS' | tail -8; fail=$((fail+1)); failed+=(tests/e2e-v857.js); fi
  if out=$(timeout 400 node tests/e2e-v858a.js 2>&1); then echo "ok   tests/e2e-v858a.js :: $(echo "$out" | grep -c '^PASS') sjekker"; pass=$((pass+1)); else echo "FAIL tests/e2e-v858a.js"; echo "$out" | grep -v '^PASS' | tail -8; fail=$((fail+1)); failed+=(tests/e2e-v858a.js); fi
  if out=$(timeout 400 node tests/e2e-v857b.js 2>&1); then echo "ok   tests/e2e-v857b.js :: $(echo "$out" | grep -c '^PASS') sjekker"; pass=$((pass+1)); else echo "FAIL tests/e2e-v857b.js"; echo "$out" | grep -v '^PASS' | tail -8; fail=$((fail+1)); failed+=(tests/e2e-v857b.js); fi
fi
node tools/verify.js gate | tail -1
echo "== $pass ok, $fail feil, $skip hoppet over (mangler data) ${failed[*]}"
[ $fail = 0 ]
