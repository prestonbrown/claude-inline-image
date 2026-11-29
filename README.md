# inline-image

A Claude Code mod that draws pictures and videos inline in the terminal, in the
transcript itself.

- **Pasted images** draw under your message, in the CLI too.
- **Images Claude reads** with the Read tool draw under the Read row.
- **`show_image` / `show_video`**: tools Claude calls on its own after visual
  work (a screenshot, a chart, a recording). They support a before/after
  compare, a changes and checks sidebar, and version history. Videos autoplay,
  with sound when the clip has it, and stop when scrolled off screen.
- **`/img <path>`** opens an image or video in a pane; **`/play <video>`**
  plays a clip in a pane, with sound.
- Works locally and over SSH with tmux. Pictures travel to the client as bytes,
  and sound plays on the machine you're sitting at.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install inline-image --marketplace prestonbrown/claude-inline-image
```

Answer `y` to add the marketplace, then pick a scope (user scope loads it in
every session).

From a shell:

```
claude plugin install inline-image --marketplace prestonbrown/claude-inline-image
```

## Requirements

- A terminal with kitty graphics: **Ghostty** or **kitty**.
- Under tmux, passthrough on: `set -g allow-passthrough on`.
- **ffmpeg** for videos, and on Linux for pictures other than PNG.
- **ImageMagick** (`magick` or `convert`) for converting pasted and read
  images that aren't PNG.

When pictures can't draw, the mod draws a notice in their place saying why,
with a prompt you can copy for Claude to fix it.

## Development

```
claude --plugin-dir /path/to/claude-inline-image   # run it from a checkout
claude plugin test /path/to/claude-inline-image    # the test suite
```

## Credits

The show tools, compare view, version history and notices are adapted from
[claude-show-your-work](https://github.com/iamumeransari/claude-show-your-work)
by Umer Ansari (MIT).
