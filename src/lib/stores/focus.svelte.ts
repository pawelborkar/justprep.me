import { trackEvent } from '$lib/analytics/posthog';
import { getStudyDB, type FocusSessionRecord } from '$lib/db/dexie';
import {
	computeCountdownElapsedMs,
	createTimerTicker,
	MAX_MS,
	pauseCountdownEntry,
	readCountdown,
	type CountdownEntry,
	type TimerTicker
} from '$lib/focus/engine';
import {
	clampBreakMinutes,
	clampFocusMinutes,
	clampLongBreakMinutes,
	computeSessionQuality,
	FOCUS_CATEGORIES,
	formatCountdown,
	isPomodoroAccent,
	isPomodoroSurface,
	resolveFocusCategory,
	type FocusCategoryOption,
	type PomodoroAccent,
	type PomodoroSurface,
	type PrepinFocusContext,
	type TimerMode
} from '$lib/focus/protocol';
import { roadmapStore } from '$lib/stores/roadmap.svelte';

const ACTIVE_STATE_STORAGE_KEY = 'prepin-active-focus-v1';
const CONFIG_STORAGE_KEY = 'prepin-focus-config-v1';
const DEFAULT_LONG_BREAK_INTERVAL = 4;

export type ConflictResolution = 'save-and-switch' | 'discard-and-switch' | 'keep';

interface PersistedFocusConfig {
	accent: PomodoroAccent;
	surface: PomodoroSurface;
	focusMinutes: number;
	shortBreakMinutes: number;
	longBreakMinutes: number;
	enableSounds: boolean;
}

interface PersistedActiveState {
	context: PrepinFocusContext | null;
	mode: TimerMode;
	entry: CountdownEntry | null;
	distractions: number;
	rounds: number;
	focusMinutes: number;
	shortBreakMinutes: number;
	longBreakMinutes: number;
}

function makeSessionId(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return crypto.randomUUID();
	}
	return `prepin-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function playCompletionChime(mode: TimerMode): void {
	if (typeof window === 'undefined') return;
	try {
		const AudioCtx =
			window.AudioContext ||
			(window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
		if (!AudioCtx) return;
		const ctx = new AudioCtx();
		const now = ctx.currentTime;
		const freqs = mode === 'focus' ? [523.25, 659.25, 783.99] : [659.25, 523.25];
		freqs.forEach((freq, i) => {
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();
			osc.type = 'sine';
			osc.frequency.value = freq;
			gain.gain.setValueAtTime(0.001, now + i * 0.14);
			gain.gain.exponentialRampToValueAtTime(0.12, now + i * 0.14 + 0.03);
			gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.14 + 0.45);
			osc.connect(gain);
			gain.connect(ctx.destination);
			osc.start(now + i * 0.14);
			osc.stop(now + i * 0.14 + 0.5);
		});
		setTimeout(() => void ctx.close().catch(() => {}), 1500);
	} catch {
		// Audio playback may be blocked by autoplay policy; fail silently.
	}
}

class FocusStore {
	sessions = $state<FocusSessionRecord[]>([]);
	loaded = $state(false);

	activeContext = $state<PrepinFocusContext | null>(null);
	pendingContext = $state<PrepinFocusContext | null>(null);
	selectedCategoryId = $state<string>('general');

	dockVisible = $state(false);
	dockExpanded = $state(false);

	focusMinutes = $state(25);
	shortBreakMinutes = $state(5);
	longBreakMinutes = $state(15);
	accent = $state<PomodoroAccent>('rose');
	surface = $state<PomodoroSurface>('glass');
	enableSounds = $state(true);

	readonly longBreakInterval = DEFAULT_LONG_BREAK_INTERVAL;
	rounds = $state(0);

	mode = $state<TimerMode>('focus');
	entry = $state<CountdownEntry | null>(null);
	distractions = $state(0);
	private tickNow = $state(Date.now());

	private ticker: TimerTicker | null = null;
	private initialized = false;
	private loadPromise: Promise<void> | null = null;
	private completing = false;
	private visibilityHandler: (() => void) | null = null;

	private get fallbackDurationMs(): number {
		return this.durationMinutesForMode(this.mode) * 60_000;
	}

	readonly isActive = $derived(
		Boolean(this.entry && this.entry.startedAt !== null && this.entry.completedAt === null)
	);

	readonly durationMs = $derived.by(() => {
		const e = this.entry;
		if (!e) return this.fallbackDurationMs;
		return e.originalDurationMs ?? e.durationMs;
	});

	readonly remainingMs = $derived.by(() => {
		const e = this.entry;
		if (!e) return this.fallbackDurationMs;
		return readCountdown(e, this.tickNow).remainingMs;
	});

	readonly elapsedMs = $derived.by(() => {
		const e = this.entry;
		if (!e) return 0;
		return computeCountdownElapsedMs(e, this.fallbackDurationMs, this.tickNow).elapsedMs;
	});

	readonly progressPct = $derived.by(() => {
		const e = this.entry;
		if (!e) return 0;
		return Math.round(readCountdown(e, this.tickNow).progress * 100);
	});

	readonly formattedRemaining = $derived(formatCountdown(this.remainingMs));
	readonly conflictModalOpen = $derived(this.pendingContext !== null);

	readonly selectedCategory = $derived<FocusCategoryOption>(
		resolveFocusCategory(
			this.activeContext?.topicId ?? this.selectedCategoryId,
			this.activeContext?.trackGroup
		)
	);

	readonly hasActiveOrPausedWork = $derived(
		Boolean(this.activeContext && (this.isActive || this.elapsedMs >= 1000))
	);

	readonly startedAt = $derived(this.entry?.initialStartedAt ?? this.entry?.startedAt ?? null);
	readonly sessionId = $derived(this.entry?.sessionId ?? null);

	readonly focusSessionsOnly = $derived(
		this.sessions.filter((s) => s.mode === 'focus' && s.durationMs > 0)
	);

	readonly totalFocusMs = $derived(
		this.focusSessionsOnly.reduce((sum, s) => sum + s.durationMs, 0)
	);

	readonly totalFocusMsByQuestion = $derived.by(() => {
		const map = new Map<string, number>();
		for (const s of this.focusSessionsOnly) {
			if (!s.questionKey) continue;
			map.set(s.questionKey, (map.get(s.questionKey) ?? 0) + s.durationMs);
		}
		return map;
	});

	readonly totalFocusMsByTopic = $derived.by(() => {
		const map = new Map<string, number>();
		for (const s of this.focusSessionsOnly) {
			map.set(s.topicId, (map.get(s.topicId) ?? 0) + s.durationMs);
		}
		return map;
	});

	readonly totalFocusMsByTask = $derived.by(() => {
		const map = new Map<string, number>();
		for (const s of this.focusSessionsOnly) {
			map.set(s.taskId, (map.get(s.taskId) ?? 0) + s.durationMs);
		}
		return map;
	});

	private durationMinutesForMode(mode: TimerMode): number {
		if (mode === 'shortBreak') return this.shortBreakMinutes;
		if (mode === 'longBreak') return this.longBreakMinutes;
		return this.focusMinutes;
	}

	private ensureTicker(): TimerTicker {
		if (!this.ticker) {
			this.ticker = createTimerTicker(() => this.onTick());
		}
		return this.ticker;
	}

	private syncTicker(): void {
		const e = this.entry;
		const running = Boolean(e && e.startedAt !== null && e.completedAt === null);
		const deadlineMs = running && e ? e.startedAt! + e.durationMs : null;
		this.ensureTicker().sync(running, deadlineMs);
	}

	private onTick(): void {
		const now = Date.now();
		this.tickNow = now;
		const e = this.entry;
		if (e && e.startedAt !== null && e.completedAt === null) {
			if (readCountdown(e, now).isComplete) {
				void this.handleCountdownCompleted();
			}
		}
	}

	async ensureLoaded(): Promise<void> {
		if (this.loaded) return;
		if (this.loadPromise) return this.loadPromise;
		this.loadPromise = this.reloadSessions();
		return this.loadPromise;
	}

	async reloadSessions(): Promise<void> {
		const db = getStudyDB();
		if (!db) {
			this.loaded = true;
			return;
		}
		try {
			const rows = await db.focusSessions.orderBy('completedAt').reverse().toArray();
			this.sessions = rows;
		} catch {
			this.sessions = [];
		}
		this.loaded = true;
	}

	init(): void {
		if (typeof window === 'undefined' || this.initialized) return;
		this.initialized = true;
		void this.ensureLoaded();
		this.restoreConfig();
		this.restoreActiveState();

		this.visibilityHandler = () => {
			if (document.visibilityState === 'visible') {
				this.onTick();
			}
			this.syncTicker();
		};
		document.addEventListener('visibilitychange', this.visibilityHandler);
		document.addEventListener('resume', this.visibilityHandler);
		window.addEventListener('focus', this.visibilityHandler);
		window.addEventListener('pageshow', this.visibilityHandler);
		this.syncTicker();
	}

	destroy(): void {
		this.ticker?.dispose();
		this.ticker = null;
		if (typeof window !== 'undefined' && this.visibilityHandler) {
			document.removeEventListener('visibilitychange', this.visibilityHandler);
			document.removeEventListener('resume', this.visibilityHandler);
			window.removeEventListener('focus', this.visibilityHandler);
			window.removeEventListener('pageshow', this.visibilityHandler);
			this.visibilityHandler = null;
		}
		this.initialized = false;
	}

	getQuestionFocusMs(questionKey: string): number {
		return this.totalFocusMsByQuestion.get(questionKey) ?? 0;
	}

	getTopicFocusMs(topicId: string): number {
		return this.totalFocusMsByTopic.get(topicId) ?? 0;
	}

	getTaskFocusMs(taskId: string): number {
		return this.totalFocusMsByTask.get(taskId) ?? 0;
	}

	isContextActive(taskId: string): boolean {
		return this.activeContext?.taskId === taskId && (this.isActive || this.elapsedMs >= 1000);
	}

	/**
	 * Requests starting a focus timer for a specific topic, question, or task.
	 * If a different session is already running or has elapsed time, opens the
	 * 3-option conflict modal (Save & Switch, Discard & Switch, Keep Running).
	 */
	requestFocus(
		context: PrepinFocusContext,
		opts?: { expandDock?: boolean; autoStart?: boolean }
	): void {
		trackEvent('focus_timer_requested', {
			topic_id: context.topicId,
			topic_label: context.topicLabel,
			track_group: context.trackGroup,
			task_kind: context.taskKind,
			has_question: Boolean(context.questionKey),
			question_key: context.questionKey ?? null
		});
		if (
			this.activeContext &&
			this.activeContext.taskId !== context.taskId &&
			this.hasActiveOrPausedWork
		) {
			this.pendingContext = context;
			trackEvent('focus_conflict_modal_shown', {
				current_task_kind: this.activeContext.taskKind,
				next_task_kind: context.taskKind,
				elapsed_ms: this.elapsedMs
			});
			return;
		}

		const sameContext = this.activeContext?.taskId === context.taskId;
		this.activateContext(context, {
			expandDock: opts?.expandDock ?? true,
			autoStart: opts?.autoStart ?? !sameContext
		});
	}

	async resolveConflict(choice: ConflictResolution): Promise<void> {
		const next = this.pendingContext;
		this.pendingContext = null;
		if (!next) return;
		trackEvent('focus_conflict_resolved', {
			resolution: choice,
			elapsed_ms: this.elapsedMs,
			next_task_kind: next.taskKind
		});
		if (choice === 'keep') return;

		if (choice === 'save-and-switch') {
			await this.saveCurrentSession({ completed: false });
		} else {
			this.discardCurrentSession();
		}

		this.activateContext(next, { expandDock: this.dockExpanded, autoStart: true });
	}

	openDock(expanded = true): void {
		this.dockVisible = true;
		this.dockExpanded = expanded;
		trackEvent('focus_dock_opened', { expanded });
	}

	toggleDockExpanded(): void {
		this.dockVisible = true;
		this.dockExpanded = !this.dockExpanded;
		trackEvent('focus_dock_toggled', { expanded: this.dockExpanded });
	}

	hideDock(): void {
		this.dockExpanded = false;
		if (!this.hasActiveOrPausedWork) {
			this.dockVisible = false;
		}
	}

	setDurationMinutes(mode: TimerMode, minutes: number): void {
		const clamped =
			mode === 'focus'
				? clampFocusMinutes(minutes)
				: mode === 'shortBreak'
					? clampBreakMinutes(minutes)
					: clampLongBreakMinutes(minutes);
		if (mode === 'focus') this.focusMinutes = clamped;
		else if (mode === 'shortBreak') this.shortBreakMinutes = clamped;
		else this.longBreakMinutes = clamped;

		// Only reshape the live entry when idle (never mutate a running/paused session mid-flight)
		if (!this.isActive && this.mode === mode && this.elapsedMs < 1000) {
			this.entry = null;
			this.persistActiveState();
		}
		this.persistConfig();
		trackEvent('focus_customizer_changed', { setting: `${mode}_minutes`, value: clamped });
	}

	setAccent(next: PomodoroAccent): void {
		if (!isPomodoroAccent(next) || this.accent === next) return;
		this.accent = next;
		this.persistConfig();
		trackEvent('focus_customizer_changed', { setting: 'accent', value: next });
	}

	setSurface(next: PomodoroSurface): void {
		if (!isPomodoroSurface(next) || this.surface === next) return;
		this.surface = next;
		this.persistConfig();
		trackEvent('focus_customizer_changed', { setting: 'surface', value: next });
	}

	setEnableSounds(enabled: boolean): void {
		if (this.enableSounds === enabled) return;
		this.enableSounds = enabled;
		this.persistConfig();
		trackEvent('focus_customizer_changed', { setting: 'enable_sounds', value: enabled });
	}

	resetConfigDefaults(): void {
		this.accent = 'rose';
		this.surface = 'glass';
		this.enableSounds = true;
		this.setDurationMinutes('focus', 25);
		this.setDurationMinutes('shortBreak', 5);
		this.setDurationMinutes('longBreak', 15);
		trackEvent('focus_customizer_changed', { setting: 'reset_defaults', value: true });
	}

	switchMode(nextMode: TimerMode): void {
		if (this.isActive) return;
		this.mode = nextMode;
		this.entry = null;
		this.distractions = 0;
		this.tickNow = Date.now();
		this.syncTicker();
		this.persistActiveState();
	}

	skipSession(): void {
		const nextMode: TimerMode =
			this.mode === 'focus'
				? (this.rounds + 1) % this.longBreakInterval === 0
					? 'longBreak'
					: 'shortBreak'
				: 'focus';
		if (this.mode === 'focus') {
			this.rounds += 1;
		}
		this.mode = nextMode;
		this.entry = null;
		this.distractions = 0;
		this.tickNow = Date.now();
		this.syncTicker();
		this.persistActiveState();
	}

	resetTimer(): void {
		this.discardCurrentSession();
	}

	togglePlayPause(): void {
		if (this.isActive) {
			this.pauseTimer();
		} else {
			this.startTimer();
		}
	}

	selectCategory(categoryId: string): void {
		const cat = FOCUS_CATEGORIES.find((c) => c.id === categoryId) ?? FOCUS_CATEGORIES[0];
		this.selectedCategoryId = cat.id;
		const isGeneric =
			!this.activeContext ||
			(!this.activeContext.questionKey && this.activeContext.taskId.startsWith('category:'));
		if (isGeneric) {
			this.activeContext = {
				source: 'prepin',
				trackGroup: cat.trackGroup,
				topicId: cat.id,
				topicLabel: cat.label,
				taskId: `category:${cat.id}`,
				taskKind: 'roadmap-task',
				taskLabel: cat.label
			};
		} else if (this.activeContext) {
			this.activeContext = {
				...this.activeContext,
				trackGroup: cat.trackGroup,
				topicId: cat.id,
				topicLabel: cat.label
			};
		}
		this.persistActiveState();
		trackEvent('focus_category_selected', { category_id: cat.id, category_label: cat.label });
	}

	startTimer(): void {
		if (this.isActive) return;
		const now = Date.now();
		this.tickNow = now;

		if (!this.activeContext) {
			const cat = FOCUS_CATEGORIES.find((c) => c.id === this.selectedCategoryId) ?? FOCUS_CATEGORIES[0];
			this.activeContext = {
				source: 'prepin',
				trackGroup: cat.trackGroup,
				topicId: cat.id,
				topicLabel: cat.label,
				taskId: `category:${cat.id}`,
				taskKind: 'roadmap-task',
				taskLabel: cat.label
			};
		}

		if (this.entry && this.entry.startedAt === null && this.entry.completedAt === null) {
			// Resume existing paused countdown from exact remaining duration
			this.entry = { ...this.entry, startedAt: now };
		} else {
			const durationMs = this.durationMinutesForMode(this.mode) * 60_000;
			if (!Number.isFinite(durationMs) || durationMs <= 0 || durationMs > MAX_MS) return;
			this.distractions = 0;
			this.entry = {
				sessionId: makeSessionId(),
				mode: this.mode,
				durationMs,
				originalDurationMs: durationMs,
				initialStartedAt: now,
				startedAt: now,
				completedAt: null
			};
		}

		this.dockVisible = true;
		this.syncTicker();
		this.persistActiveState();
		trackEvent('focus_timer_started', {
			mode: this.mode,
			duration_minutes: Math.round(this.durationMs / 60_000),
			topic_id: this.activeContext?.topicId ?? 'general',
			track_group: this.activeContext?.trackGroup ?? null,
			task_kind: this.activeContext?.taskKind ?? null,
			has_question: Boolean(this.activeContext?.questionKey)
		});
	}

	pauseTimer(): void {
		const e = this.entry;
		if (!e || e.startedAt === null || e.completedAt !== null) return;
		const now = Date.now();
		this.tickNow = now;

		const paused = pauseCountdownEntry(e, now);
		if (paused === null) {
			// Pause arrived at or after deadline — complete the session instead of losing it.
			void this.handleCountdownCompleted();
			return;
		}

		this.entry = paused;
		this.syncTicker();
		this.persistActiveState();
		trackEvent('focus_timer_paused', {
			mode: this.mode,
			elapsed_ms: this.elapsedMs,
			remaining_ms: this.remainingMs,
			topic_id: this.activeContext?.topicId ?? 'general'
		});
	}

	logDistraction(): void {
		if (!this.activeContext && !this.isActive) return;
		this.distractions += 1;
		this.persistActiveState();
		trackEvent('focus_distraction_logged', {
			distractions_count: this.distractions,
			mode: this.mode,
			topic_id: this.activeContext?.topicId ?? 'general'
		});
	}

	async saveAndFinishCurrent(): Promise<boolean> {
		const saved = await this.saveCurrentSession({ completed: false });
		if (saved) {
			roadmapStore.showToast(`Saved ${saved.taskLabel} focus session`);
		}
		return Boolean(saved);
	}

	discardCurrentSession(): void {
		const hadElapsed = this.elapsedMs;
		const prevMode = this.mode;
		const prevCtx = this.activeContext;
		this.entry = null;
		this.distractions = 0;
		this.tickNow = Date.now();
		this.syncTicker();
		this.persistActiveState();
		if (hadElapsed >= 1000) {
			trackEvent('focus_session_discarded', {
				mode: prevMode,
				elapsed_ms: hadElapsed,
				topic_id: prevCtx?.topicId ?? 'general',
				task_kind: prevCtx?.taskKind ?? null
			});
		}
	}

	private activateContext(
		context: PrepinFocusContext,
		opts: { expandDock: boolean; autoStart: boolean }
	): void {
		this.activeContext = context;
		this.dockVisible = true;
		if (opts.expandDock) this.dockExpanded = true;

		if (opts.autoStart && !this.isActive) {
			this.mode = 'focus';
			this.entry = null;
			this.distractions = 0;
			this.startTimer();
		} else {
			this.persistActiveState();
		}
	}

	private async saveCurrentSession(opts: {
		completed: boolean;
	}): Promise<FocusSessionRecord | null> {
		const now = Date.now();
		this.tickNow = now;
		const e = this.entry;
		const ctx = this.activeContext;
		const mode = e?.mode ?? this.mode;
		const fallback = this.durationMinutesForMode(mode) * 60_000;
		const elapsed = e ? computeCountdownElapsedMs(e, fallback, now).elapsedMs : 0;
		const sid = e?.sessionId ?? makeSessionId();
		const started = e?.initialStartedAt ?? e?.startedAt ?? now - elapsed;
		const distractions = this.distractions;

		this.entry = null;
		this.distractions = 0;
		this.syncTicker();
		this.persistActiveState();

		if (!ctx || elapsed < 1000) return null;

		const record: FocusSessionRecord = {
			sessionId: sid,
			source: 'prepin-local',
			mode,
			durationMs: elapsed,
			startedAt: started,
			completedAt: now,
			completed: opts.completed,
			distractions,
			qualityScore: computeSessionQuality(elapsed, distractions),
			trackGroup: ctx.trackGroup,
			topicId: ctx.topicId,
			topicLabel: ctx.topicLabel,
			questionKey: ctx.questionKey,
			questionTitle: ctx.questionTitle,
			taskId: ctx.taskId,
			taskKind: ctx.taskKind,
			taskLabel: ctx.taskLabel,
			updatedAt: now
		};

		await this.recordSession(record);
		return record;
	}

	async recordSession(record: FocusSessionRecord): Promise<void> {
		await this.ensureLoaded();
		if (this.sessions.some((s) => s.sessionId === record.sessionId)) return;

		this.sessions = [record, ...this.sessions];
		const db = getStudyDB();
		if (db) {
			await db.focusSessions.put(record);
		}
		trackEvent(record.completed ? 'focus_session_completed' : 'focus_session_saved_early', {
			source: record.source,
			mode: record.mode,
			duration_ms: record.durationMs,
			duration_minutes: Math.round((record.durationMs / 60_000) * 10) / 10,
			completed: record.completed,
			distractions: record.distractions,
			quality_score: record.qualityScore,
			track_group: record.trackGroup,
			topic_id: record.topicId,
			task_kind: record.taskKind,
			has_question: Boolean(record.questionKey)
		});
		if (
			typeof window !== 'undefined' &&
			record.mode === 'focus' &&
			record.durationMs >= 10 * 60_000
		) {
			window.dispatchEvent(
				new CustomEvent('os:vice-event', {
					detail: {
						type: 'focus_complete',
						durationMs: record.durationMs,
						taskLabel: record.taskLabel
					}
				})
			);
		}
	}

	private async handleCountdownCompleted(): Promise<void> {
		if (this.completing) return;
		this.completing = true;
		try {
			const completedMode = this.entry?.mode ?? this.mode;
			if (this.enableSounds) {
				playCompletionChime(completedMode);
			}
			const saved = await this.saveCurrentSession({ completed: true });
			if (completedMode === 'focus') {
				this.rounds += 1;
				this.mode =
					this.rounds % this.longBreakInterval === 0 ? 'longBreak' : 'shortBreak';
				this.persistActiveState();
				roadmapStore.showToast(
					saved
						? `Focus complete · Logged ${Math.round(saved.durationMs / 60_000)}m on ${saved.taskLabel}`
						: 'Focus session complete — time for a break!'
				);
			} else {
				this.mode = 'focus';
				this.persistActiveState();
				roadmapStore.showToast('Break complete — ready for next focus block');
			}
		} finally {
			this.completing = false;
		}
	}

	private persistConfig(): void {
		if (typeof window === 'undefined') return;
		try {
			const cfg: PersistedFocusConfig = {
				accent: this.accent,
				surface: this.surface,
				focusMinutes: this.focusMinutes,
				shortBreakMinutes: this.shortBreakMinutes,
				longBreakMinutes: this.longBreakMinutes,
				enableSounds: this.enableSounds
			};
			window.localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(cfg));
		} catch {
			// Ignore storage quota errors
		}
	}

	private restoreConfig(): void {
		if (typeof window === 'undefined') return;
		try {
			const raw = window.localStorage.getItem(CONFIG_STORAGE_KEY);
			if (!raw) return;
			const parsed = JSON.parse(raw) as Partial<PersistedFocusConfig>;
			if (isPomodoroAccent(parsed.accent)) this.accent = parsed.accent;
			if (isPomodoroSurface(parsed.surface)) this.surface = parsed.surface;
			if (typeof parsed.focusMinutes === 'number') {
				this.focusMinutes = clampFocusMinutes(parsed.focusMinutes);
			}
			if (typeof parsed.shortBreakMinutes === 'number') {
				this.shortBreakMinutes = clampBreakMinutes(parsed.shortBreakMinutes);
			}
			if (typeof parsed.longBreakMinutes === 'number') {
				this.longBreakMinutes = clampLongBreakMinutes(parsed.longBreakMinutes);
			}
			if (typeof parsed.enableSounds === 'boolean') this.enableSounds = parsed.enableSounds;
		} catch {
			// Ignore malformed config
		}
	}

	private persistActiveState(): void {
		if (typeof window === 'undefined') return;
		try {
			const state: PersistedActiveState = {
				context: this.activeContext,
				mode: this.mode,
				entry: this.entry,
				distractions: this.distractions,
				rounds: this.rounds,
				focusMinutes: this.focusMinutes,
				shortBreakMinutes: this.shortBreakMinutes,
				longBreakMinutes: this.longBreakMinutes
			};
			window.localStorage.setItem(ACTIVE_STATE_STORAGE_KEY, JSON.stringify(state));
		} catch {
			// Ignore storage quota errors
		}
	}

	private restoreActiveState(): void {
		if (typeof window === 'undefined') return;
		try {
			const raw = window.localStorage.getItem(ACTIVE_STATE_STORAGE_KEY);
			if (!raw) return;
			const parsed = JSON.parse(raw) as Partial<PersistedActiveState>;
			if (typeof parsed.focusMinutes === 'number') {
				this.focusMinutes = clampFocusMinutes(parsed.focusMinutes);
			}
			if (typeof parsed.shortBreakMinutes === 'number') {
				this.shortBreakMinutes = clampBreakMinutes(parsed.shortBreakMinutes);
			}
			if (typeof parsed.longBreakMinutes === 'number') {
				this.longBreakMinutes = clampLongBreakMinutes(parsed.longBreakMinutes);
			}
			if (typeof parsed.rounds === 'number' && Number.isFinite(parsed.rounds)) {
				this.rounds = Math.max(0, Math.round(parsed.rounds));
			}
			if (parsed.context) this.activeContext = parsed.context;
			if (parsed.mode === 'focus' || parsed.mode === 'shortBreak' || parsed.mode === 'longBreak') {
				this.mode = parsed.mode;
			}
			this.distractions = typeof parsed.distractions === 'number' ? parsed.distractions : 0;

			const restoredEntry = parsed.entry;
			if (restoredEntry && typeof restoredEntry.durationMs === 'number' && restoredEntry.durationMs > 0) {
				const now = Date.now();
				this.tickNow = now;
				this.entry = restoredEntry;
				if (restoredEntry.startedAt !== null && restoredEntry.completedAt === null) {
					if (readCountdown(restoredEntry, now).isComplete) {
						void this.handleCountdownCompleted();
					} else {
						this.dockVisible = true;
					}
				} else if (this.activeContext && this.elapsedMs >= 1000) {
					this.dockVisible = true;
				}
			}
		} catch {
			// Ignore malformed storage
		}
	}
}

export const focusStore = new FocusStore();
