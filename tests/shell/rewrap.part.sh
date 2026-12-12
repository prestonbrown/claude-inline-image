# tmux-kitty-rewrap with tmux stood in for: one client attached locally and
# one over SSH, told apart by SSH_CONNECTION in each client process.
rw="$t/rewrap"; mkdir -p "$rw/bin"
sleep 30 & lpid=$!
env SSH_CONNECTION="10.0.0.2 5000 10.0.0.1 22" sleep 30 & rpid=$!
printf '#!/bin/sh\ncase "$1" in display) echo "\\$0";; list-clients) printf "%%s %%s\\n%%s %%s\\n" "%s/local.tty" %s "%s/remote.tty" %s;; esac\n' \
  "$rw" "$lpid" "$rw" "$rpid" > "$rw/bin/tmux"
chmod +x "$rw/bin/tmux"
head -c 9000 /dev/urandom > "$rw/img.png"
good=$(printf '%s' "$rw/img.png" | base64 | tr -d '\n')
bad=$(printf '%s' "$rw/missing.png" | base64 | tr -d '\n')
: > "$rw/local.tty"; : > "$rw/remote.tty"
printf '\033_Ga=T,t=f,i=7,f=100;%s\033\\\033_Ga=p,i=7\033\\\033_Ga=T,t=f,i=9,f=100;%s\033\\\033_Ga=p,i=9\033\\' "$good" "$bad" \
  | PATH="$rw/bin:$PATH" python3 "$root/scripts/tmux-kitty-rewrap" %0
check "rewrap: the local client gets the path as sent" 'grep -aq "t=f,i=7" "$rw/local.tty" && grep -aq "t=f,i=9" "$rw/local.tty"'
check "rewrap: every command it forwards asks for no reply" '! grep -ao "_G[^;\\\\]*" "$rw/local.tty" "$rw/remote.tty" | grep -vq "q=2"'
check "rewrap: the SSH client gets the image inline, never the path" '! grep -aq "t=f" "$rw/remote.tty" && grep -aq "t=d" "$rw/remote.tty"'
check "rewrap: the inline data is the file" 'python3 - "$rw" <<PY
import base64, re, sys
d = sys.argv[1]
cmds = re.findall(rb"\x1b_G(.*?)\x1b\\\\", open(d + "/remote.tty", "rb").read(), re.S)
data = b"".join(c.partition(b";")[2] for c in cmds if b"m=" in c.partition(b";")[0])
sys.exit(base64.b64decode(data) != open(d + "/img.png", "rb").read())
PY'
check "rewrap: an unreadable path sends the SSH client nothing for that image" '! grep -aq "i=9" "$rw/remote.tty"'
# A placement for a picture uploaded before this tap started (the SSH client
# never got it) reaches only the local client; a direct chunked upload reaches
# the SSH client whole, so its later placement is sent too.
: > "$rw/local.tty"; : > "$rw/remote.tty"
printf '\033_Ga=p,U=1,i=4294967295\033\\\033_Ga=t,i=11,f=100,m=1;AAAA\033\\\033_Gm=0;BBBB\033\\\033_Ga=p,i=11\033\\' \
  | PATH="$rw/bin:$PATH" python3 "$root/scripts/tmux-kitty-rewrap" %0
check "rewrap: a placement for a picture the SSH client never got stays local" 'grep -aq "i=4294967295" "$rw/local.tty" && ! grep -aq "i=4294967295" "$rw/remote.tty"'
check "rewrap: a chunked direct upload and its placement reach the SSH client" 'grep -aq "BBBB" "$rw/remote.tty" && grep -aq "a=p,i=11" "$rw/remote.tty"'
kill "$lpid" "$rpid" 2>/dev/null; wait "$lpid" "$rpid" 2>/dev/null
