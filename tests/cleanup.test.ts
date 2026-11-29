import { expect, mock, test } from 'claude-code/testing'
import { boot, TMP } from './world'

test('session start cleans week-old frames, then trims the cache to its cap', async ($, on) => {
  const clock = mock.clock(on)
  const w = boot(on, { ownClock: true })
  await $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true } as never)
  await clock.settle()
  const scripts = w.runs.filter(r => r[0] === 'sh' && /\/scripts\/(clean|trim)\.sh$/.test(String(r[1])))
  expect(scripts.map(r => String(r[1]).split('/').pop())).toEqual(['clean.sh', 'trim.sh'])
  expect(scripts[0]!.slice(2)).toEqual([TMP])
  expect(scripts[1]!.slice(2, 4)).toEqual([TMP, '500000'])
})
