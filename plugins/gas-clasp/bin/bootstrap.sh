#!/bin/sh
# plugin の script の入口。Bun を探し、無ければ承認を得た時だけ入れて、src/cli.ts を動かす。
# 使い方: sh bootstrap.sh <command> [引数...]。command の一覧は --help で出る
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
migration='https://github.com/wywy-llc/gas-clasp-claude-plugin#login-の移行'

# session の開始時の hook は、GAS と関係の無い folder と、対応していない端末では何も出さない (NR-004)。
if [ "${1:-}" = session-start ]; then
  [ "$(uname -s)" = Darwin ] || exit 0
  if [ ! -f .clasp.json ] && [ ! -f appsscript.json ]; then
    dir=$PWD
    until [ -f "$dir/package.json" ] && grep -q '"gasClasp"' "$dir/package.json"; do
      [ "$dir" = / ] && exit 0
      dir=$(dirname "$dir")
    done
  fi
fi

if [ "$(uname -s)" != Darwin ]; then
  echo "この版の gas-clasp は macOS だけに対応している。この端末は何も変えていない。"
  echo "clasp の login を自分の OAuth client に移す手順: $migration"
  exit 1
fi

find_bun() {
  for candidate in "$(command -v bun 2>/dev/null || true)" \
    "${GAS_CLASP_BREW_BIN:-/opt/homebrew/bin}/bun" /usr/local/bin/bun "$HOME/.bun/bin/bun"; do
    if [ -n "$candidate" ] && [ -x "$candidate" ]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  return 1
}

if ! bun=$(find_bun); then
  if [ "${1:-}" = session-start ]; then
    echo "gas-clasp の検査で、GAS の作業に要る Bun が無かった。本人が GAS の作業を頼んだ時に、skill gas-clasp:setting-up-gas で直す。頼まれるまでは、直し始めない。"
    exit 0
  fi
  approved=no
  for argument in "$@"; do
    case $argument in
      --approve-tools) [ "$approved" = check ] || approved=yes ;;
      --check) approved=check ;; # 検査だけの時は、承認の引数があっても入れない
    esac
  done
  if [ "$approved" != yes ]; then
    echo "fail Bun: 入っていない。次に: 下の文を本人に示し、承認されたら --approve-tools を付けて同じ command を打つ"
    for stage in clasp login "Apps Script API" project build; do
      echo "skip $stage: Bun を入れてから検査する"
    done
    echo
    cat "$root/bin/consent.txt"
    exit 1
  fi
  if command -v brew >/dev/null 2>&1; then
    brew install oven-sh/bun/bun
  else
    curl -fsSL https://bun.com/install | bash
  fi
  if ! bun=$(find_bun); then
    echo "fail Bun: 入れられなかった。次に: https://bun.com/docs/installation の手順で入れてから、もう一度打つ"
    exit 1
  fi
  # doctor が、承認を受けて入れたことを記録する。
  export GAS_CLASP_BUN_INSTALLED=1
fi

exec "$bun" "$root/src/cli.ts" "$@"
