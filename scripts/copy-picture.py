"""Put a picture on the clipboard of the terminal the person is looking at.

    python3 -I copy-picture.py <file> [<tmux pane id>]

Writes the kitty clipboard protocol (OSC 5522) for image/png to the session's
tty: the tmux pane's tty, wrapped for passthrough, when a pane id is given;
else the controlling tty of the nearest ancestor that has one (Claude Code).
Over ssh this lands on the client's terminal, so the picture reaches the
clipboard of the machine the person sits at.

Each packet is one write() call, so the bytes of a packet never interleave
with the frames Claude Code draws to the same tty. A non-PNG is converted
first. Prints "sent <bytes>" on success; exits 1 with a reason otherwise.
"""

import base64
import os
import shutil
import subprocess
import sys

CHUNK = 4096  # the spec's limit per packet, before base64
ESC = b"\x1b"
ST = ESC + b"\\"
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"


def fail(why: str) -> None:
    print(why, file=sys.stderr)
    sys.exit(1)


def png_bytes(path: str) -> bytes:
    with open(path, "rb") as f:
        data = f.read()
    if data.startswith(PNG_MAGIC):
        return data
    for argv in (["magick", path, "png:-"], ["convert", path, "png:-"]):
        if shutil.which(argv[0]):
            out = subprocess.run(argv, capture_output=True, timeout=30)
            if out.returncode == 0 and out.stdout.startswith(PNG_MAGIC):
                return out.stdout
    fail(f"not a PNG and no ImageMagick to convert it: {path}")
    return b""


def pane_tty(pane: str) -> str:
    out = subprocess.run(["tmux", "display", "-p", "-t", pane, "#{pane_tty}"], capture_output=True, text=True, timeout=5)
    return out.stdout.strip() if out.returncode == 0 else ""


def ancestor_tty() -> str:
    pid = os.getppid()
    for _ in range(40):
        out = subprocess.run(["ps", "-o", "tty=,ppid=", "-p", str(pid)], capture_output=True, text=True, timeout=5)
        fields = out.stdout.split()
        if len(fields) < 2:
            return ""
        tty, parent = fields[0], fields[1]
        if tty not in ("?", "??", "-"):
            return tty if tty.startswith("/dev/") else f"/dev/{tty}"
        pid = int(parent)
        if pid <= 1:
            return ""
    return ""


def packets(data: bytes):
    mime = base64.b64encode(b"image/png")
    yield b"5522;type=write"
    for i in range(0, len(data), CHUNK):
        # Each chunk is a multiple of 3 bytes except the last, so only the
        # concatenation is padded, as the spec allows.
        yield b"5522;type=wdata:mime=" + mime + b";" + base64.b64encode(data[i : i + CHUNK])
    yield b"5522;type=wdata"


def frame(body: bytes, tmux: bool) -> bytes:
    osc = ESC + b"]" + body + ST
    # tmux passthrough: DCS tmux; <the sequence, every ESC doubled> ST
    return ESC + b"Ptmux;" + osc.replace(ESC, ESC + ESC) + ST if tmux else osc


def main() -> None:
    if len(sys.argv) < 2:
        fail("usage: copy-picture.py <file> [<tmux pane id>]")
    path, pane = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else "")
    data = png_bytes(path)
    tty = pane_tty(pane) if pane else ancestor_tty()
    if not tty:
        fail("no terminal to send it to")
    fd = os.open(tty, os.O_WRONLY | os.O_NOCTTY)
    try:
        for body in packets(data):
            out = frame(body, bool(pane))
            while out:
                out = out[os.write(fd, out) :]
    finally:
        os.close(fd)
    print(f"sent {len(data)}")


if __name__ == "__main__":
    main()
