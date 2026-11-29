# store.sh DIR REAL ID EXT META CAP_KB
s="$t/store"; mkdir -p "$s"; src="$t/pic.png"; head -c 2048 /dev/urandom > "$src"
put() { sh "$root/scripts/store.sh" "$s" "$src" "$1" .png "{\"id\":\"$1\",\"ext\":\".png\"}" "${2:-200000}"; }
put aaaaa1
check "store copies the file and writes its record" '[ -f "$s/aaaaa1.png" ] && [ -f "$s/aaaaa1.json" ] && cmp -s "$src" "$s/aaaaa1.png"'
old "$s/aaaaa1.json" 8; old "$s/aaaaa1.png" 8
put aaaaa2
check "store drops a record older than 7 days, file and all" '[ ! -f "$s/aaaaa1.json" ] && [ ! -f "$s/aaaaa1.png" ]'
check "store keeps the new one" '[ -f "$s/aaaaa2.json" ]'
i=0; while [ $i -lt 52 ]; do put "$(printf 'c%05d' $i)"; i=$((i + 1)); done
check "store keeps the newest 50 records" '[ "$(ls "$s"/*.json | wc -l | tr -d " ")" = 50 ]'
put zzzzz9 1
check "store over its cap keeps the one just written" '[ -f "$s/zzzzz9.json" ] && [ -f "$s/zzzzz9.png" ]'
check "store over its cap drops older records" '[ "$(ls "$s"/*.json | wc -l | tr -d " ")" -lt 50 ]'
check "store fails on a missing source" '! sh "$root/scripts/store.sh" "$s" "$t/nope.png" bbbbb1 .png "{}" 200000'
sp="$t/with space/store"; mkdir -p "$sp"; touch "$t/with.keep"
sh "$root/scripts/store.sh" "$sp" "$src" sp0001 .png '{}' 200000
sh "$root/scripts/store.sh" "$sp" "$src" sp0002 .png '{}' 1
check "store under a path with a space deletes nothing outside its folder" '[ -f "$t/with.keep" ]'
check "store under a path with a space still applies its cap" '[ ! -f "$sp/sp0001.json" ] && [ -f "$sp/sp0002.json" ]'
