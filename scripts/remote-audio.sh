# remote-audio.sh FILE HOST AT TOKEN [PORT] - plays FILE's soundtrack from
# second AT on HOST (the SSH client's machine, macOS), or through a reverse
# tunnel on localhost:PORT: uploads it, then runs afplay there with its pid in
# /tmp/inline-video-TOKEN.pid so remote-stop.sh can end it; afplay outlives
# the ssh connection otherwise. afplay cannot read stdin.
case $4 in *[!a-z0-9-]*|'') exit 2 ;; esac
case $5 in *[!0-9]*) exit 2 ;; esac
set -- "$1" "$2" "$3" "$4" "$5"
if [ -n "$5" ]; then via="-p $5 -o HostKeyAlias=inline-image-tunnel-$5 -o StrictHostKeyChecking=accept-new"; else via=""; fi
# $via holds only fixed words and digits, so it is left unquoted to split.
ffmpeg -v error -ss "$3" -i "$1" -vn -c:a aac -b:a 128k -f adts - |
  ssh -o BatchMode=yes -o ConnectTimeout=5 $via "$2" "f=/tmp/inline-video-$4.aac; p=/tmp/inline-video-$4.pid; cat > \"\$f\" && { afplay \"\$f\" & echo \$! > \"\$p\"; wait; }; rm -f \"\$f\" \"\$p\""
