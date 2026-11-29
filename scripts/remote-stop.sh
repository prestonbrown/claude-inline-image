# remote-stop.sh HOST TOKEN [PORT] - ends the player remote-audio.sh started.
case $2 in *[!a-z0-9-]*|'') exit 2 ;; esac
case $3 in *[!0-9]*) exit 2 ;; esac
if [ -n "$3" ]; then via="-p $3 -o HostKeyAlias=inline-image-tunnel-$3 -o StrictHostKeyChecking=accept-new"; else via=""; fi
# $via holds only fixed words and digits, so it is left unquoted to split.
ssh -o BatchMode=yes -o ConnectTimeout=5 $via "$1" "p=/tmp/inline-video-$2.pid; [ -f \"\$p\" ] && kill \$(cat \"\$p\") 2>/dev/null; rm -f \"\$p\"; true"
