# desktop-open.sh TARGET (Linux only: macOS uses open, which returns at once)
if [ "$(uname -s)" = Linux ]; then
  ob="$t/open-bin"; mkdir -p "$ob"
  printf '#!/bin/sh\necho "$1" > "%s/opened"\nsleep 5\n' "$t" > "$ob/xdg-open"; chmod +x "$ob/xdg-open"
  s0=$(date +%s)
  out=$(PATH="$ob:$PATH" sh "$root/scripts/desktop-open.sh" "$t/pic one.png")
  s1=$(date +%s)
  check "desktop-open returns while the viewer is still open" '[ $((s1 - s0)) -lt 3 ]'
  i=0; while [ ! -s "$t/opened" ] && [ $i -lt 20 ]; do sleep 0.1; i=$((i + 1)); done
  check "desktop-open hands the viewer the whole path" '[ "$(cat "$t/opened")" = "$t/pic one.png" ]'
fi
