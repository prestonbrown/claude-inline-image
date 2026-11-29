# clean.sh DIR - deletes anything in DIR older than a week, without following links.
[ -d "$1" ] && [ ! -L "$1" ] && [ -O "$1" ] || exit 0
find -P "$1" -mindepth 1 -maxdepth 1 -mtime +7 -exec rm -rf {} + 2>/dev/null
true
