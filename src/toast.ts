import { hold, remainingMs, startCountdown, type Countdown } from './countdown.ts'
import { DISINTEGRATE_MS } from './disintegrate.ts'
import { pressKeys, type Key, type KeyState } from './input.ts'

export const DOUBLE_CLICK_MS = 300

const DOUBLE_CLICK_DX = 2
const DOUBLE_CLICK_DY = 1

export type PendingClick = { x: number; y: number; atMs: number; windowId: string | undefined }
export type Disintegration = { x: number; y: number; startedAtMs: number }
export type Click = { x: number; y: number; windowId: string | undefined }

export type Toast = {
  keys: KeyState
  countdown: Countdown
  mistypedAtMs: number | undefined
  isFocusing: boolean
  pendingClick: PendingClick | undefined
  disintegration: Disintegration | undefined
}

export type Effect = { kind: 'close' } | { kind: 'focus'; windowId: string } | undefined

export type Timing = { totalMs: number; holdMs: number; wave: boolean }

export function startToast(nowMs: number): Toast {
  return {
    keys: { typed: '', selectedId: undefined },
    countdown: startCountdown(nowMs),
    mistypedAtMs: undefined,
    isFocusing: false,
    pendingClick: undefined,
    disintegration: undefined,
  }
}

export function toastRemainingMs(toast: Toast, timing: Timing, nowMs: number): number {
  return remainingMs(toast.countdown, timing.totalMs, nowMs)
}

export function isExpired(toast: Toast, timing: Timing, nowMs: number): boolean {
  if (toast.disintegration !== undefined) return nowMs - toast.disintegration.startedAtMs >= DISINTEGRATE_MS
  if (toast.pendingClick !== undefined) return false
  return toastRemainingMs(toast, timing, nowMs) === 0
}

function isDoubleClick(pending: PendingClick | undefined, click: Click, nowMs: number): boolean {
  if (pending === undefined) return false
  return (
    nowMs - pending.atMs <= DOUBLE_CLICK_MS &&
    Math.abs(pending.x - click.x) <= DOUBLE_CLICK_DX &&
    Math.abs(pending.y - click.y) <= DOUBLE_CLICK_DY
  )
}

export function clickToast(toast: Toast, click: Click, nowMs: number): Toast {
  if (toast.isFocusing || toast.disintegration !== undefined) return toast

  if (isDoubleClick(toast.pendingClick, click, nowMs)) {
    return { ...toast, pendingClick: undefined, disintegration: { x: click.x, y: click.y, startedAtMs: nowMs } }
  }

  return {
    ...toast,
    keys: click.windowId === undefined ? toast.keys : { ...toast.keys, selectedId: click.windowId },
    pendingClick: { x: click.x, y: click.y, atMs: nowMs, windowId: click.windowId },
  }
}

export function tickToast(toast: Toast, ids: readonly string[], timing: Timing, nowMs: number): { toast: Toast; effect: Effect } {
  if (toast.isFocusing) return { toast, effect: undefined }

  if (toast.disintegration !== undefined) {
    return isExpired(toast, timing, nowMs) ? { toast, effect: { kind: 'close' } } : { toast, effect: undefined }
  }

  if (toast.pendingClick !== undefined && nowMs - toast.pendingClick.atMs >= DOUBLE_CLICK_MS) {
    const { windowId } = toast.pendingClick
    if (windowId !== undefined && ids.includes(windowId)) {
      return { toast: { ...toast, pendingClick: undefined, isFocusing: true }, effect: { kind: 'focus', windowId } }
    }
    return { toast: { ...toast, pendingClick: undefined }, effect: undefined }
  }

  return isExpired(toast, timing, nowMs) ? { toast, effect: { kind: 'close' } } : { toast, effect: undefined }
}

export function pressToast(toast: Toast, keys: readonly Key[], ids: readonly string[], timing: Timing, nowMs: number): { toast: Toast; effect: Effect } {
  if (toast.isFocusing || toast.disintegration !== undefined) return { toast, effect: undefined }

  const keyboardKeys = keys.filter(key => key.kind !== 'mouse' && key.kind !== 'click')
  if (keyboardKeys.length === 0) return { toast, effect: undefined }

  const { state, action } = pressKeys(toast.keys, keyboardKeys, ids)
  const moved = keyboardKeys.some(key => key.kind === 'move')
  const next: Toast = {
    keys: state,
    countdown: moved ? hold(toast.countdown, nowMs, timing.holdMs) : toast.countdown,
    mistypedAtMs: action === 'pulse' && timing.wave ? nowMs : toast.mistypedAtMs,
    isFocusing: action === 'focus',
    pendingClick: undefined,
    disintegration: undefined,
  }

  if (action === 'close') return { toast: next, effect: { kind: 'close' } }
  if (action === 'focus' && state.selectedId !== undefined) return { toast: next, effect: { kind: 'focus', windowId: state.selectedId } }
  return { toast: next, effect: undefined }
}
