import assert from 'node:assert/strict'
import { test } from 'node:test'

import { DISINTEGRATE_MS } from '../src/disintegrate.ts'
import { parseKeys } from '../src/input.ts'
import { clickToast, DOUBLE_CLICK_MS, isExpired, pressToast, startToast, tickToast, toastRemainingMs, type Timing } from '../src/toast.ts'

const ids = ['@1', '@2']
const timing: Timing = { totalMs: 10_000, holdMs: 3000, wave: true }
const press = (toast: ReturnType<typeof startToast>, data: string, nowMs: number, at = timing) => pressToast(toast, parseKeys(data), ids, at, nowMs)

test('the toast expires when its time runs out', () => {
  const toast = startToast(0)

  assert.equal(isExpired(toast, timing, 9999), false)
  assert.equal(isExpired(toast, timing, 10_000), true)
})

test('only an arrow key holds the timer', () => {
  const moved = press(startToast(0), '\x1b[B', 2000).toast
  const typed = press(startToast(0), 'o', 2000).toast

  assert.equal(toastRemainingMs(moved, timing, 4000), 8000)
  assert.equal(toastRemainingMs(moved, timing, 6000), 7000)
  assert.equal(toastRemainingMs(typed, timing, 4000), 6000)
})

test('a mistype pulses only with the wave on', () => {
  assert.equal(press(startToast(0), 'x', 500).toast.mistypedAtMs, 500)
  assert.equal(press(startToast(0), 'x', 500, { ...timing, wave: false }).toast.mistypedAtMs, undefined)
})

test('typing ok closes the toast', () => {
  assert.deepEqual(press(startToast(0), 'ok', 0).effect, { kind: 'close' })
})

test('enter focuses the selected window once, ignoring keys after it', () => {
  const selected = press(startToast(0), '\x1b[B\x1b[B', 0).toast
  const focused = press(selected, '\r', 0)

  assert.deepEqual(focused.effect, { kind: 'focus', windowId: '@2' })
  assert.deepEqual(press(focused.toast, '\r', 0), { toast: focused.toast, effect: undefined })
  assert.deepEqual(press(focused.toast, 'ok', 0).effect, undefined)
})

test('single-click selects a row immediately and focuses it after double-click window', () => {
  const clicked = clickToast(startToast(0), { x: 10, y: 2, windowId: '@2' }, 1000)

  assert.equal(clicked.keys.selectedId, '@2')
  assert.equal(tickToast(clicked, ids, timing, 1000 + DOUBLE_CLICK_MS - 1).effect, undefined)

  const resolved = tickToast(clicked, ids, timing, 1000 + DOUBLE_CLICK_MS)
  assert.deepEqual(resolved.effect, { kind: 'focus', windowId: '@2' })
  assert.equal(resolved.toast.isFocusing, true)
})

test('mouse release does not cancel a pending single-click', () => {
  const clicked = clickToast(startToast(0), { x: 10, y: 1, windowId: '@1' }, 1000)
  const afterRelease = press(clicked, '\x1b[<0;11;2m', 1050).toast

  assert.deepEqual(tickToast(afterRelease, ids, timing, 1000 + DOUBLE_CLICK_MS).effect, { kind: 'focus', windowId: '@1' })
})

test('single-click near timeout waits to resolve instead of expiring', () => {
  const clicked = clickToast(startToast(0), { x: 10, y: 1, windowId: '@1' }, 9900)

  assert.equal(isExpired(clicked, timing, 10_000), false)
  assert.deepEqual(tickToast(clicked, ids, timing, 9900 + DOUBLE_CLICK_MS).effect, { kind: 'focus', windowId: '@1' })
})

test('single-click on chrome or closed window does not focus', () => {
  const chromeClick = clickToast(startToast(0), { x: 0, y: 0, windowId: undefined }, 1000)
  assert.equal(tickToast(chromeClick, ids, timing, 1000 + DOUBLE_CLICK_MS).effect, undefined)

  const staleClick = clickToast(startToast(0), { x: 10, y: 1, windowId: '@9' }, 1000)
  assert.equal(tickToast(staleClick, ids, timing, 1000 + DOUBLE_CLICK_MS).effect, undefined)
})

test('double-click starts lava disintegration from click point and closes after 500ms', () => {
  const first = clickToast(startToast(0), { x: 12, y: 2, windowId: '@2' }, 1000)
  const second = clickToast(first, { x: 13, y: 2, windowId: '@2' }, 1150)

  assert.deepEqual(second.disintegration, { x: 13, y: 2, startedAtMs: 1150 })
  assert.equal(second.pendingClick, undefined)
  assert.equal(tickToast(second, ids, timing, 1150 + DISINTEGRATE_MS - 1).effect, undefined)
  assert.equal(press(second, 'ok', 1200).effect, undefined)
  assert.deepEqual(tickToast(second, ids, timing, 1150 + DISINTEGRATE_MS).effect, { kind: 'close' })
})

test('keyboard input cancels a pending single-click', () => {
  const clicked = clickToast(startToast(0), { x: 10, y: 1, windowId: '@1' }, 1000)
  const moved = press(clicked, '\x1b[B', 1050).toast

  assert.equal(moved.pendingClick, undefined)
  assert.equal(tickToast(moved, ids, timing, 1000 + DOUBLE_CLICK_MS).effect, undefined)
})
