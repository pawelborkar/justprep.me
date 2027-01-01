import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	computeCountdownElapsedMs,
	evaluateResetAction,
	MAX_MS,
	pauseCountdownEntry,
	readCountdown,
	readStopwatch,
	RESET_SAVE_THRESHOLD_MS,
	workerCode,
	type CountdownEntry
} from './engine';

const MINUTE = 60_000;

function makeEntry(overrides: Partial<CountdownEntry> = {}): CountdownEntry {
	return {
		sessionId: 'session-1',
		mode: 'focus',
		durationMs: 25 * MINUTE,
		originalDurationMs: 25 * MINUTE,
		initialStartedAt: 1_000_000,
		startedAt: 1_000_000,
		completedAt: null,
		...overrides
	};
}

describe('native timer engine (ported from pomodoro.in)', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	describe('readStopwatch', () => {
		it('returns 0 for undefined entry', () => {
			expect(readStopwatch(undefined)).toBe(0);
		});

		it('returns accumulated time for paused stopwatch', () => {
			expect(readStopwatch({ accumulatedMs: 5_000, startedAt: null })).toBe(5_000);
		});

		it('calculates elapsed time for running stopwatch and caps at MAX_MS', () => {
			const now = Date.now();
			expect(readStopwatch({ accumulatedMs: 1_000, startedAt: now - 2_000 }, now)).toBe(3_000);
			expect(readStopwatch({ accumulatedMs: MAX_MS + 1_000, startedAt: null }, now)).toBe(MAX_MS);
			expect(
				readStopwatch({ accumulatedMs: MAX_MS - 500, startedAt: now - 1_000 }, now)
			).toBe(MAX_MS);
		});
	});

	describe('readCountdown', () => {
		it('returns finite completed progress for undefined, zero-duration, or completed entry', () => {
			expect(readCountdown(undefined)).toEqual({
				remainingMs: 0,
				progress: 1,
				isComplete: true
			});
			expect(
				readCountdown({ mode: 'focus', durationMs: 0, startedAt: null, completedAt: null })
			).toEqual({ remainingMs: 0, progress: 1, isComplete: true });
			expect(
				readCountdown({
					mode: 'focus',
					durationMs: MINUTE,
					startedAt: null,
					completedAt: Date.now()
				})
			).toEqual({ remainingMs: 0, progress: 1, isComplete: true });
		});

		it('calculates remainingMs and progress accurately across pause/resume', () => {
			const now = 1_000_000;
			const paused = makeEntry({
				startedAt: null,
				durationMs: 15 * MINUTE,
				originalDurationMs: 25 * MINUTE
			});
			expect(readCountdown(paused, now)).toEqual({
				remainingMs: 15 * MINUTE,
				progress: 0.4,
				isComplete: false
			});

			const resumed = makeEntry({
				startedAt: now - 5 * MINUTE,
				durationMs: 15 * MINUTE,
				originalDurationMs: 25 * MINUTE
			});
			expect(readCountdown(resumed, now)).toEqual({
				remainingMs: 10 * MINUTE,
				progress: 0.6,
				isComplete: false
			});
		});

		it('marks complete when remaining reaches zero or clock jumps backward safely', () => {
			const now = 1_000_000;
			expect(
				readCountdown(makeEntry({ durationMs: MINUTE, startedAt: now - 70_000 }), now)
			).toEqual({ remainingMs: 0, progress: 1, isComplete: true });

			// Clock jumped backward before startedAt
			expect(
				readCountdown(
					makeEntry({ durationMs: MINUTE, originalDurationMs: MINUTE, startedAt: now + 10_000 }),
					now
				)
			).toEqual({ remainingMs: MINUTE, progress: 0, isComplete: false });
		});
	});

	describe('pauseCountdownEntry', () => {
		it('preserves remaining duration on normal pause', () => {
			const entry = makeEntry({ durationMs: 10 * MINUTE, startedAt: 1_000_000 });
			const paused = pauseCountdownEntry(entry, 1_000_000 + 3 * MINUTE);
			expect(paused).toMatchObject({
				durationMs: 7 * MINUTE,
				originalDurationMs: 25 * MINUTE,
				initialStartedAt: 1_000_000,
				startedAt: null
			});
		});

		it('returns null when pause arrives at or after deadline to avoid zero-duration paused entry', () => {
			const entry = makeEntry({ durationMs: MINUTE, startedAt: 1_000_000 });
			expect(pauseCountdownEntry(entry, 1_000_000 + MINUTE)).toBeNull();
			expect(pauseCountdownEntry(entry, 1_000_000 + MINUTE + 5_000)).toBeNull();
		});
	});

	describe('evaluateResetAction', () => {
		it('resets immediately for idle, completed, short focus, or any break', () => {
			expect(evaluateResetAction(undefined, 'focus', 25 * MINUTE, 2_000_000)).toEqual({
				requiresConfirmation: false,
				mode: 'focus',
				elapsedMs: 0,
				remainingMs: 25 * MINUTE,
				timerState: 'idle'
			});

			expect(
				evaluateResetAction(
					makeEntry({ completedAt: 1_500_000, startedAt: null, durationMs: 0 }),
					'focus',
					25 * MINUTE,
					2_000_000
				)
			).toMatchObject({ requiresConfirmation: false, timerState: 'completed' });

			expect(
				evaluateResetAction(
					makeEntry({ startedAt: 1_000_000 }),
					'focus',
					25 * MINUTE,
					1_000_000 + RESET_SAVE_THRESHOLD_MS - 1
				)
			).toMatchObject({ requiresConfirmation: false, timerState: 'running' });

			expect(
				evaluateResetAction(
					makeEntry({
						mode: 'shortBreak',
						durationMs: 5 * MINUTE,
						originalDurationMs: 5 * MINUTE
					}),
					'shortBreak',
					5 * MINUTE,
					1_000_000 + 3 * MINUTE
				)
			).toMatchObject({ requiresConfirmation: false, mode: 'shortBreak' });
		});

		it('requires confirmation once at least 1 minute of focus has elapsed', () => {
			expect(
				evaluateResetAction(
					makeEntry({ startedAt: 1_000_000 }),
					'focus',
					25 * MINUTE,
					1_000_000 + RESET_SAVE_THRESHOLD_MS
				)
			).toMatchObject({
				requiresConfirmation: true,
				elapsedMs: RESET_SAVE_THRESHOLD_MS,
				timerState: 'running'
			});

			expect(
				computeCountdownElapsedMs(
					makeEntry({
						startedAt: null,
						durationMs: 15 * MINUTE,
						originalDurationMs: 25 * MINUTE
					}),
					25 * MINUTE,
					2_000_000
				).elapsedMs
			).toBe(10 * MINUTE);
		});
	});

	describe('timer worker scheduling', () => {
		interface TestWorkerScope {
			postMessage: ReturnType<typeof vi.fn>;
			onmessage: (event: { data: string }) => void;
		}

		it('cancels pending ticks when stopping so a quick restart cannot duplicate ticks', () => {
			const self = { postMessage: vi.fn() } as unknown as TestWorkerScope;
			runInNewContext(workerCode, { self, setTimeout, clearTimeout, Date });
			self.onmessage({ data: 'start' });
			vi.advanceTimersByTime(100);
			self.onmessage({ data: 'stop' });
			self.onmessage({ data: 'start' });
			vi.advanceTimersByTime(400);
			expect(self.postMessage).not.toHaveBeenCalled();
			vi.advanceTimersByTime(100);
			expect(self.postMessage).toHaveBeenCalledTimes(1);
			vi.advanceTimersByTime(1_000);
			expect(self.postMessage).toHaveBeenCalledTimes(3);
			self.onmessage({ data: 'stop' });
			vi.advanceTimersByTime(1_000);
			expect(self.postMessage).toHaveBeenCalledTimes(3);
		});

		it('skips missed ticks after a long background suspension without a catch-up burst', () => {
			let now = 0;
			let callback: () => void = () => {};
			const setTimeoutSpy = vi.fn((fn: () => void, _delay: number) => {
				callback = fn;
				return 1;
			});
			const clearTimeoutSpy = vi.fn();
			const self = { postMessage: vi.fn(), onmessage: (_event: { data: string }) => {} };
			runInNewContext(workerCode, {
				self,
				setTimeout: setTimeoutSpy,
				clearTimeout: clearTimeoutSpy,
				Date: { now: () => now }
			});
			self.onmessage({ data: 'start' });
			now = 60 * MINUTE;
			callback();
			expect(self.postMessage).toHaveBeenCalledExactlyOnceWith('tick');
			expect(setTimeoutSpy).toHaveBeenLastCalledWith(expect.any(Function), 500);
			self.onmessage({ data: 'stop' });
			expect(clearTimeoutSpy).toHaveBeenCalledWith(1);
		});
	});
});
