# trim.sh DIR CAP_KB "IN_USE..." - deletes the oldest frame folders until DIR
# is under CAP_KB, keeping the newest two and the ones named in IN_USE; only
# inside a folder this user owns.
[ -d "$1" ] && [ ! -L "$1" ] && [ -O "$1" ] && cd -P "$1" 2>/dev/null || exit 0
all=$(ls -dtr v-* 2>/dev/null); n=$(printf '%s\n' "$all" | grep -c .)
for d in $(printf '%s\n' "$all" | head -n $((n > 2 ? n - 2 : 0))); do
  [ "$(du -sk . | cut -f1)" -le "$2" ] && break
  case " $3 " in *" $d "*) continue ;; esac
  [ -L "$d" ] || rm -rf "./$d"
done
true
