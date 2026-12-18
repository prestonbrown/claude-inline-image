# inline-image

A Claude Code mod that draws pictures and videos inline in the terminal, in the
transcript itself.

- **Pasted images** draw under your message, in the CLI too.
- **Images Claude reads** with the Read tool draw under the Read row.
- In Claude Code 2.1.353 and later, the fullscreen transcript draws its own
  thumbnails of these two, so the mod leaves them to it. With
  `CLAUDE_CODE_IMAGE_THUMBNAILS=0`, or outside fullscreen, the mod draws them.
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
- Under tmux, `scripts/tmux-kitty-rewrap` forwards each pane's pictures to the
  terminals attached to its session. Start it per pane, e.g. from a
  SessionStart hook:
  `tmux pipe-pane -O -t "$TMUX_PANE" "/path/to/scripts/tmux-kitty-rewrap #{pane_id}"`.
  A client attached over SSH gets each picture as inline data, since it can't
  read this machine's files, and is sent nothing for a picture it can't be
  given.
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
