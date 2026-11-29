# pick-tmp.sh
d=$(XDG_RUNTIME_DIR="$t/rt" TMPDIR=/nonexistent sh "$root/scripts/pick-tmp.sh" 2>/dev/null || true)
mkdir -p "$t/rt"
d=$(XDG_RUNTIME_DIR="$t/rt" sh "$root/scripts/pick-tmp.sh")
check "pick-tmp prefers XDG_RUNTIME_DIR" '[ "$d" = "$t/rt/inline-image-$(id -u)" ]'
check "pick-tmp makes it mode 700" '[ "$(ls -ld "$d" | cut -c1-10)" = drwx------ ]'
mkdir -p "$t/other"; ln -s "$t/other" "$t/rt2" 2>/dev/null; mkdir -p "$t/rt3"; ln -s "$t/other" "$t/rt3/inline-image-$(id -u)"
e=$(XDG_RUNTIME_DIR="$t/rt3" sh "$root/scripts/pick-tmp.sh")
check "pick-tmp refuses a symlinked folder" '[ "$e" != "$t/rt3/inline-image-$(id -u)" ] && [ -d "$e" ] && [ ! -L "$e" ]'

# trim.sh: cap 0 deletes all but the newest two and the in-use one
c="$t/cache"; mkdir -p "$c"
for n in 1 2 3 4 5; do mkdir "$c/v-$n"; head -c 4096 /dev/zero > "$c/v-$n/f00001.png"; old "$c/v-$n" "$((10 - n))"; done
sh "$root/scripts/trim.sh" "$c" 0 "v-1"
check "trim keeps the newest two" '[ -d "$c/v-5" ] && [ -d "$c/v-4" ]'
check "trim keeps an in-use folder" '[ -d "$c/v-1" ]'
check "trim removes the rest" '[ ! -d "$c/v-2" ] && [ ! -d "$c/v-3" ]'
mkdir -p "$c/v-9"; sh "$root/scripts/trim.sh" "$c" 999999 ""
check "trim under the cap removes nothing" '[ -d "$c/v-9" ] && [ -d "$c/v-1" ]'
check "trim on a missing dir is a no-op" 'sh "$root/scripts/trim.sh" "$t/none" 0 ""'

# clean.sh: older than 7 days goes
k="$t/clean"; mkdir -p "$k/v-old" "$k/v-new"; old "$k/v-old" 8
sh "$root/scripts/clean.sh" "$k"
check "clean removes an entry 8 days old" '[ ! -d "$k/v-old" ]'
check "clean keeps a fresh entry" '[ -d "$k/v-new" ]'

# The decode command shapes media.ts builds, against a real 3 s clip.
if command -v ffmpeg >/dev/null; then
  v="$t/clip.mp4"; f="$t/frames"; mkdir -p "$f"
  ffmpeg -v error -f lavfi -i testsrc=duration=3:size=320x240:rate=30 "$v"
  ffmpeg -v error -i "$v" -vf "fps=12,scale='min(960,iw)':-2" -frames:v 24 -compression_level 1 "$f/f%05d.png"
  check "first chunk writes f00001..f00024" '[ -f "$f/f00024.png" ] && [ ! -f "$f/f00025.png" ]'
  ffmpeg -v error -ss 2 -i "$v" -vf "fps=12,scale='min(960,iw)':-2" -frames:v 12 -start_number 25 -compression_level 1 "$f/f%05d.png"
  check "a later chunk numbers from -start_number" '[ -f "$f/f00025.png" ] && [ -f "$f/f00036.png" ] && [ ! -f "$f/f00037.png" ]'
  a=$(ffprobe -v error -select_streams a -show_entries stream=index -of csv=p=0 "$v")
  check "a silent clip reports no audio stream" '[ -z "$a" ]'
  ffmpeg -v error -f lavfi -i testsrc=duration=1:size=64x48 -f lavfi -i sine=duration=1 -shortest "$t/s.mp4"
  a=$(ffprobe -v error -select_streams a -show_entries stream=index -of csv=p=0 "$t/s.mp4")
  check "a clip with sound reports an audio stream" '[ -n "$a" ]'
  ffmpeg -v error -f lavfi -i sine=duration=1 "$t/only.m4a"
  out=$(ffmpeg -v error -i "$t/only.m4a" -vf "fps=12" -frames:v 24 "$t/o%05d.png" 2>&1)
  case "$out" in *"matches no streams"*|*"does not contain any stream"*|*"Output file is empty"*|*"Output file does not contain"*) r=1 ;; *) r=0 ;; esac
  check "sound-only input fails with text noticeOf calls no_picture ($out)" '[ "$r" = 1 ]'
  im=convert; [ "$(uname -s)" = Darwin ] && im=magick
  $im -size 4x4 xc:red "$t/x.bmp" && $im "$t/x.bmp[0]" -resize '1800x1800>' "$t/x.png"
  $im -size 800x480 xc:blue "$t/wide.png" && $im "$t/wide.png[0]" -resize '480x>' "$t/narrow.png"
  check "a picture narrows to 480 px for an SSH client" '[ "$($im identify -format %w "$t/narrow.png" 2>/dev/null || identify -format %w "$t/narrow.png")" = 480 ]'
  check "a BMP converts to PNG" '[ "$(head -c 4 "$t/x.png" | od -An -tx1 | tr -d " ")" = 89504e47 ]'
else
  echo "skip ffmpeg checks: no ffmpeg"
fi
