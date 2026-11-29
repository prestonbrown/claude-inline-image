# remote-audio.sh / remote-stop.sh, with ssh and afplay stood in for: ssh runs
# its last argument here, afplay is a long sleep that records its pid.
fake="$t/fakebin"; mkdir -p "$fake"
printf '#!/bin/sh\nfor a; do last=$a; done\nexec sh -c "$last"\n' > "$fake/ssh"
printf '#!/bin/sh\necho $$ > "%s/afplay.pid"\nexec sleep 30\n' "$t" > "$fake/afplay"
chmod +x "$fake/ssh" "$fake/afplay"
if command -v ffmpeg >/dev/null; then
  ffmpeg -v error -y -f lavfi -i sine=duration=3 "$t/tone.m4a"
  PATH="$fake:$PATH" sh "$root/scripts/remote-audio.sh" "$t/tone.m4a" localhost 0 test1 2222 &
  i=0; while [ ! -s "$t/afplay.pid" ] && [ $i -lt 50 ]; do sleep 0.1; i=$((i + 1)); done
  ap=$(cat "$t/afplay.pid" 2>/dev/null)
  check "remote audio starts the player" '[ -n "$ap" ] && kill -0 "$ap" 2>/dev/null'
  PATH="$fake:$PATH" sh "$root/scripts/remote-stop.sh" localhost test1 2222
  sleep 0.3
  check "remote stop ends the player" '! kill -0 "$ap" 2>/dev/null'
  check "remote stop leaves no pid file" '[ ! -f /tmp/inline-video-test1.pid ]'
  wait 2>/dev/null
fi
check "remote audio refuses a port that is not a number" '! sh "$root/scripts/remote-audio.sh" /x h 0 tok "22;id"'
check "remote stop refuses a token with unsafe characters" '! sh "$root/scripts/remote-stop.sh" h "a;b" 2222'
