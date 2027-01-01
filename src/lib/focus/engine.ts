/**
 * Native timer engine ported from pomodoro.in (`src/lib/timer/{compute,reset,worker,service}.ts`).
 *
 * Keeps all wall-clock deadline math, background-tab Web Worker scheduling,
 * sleep/wake catch-up suppression, and reset-threshold edge cases framework-agnostic.
 */

export const MAX_MS = 24 * 60 * 60 * 1000; // 24h hard cap
export const RESET_SAVE_THRESHOLD_MS = 60_000; // 1 minute before reset prompts to save

export type CountdownMode = 'focus' | 'shortBreak' | 'longBreak';

export interface StopwatchEntry {
	accumulatedMs: number;
	startedAt: number | null;
}

export interface CountdownEntry {
	sessionId?: string;
	mode: CountdownMode;
	durationMs: number;
	initialStartedAt?: number;
	originalDurationMs?: number;
	startedAt: number | null;
	completedAt: number | null;
}

export interface CountdownReadResult {
	remainingMs: number;
	progress: number;
	isComplete: boolean;
}

export interface ResetEvaluation {
	requiresConfirmation: boolean;
	mode: CountdownMode;
	elapsedMs: number;
	remainingMs: number;
	timerState: 'idle' | 'running' | 'paused' | 'completed';
}

export function readStopwatch(entry: StopwatchEntry | undefined, now = Date.now()): number {
	if (!entry) return 0;
	let ms = entry.accumulatedMs;
	if (entry.startedAt !== null) {
		ms += Math.max(0, now - entry.startedAt);
	}
	return Math.min(ms, MAX_MS);
}

export function readCountdown(
	entry: CountdownEntry | undefined,
	now = Date.now()
): CountdownReadResult {
	if (!entry) return { remainingMs: 0, progress: 1, isComplete: true };
	if (entry.completedAt !== null || entry.durationMs <= 0) {
		return { remainingMs: 0, progress: 1, isComplete: true };
	}

	const elapsed = entry.startedAt !== null ? Math.max(0, now - entry.startedAt) : 0;
	const remainingMs = Math.max(0, entry.durationMs - elapsed);
	const total = entry.originalDurationMs || entry.durationMs;
	const progress = Math.max(0, Math.min(1, 1 - remainingMs / total));
	const isComplete = remainingMs <= 0;

	return { remainingMs, progress, isComplete };
}

export function computeCountdownElapsedMs(
	entry: CountdownEntry | undefined,
	fallbackDurationMs: number,
	now = Date.now()
): { elapsedMs: number; remainingMs: number } {
	if (!entry) {
		return { elapsedMs: 0, remainingMs: Math.max(0, fallbackDurationMs) };
	}
	if (entry.completedAt !== null) {
		const total = entry.originalDurationMs ?? entry.durationMs ?? fallbackDurationMs;
		return { elapsedMs: Math.max(0, total), remainingMs: 0 };
	}
	const { remainingMs } = readCountdown(entry, now);
	const totalDurationMs = entry.originalDurationMs ?? entry.durationMs ?? fallbackDurationMs;
	const elapsedMs = Math.max(0, totalDurationMs - remainingMs);
	return { elapsedMs, remainingMs };
}

/**
 * Determines whether resetting should prompt to save elapsed focus time
 * or reset immediately. Only unfinished focus sessions with >= 1 minute elapsed prompt.
 */
export function evaluateResetAction(
	entry: CountdownEntry | undefined,
	currentMode: CountdownMode,
	fallbackDurationMs: number,
	now = Date.now()
): ResetEvaluation {
	if (!entry) {
		return {
			requiresConfirmation: false,
			mode: currentMode,
			elapsedMs: 0,
			remainingMs: Math.max(0, fallbackDurationMs),
			timerState: 'idle'
		};
	}

	const mode = entry.mode ?? currentMode;
	const { elapsedMs, remainingMs } = computeCountdownElapsedMs(entry, fallbackDurationMs, now);

	if (entry.completedAt !== null) {
		return {
			requiresConfirmation: false,
			mode,
			elapsedMs,
			remainingMs: 0,
			timerState: 'completed'
		};
	}

	return {
		requiresConfirmation: mode === 'focus' && elapsedMs >= RESET_SAVE_THRESHOLD_MS,
		mode,
		elapsedMs,
		remainingMs,
		timerState: entry.startedAt !== null ? 'running' : 'paused'
	};
}

/**
 * Computes the next paused CountdownEntry when pausing a running timer.
 * Returns `null` if the pause arrives at/after the deadline so callers complete
 * the session instead of turning it into an unrecordable zero-duration paused entry.
 */
export function pauseCountdownEntry(
	entry: CountdownEntry,
	now = Date.now()
): CountdownEntry | null {
	if (entry.startedAt === null || entry.completedAt !== null) return entry;
	const elapsed = Math.max(0, now - entry.startedAt);
	if (elapsed >= entry.durationMs) return null;
	return {
		...entry,
		originalDurationMs: entry.originalDurationMs ?? entry.durationMs,
		initialStartedAt: entry.initialStartedAt ?? entry.startedAt,
		durationMs: Math.max(0, entry.durationMs - elapsed),
		startedAt: null
	};
}

export const workerCode = `
let expectedAt = null;
let timeoutId = null;
const INTERVAL = 500; // ms between ticks

function tick() {
  if (expectedAt === null) return;
  self.postMessage('tick');
  // Skip missed ticks after suspension instead of flooding the page with
  // zero-delay catch-up messages. Countdown values use wall-clock deadlines.
  expectedAt = Math.max(expectedAt + INTERVAL, Date.now() + INTERVAL);
  const next = expectedAt - Date.now();
  timeoutId = setTimeout(tick, next);
}

self.onmessage = (e) => {
  if (e.data === 'start' && expectedAt === null) {
    expectedAt = Date.now() + INTERVAL;
    timeoutId = setTimeout(tick, INTERVAL);
  } else if (e.data === 'stop') {
    clearTimeout(timeoutId);
    timeoutId = null;
    expectedAt = null;
  }
};
`;

export interface TimerTicker {
	sync(running: boolean, deadlineMs: number | null): void;
	dispose(): void;
}

/**
 * Drives periodic ticks via a Blob Web Worker (with automatic `setInterval` fallback)
 * plus a separate one-shot `setTimeout` wakeup at the exact countdown deadline.
 */
export function createTimerTicker(onTick: () => void): TimerTicker {
	let worker: Worker | null = null;
	let workerRunning = false;
	let fallbackInterval: ReturnType<typeof setInterval> | null = null;
	let deadlineWakeup: ReturnType<typeof setTimeout> | null = null;
	let lastRunning = false;

	function ensureWorker(): Worker | null {
		if (worker) return worker;
		if (typeof window === 'undefined' || typeof Worker === 'undefined' || typeof Blob === 'undefined') {
			return null;
		}
		if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
			return null;
		}
		const blob = new Blob([workerCode], { type: 'application/javascript' });
		const blobUrl = URL.createObjectURL(blob);
		try {
			const w = new Worker(blobUrl);
			w.onmessage = (e) => {
				if (e.data === 'tick') onTick();
			};
			w.onerror = () => {
				w.terminate();
				if (worker === w) {
					worker = null;
					workerRunning = false;
					applyTickActivity(lastRunning);
				}
			};
			worker = w;
			return w;
		} catch {
			return null;
		} finally {
			URL.revokeObjectURL(blobUrl);
		}
	}

	function clearDeadlineWakeup(): void {
		if (deadlineWakeup !== null) {
			clearTimeout(deadlineWakeup);
			deadlineWakeup = null;
		}
	}

	function scheduleDeadlineWakeup(deadlineMs: number | null): void {
		clearDeadlineWakeup();
		if (deadlineMs === null) return;
		const delay = deadlineMs - Date.now();
		if (delay <= 0) return;
		deadlineWakeup = setTimeout(() => {
			deadlineWakeup = null;
			onTick();
		}, delay);
	}

	function applyTickActivity(shouldRun: boolean): void {
		lastRunning = shouldRun;
		if (shouldRun === workerRunning) return;

		const w = shouldRun ? ensureWorker() : worker;
		if (w) {
			w.postMessage(shouldRun ? 'start' : 'stop');
			if (fallbackInterval !== null) {
				clearInterval(fallbackInterval);
				fallbackInterval = null;
			}
		} else {
			if (fallbackInterval !== null) {
				clearInterval(fallbackInterval);
				fallbackInterval = null;
			}
			if (shouldRun) {
				fallbackInterval = setInterval(onTick, 500);
			}
		}
		workerRunning = shouldRun;
	}

	return {
		sync(running: boolean, deadlineMs: number | null) {
			scheduleDeadlineWakeup(running ? deadlineMs : null);
			applyTickActivity(running);
		},
		dispose() {
			clearDeadlineWakeup();
			if (fallbackInterval !== null) {
				clearInterval(fallbackInterval);
				fallbackInterval = null;
			}
			if (worker) {
				worker.terminate();
				worker = null;
			}
			workerRunning = false;
			lastRunning = false;
		}
	};
}
