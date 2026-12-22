#!/usr/bin/env bash
# tools/git-save.sh "<커밋 메시지>" <경로…> — GitHub Actions에서 받은 자료를 커밋·푸시.
# 그 사이 다른 작업이 먼저 저장했으면 그 위에 다시 얹고, 같은 파일이 부딪치면 방금 받은 파일을 통째로 씀(줄 단위로 섞지 않음).
set -euo pipefail
msg="$1"; shift; ref="${GITHUB_REF_NAME:-main}"
git add -- "$@"
if git diff --cached --quiet; then echo "변경 사항 없음"; exit 0; fi
base=$(git rev-parse HEAD); git commit -q -m "$msg"; mine=$(git rev-parse HEAD)
for i in 1 2 3 4 5; do
  if git fetch -q origin "$ref"; then
    tip=$(git rev-parse FETCH_HEAD)
    if ! git rebase -q --autostash "$tip" >/dev/null 2>&1; then
      git rebase --abort >/dev/null 2>&1 || true
      echo "같은 파일이 먼저 저장됨 → 방금 받은 파일로 덮어씀"
      git reset -q --hard "$tip"
      git diff -z --name-only --no-renames --diff-filter=d "$base" "$mine" | xargs -0 -r git checkout "$mine" --
      git diff -z --name-only --no-renames --diff-filter=D "$base" "$mine" | xargs -0 -r git rm -q --ignore-unmatch --
      git diff --cached --quiet || git commit -q -m "$msg"
    fi
    if git push -q origin "HEAD:$ref"; then echo "저장함"; exit 0; fi
  fi
  sleep "${SAVE_WAIT:-$((i * 5))}"
done
echo "저장 실패(5번 시도)"; exit 1
