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
# A command wrapped in tmux passthrough reaches the clients through tmux
# itself, so the local client is not sent a second copy, while an SSH client
# still gets the passthrough upload inline. A command that still holds an ESC
# is dropped and reported once, then as a count of repeats.
: > "$rw/local.tty"; : > "$rw/remote.tty"; : > "$rw/err.log"
printf '\033Ptmux;\033\033_Ga=T,t=f,i=21,f=100;%s\033\033\\\033\\\033Ptmux;\033\033_Ga=p,U=1,i=21\033\033\\\033\\\033_Ga=p,i=22\033x\033\\\033_Ga=p,i=23\033x\033\\\033_Ga=p,i=24\033x\033\\' "$good" \
  | TMUX_KITTY_REWRAP_ERRLOG="$rw/err.log" PATH="$rw/bin:$PATH" python3 "$root/scripts/tmux-kitty-rewrap" %0
check "rewrap: a passthrough-wrapped command is not sent again to the local client" '! grep -aq "i=21" "$rw/local.tty"'
check "rewrap: an SSH client gets a passthrough upload inline and its placement, with no stray ESC" 'grep -aq "t=d" "$rw/remote.tty" && grep -aq "a=p,U=1,i=21,q=2" "$rw/remote.tty"'
check "rewrap: a command holding an ESC is never forwarded" '! grep -aq "i=2[234]" "$rw/local.tty"'
check "rewrap: the first malformed command is reported, the rest as one count" '[ "$(grep -c "dropped a malformed" "$rw/err.log")" = 1 ] && grep -q "i=22" "$rw/err.log" && grep -q "last message repeated 2 times" "$rw/err.log"'
kill "$lpid" "$rpid" 2>/dev/null; wait "$lpid" "$rpid" 2>/dev/null
