# Runs the mod's shell scripts and the ffmpeg command shapes for real.
# sh tests/shell/run.sh, from the mod root. Prints one line per check.
set -u
root=$(pwd)
t=$(mktemp -d "${TMPDIR:-/tmp}/inline-image-test.XXXXXX")
trap 'rm -rf "$t"' EXIT
fails=0
check() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; fails=$((fails + 1)); fi; }
old() { if [ "$(uname -s)" = Darwin ]; then touch -t "$(date -v-"$2"d +%Y%m%d%H%M)" "$1"; else touch -d "$2 days ago" "$1"; fi; }

for s in "$root"/tests/shell/*.part.sh; do . "$s"; done

echo "$fails failed"
[ "$fails" -eq 0 ]
