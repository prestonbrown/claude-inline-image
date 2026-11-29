import { expect, test } from 'claude-code/testing'
import { audioArgv, isRemote, passthroughOff, reachArgv, soundRoutes, sourceFor, sshClientOf, stopArgv, tokenOf } from '../hooks/transport'

test('frames travel as bytes when the client is remote or forced', () => {
  expect(isRemote(false, undefined)).toBe(false)
  expect(isRemote(true, undefined)).toBe(true)
  expect(isRemote(false, '192.168.1.20')).toBe(true)
  expect(isRemote(false, '')).toBe(false)
})

test('a frame source is a path locally and bytes remotely', () => {
  expect(sourceFor('/f/a.png', false)).toEqual({ file: '/f/a.png', format: 'png' })
  expect(sourceFor('/f/a.png', true, 'QUJD')).toEqual({ png: 'QUJD' })
})

test('sound plays here with ffplay or on the client over ssh', () => {
  expect(audioArgv({ path: '/v.mp4', root: '/m' })).toEqual(['ffplay', '-nodisp', '-autoexit', '-loglevel', 'warning', '/v.mp4'])
  expect(audioArgv({ path: '/v.mp4', root: '/m', route: { host: '10.0.0.2' }, token: 'tu1' }))
    .toEqual(['sh', '/m/scripts/remote-audio.sh', '/v.mp4', '10.0.0.2', '0', 'tu1', ''])
})

test('passthrough reads off only from a successful tmux answer', () => {
  expect(passthroughOff('off\n', 0)).toBe(true)
  expect(passthroughOff('OFF', 0)).toBe(true)
  expect(passthroughOff('on', 0)).toBe(false)
  expect(passthroughOff('off', 1)).toBe(false)
  expect(passthroughOff('', 0)).toBe(false)
})

test('sound can start part-way through', () => {
  expect(audioArgv({ path: '/v.mp4', root: '/m', at: 2.5 })).toEqual(['ffplay', '-nodisp', '-autoexit', '-loglevel', 'warning', '-ss', '2.5', '/v.mp4'])
  expect(audioArgv({ path: '/v.mp4', root: '/m', route: { host: 'h' }, at: 2.5, token: 't' })[4]).toBe('2.5')
})

test('a remote player is stopped by its token, which holds only safe characters', () => {
  expect(stopArgv('/m', { host: 'h' }, 'tu1')).toEqual(['sh', '/m/scripts/remote-stop.sh', 'h', 'tu1', ''])
  expect(tokenOf('toolu_01AbC;rm -rf')).toBe('toolu01abcrm-rf')
  expect(tokenOf('$$$')).toBe('play')
})

test('a plain ssh login names its client from SSH_CONNECTION', () => {
  expect(sshClientOf('192.168.1.20 51234 192.168.1.10 22')).toBe('192.168.1.20')
  expect(sshClientOf('')).toBe(undefined)
  expect(sshClientOf(undefined)).toBe(undefined)
})

test('sound tries the reverse tunnel first, then the client directly', () => {
  expect(soundRoutes('192.168.10.4', 2222)).toEqual([{ host: 'localhost', port: 2222 }, { host: '192.168.10.4' }])
  expect(soundRoutes('192.168.10.4', undefined)).toEqual([{ host: 'localhost', port: 2222 }, { host: '192.168.10.4' }])
  expect(soundRoutes('192.168.10.4', 3333)[0]).toEqual({ host: 'localhost', port: 3333 })
})

test('a tunnel route names its port and a host key alias of its own', () => {
  const r = reachArgv({ host: 'localhost', port: 2222 })
  expect(r.slice(-2)).toEqual(['localhost', 'true'])
  expect(r.join(' ')).toContain('-p 2222')
  expect(r.join(' ')).toContain('HostKeyAlias=inline-image-tunnel-2222')
  expect(reachArgv({ host: 'h' }).join(' ')).not.toContain('-p ')
  const a = audioArgv({ path: '/v.mp4', root: '/m', route: { host: 'localhost', port: 2222 }, token: 't' })
  expect(a).toEqual(['sh', '/m/scripts/remote-audio.sh', '/v.mp4', 'localhost', '0', 't', '2222'])
  expect(stopArgv('/m', { host: 'localhost', port: 2222 }, 't')).toEqual(['sh', '/m/scripts/remote-stop.sh', 'localhost', 't', '2222'])
})
