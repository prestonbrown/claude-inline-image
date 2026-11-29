# store.sh DIR REAL ID EXT META CAP_KB - keeps REAL as version ID in DIR:
# DIR/ID.EXT (a copy, cloned where the file system can) and DIR/ID.json.
# Then, oldest first and never ID itself: records older than 7 days go,
# then all but the newest 50, then whatever keeps DIR over CAP_KB. A record
# goes with every file of its id (.EXT, .json, .shown).
dir=$1 real=$2 id=$3 ext=$4 meta=$5 cap=$6
[ -f "$real" ] || exit 1
mkdir -p "$dir" || exit 1
cp -c "$real" "$dir/$id$ext" 2>/dev/null || cp "$real" "$dir/$id$ext" || exit 1
printf '%s' "$meta" > "$dir/$id.json" || exit 1
drop() { [ "$1" = "$dir/$id.json" ] || rm -f "${1%.json}".*; }
find "$dir" -maxdepth 1 -name '*.json' -mtime +7 | while read -r f; do drop "$f"; done
ls -t "$dir"/*.json 2>/dev/null | tail -n +51 | while read -r f; do drop "$f"; done
ls -tr "$dir"/*.json 2>/dev/null | while IFS= read -r f; do
  [ "$(du -sk "$dir" | cut -f1)" -le "$cap" ] && break
  drop "$f"
done
true
