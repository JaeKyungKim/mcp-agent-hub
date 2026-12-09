#!/usr/bin/env bash
# 의존성(package-lock)이 바뀐 배포 — 실행 폴더의 node_modules 를 옆 폴더에서 만들어 두고, 그것을 쓰는 프로세스를 멈춘 동안
# 바꿔 끼운다(2026-10-28 · deploy-live.sh 가 부른다).
#
# 왜: deploy-live.sh 는 라이브를 멈추기 **전에** 실행 폴더에서 `npm ci` 를 돌았다. Windows 는 떠 있는 프로세스가 올린 네이티브
#     모듈(better_sqlite3.node 등)을 못 지우게 해 npm 이 EPERM 으로 멈추고, 그 사이 node_modules 를 반쯤 지운다 — 10-28 da26b38
#     (@fastify/cors 를 뺀 · lock 이 바뀐 첫 배포)에서 최상위 16개만 남았다. 옛 허브는 이미 올린 모듈로 버텼지만 다시 뜨면
#     실패할 상태였고, 손으로 복구했다(옆 폴더 npm ci → 멈춤 → 이름 바꾸기 둘 93ms → 띄움 · 부재 약 5.2초).
#     그래서: ① 옆 폴더(그 커밋의 git worktree · 실행 폴더와 같은 드라이브)에서 npm ci — 라이브 무변경 · 실패해도 무변경
#     ② 예행 기동은 그 폴더로(새 코드 + 새 의존성 — 실행 폴더의 옛 node_modules 로는 새 의존성을 못 본다)
#     ③ 프로세스를 멈춘 동안 이름 바꾸기 둘 ④ 다 끝나면 옆 폴더 · 옛 node_modules 를 치운다.
#
# 사용:
#   stage-deps.sh prepare <저장소> <커밋> <옆 폴더> <부분…>     부분 = . (루트) | hub-ui — 옆 폴더의 그 자리에서 npm ci
#   stage-deps.sh swap <실행 폴더> <옆 폴더> <옛 것 둘 곳> <부분>  실행 폴더/<부분>/node_modules 를 둘 곳으로 · 옆 폴더 것을 그 자리로
#   stage-deps.sh drop <저장소> <옆 폴더> <옛 것 둘 곳>             worktree 를 걷고 옛 것을 지운다(없으면 그냥 0)
# env: STAGE_DEPS_NPM(기본 npm — 시험은 가짜를 준다)
# 종료: 0 · 1 사용법 · 준비 실패(아무것도 안 바꿨다 — prepare 는 만든 옆 폴더를 걷는다) · 4 바꿔 끼우기 실패(실행 폴더 그대로)
# ⛔ 옆 폴더 · 둘 곳은 실행 폴더와 **같은 드라이브** — 이름 바꾸기가 즉시다(드라이브를 넘으면 mv 가 복사가 된다).
# ⛔ 링크 · 정션 금지(옛 사고 — 정션은 원본을 지운다) · 옮기기만 한다.
# ⛔ swap 은 그 node_modules 를 쓰는 프로세스를 **멈춘 뒤에만** — 이름 바꾸기는 떠 있어도 된다(10-28 실측 · Windows 가 막는 것은 올린
#    모듈 파일을 지우는 것 = npm 의 EPERM)만 떠 있는 프로세스가 늦게 부르는 모듈(sharp 같은)이 새 판에서 섞인다. 실패하면 4 · 그대로.
#    drop 의 rm 은 Git Bash(msys) 의 것이라 쓰는 중인 파일도 옆으로 치우고 지운다(node 의 지우기와 다르다 · test/stage-deps.test.ts).
set -u
NPM="${STAGE_DEPS_NPM:-npm}"

part_name() { if [ "$1" = . ]; then echo root; else echo "$1"; fi; }

drop_stage() { # drop_stage <저장소> <옆 폴더> — worktree 를 걷는다(남은 node_modules 째)
  local repo="$1" stage="$2"
  if [ -e "$stage" ]; then
    git -C "$repo" worktree remove --force "$stage" 2> /dev/null || { rm -rf "$stage" && git -C "$repo" worktree prune; }
  fi
  [ ! -e "$stage" ] || { echo "옆 폴더를 다 못 치웠다: $stage"; return 1; }
}

drop() { # drop <저장소> <옆 폴더> <옛 것 둘 곳>
  drop_stage "$1" "$2" || return 1
  rm -rf "$3"
  [ ! -e "$3" ] || { echo "옛 것을 다 못 치웠다: $3"; return 1; }
}

prepare() { # prepare <저장소> <커밋> <옆 폴더> <부분…>
  local repo="$1" commit="$2" stage="$3" p
  shift 3
  [ $# -gt 0 ] || { echo "부분이 없다(. | hub-ui)"; return 1; }
  [ ! -e "$stage" ] || { echo "옆 폴더 $stage 가 이미 있다 — 앞 배포가 남긴 것(stage-deps.sh drop 으로 치운 뒤 다시)"; return 1; }
  git -C "$repo" worktree add --quiet --detach "$stage" "$commit" || { echo "옆 폴더 worktree 를 못 만들었다"; return 1; }
  for p in "$@"; do
    [ -f "$stage/$p/package-lock.json" ] || { echo "$p 에 package-lock.json 이 없다"; drop_stage "$repo" "$stage"; return 1; }
    echo "옆 폴더 npm ci: $(part_name "$p")"
    (cd "$stage/$p" && $NPM ci --no-audit --no-fund) || { echo "옆 폴더 npm ci 실패: $(part_name "$p") — 옆 폴더를 걷는다(실행 폴더 무변경)"; drop_stage "$repo" "$stage"; return 1; }
  done
}

swap() { # swap <실행 폴더> <옆 폴더> <옛 것 둘 곳> <부분>
  local live="$1" stage="$2" trash="$3" p="$4"
  local src="$stage/$p/node_modules" dst="$live/$p/node_modules" old
  old="$trash/$(part_name "$p")-node_modules"
  [ -d "$src" ] || { echo "옆 폴더에 $(part_name "$p") node_modules 가 없다"; return 1; }
  [ ! -e "$old" ] || { echo "$old 가 이미 있다"; return 1; }
  mkdir -p "$trash" || return 1
  if [ -e "$dst" ]; then
    mv "$dst" "$old" 2> /dev/null || {
      echo "실행 폴더 $(part_name "$p") node_modules 를 못 옮겼다(권한 · 다른 프로그램이 그 폴더를 잡고 있나) · 그대로 둔다"
      return 4
    }
  fi
  mv "$src" "$dst" 2> /dev/null || {
    echo "새 node_modules 를 못 옮겼다 — 옛 것을 되돌린다"
    [ -e "$old" ] && mv "$old" "$dst"
    return 4
  }
  echo "바꿔 끼움: $(part_name "$p") node_modules(옛 것 → $old)"
}

case "${1:-}" in
  prepare) [ $# -ge 5 ] || { echo "사용: stage-deps.sh prepare <저장소> <커밋> <옆 폴더> <부분…>"; exit 1; }; shift; prepare "$@"; exit $? ;;
  swap) [ $# -eq 5 ] || { echo "사용: stage-deps.sh swap <실행 폴더> <옆 폴더> <옛 것 둘 곳> <부분>"; exit 1; }; shift; swap "$@"; exit $? ;;
  drop) [ $# -eq 4 ] || { echo "사용: stage-deps.sh drop <저장소> <옆 폴더> <옛 것 둘 곳>"; exit 1; }; shift; drop "$@"; exit $? ;;
  *) echo "사용: stage-deps.sh prepare|swap|drop …"; exit 1 ;;
esac
