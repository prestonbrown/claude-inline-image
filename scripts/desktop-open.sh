# desktop-open.sh TARGET - opens TARGET with the desktop's default app and returns at once.
# On a desktop xdg-open does not recognise (COSMIC, a bare window manager) it runs the
# viewer in the foreground, and a caller waiting on it kills the viewer at its timeout.
# The viewer starts in its own session, holding none of the caller's streams.
setsid -f xdg-open "$1" >/dev/null 2>&1 </dev/null
