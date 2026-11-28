import assert from 'node:assert/strict'
import { test } from 'node:test'

import { textWidth } from '../src/cells.ts'
import { DISINTEGRATE_MS, disintegrateLine, lavaAt, type LavaCell } from '../src/disintegrate.ts'
import { markOf, renderFrame, type FrameInput } from '../src/frame.ts'

const ANSI = /\x1b\[[0-9;]*m/g
const plain = (line: string) => line.replace(ANSI, '')
const LAVA_BLOCKS = new Set(['█', '▓', '▒', '░'])

const frame = (overrides: Partial<FrameInput> = {}): FrameInput => ({
  width: 40,
  height: 7,
  nowMs: 0,
  title: 'agents',
  rows: [
    { mark: markOf('done', 0), target: 's:1 @1', label: 'Pi', summary: 'first', isNew: false, isSelected: false },
    { mark: markOf('done', 0), target: 's:2 @2', label: 'Pi', summary: 'second', isNew: false, isSelected: false },
  ],
  remainingMs: 5000,
  totalMs: 10_000,
  typed: '',
  pulseAgeMs: undefined,
  ...overrides,
})

test('lava ignites at click point and radiates outward until every cell is gone at 500ms', () => {
  const size = { width: 40, height: 7 }
  const origin = { x: 20, y: 3 }

  assert.equal(DISINTEGRATE_MS, 500)
  assert.equal(lavaAt({ ...origin, ageMs: 0 }, size, origin.x, origin.y).kind, 'lava')
  assert.equal(lavaAt({ ...origin, ageMs: 0 }, size, 0, 0).kind, 'intact')

  const midOrigin = lavaAt({ ...origin, ageMs: 250 }, size, origin.x, origin.y)
  assert.equal(midOrigin.kind, 'gone')

  const midCells: LavaCell[] = []
  for (let y = 0; y < size.height; y++) {
    for (let x = 0; x < size.width; x++) {
      midCells.push(lavaAt({ ...origin, ageMs: 250 }, size, x, y))
    }
  }
  const midLava = midCells.filter(cell => cell.kind === 'lava')
  assert.ok(midLava.length > 0)
  assert.ok(midLava.every(cell => LAVA_BLOCKS.has(cell.char)))
  assert.ok(midLava.every(cell => cell.fg[0] > cell.fg[2]))

  for (const corner of [
    { x: 0, y: 0 },
    { x: size.width - 1, y: size.height - 1 },
  ]) {
    for (let y = 0; y < size.height; y++) {
      for (let x = 0; x < size.width; x++) {
        assert.equal(lavaAt({ ...corner, ageMs: DISINTEGRATE_MS }, size, x, y).kind, 'gone')
      }
    }
  }
})

test('disintegrateLine keeps exact cell width for wide characters and restores intact styles', () => {
  const line = '\x1b[1ma日b\x1b[0m'
  const rendered = disintegrateLine(line, x => {
    if (x === 1) return { kind: 'lava', char: '▓', fg: [0xff, 0x8c, 0x1a], bg: [0xd9, 0x38, 0x10] }
    if (x === 2) return { kind: 'gone' }
    return { kind: 'intact' }
  })

  assert.equal(plain(rendered), 'a▓ b')
  assert.equal(textWidth(plain(rendered)), 4)
  assert.match(rendered, /\x1b\[1mb/)
})

test('disintegrating frame keeps popup dimensions and clears to blank at 500ms', () => {
  const early = renderFrame(frame({ disintegrate: { x: 10, y: 2, ageMs: 100 } }))
  const done = renderFrame(frame({ disintegrate: { x: 10, y: 2, ageMs: DISINTEGRATE_MS } }))

  assert.equal(early.length, 7)
  for (const line of early) assert.equal(textWidth(plain(line)), 40)
  assert.ok(early.some(line => [...plain(line)].some(char => LAVA_BLOCKS.has(char))))

  assert.equal(done.length, 7)
  for (const line of done) assert.equal(plain(line), ' '.repeat(40))
})
