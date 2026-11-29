# Prints this user's private frames cache, creating it: a fixed name in a
# shared /tmp could be made first, or pointed elsewhere, by another user.
base="${XDG_RUNTIME_DIR:-${TMPDIR:-/tmp}}"; base="${base%/}"
d="$base/inline-image-$(id -u)"
mkdir -m 700 -p "$d" 2>/dev/null
if [ -d "$d" ] && [ ! -L "$d" ] && [ -O "$d" ]; then
  chmod 700 "$d"; printf '%s' "$d"
else
  mktemp -d "$base/inline-image-XXXXXX"
fi
