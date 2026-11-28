#!/usr/bin/env node
import { renderFrame, rowIndexAt } from './frame.ts'
import { describe } from './harnesses/index.ts'
import { keyReader, parseKeys } from './input.ts'
import { parsePopupArgs } from './launch.ts'
import { cachedDescribe, describeAll, rowsAt, type Described } from './rows.ts'
import { readSettings } from './settings.ts'
import { clickToast, pressToast, startToast, tickToast, toastRemainingMs, type Effect, type Timing } from './toast.ts'
import { focusArgs, listWindows, tmux } from './windows.ts'

const FRAME_MS = 40
const REFRESH_MS = 1000
const ESCAPE_WAIT_MS = 50
const ARROW_HOLD_MS = 3000
const TITLE = 'agents'
const HIDE_CURSOR = '\x1b[?25l'
const SHOW_CURSOR = '\x1b[?25h'
const ENABLE_MOUSE = '\x1b[?1000h\x1b[?1006h'
const DISABLE_MOUSE = '\x1b[?1006l\x1b[?1000l'
const HOME = '\x1b[H'

const { client, newIds: settledIds } = parsePopupArgs(process.argv.slice(2))
const newIds = new Set(settledIds)
const describeWindow = cachedDescribe(describe)
let toast = startToast(Date.now())
const settings = await readSettings(tmux)
const timing: Timing = { totalMs: settings.totalMs, holdMs: ARROW_HOLD_MS, wave: settings.wave }
let described: Described[] = []

async function refresh(): Promise<void> {
  const windows = await listWindows(tmux).catch(() => described.map(({ window }) => window))
  described = await describeAll(windows, newIds, describeWindow)
}

function windowIds(): string[] {
  return described.map(({ window }) => window.id)
}

async function focusAndClose(windowId: string): Promise<void> {
  await tmux(focusArgs(client, windowId)).catch(() => undefined)
  close()
}

function runEffect(effect: Effect): boolean {
  if (effect?.kind === 'close') close()
  if (effect?.kind === 'focus') {
    void focusAndClose(effect.windowId)
    return true
  }
  return false
}

function draw(): void {
  const nowMs = Date.now()
  const ticked = tickToast(toast, windowIds(), timing, nowMs)

  toast = ticked.toast
  if (runEffect(ticked.effect)) return

  const lines = renderFrame({
    width: process.stdout.columns,
    height: process.stdout.rows,
    nowMs,
    title: TITLE,
    rows: rowsAt(described, newIds, toast.keys.selectedId, nowMs),
    remainingMs: toastRemainingMs(toast, timing, nowMs),
    totalMs: settings.totalMs,
    typed: toast.keys.typed,
    pulseAgeMs: toast.mistypedAtMs === undefined ? undefined : nowMs - toast.mistypedAtMs,
    disintegrate:
      toast.disintegration === undefined
        ? undefined
        : { x: toast.disintegration.x, y: toast.disintegration.y, ageMs: nowMs - toast.disintegration.startedAtMs },
  })

  process.stdout.write(HOME + lines.join('\r\n'))
}

function close(): never {
  process.stdout.write(DISABLE_MOUSE + SHOW_CURSOR)
  process.exit(0)
}

function press(data: string): void {
  const nowMs = Date.now()
  const ids = windowIds()

  for (const key of parseKeys(data)) {
    if (key.kind === 'click') {
      const selectedIndex = toast.keys.selectedId === undefined ? -1 : ids.indexOf(toast.keys.selectedId)
      const rowIndex = rowIndexAt(
        { width: process.stdout.columns, height: process.stdout.rows, rowCount: described.length, selectedIndex },
        key.x,
        key.y,
      )
      toast = clickToast(toast, { x: key.x, y: key.y, windowId: rowIndex === undefined ? undefined : ids[rowIndex] }, nowMs)
      continue
    }
    if (key.kind === 'mouse') continue

    const pressed = pressToast(toast, [key], ids, timing, nowMs)
    toast = pressed.toast
    if (runEffect(pressed.effect)) return
  }

  draw()
}

process.stdout.write(HIDE_CURSOR + ENABLE_MOUSE)
process.stdin.setRawMode(true)
process.stdin.setEncoding('utf8')
process.stdin.on('data', keyReader(press, ESCAPE_WAIT_MS))

await refresh()
setInterval(refresh, REFRESH_MS)
setInterval(draw, FRAME_MS)
draw()
