import { expect, test } from 'claude-code/testing'
import { fail, ok, world } from './world'

const env = (argv: readonly string[]) =>
  argv[0] === 'sh' && String(argv[2] ?? '').includes('XDG_RUNTIME_DIR') ? ok('/Users/x\n/tmp/rt\n') : undefined

test('/play with no path prints usage', async ($, on) => {
  world(on, env)
  const r = await $.command.run({ command: 'play', args: '' } as never)
  expect(JSON.stringify(r)).toContain('Usage: /play')
})

test('/play on a file without a video stream says so', async ($, on) => {
  world(on, argv => env(argv) ?? (argv[0] === 'ffprobe' ? fail('No such file') : undefined))
  const r = await $.command.run({ command: 'play', args: '/nope.mp4' } as never)
  expect(JSON.stringify(r)).toContain('Cannot read a video stream')
})
