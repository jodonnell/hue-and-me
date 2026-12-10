// @vitest-environment node
import {
  SAVE_CONFIG,
  SAVE_FORMAT_VERSION,
  crc32Hex,
  decodeSaveCode,
  encodeSaveCode,
  fromBase64Url,
  parseSave,
  saveFileName,
  toBase64Url,
} from '../../src/save'
import { sampleSave } from './saveHelpers'

/** Gzips raw bytes and wraps them as a code, with a correct checksum. */
async function codeFor(json: string | Uint8Array<ArrayBuffer>, prefix = 'HUE1'): Promise<string> {
  const bytes = typeof json === 'string' ? new TextEncoder().encode(json) : json
  const stream = new CompressionStream('gzip')
  const writer = stream.writable.getWriter()
  void writer.write(bytes)
  void writer.close()
  const reader = stream.readable.getReader()
  const chunks: number[] = []
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(...(value as Uint8Array))
  }
  const data = toBase64Url(new Uint8Array(chunks))
  return `${prefix}.${crc32Hex(data)}.${data}`
}

describe('save codes', () => {
  it('round-trip a save', async () => {
    const save = sampleSave()
    const code = await encodeSaveCode(save)
    expect(code).toMatch(/^HUE1\.[0-9a-f]{8}\.[A-Za-z0-9_-]+$/)
    expect(await decodeSaveCode(code)).toEqual({ ok: true, save })
  })

  it('read codes broken over lines or wrapped in spaces', async () => {
    const code = await encodeSaveCode(sampleSave())
    const wrapped = `  ${code.slice(0, 20)}\n${code.slice(20, 50)}\r\n ${code.slice(50)}\n`
    expect(await decodeSaveCode(wrapped)).toEqual({ ok: true, save: sampleSave() })
  })

  it('catch a mistyped code with the checksum', async () => {
    const code = await encodeSaveCode(sampleSave())
    const last = code.at(-5)!
    const typo = code.slice(0, -5) + (last === 'A' ? 'B' : 'A') + code.slice(-4)
    expect(await decodeSaveCode(typo)).toEqual({ ok: false, error: 'damaged' })
    const wrongSum = code.replace(/^HUE1\.(.)/, (_, c: string) => `HUE1.${c === '0' ? '1' : '0'}`)
    expect(await decodeSaveCode(wrongSum)).toEqual({ ok: false, error: 'damaged' })
  })

  it('refuse truncated codes', async () => {
    const code = await encodeSaveCode(sampleSave())
    for (const cut of [code.length - 1, code.length - 10, 20, 15, 14, 6, 5]) {
      expect(await decodeSaveCode(code.slice(0, cut))).toEqual({ ok: false, error: 'damaged' })
    }
    expect(await decodeSaveCode('HUE1')).toEqual({ ok: false, error: 'damaged' })
  })

  it('refuse codes from a newer game, by wrapper or by save format', async () => {
    const code = await encodeSaveCode(sampleSave())
    expect(await decodeSaveCode(code.replace(/^HUE1/, 'HUE2'))).toEqual({
      ok: false,
      error: 'futureVersion',
    })
    const newer = await codeFor(JSON.stringify(sampleSave({ version: SAVE_FORMAT_VERSION + 1 })))
    expect(await decodeSaveCode(newer)).toEqual({ ok: false, error: 'futureVersion' })
  })

  it('refuse things that are not save codes', async () => {
    for (const text of ['hello', 'HUEX.1.2', 'https://example.com', 'HUE0.00000000.AAAA']) {
      expect(await decodeSaveCode(text)).toEqual({ ok: false, error: 'notACode' })
    }
    expect(await decodeSaveCode('   ')).toEqual({ ok: false, error: 'empty' })
    expect(await decodeSaveCode(42)).toEqual({ ok: false, error: 'notACode' })
    expect(await decodeSaveCode('HUE1.' + 'A'.repeat(SAVE_CONFIG.maxCodeChars))).toEqual({
      ok: false,
      error: 'tooLarge',
    })
  })

  it('refuse codes whose data is not gzip, JSON or a save', async () => {
    const notGzip = toBase64Url(new TextEncoder().encode('{"plain":"json"}'))
    expect(await decodeSaveCode(`HUE1.${crc32Hex(notGzip)}.${notGzip}`)).toEqual({
      ok: false,
      error: 'invalid',
    })
    expect(await decodeSaveCode(await codeFor('not json'))).toEqual({
      ok: false,
      error: 'invalid',
    })
    expect(await decodeSaveCode(await codeFor(new Uint8Array([0xff, 0xfe, 0x00])))).toEqual({
      ok: false,
      error: 'invalid',
    })
    expect(await decodeSaveCode(await codeFor('{"version":1}'))).toEqual({
      ok: false,
      error: 'invalid',
    })
    const bad = '$$$$'
    expect(await decodeSaveCode(`HUE1.${crc32Hex(bad)}.${bad}`)).toEqual({
      ok: false,
      error: 'damaged',
    })
  })

  it('stop unpacking a zip bomb as soon as it is too big', async () => {
    // A few KB of code that unpacks to over a megabyte.
    const bomb = await codeFor(new Uint8Array(4 * SAVE_CONFIG.maxJsonBytes))
    expect(bomb.length).toBeLessThan(SAVE_CONFIG.maxCodeChars)
    expect(await decodeSaveCode(bomb)).toEqual({ ok: false, error: 'tooLarge' })
  })

  it('apply migrations hooked in for older versions', async () => {
    const old = { ...sampleSave(), version: 1, label: 'Old label' } as Record<string, unknown>
    const migrations = {
      1: (save: Record<string, unknown>) => ({ ...save, version: 2, label: `${save.label} (v2)` }),
    }
    const code = await codeFor(JSON.stringify(old))
    const result = await decodeSaveCode(code, { version: 2, migrations })
    expect(result).toEqual({
      ok: true,
      save: { ...sampleSave(), version: 2, label: 'Old label (v2)' },
    })
    // No migration for the gap, or one that throws: not loadable.
    expect(await decodeSaveCode(code, { version: 2, migrations: {} })).toEqual({
      ok: false,
      error: 'invalid',
    })
    const throwing = {
      1: () => {
        throw new Error('nope')
      },
    }
    expect(parseSave(old, { version: 2, migrations: throwing })).toEqual({
      ok: false,
      error: 'invalid',
    })
  })

  it('name download files after the campaign', () => {
    expect(saveFileName(sampleSave())).toBe('hue-and-me-rosa-theo-2026-12-07.hue')
    expect(saveFileName(sampleSave({ label: '★★' }))).toBe('hue-and-me-campaign-2026-12-07.hue')
  })
})

describe('code helpers', () => {
  it('compute the standard CRC-32', () => {
    expect(crc32Hex('123456789')).toBe('cbf43926')
    expect(crc32Hex('')).toBe('00000000')
  })

  it('round-trip base64url of every length and refuse malformed text', () => {
    for (let n = 0; n < 10; n++) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 97 + 250) & 0xff)
      const text = toBase64Url(bytes)
      expect(text).toMatch(/^[A-Za-z0-9_-]*$/)
      expect(fromBase64Url(text)).toEqual(bytes)
    }
    expect(toBase64Url(new Uint8Array([0xfb, 0xff]))).toBe('-_8')
    expect(fromBase64Url('A')).toBeNull()
    expect(fromBase64Url('AB+/')).toBeNull()
    expect(fromBase64Url('AB==')).toBeNull()
    // Leftover bits must be zero.
    expect(fromBase64Url('-_9')).toBeNull()
  })
})
