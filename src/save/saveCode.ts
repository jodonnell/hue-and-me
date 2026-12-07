import { SAVE_CODE_VERSION, SAVE_CONFIG } from './config'
import { parseSave, type CampaignSave, type FormatOptions, type SaveResult } from './format'

/*
 * Save codes: a save as one line of text players can copy, paste, email or keep in a `.hue` file.
 *
 *   HUE1.<checksum>.<data>
 *
 * `<data>` is the save's JSON, gzipped (`CompressionStream`) and written in base64url (no
 * padding). `<checksum>` is the CRC-32 of `<data>` as 8 lowercase hex digits, so a code cut short
 * or mistyped is caught before it is unpacked. `1` is the wrapper's version
 * (`SAVE_CODE_VERSION`); the JSON carries its own format version (see `format.ts`).
 *
 * Codes are not encrypted or tamper-proof (the game is co-op): decoding treats every code as
 * untrusted, caps its size before and while unpacking, and checks the save it holds.
 */

/** CRC-32 (IEEE 802.3, as in gzip and PNG) lookup table. */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

/** CRC-32 of a string's UTF-16 code units (save-code data is ASCII), as 8 lowercase hex digits. */
export function crc32Hex(text: string): string {
  let crc = 0xffffffff
  for (let i = 0; i < text.length; i++) {
    crc = CRC_TABLE[(crc ^ text.charCodeAt(i)) & 0xff] ^ (crc >>> 8)
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0')
}

const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const BASE64URL_VALUES = new Map([...BASE64URL].map((char, index) => [char, index]))

/** Bytes as base64url, without padding. */
export function toBase64Url(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0
    const triple = (a << 16) | (b << 8) | c
    out += BASE64URL[(triple >> 18) & 63] + BASE64URL[(triple >> 12) & 63]
    if (i + 1 < bytes.length) out += BASE64URL[(triple >> 6) & 63]
    if (i + 2 < bytes.length) out += BASE64URL[triple & 63]
  }
  return out
}

/** Unpadded base64url back to bytes, or `null` if it isn't valid base64url. */
export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  if (text.length % 4 === 1) return null
  const bytes = new Uint8Array(Math.floor((text.length * 3) / 4))
  let bits = 0
  let value = 0
  let index = 0
  for (const char of text) {
    const digit = BASE64URL_VALUES.get(char)
    if (digit === undefined) return null
    value = (value << 6) | digit
    bits += 6
    if (bits >= 8) {
      bits -= 8
      bytes[index++] = (value >> bits) & 0xff
    }
  }
  // Leftover bits must be zero, so every code has exactly one spelling.
  if ((value & ((1 << bits) - 1)) !== 0) return null
  return bytes
}

/**
 * Runs `input` through a compression or decompression stream and collects the output. Stops
 * as soon as the output goes past `maxBytes` ('tooLarge'); 'failed' if the stream fails.
 */
async function pipe(
  stream: CompressionStream | DecompressionStream,
  input: Uint8Array<ArrayBuffer>,
  maxBytes: number
): Promise<Uint8Array<ArrayBuffer> | 'tooLarge' | 'failed'> {
  const writer = stream.writable.getWriter()
  const reader = stream.readable.getReader()
  let stopped = false
  // Fed in small slices, each written only once the one before has been taken in, while the
  // output is read meanwhile: a browser that unpacks a whole write at once then never holds more
  // than one slice's worth past the cap. Errors surface on the reader; the writer's are dropped.
  void (async () => {
    try {
      for (let at = 0; at < input.length && !stopped; at += SAVE_CONFIG.unpackSliceBytes) {
        await writer.ready
        if (stopped) return
        await writer.write(input.subarray(at, at + SAVE_CONFIG.unpackSliceBytes))
      }
      if (!stopped) await writer.close()
    } catch {
      // The reader reports what went wrong.
    }
  })()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      // Chunks may come from another realm (tests), so check by shape, not `instanceof`.
      const chunk = value as Uint8Array
      total += chunk.byteLength
      if (total > maxBytes) {
        stopped = true
        reader.cancel().catch(() => {})
        return 'tooLarge'
      }
      chunks.push(chunk)
    }
  } catch {
    stopped = true
    return 'failed'
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

/** The save as a save code. */
export async function encodeSaveCode(save: CampaignSave): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(save))
  const packed = await pipe(new CompressionStream('gzip'), json, Number.MAX_SAFE_INTEGER)
  if (typeof packed === 'string') throw new Error('Could not compress the save.')
  const data = toBase64Url(packed)
  return `${SAVE_CONFIG.codePrefix}${SAVE_CODE_VERSION}.${crc32Hex(data)}.${data}`
}

const CODE_HEAD = new RegExp(`^${SAVE_CONFIG.codePrefix}(\\d{1,6})(?:\\.|$)`, 'i')

/**
 * Reads a save code (pasted, from a file or from the partner). Whitespace anywhere is ignored, so
 * a code broken over lines still reads. Never throws; says why a code can't be used.
 */
export async function decodeSaveCode(
  text: unknown,
  options: FormatOptions = {}
): Promise<SaveResult> {
  if (typeof text !== 'string') return { ok: false, error: 'notACode' }
  if (text.length > SAVE_CONFIG.maxCodeChars) return { ok: false, error: 'tooLarge' }
  const code = text.replace(/\s+/g, '')
  if (!code) return { ok: false, error: 'empty' }
  const head = CODE_HEAD.exec(code)
  if (!head) return { ok: false, error: 'notACode' }
  const codeVersion = Number(head[1])
  if (codeVersion > SAVE_CODE_VERSION) return { ok: false, error: 'futureVersion' }
  if (codeVersion !== SAVE_CODE_VERSION) return { ok: false, error: 'notACode' }
  const parts = code.split('.')
  // Cut off before the data (or with its dots lost): damaged.
  if (parts.length !== 3) return { ok: false, error: 'damaged' }
  const [, checksum, data] = parts
  if (!/^[0-9a-f]{8}$/i.test(checksum) || !data) return { ok: false, error: 'damaged' }
  if (crc32Hex(data) !== checksum.toLowerCase()) return { ok: false, error: 'damaged' }
  const packed = fromBase64Url(data)
  if (!packed) return { ok: false, error: 'damaged' }
  let json: Uint8Array | 'tooLarge' | 'failed'
  try {
    json = await pipe(new DecompressionStream('gzip'), packed, SAVE_CONFIG.maxJsonBytes)
  } catch {
    json = 'failed'
  }
  if (json === 'tooLarge') return { ok: false, error: 'tooLarge' }
  // The checksum matched, so the code was made wrongly (not by this game).
  if (json === 'failed') return { ok: false, error: 'invalid' }
  let value: unknown
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json))
  } catch {
    return { ok: false, error: 'invalid' }
  }
  return parseSave(value, options)
}

/** A file name for downloading a save as a `.hue` file. */
export function saveFileName(save: CampaignSave): string {
  const name = save.label
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 40)
  const day = new Date(save.savedAt).toISOString().slice(0, 10)
  return `hue-and-me-${name || 'campaign'}-${day}.hue`
}
