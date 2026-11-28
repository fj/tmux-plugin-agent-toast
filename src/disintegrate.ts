import { cellWidth } from './cells.ts'
import type { Rgb } from './rainbow.ts'

export type Disintegrate = { x: number; y: number; ageMs: number }

export type LavaCell =
  | { kind: 'intact' }
  | { kind: 'lava'; char: string; fg: Rgb; bg: Rgb | undefined }
  | { kind: 'gone' }

export const DISINTEGRATE_MS = 500

const CELLS_PER_ROW = 2
const FRAME_MS = 40
const MIN_BAND_CELLS = 10
const BAND_RATIO = 0.28
const JITTER_CELLS = 3
const FLICKER_SPREAD = 0.12
const FLICKER_SPLIT = 0.5
const MAX_STAGE = 0.999

const YELLOW_LIMIT = 0.22
const ORANGE_LIMIT = 0.48
const RED_LIMIT = 0.74
const EMBER_FADE = 0.88

const YELLOW_RGB: Rgb = [0xff, 0xe8, 0x4a]
const ORANGE_RGB: Rgb = [0xff, 0x8c, 0x1a]
const MAGMA_RGB: Rgb = [0xd9, 0x38, 0x10]
const RED_RGB: Rgb = [0xe8, 0x30, 0x14]
const CRUST_RGB: Rgb = [0x6b, 0x10, 0x06]
const EMBER_RGB: Rgb = [0xa8, 0x18, 0x0c]

const HASH_X = 374_761_393
const HASH_Y = 668_265_263
const HASH_FRAME = 1_597_334_677
const HASH_MULT = 1_274_126_177
const HASH_SHIFT_A = 13
const HASH_SHIFT_B = 16
const HASH_SCALE = 0x1_0000_0000

const SGR = /\x1b\[[0-9;]*m/y
const RESET = '\x1b[0m'
const CLEAR_SGR = new Set([RESET, '\x1b[m'])

const fg = ([r, g, b]: Rgb) => `\x1b[38;2;${r};${g};${b}m`
const bg = ([r, g, b]: Rgb) => `\x1b[48;2;${r};${g};${b}m`

function cellHash(x: number, y: number, frame = 0): number {
  let n = (Math.imul(x, HASH_X) + Math.imul(y, HASH_Y) + Math.imul(frame, HASH_FRAME)) | 0
  n = Math.imul(n ^ (n >>> HASH_SHIFT_A), HASH_MULT)
  return ((n ^ (n >>> HASH_SHIFT_B)) >>> 0) / HASH_SCALE
}

function maxCornerDistance(originX: number, originY: number, width: number, height: number): number {
  const right = Math.max(0, width - 1)
  const bottom = Math.max(0, height - 1)

  return Math.max(
    Math.hypot(originX, originY * CELLS_PER_ROW),
    Math.hypot(right - originX, originY * CELLS_PER_ROW),
    Math.hypot(originX, (bottom - originY) * CELLS_PER_ROW),
    Math.hypot(right - originX, (bottom - originY) * CELLS_PER_ROW),
  )
}

function lavaStyle(stage: number, flicker: number): LavaCell {
  const shifted = Math.max(0, Math.min(MAX_STAGE, stage + (flicker - FLICKER_SPLIT) * FLICKER_SPREAD))

  if (shifted < YELLOW_LIMIT) {
    return { kind: 'lava', char: flicker < FLICKER_SPLIT ? '█' : '▓', fg: YELLOW_RGB, bg: ORANGE_RGB }
  }
  if (shifted < ORANGE_LIMIT) {
    return { kind: 'lava', char: flicker < FLICKER_SPLIT ? '▓' : '█', fg: ORANGE_RGB, bg: MAGMA_RGB }
  }
  if (shifted < RED_LIMIT) {
    return { kind: 'lava', char: flicker < FLICKER_SPLIT ? '▒' : '▓', fg: RED_RGB, bg: CRUST_RGB }
  }
  return { kind: 'lava', char: shifted < EMBER_FADE ? '▒' : '░', fg: EMBER_RGB, bg: undefined }
}

export function lavaAt(disintegrate: Disintegrate, size: { width: number; height: number }, x: number, y: number): LavaCell {
  if (disintegrate.ageMs >= DISINTEGRATE_MS) return { kind: 'gone' }

  const progress = Math.max(0, disintegrate.ageMs) / DISINTEGRATE_MS
  const maxDistance = maxCornerDistance(disintegrate.x, disintegrate.y, size.width, size.height)
  const bandWidth = Math.max(MIN_BAND_CELLS, maxDistance * BAND_RATIO)
  const startFront = JITTER_CELLS
  const endFront = maxDistance + JITTER_CELLS + bandWidth
  const front = startFront + progress * (endFront - startFront)

  const distance = Math.hypot(x - disintegrate.x, (y - disintegrate.y) * CELLS_PER_ROW)
  const jitter = (cellHash(x, y) - FLICKER_SPLIT) * CELLS_PER_ROW * JITTER_CELLS
  const behind = front - (distance + jitter)

  if (behind < 0) return { kind: 'intact' }
  if (behind >= bandWidth) return { kind: 'gone' }

  const frame = Math.floor(Math.max(0, disintegrate.ageMs) / FRAME_MS)
  return lavaStyle(behind / bandWidth, cellHash(x, y, frame))
}

function renderCell(cell: LavaCell): { style: string; text: string } {
  if (cell.kind === 'gone') return { style: RESET, text: ' ' }
  if (cell.kind === 'lava') {
    const style = `${RESET}${fg(cell.fg)}${cell.bg === undefined ? '' : bg(cell.bg)}`
    return { style, text: cell.char }
  }
  return { style: '', text: '' }
}

type LineState = { out: string; activeSgr: string; mode: 'intact' | 'override'; overrideStyle: string }

function writeIntact(state: LineState, char: string): void {
  if (state.mode !== 'intact') {
    state.out += RESET + state.activeSgr
    state.mode = 'intact'
    state.overrideStyle = ''
  }
  state.out += char
}

function writeOverride(state: LineState, cells: readonly LavaCell[]): void {
  for (const cell of cells) {
    const rendered = cell.kind === 'intact' ? { style: RESET, text: ' ' } : renderCell(cell)
    if (state.mode !== 'override' || rendered.style !== state.overrideStyle) {
      state.out += rendered.style
      state.overrideStyle = rendered.style
      state.mode = 'override'
    }
    state.out += rendered.text
  }
}

export function disintegrateLine(line: string, cellAt: (x: number) => LavaCell): string {
  const state: LineState = { out: '', activeSgr: '', mode: 'intact', overrideStyle: '' }
  let x = 0

  for (let i = 0; i < line.length; ) {
    SGR.lastIndex = i
    const escape = SGR.exec(line)
    if (escape !== null) {
      const code = escape[0]
      state.activeSgr = CLEAR_SGR.has(code) ? '' : state.activeSgr + code
      if (state.mode === 'intact') state.out += code
      i += code.length
      continue
    }

    const char = String.fromCodePoint(line.codePointAt(i) ?? 0)
    const width = cellWidth(char)
    if (width === 0) {
      if (state.mode === 'intact') state.out += char
      i += char.length
      continue
    }

    const cells = Array.from({ length: width }, (_, offset) => cellAt(x + offset))
    if (cells.every(cell => cell.kind === 'intact')) writeIntact(state, char)
    else writeOverride(state, cells)

    x += width
    i += char.length
  }

  return state.mode === 'override' && state.overrideStyle === RESET ? state.out : state.out + RESET
}
