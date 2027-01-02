<script lang="ts">
	import { evaluateResetAction } from '$lib/focus/engine';
	import {
		FOCUS_CATEGORIES,
		formatFocusDuration,
		MAX_BREAK_MINUTES,
		MAX_FOCUS_MINUTES,
		MIN_BREAK_MINUTES,
		MIN_FOCUS_MINUTES,
		POMODORO_ACCENT_HEX,
		type PomodoroAccent,
		type PomodoroSurface,
		type TimerMode
	} from '$lib/focus/protocol';
	import { focusStore } from '$lib/stores/focus.svelte';
	import { roadmapStore } from '$lib/stores/roadmap.svelte';

	const ACCENT_OPTIONS: Array<{ id: PomodoroAccent; label: string; hex: string }> = [
		{ id: 'rose', label: 'Rose', hex: POMODORO_ACCENT_HEX.rose },
		{ id: 'blue', label: 'Blue', hex: POMODORO_ACCENT_HEX.blue },
		{ id: 'emerald', label: 'Emerald', hex: POMODORO_ACCENT_HEX.emerald },
		{ id: 'amber', label: 'Amber', hex: POMODORO_ACCENT_HEX.amber }
	];

	const SURFACE_OPTIONS: Array<{ id: PomodoroSurface; label: string }> = [
		{ id: 'glass', label: 'Glass' },
		{ id: 'transparent', label: 'Clear' },
		{ id: 'solid', label: 'Solid' }
	];

	const MODE_OPTIONS: Array<{ id: TimerMode; label: string }> = [
		{ id: 'focus', label: 'Focus' },
		{ id: 'shortBreak', label: 'Short' },
		{ id: 'longBreak', label: 'Long' }
	];

	const RING_SIZE = 240;
	const RING_CENTER = RING_SIZE / 2;
	const RING_RADIUS = 108;
	const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

	let conflictDialogEl = $state<HTMLDialogElement | undefined>(undefined);
	let keepBtnEl = $state<HTMLButtonElement | undefined>(undefined);
	let settingsOpen = $state(false);
	let resetConfirmOpen = $state(false);
	let categoryMenuOpen = $state(false);
	let categoryWrapEl = $state<HTMLDivElement | undefined>(undefined);

	const active = $derived(focusStore.activeContext);
	const pending = $derived(focusStore.pendingContext);
	const selectedCategory = $derived(focusStore.selectedCategory);
	const elapsedLabel = $derived(formatFocusDuration(focusStore.elapsedMs));
	const theme = $derived(roadmapStore.resolvedTheme);
	const accentHex = $derived(POMODORO_ACCENT_HEX[focusStore.accent]);
	const roundDisplay = $derived((focusStore.rounds % focusStore.longBreakInterval) + 1);

	// Ring depletes gracefully as time passes (matching CircularProgressRing from meditation timer)
	const remainingFraction = $derived.by(() => {
		const dur = focusStore.durationMs;
		if (!dur || dur <= 0) return 0;
		return Math.max(0, Math.min(1, focusStore.remainingMs / dur));
	});
	const ringDashOffset = $derived(RING_CIRCUMFERENCE * (1 - remainingFraction));

	const isPausedMidSession = $derived(!focusStore.isActive && focusStore.elapsedMs >= 1000);
	const modeLabel = $derived(
		focusStore.mode === 'focus'
			? 'Focus'
			: focusStore.mode === 'shortBreak'
				? 'Short break'
				: 'Long break'
	);

	$effect(() => {
		const dialog = conflictDialogEl;
		if (!dialog) return;
		if (focusStore.conflictModalOpen && !dialog.open) {
			dialog.returnValue = '';
			dialog.showModal();
			keepBtnEl?.focus();
		} else if (!focusStore.conflictModalOpen && dialog.open) {
			dialog.close();
		}
	});

	$effect(() => {
		if (!focusStore.entry && resetConfirmOpen) {
			resetConfirmOpen = false;
		}
	});

	$effect(() => {
		if (!categoryMenuOpen) return;
		const onDocClick = (e: MouseEvent) => {
			if (categoryWrapEl && !categoryWrapEl.contains(e.target as Node)) {
				categoryMenuOpen = false;
			}
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') categoryMenuOpen = false;
		};
		window.addEventListener('pointerdown', onDocClick);
		window.addEventListener('keydown', onKey);
		return () => {
			window.removeEventListener('pointerdown', onDocClick);
			window.removeEventListener('keydown', onKey);
		};
	});

	function handleResetClick() {
		const evaluation = evaluateResetAction(
			focusStore.entry ?? undefined,
			focusStore.mode,
			focusStore.durationMs
		);
		if (evaluation.requiresConfirmation) {
			resetConfirmOpen = true;
			return;
		}
		focusStore.resetTimer();
	}

	async function handleResetSave() {
		resetConfirmOpen = false;
		await focusStore.saveAndFinishCurrent();
	}

	function handleResetDiscard() {
		resetConfirmOpen = false;
		focusStore.discardCurrentSession();
	}

	function handleConflictClose() {
		const dialog = conflictDialogEl;
		if (!dialog) return;
		const val = dialog.returnValue;
		dialog.returnValue = '';
		if (val === 'save-and-switch' || val === 'discard-and-switch') {
			void focusStore.resolveConflict(val);
		} else {
			void focusStore.resolveConflict('keep');
		}
	}

	function handleConflictCancel(e: Event) {
		e.preventDefault();
		void focusStore.resolveConflict('keep');
	}
</script>

{#if focusStore.dockVisible}
	<aside
		class="pf-dock"
		class:pf-dock--expanded={focusStore.dockExpanded}
		data-theme={theme}
		data-surface={focusStore.surface}
		style={`--pf-accent:${accentHex};`}
		aria-label="Focus Timer"
	>
		{#if !focusStore.dockExpanded}
			<div class="pf-pill">
				<button
					type="button"
					class="pf-pill-main"
					onclick={() => focusStore.toggleDockExpanded()}
					title="Expand focus timer"
				>
					<span
						class="pf-status-dot"
						class:is-running={focusStore.isActive}
						class:is-break={focusStore.mode !== 'focus'}
						aria-hidden="true"
					></span>
					<span class="pf-pill-time">{focusStore.formattedRemaining}</span>
					<span class="pf-pill-label">
						{#if active}
							{active.topicLabel} · {active.taskLabel}
						{:else}
							Focus Timer
						{/if}
					</span>
				</button>
				<button
					type="button"
					class="pf-pill-action"
					onclick={() => focusStore.togglePlayPause()}
					aria-label={focusStore.isActive ? 'Pause focus timer' : 'Start focus timer'}
					title={focusStore.isActive ? 'Pause' : 'Start'}
				>
					{#if focusStore.isActive}
						<svg viewBox="0 0 16 16" fill="currentColor" class="pf-ico-xs" aria-hidden="true">
							<rect x="3.5" y="2.5" width="3" height="11" rx="1" />
							<rect x="9.5" y="2.5" width="3" height="11" rx="1" />
						</svg>
					{:else}
						<svg viewBox="0 0 16 16" fill="currentColor" class="pf-ico-xs" aria-hidden="true">
							<path d="M4.2 2.8A1 1 0 0 1 5.7 2l7.8 5.2a1 1 0 0 1 0 1.6L5.7 14a1 1 0 0 1-1.5-.85V2.8Z" />
						</svg>
					{/if}
				</button>
				<button
					type="button"
					class="pf-pill-action"
					onclick={() => focusStore.toggleDockExpanded()}
					aria-label="Expand focus timer panel"
					title="Expand"
				>
					<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" class="pf-ico-xs" aria-hidden="true">
						<path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5L9 7M2.5 13.5L7 9" />
					</svg>
				</button>
			</div>
		{:else}
			<div class="pf-panel">
				<div class="pf-vignette" aria-hidden="true"></div>

				<header class="pf-panel-head">
					{#if settingsOpen}
						<button
							type="button"
							class="pf-back-btn"
							onclick={() => (settingsOpen = false)}
							aria-label="Back to timer"
						>
							<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" class="pf-ico-sm" aria-hidden="true">
								<path d="M10 3.5L5.5 8l4.5 4.5" />
							</svg>
							<span>Settings</span>
						</button>
					{:else}
						<div class="pf-panel-context" bind:this={categoryWrapEl}>
							<div class="pf-panel-kicker">
								<span
									class="pf-status-dot"
									class:is-running={focusStore.isActive}
									class:is-break={focusStore.mode !== 'focus'}
									aria-hidden="true"
								></span>
								<span>{active?.questionKey ? active.topicLabel : modeLabel}</span>
							</div>
							<button
								type="button"
								class="pf-cat-trigger"
								aria-haspopup="listbox"
								aria-expanded={categoryMenuOpen}
								title={active?.questionKey
									? `${active.taskLabel} · click to change category`
									: 'Select focus category'}
								onclick={() => (categoryMenuOpen = !categoryMenuOpen)}
							>
								<span
									class="pf-cat-dot"
									style={`background:${selectedCategory.color};`}
									aria-hidden="true"
								></span>
								<span class="pf-cat-label">
									{active?.questionKey ? active.taskLabel : selectedCategory.label}
								</span>
								<svg
									class="pf-cat-caret"
									class:is-open={categoryMenuOpen}
									viewBox="0 0 16 16"
									fill="none"
									stroke="currentColor"
									stroke-width="1.8"
									stroke-linecap="round"
									stroke-linejoin="round"
									aria-hidden="true"
								>
									<path d="M4 6l4 4 4-4" />
								</svg>
							</button>
							{#if categoryMenuOpen}
								<div class="pf-cat-menu" role="listbox" aria-label="Focus categories">
									{#each FOCUS_CATEGORIES as cat (cat.id)}
										<button
											type="button"
											role="option"
											class="pf-cat-option"
											class:is-selected={selectedCategory.id === cat.id}
											aria-selected={selectedCategory.id === cat.id}
											onclick={() => {
												focusStore.selectCategory(cat.id);
												categoryMenuOpen = false;
											}}
										>
											<span
												class="pf-cat-dot"
												style={`background:${cat.color};`}
												aria-hidden="true"
											></span>
											<span>{cat.label}</span>
											{#if selectedCategory.id === cat.id}
												<svg
													class="pf-cat-check"
													viewBox="0 0 16 16"
													fill="none"
													stroke="currentColor"
													stroke-width="2"
													stroke-linecap="round"
													stroke-linejoin="round"
													aria-hidden="true"
												>
													<path d="M3.5 8.5l3 3 6-6.5" />
												</svg>
											{/if}
										</button>
									{/each}
								</div>
							{/if}
						</div>
					{/if}

					<div class="pf-panel-head-btns">
						{#if !settingsOpen && focusStore.hasActiveOrPausedWork}
							<button
								type="button"
								class="pf-save-chip"
								onclick={() => void focusStore.saveAndFinishCurrent()}
								title="Save elapsed focus time"
							>
								Save
							</button>
						{/if}
						<button
							type="button"
							class="pf-ghost-btn"
							onclick={() => focusStore.toggleDockExpanded()}
							aria-label="Minimize focus timer"
							title="Minimize"
						>
							<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" class="pf-ico-sm" aria-hidden="true">
								<path d="M3.5 8h9" />
							</svg>
						</button>
						<button
							type="button"
							class="pf-ghost-btn"
							onclick={() => focusStore.hideDock()}
							aria-label="Hide focus timer"
							title="Hide"
						>
							<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" class="pf-ico-sm" aria-hidden="true">
								<path d="M4 4l8 8M12 4l-8 8" />
							</svg>
						</button>
					</div>
				</header>

				{#if settingsOpen}
					<section class="pf-settings-view" aria-label="Timer settings">
						<div class="pf-settings-group">
							<div class="pf-settings-row">
								<div class="pf-settings-row-label">
									<span>Focus length</span>
									<span class="pf-settings-hint">Minutes per session</span>
								</div>
								<div class="pf-settings-row-ctrl">
									<input
										type="number"
										class="pf-num-input"
										min={MIN_FOCUS_MINUTES}
										max={MAX_FOCUS_MINUTES}
										disabled={focusStore.isActive}
										aria-label="Focus minutes"
										value={focusStore.focusMinutes}
										onchange={(e) =>
											focusStore.setDurationMinutes('focus', Number(e.currentTarget.value))}
									/>
								</div>
							</div>
							<div class="pf-settings-presets">
								{#each [15, 25, 45, 50, 60] as mins}
									<button
										type="button"
										class="pf-seg-pill"
										class:is-selected={focusStore.focusMinutes === mins}
										disabled={focusStore.isActive}
										onclick={() => focusStore.setDurationMinutes('focus', mins)}
									>
										{mins}m
									</button>
								{/each}
							</div>
						</div>

						<div class="pf-settings-group">
							<div class="pf-settings-row">
								<span class="pf-settings-row-title">Short break</span>
								<div class="pf-inline-unit">
									<input
										type="number"
										class="pf-num-input"
										min={MIN_BREAK_MINUTES}
										max={MAX_BREAK_MINUTES}
										disabled={focusStore.isActive}
										aria-label="Short break minutes"
										value={focusStore.shortBreakMinutes}
										onchange={(e) =>
											focusStore.setDurationMinutes('shortBreak', Number(e.currentTarget.value))}
									/>
									<span class="pf-unit">min</span>
								</div>
							</div>
							<div class="pf-settings-divider" aria-hidden="true"></div>
							<div class="pf-settings-row">
								<span class="pf-settings-row-title">Long break</span>
								<div class="pf-inline-unit">
									<input
										type="number"
										class="pf-num-input"
										min={MIN_BREAK_MINUTES}
										max={MAX_BREAK_MINUTES}
										disabled={focusStore.isActive}
										aria-label="Long break minutes"
										value={focusStore.longBreakMinutes}
										onchange={(e) =>
											focusStore.setDurationMinutes('longBreak', Number(e.currentTarget.value))}
									/>
									<span class="pf-unit">min</span>
								</div>
							</div>
						</div>

						<div class="pf-settings-group">
							<div class="pf-settings-row">
								<span class="pf-settings-row-title">Ring accent</span>
								<div class="pf-swatches">
									{#each ACCENT_OPTIONS as opt}
										<button
											type="button"
											class="pf-swatch"
											class:is-selected={focusStore.accent === opt.id}
											style={`--swatch:${opt.hex};`}
											aria-label={`Accent ${opt.label}`}
											aria-pressed={focusStore.accent === opt.id}
											title={opt.label}
											onclick={() => focusStore.setAccent(opt.id)}
										></button>
									{/each}
								</div>
							</div>
							<div class="pf-settings-divider" aria-hidden="true"></div>
							<div class="pf-settings-row">
								<span class="pf-settings-row-title">Surface</span>
								<div class="pf-surface-seg" role="group" aria-label="Timer surface style">
									{#each SURFACE_OPTIONS as sOpt}
										<button
											type="button"
											class="pf-seg-pill pf-seg-pill--sm"
											class:is-selected={focusStore.surface === sOpt.id}
											onclick={() => focusStore.setSurface(sOpt.id)}
										>
											{sOpt.label}
										</button>
									{/each}
								</div>
							</div>
							<div class="pf-settings-divider" aria-hidden="true"></div>
							<div class="pf-settings-row">
								<span class="pf-settings-row-title">Completion chime</span>
								<button
									type="button"
									role="switch"
									aria-checked={focusStore.enableSounds}
									aria-label="Toggle completion chime"
									class="pf-switch"
									class:is-on={focusStore.enableSounds}
									onclick={() => focusStore.setEnableSounds(!focusStore.enableSounds)}
								>
									<span class="pf-switch-thumb"></span>
								</button>
							</div>
						</div>

						<div class="pf-settings-foot">
							<button
								type="button"
								class="pf-reset-link"
								onclick={() => focusStore.resetConfigDefaults()}
							>
								Reset defaults
							</button>
							<button
								type="button"
								class="pf-done-pill"
								onclick={() => (settingsOpen = false)}
							>
								Done
							</button>
						</div>
					</section>
				{:else}
					<div class="pf-meditation-stage">
						<div class="pf-mode-tabs" role="tablist" aria-label="Timer mode">
							{#each MODE_OPTIONS as modeOpt}
								<button
									type="button"
									role="tab"
									aria-selected={focusStore.mode === modeOpt.id}
									class="pf-mode-tab"
									class:is-active={focusStore.mode === modeOpt.id}
									disabled={focusStore.isActive && focusStore.mode !== modeOpt.id}
									onclick={() => focusStore.switchMode(modeOpt.id)}
								>
									{modeOpt.label}
								</button>
							{/each}
						</div>

						<div
							class="pf-ring-wrap"
							role="timer"
							aria-live="off"
							aria-label={`${modeLabel} timer: ${focusStore.formattedRemaining} remaining`}
						>
							<svg
								viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
								class="pf-ring-svg"
								aria-hidden="true"
							>
								<circle
									cx={RING_CENTER}
									cy={RING_CENTER}
									r={RING_RADIUS}
									fill="none"
									class="pf-ring-track"
									stroke-width="2.25"
								/>
								<circle
									cx={RING_CENTER}
									cy={RING_CENTER}
									r={RING_RADIUS}
									fill="none"
									class="pf-ring-arc"
									class:is-break={focusStore.mode !== 'focus'}
									stroke-width="3.75"
									stroke-linecap="round"
									stroke-dasharray={RING_CIRCUMFERENCE}
									stroke-dashoffset={ringDashOffset}
								/>
							</svg>

							<div class="pf-ring-center">
								<div class="pf-clock">{focusStore.formattedRemaining}</div>
								<div class="pf-ring-caption">
									{#if isPausedMidSession}
										Paused
									{:else}
										Round {roundDisplay} of {focusStore.longBreakInterval}
									{/if}
								</div>
							</div>
						</div>

						{#if resetConfirmOpen}
							<div class="pf-reset-confirm" role="alert">
								<span class="pf-reset-confirm-text">
									Save {elapsedLabel} before resetting?
								</span>
								<div class="pf-reset-confirm-actions">
									<button
										type="button"
										class="pf-chip-btn pf-chip-btn--good"
										onclick={() => void handleResetSave()}
									>
										Save &amp; reset
									</button>
									<button
										type="button"
										class="pf-chip-btn pf-chip-btn--danger"
										onclick={handleResetDiscard}
									>
										Discard
									</button>
									<button
										type="button"
										class="pf-chip-btn"
										onclick={() => (resetConfirmOpen = false)}
									>
										Cancel
									</button>
								</div>
							</div>
						{/if}

						<button
							type="button"
							class="pf-primary-pill"
							onclick={() => focusStore.togglePlayPause()}
							aria-label={focusStore.isActive ? 'Pause timer' : isPausedMidSession ? 'Resume timer' : 'Start timer'}
						>
							{#if focusStore.isActive}
								<svg viewBox="0 0 16 16" fill="currentColor" class="pf-ico-sm" aria-hidden="true">
									<rect x="3.5" y="2.5" width="3" height="11" rx="1" />
									<rect x="9.5" y="2.5" width="3" height="11" rx="1" />
								</svg>
								<span>Pause</span>
							{:else}
								<svg viewBox="0 0 16 16" fill="currentColor" class="pf-ico-sm" aria-hidden="true">
									<path d="M4.2 2.8A1 1 0 0 1 5.7 2l7.8 5.2a1 1 0 0 1 0 1.6L5.7 14a1 1 0 0 1-1.5-.85V2.8Z" />
								</svg>
								<span>{isPausedMidSession ? 'Resume' : 'Begin'}</span>
							{/if}
						</button>

						<div class="pf-icon-controls" role="group" aria-label="Timer actions">
							<button
								type="button"
								class="pf-icon-pill"
								onclick={handleResetClick}
								title="Reset timer"
								aria-label="Reset timer"
							>
								<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="pf-ico-md" aria-hidden="true">
									<path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
									<path d="M3 3v5h5" />
								</svg>
							</button>

							<button
								type="button"
								class="pf-icon-pill"
								class:is-muted={!focusStore.enableSounds}
								onclick={() => focusStore.setEnableSounds(!focusStore.enableSounds)}
								title={focusStore.enableSounds ? 'Mute completion chime' : 'Enable completion chime'}
								aria-label={focusStore.enableSounds ? 'Mute completion chime' : 'Enable completion chime'}
								aria-pressed={focusStore.enableSounds}
							>
								{#if focusStore.enableSounds}
									<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="pf-ico-md" aria-hidden="true">
										<path d="M9 18V5l12-2v13" />
										<circle cx="6" cy="18" r="3" />
										<circle cx="18" cy="16" r="3" />
									</svg>
								{:else}
									<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="pf-ico-md" aria-hidden="true">
										<path d="M9 18V5l12-2v13" />
										<circle cx="6" cy="18" r="3" />
										<circle cx="18" cy="16" r="3" />
										<path d="M3 3l18 18" />
									</svg>
								{/if}
							</button>

							<button
								type="button"
								class="pf-icon-pill"
								onclick={() => focusStore.skipSession()}
								title="Skip to next phase"
								aria-label="Skip session"
							>
								<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="pf-ico-md" aria-hidden="true">
									<polygon points="5 4 15 12 5 20 5 4" />
									<line x1="19" y1="5" x2="19" y2="19" />
								</svg>
							</button>

							<button
								type="button"
								class="pf-icon-pill"
								onclick={() => (settingsOpen = true)}
								title="Timer settings"
								aria-label="Open timer settings"
							>
								<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="pf-ico-md" aria-hidden="true">
									<circle cx="12" cy="12" r="3" />
									<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
								</svg>
							</button>
						</div>

						{#if focusStore.isActive || isPausedMidSession}
							<button
								type="button"
								class="pf-distraction-pill"
								onclick={() => focusStore.logDistraction()}
								title="Log a distraction for session quality score"
							>
								+1 Distraction{#if focusStore.distractions > 0} · {focusStore.distractions}{/if}
							</button>
						{/if}
					</div>
				{/if}
			</div>
		{/if}
	</aside>
{/if}

<dialog
	bind:this={conflictDialogEl}
	class="pf-conflict-dialog"
	data-theme={theme}
	style={`--pf-accent:${accentHex};`}
	aria-labelledby="pf-conflict-title"
	onclose={handleConflictClose}
	oncancel={handleConflictCancel}
>
	<div class="pf-conflict-body">
		<h2 id="pf-conflict-title" class="pf-conflict-title">A focus timer is already running</h2>
		<p class="pf-conflict-desc">
			You have an active session on
			<strong>{active?.taskLabel ?? 'the current item'}</strong>
			({elapsedLabel} elapsed, {focusStore.formattedRemaining} remaining).
			Switch to <strong>{pending?.taskLabel ?? 'the selected item'}</strong>?
		</p>
		<form method="dialog" class="pf-conflict-actions">
			<button bind:this={keepBtnEl} type="submit" value="keep" class="pf-chip-btn">
				Keep running
			</button>
			<button type="submit" value="discard-and-switch" class="pf-chip-btn pf-chip-btn--danger">
				Discard &amp; switch
			</button>
			<button type="submit" value="save-and-switch" class="pf-chip-btn pf-chip-btn--primary">
				Save &amp; switch
			</button>
		</form>
	</div>
</dialog>

<style>
	.pf-dock {
		--pf-bg: rgba(14, 15, 20, 0.9);
		--pf-text: #fffaf4;
		--pf-muted: rgba(255, 250, 244, 0.58);
		--pf-border: rgba(255, 250, 244, 0.12);
		--pf-subtle: rgba(255, 250, 244, 0.06);
		--pf-group-bg: rgba(255, 250, 244, 0.055);
		--pf-ring-track: rgba(255, 250, 244, 0.09);
		--pf-pill-bg: rgba(239, 231, 219, 0.94);
		--pf-pill-hover: rgba(248, 242, 233, 0.99);
		--pf-pill-text: #1c1917;
		position: fixed;
		right: 1rem;
		bottom: 1rem;
		z-index: 9990;
		font-family: var(--os-font-sans, system-ui, sans-serif);
	}

	.pf-dock[data-theme='light'] {
		--pf-bg: rgba(255, 255, 255, 0.92);
		--pf-text: #0f172a;
		--pf-muted: rgba(15, 23, 42, 0.58);
		--pf-border: rgba(15, 23, 42, 0.12);
		--pf-subtle: rgba(15, 23, 42, 0.05);
		--pf-group-bg: rgba(15, 23, 42, 0.04);
		--pf-ring-track: rgba(15, 23, 42, 0.09);
		--pf-pill-bg: #1c1917;
		--pf-pill-hover: #0f172a;
		--pf-pill-text: #fffaf4;
	}

	.pf-dock[data-theme='vice'] {
		--pf-bg: rgba(16, 10, 28, 0.92);
		--pf-text: #fffaf4;
		--pf-muted: rgba(233, 218, 255, 0.65);
		--pf-border: rgba(255, 110, 185, 0.24);
		--pf-subtle: rgba(255, 250, 244, 0.06);
		--pf-group-bg: rgba(255, 110, 185, 0.065);
		--pf-ring-track: rgba(255, 250, 244, 0.1);
		--pf-pill-bg: rgba(246, 236, 224, 0.95);
		--pf-pill-hover: #ffffff;
		--pf-pill-text: #1c1917;
	}

	.pf-ico-xs {
		width: 0.85rem;
		height: 0.85rem;
		flex-shrink: 0;
	}

	.pf-ico-sm {
		width: 0.95rem;
		height: 0.95rem;
		flex-shrink: 0;
	}

	.pf-ico-md {
		width: 1.05rem;
		height: 1.05rem;
		flex-shrink: 0;
	}

	/* Collapsed floating pill */
	.pf-pill {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.32rem 0.38rem 0.32rem 0.7rem;
		border-radius: 999px;
		border: 1px solid var(--pf-border);
		background: color-mix(in srgb, var(--pf-bg) 88%, transparent);
		color: var(--pf-text);
		box-shadow: 0 12px 32px rgba(0, 0, 0, 0.34);
		backdrop-filter: blur(18px) saturate(1.3);
		-webkit-backdrop-filter: blur(18px) saturate(1.3);
		max-width: min(22rem, calc(100vw - 2rem));
	}

	.pf-pill-main {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		min-width: 0;
		border: 0;
		background: transparent;
		color: inherit;
		font: inherit;
		cursor: pointer;
		padding: 0.2rem 0.2rem;
	}

	.pf-pill-time {
		font-family: var(--os-font-mono, ui-monospace, monospace);
		font-size: 0.86rem;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}

	.pf-pill-label {
		font-size: 0.76rem;
		color: var(--pf-muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 10.5rem;
	}

	.pf-pill-action {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1.85rem;
		height: 1.85rem;
		border-radius: 999px;
		border: 1px solid var(--pf-border);
		background: var(--pf-subtle);
		color: var(--pf-text);
		cursor: pointer;
		transition: background-color 160ms ease;
	}

	.pf-pill-action:hover {
		background: color-mix(in srgb, var(--pf-text) 14%, transparent);
	}

	.pf-status-dot {
		width: 0.45rem;
		height: 0.45rem;
		border-radius: 999px;
		background: var(--pf-muted);
		flex-shrink: 0;
	}

	.pf-status-dot.is-running {
		background: var(--pf-accent, #fb7185);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--pf-accent, #fb7185) 26%, transparent);
	}

	.pf-status-dot.is-running.is-break {
		background: #34d399;
		box-shadow: 0 0 0 3px rgba(52, 211, 153, 0.24);
	}

	/* Expanded panel */
	.pf-panel {
		position: relative;
		width: min(21.5rem, calc(100vw - 1.5rem));
		border-radius: 26px;
		border: 1px solid var(--pf-border);
		background: var(--pf-bg);
		color: var(--pf-text);
		box-shadow:
			0 28px 72px rgba(0, 0, 0, 0.52),
			inset 0 1px 0 rgba(255, 255, 255, 0.08);
		overflow: hidden;
		display: flex;
		flex-direction: column;
	}

	.pf-dock[data-theme='light'] .pf-panel {
		box-shadow:
			0 22px 56px rgba(15, 23, 42, 0.16),
			inset 0 1px 0 rgba(255, 255, 255, 0.8);
	}

	.pf-dock[data-surface='glass'] .pf-panel {
		background: color-mix(in srgb, var(--pf-bg) 78%, transparent);
		backdrop-filter: blur(26px) saturate(1.35);
		-webkit-backdrop-filter: blur(26px) saturate(1.35);
	}

	.pf-dock[data-surface='transparent'] .pf-panel {
		background: color-mix(in srgb, var(--pf-bg) 44%, transparent);
		backdrop-filter: blur(18px) saturate(1.2);
		-webkit-backdrop-filter: blur(18px) saturate(1.2);
	}

	.pf-vignette {
		position: absolute;
		inset: 0;
		pointer-events: none;
		background-image: radial-gradient(
			circle at 50% 42%,
			rgba(255, 250, 244, 0.03) 0%,
			rgba(0, 0, 0, 0) 48%,
			rgba(0, 0, 0, 0.24) 100%
		);
	}

	.pf-dock[data-theme='light'] .pf-vignette {
		background-image: none;
	}

	.pf-panel-head {
		position: relative;
		z-index: 50;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.6rem;
		padding: 0.9rem 1rem 0.65rem;
	}

	.pf-panel-context {
		min-width: 0;
	}

	.pf-panel-kicker {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		font-size: 0.64rem;
		font-weight: 600;
		color: var(--pf-muted);
		text-transform: uppercase;
		letter-spacing: 0.16em;
	}

	.pf-back-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		border: 0;
		background: transparent;
		color: var(--pf-text);
		font-size: 0.86rem;
		font-weight: 600;
		padding: 0.15rem 0.3rem 0.15rem 0;
		cursor: pointer;
	}

	.pf-back-btn:hover {
		opacity: 0.8;
	}

	.pf-panel-head-btns {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		flex-shrink: 0;
	}

	.pf-save-chip {
		padding: 0.26rem 0.6rem;
		border-radius: 999px;
		border: 1px solid rgba(52, 211, 153, 0.38);
		background: rgba(52, 211, 153, 0.14);
		color: #34d399;
		font-size: 0.7rem;
		font-weight: 600;
		cursor: pointer;
		transition: background-color 150ms ease;
	}

	.pf-save-chip:hover {
		background: rgba(52, 211, 153, 0.22);
	}

	.pf-ghost-btn {
		width: 1.75rem;
		height: 1.75rem;
		border-radius: 999px;
		border: 0;
		background: transparent;
		color: var(--pf-muted);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		transition: background-color 160ms ease, color 160ms ease;
	}

	.pf-ghost-btn:hover {
		background: var(--pf-subtle);
		color: var(--pf-text);
	}

	/* Meditation-inspired stage */
	.pf-meditation-stage {
		position: relative;
		z-index: 1;
		padding: 0.35rem 1.25rem 1.25rem;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 1rem;
	}

	.pf-mode-tabs {
		display: inline-grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 0.2rem;
		padding: 0.2rem;
		border-radius: 999px;
		border: 1px solid var(--pf-border);
		background: var(--pf-subtle);
	}

	.pf-mode-tab {
		border: 0;
		background: transparent;
		color: var(--pf-muted);
		font-size: 0.72rem;
		font-weight: 500;
		letter-spacing: 0.02em;
		padding: 0.32rem 0.78rem;
		border-radius: 999px;
		cursor: pointer;
		transition: background-color 180ms ease, color 180ms ease;
	}

	.pf-mode-tab:hover:not(:disabled) {
		color: var(--pf-text);
	}

	.pf-mode-tab.is-active {
		background: color-mix(in srgb, var(--pf-text) 14%, transparent);
		color: var(--pf-text);
	}

	.pf-mode-tab:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}

	/* CircularProgressRing */
	.pf-ring-wrap {
		position: relative;
		width: 13.75rem;
		height: 13.75rem;
		display: flex;
		align-items: center;
		justify-content: center;
		margin-block: 0.15rem;
	}

	.pf-ring-svg {
		width: 100%;
		height: 100%;
		transform: rotate(-90deg);
		overflow: visible;
	}

	.pf-ring-track {
		stroke: var(--pf-ring-track);
	}

	.pf-ring-arc {
		stroke: color-mix(in srgb, var(--pf-accent, #fb7185) 58%, var(--pf-text));
		filter: drop-shadow(0 0 8px color-mix(in srgb, var(--pf-accent, #fb7185) 26%, transparent));
		transition: stroke-dashoffset 450ms linear, stroke 250ms ease;
	}

	.pf-ring-arc.is-break {
		stroke: color-mix(in srgb, #34d399 68%, var(--pf-text));
		filter: drop-shadow(0 0 8px rgba(52, 211, 153, 0.28));
	}

	.pf-ring-center {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 0.4rem;
		pointer-events: none;
	}

	.pf-clock {
		font-family: var(--os-font-sans, system-ui, sans-serif);
		font-size: 3.1rem;
		font-weight: 600;
		line-height: 1;
		letter-spacing: -0.025em;
		font-variant-numeric: tabular-nums;
		color: var(--pf-text);
		text-shadow: 0 4px 20px rgba(0, 0, 0, 0.22);
	}

	.pf-dock[data-theme='light'] .pf-clock {
		text-shadow: none;
	}

	.pf-ring-caption {
		font-size: 0.64rem;
		font-weight: 500;
		text-transform: uppercase;
		letter-spacing: 0.2em;
		color: var(--pf-muted);
	}

	/* Warm meditation primary pill */
	.pf-primary-pill {
		min-width: 9.75rem;
		min-height: 2.75rem;
		padding: 0.55rem 1.5rem;
		border-radius: 999px;
		border: 0;
		background: var(--pf-pill-bg);
		color: var(--pf-pill-text);
		font-size: 0.9rem;
		font-weight: 500;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.55rem;
		cursor: pointer;
		box-shadow:
			0 10px 28px rgba(0, 0, 0, 0.26),
			inset 0 1px 0 rgba(255, 255, 255, 0.65);
		transition: background-color 200ms ease, transform 150ms ease, box-shadow 200ms ease;
	}

	.pf-primary-pill:hover {
		background: var(--pf-pill-hover);
		box-shadow:
			0 14px 32px rgba(0, 0, 0, 0.3),
			inset 0 1px 0 rgba(255, 255, 255, 0.8);
	}

	.pf-primary-pill:active {
		transform: scale(0.98);
	}

	/* Minimal circular icon controls */
	.pf-icon-controls {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.65rem;
	}

	.pf-icon-pill {
		width: 2.45rem;
		height: 2.45rem;
		border-radius: 999px;
		border: 1px solid transparent;
		background: transparent;
		color: color-mix(in srgb, var(--pf-text) 78%, transparent);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		transition: background-color 180ms ease, color 180ms ease, transform 140ms ease;
	}

	.pf-icon-pill:hover,
	.pf-icon-pill:focus-visible {
		background: var(--pf-subtle);
		color: var(--pf-text);
		outline: none;
	}

	.pf-icon-pill:active {
		transform: scale(0.95);
	}

	.pf-icon-pill.is-muted {
		color: var(--pf-muted);
		opacity: 0.65;
	}

	.pf-distraction-pill {
		border: 1px solid var(--pf-border);
		background: transparent;
		color: var(--pf-muted);
		font-size: 0.7rem;
		font-weight: 500;
		padding: 0.28rem 0.75rem;
		border-radius: 999px;
		cursor: pointer;
		transition: background-color 160ms ease, color 160ms ease;
	}

	.pf-distraction-pill:hover {
		background: var(--pf-subtle);
		color: var(--pf-text);
	}

	/* Inline reset guard */
	.pf-reset-confirm {
		width: 100%;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.5rem;
		padding: 0.7rem 0.85rem;
		border-radius: 14px;
		border: 1px solid rgba(251, 191, 36, 0.3);
		background: rgba(251, 191, 36, 0.08);
	}

	.pf-reset-confirm-text {
		font-size: 0.75rem;
		font-weight: 500;
		color: var(--pf-text);
	}

	.pf-reset-confirm-actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 0.35rem;
	}

	/* Refined Settings view (Apple HIG inset grouped) */
	.pf-settings-view {
		position: relative;
		z-index: 1;
		padding: 0.35rem 1rem 1rem;
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
	}

	.pf-settings-group {
		border-radius: 16px;
		background: var(--pf-group-bg);
		box-shadow: inset 0 0 0 0.5px var(--pf-border);
		padding: 0.25rem 0.85rem;
	}

	.pf-settings-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.65rem;
		min-height: 2.5rem;
		padding: 0.35rem 0;
	}

	.pf-settings-row-label {
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
		font-size: 0.8rem;
		font-weight: 500;
		color: var(--pf-text);
	}

	.pf-settings-hint {
		font-size: 0.68rem;
		font-weight: 400;
		color: var(--pf-muted);
	}

	.pf-settings-row-title {
		font-size: 0.8rem;
		font-weight: 500;
		color: var(--pf-text);
	}

	.pf-settings-divider {
		height: 0.5px;
		background: var(--pf-border);
	}

	.pf-settings-presets {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		gap: 0.3rem;
		padding: 0.1rem 0 0.55rem;
	}

	.pf-seg-pill {
		border: 1px solid var(--pf-border);
		background: transparent;
		color: var(--pf-muted);
		font-size: 0.71rem;
		font-weight: 500;
		padding: 0.28rem 0.2rem;
		border-radius: 8px;
		cursor: pointer;
		transition: background-color 150ms ease, color 150ms ease, border-color 150ms ease;
	}

	.pf-seg-pill--sm {
		padding: 0.24rem 0.55rem;
	}

	.pf-seg-pill.is-selected {
		background: color-mix(in srgb, var(--pf-text) 14%, transparent);
		border-color: color-mix(in srgb, var(--pf-text) 28%, transparent);
		color: var(--pf-text);
	}

	.pf-seg-pill:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}

	.pf-inline-unit {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
	}

	.pf-unit {
		font-size: 0.72rem;
		color: var(--pf-muted);
	}

	.pf-num-input {
		width: 3.15rem;
		padding: 0.24rem 0.4rem;
		border-radius: 8px;
		border: 1px solid var(--pf-border);
		background: var(--pf-subtle);
		color: var(--pf-text);
		font-size: 0.76rem;
		font-variant-numeric: tabular-nums;
		text-align: center;
	}

	.pf-num-input:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.pf-swatches {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
	}

	.pf-swatch {
		width: 1.2rem;
		height: 1.2rem;
		border-radius: 999px;
		border: 2px solid transparent;
		background: var(--swatch);
		cursor: pointer;
		padding: 0;
		transition: transform 140ms ease, border-color 140ms ease;
	}

	.pf-swatch.is-selected {
		border-color: var(--pf-text);
		transform: scale(1.12);
	}

	.pf-surface-seg {
		display: inline-flex;
		gap: 0.25rem;
	}

	.pf-switch {
		position: relative;
		display: inline-flex;
		align-items: center;
		width: 2.25rem;
		height: 1.3rem;
		padding: 0;
		border: 0;
		border-radius: 999px;
		background: color-mix(in srgb, var(--pf-text) 20%, transparent);
		cursor: pointer;
		transition: background-color 160ms ease;
	}

	.pf-switch.is-on {
		background: var(--pf-accent, #fb7185);
	}

	.pf-switch-thumb {
		position: absolute;
		left: 2px;
		width: 1.05rem;
		height: 1.05rem;
		border-radius: 999px;
		background: #ffffff;
		box-shadow: 0 1px 3px rgba(0, 0, 0, 0.28);
		transition: transform 160ms ease;
	}

	.pf-switch.is-on .pf-switch-thumb {
		transform: translateX(0.95rem);
	}

	.pf-settings-foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding-top: 0.15rem;
	}

	.pf-reset-link {
		border: 0;
		background: transparent;
		color: var(--pf-muted);
		font-size: 0.74rem;
		cursor: pointer;
		padding: 0.2rem 0;
	}

	.pf-reset-link:hover {
		color: var(--pf-text);
		text-decoration: underline;
	}

	.pf-done-pill {
		border: 0;
		border-radius: 999px;
		padding: 0.36rem 1.05rem;
		background: var(--pf-pill-bg);
		color: var(--pf-pill-text);
		font-size: 0.76rem;
		font-weight: 600;
		cursor: pointer;
	}

	.pf-done-pill:hover {
		background: var(--pf-pill-hover);
	}

	/* Shared compact chip buttons */
	.pf-chip-btn {
		padding: 0.32rem 0.72rem;
		border-radius: 999px;
		border: 1px solid var(--pf-border);
		background: var(--pf-subtle);
		color: var(--pf-text);
		font-size: 0.73rem;
		font-weight: 600;
		cursor: pointer;
		transition: filter 140ms ease;
	}

	.pf-chip-btn:hover {
		filter: brightness(1.1);
	}

	.pf-chip-btn--primary {
		border-color: var(--pf-accent, #e11d48);
		background: color-mix(in srgb, var(--pf-accent, #e11d48) 84%, #0b0d14);
		color: #ffffff;
	}

	.pf-chip-btn--good {
		border-color: rgba(52, 211, 153, 0.45);
		background: rgba(52, 211, 153, 0.14);
		color: #10b981;
	}

	.pf-chip-btn--danger {
		border-color: rgba(248, 113, 113, 0.45);
		background: rgba(248, 113, 113, 0.12);
		color: #ef4444;
	}

	/* Conflict modal */
	dialog.pf-conflict-dialog {
		--pf-bg: linear-gradient(
			145deg,
			rgba(22, 28, 42, min(0.84, calc(var(--glass-opacity, 0.34) + 0.18))) 0%,
			rgba(12, 16, 26, min(0.82, calc(var(--glass-opacity, 0.34) + 0.1))) 100%
		);
		--pf-text: #eef2f7;
		--pf-muted: #94a3b8;
		--pf-border: rgba(255, 255, 255, var(--glass-border, 0.14));
		--pf-subtle: rgba(255, 255, 255, 0.08);
		margin: auto;
		width: min(29rem, calc(100dvw - 1.5rem));
		padding: 0;
		border: 1px solid var(--pf-border);
		border-radius: calc(var(--radius-card, 18px) + 2px);
		background: var(--pf-bg);
		backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-sat, 145%));
		-webkit-backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-sat, 145%));
		color: var(--pf-text);
		font-family: var(--os-font-sans, system-ui, sans-serif);
		box-shadow:
			inset 0 1px 0 rgba(255, 255, 255, 0.14),
			0 28px 80px rgba(0, 0, 0, 0.68);
		color-scheme: dark;
		opacity: 0;
		transition-property: opacity, transform, display, overlay;
		transition-duration: 0.22s;
		transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
		transition-behavior: allow-discrete;
	}

	dialog.pf-conflict-dialog[open] {
		opacity: 1;
		@starting-style {
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: no-preference) {
		dialog.pf-conflict-dialog {
			transform: scale(0.96) translateY(8px);
		}
		dialog.pf-conflict-dialog[open] {
			transform: scale(1) translateY(0);
			@starting-style {
				transform: scale(0.96) translateY(8px);
			}
		}
	}

	dialog.pf-conflict-dialog[data-theme='light'] {
		--pf-bg: linear-gradient(
			145deg,
			rgba(255, 255, 255, min(0.92, calc(var(--glass-opacity, 0.34) + 0.44))) 0%,
			rgba(244, 247, 251, min(0.9, calc(var(--glass-opacity, 0.34) + 0.38))) 100%
		);
		--pf-text: #0f172a;
		--pf-muted: #475569;
		--pf-border: rgba(15, 23, 42, 0.12);
		--pf-subtle: rgba(15, 23, 42, 0.055);
		box-shadow:
			inset 0 1px 0 rgba(255, 255, 255, 0.95),
			0 24px 64px rgba(15, 23, 42, 0.2);
		color-scheme: light;
	}

	dialog.pf-conflict-dialog[data-theme='vice'] {
		--pf-bg: linear-gradient(
			150deg,
			rgba(24, 15, 48, min(0.88, calc(var(--glass-opacity, 0.34) + 0.28))) 0%,
			rgba(12, 7, 26, min(0.9, calc(var(--glass-opacity, 0.34) + 0.32))) 100%
		);
		--pf-text: #fbf7ff;
		--pf-muted: #cbbfe8;
		--pf-border: rgba(255, 110, 185, max(0.22, var(--glass-border, 0.14)));
		--pf-subtle: rgba(255, 61, 154, 0.12);
		box-shadow:
			inset 0 1px 0 rgba(255, 184, 77, 0.22),
			0 28px 80px rgba(3, 1, 12, 0.78),
			0 0 36px rgba(255, 61, 154, 0.18);
		color-scheme: dark;
	}

	dialog.pf-conflict-dialog:modal {
		overscroll-behavior: contain;
	}

	dialog.pf-conflict-dialog::backdrop {
		background-color: rgba(4, 6, 12, 0);
		backdrop-filter: blur(0px) saturate(1);
		-webkit-backdrop-filter: blur(0px) saturate(1);
		overflow: hidden;
		overscroll-behavior: contain;
		transition-property: background-color, backdrop-filter, display, overlay;
		transition-duration: 0.22s;
		transition-timing-function: ease-out;
		transition-behavior: allow-discrete;
	}

	dialog.pf-conflict-dialog[open]::backdrop {
		background-color: rgba(4, 6, 12, 0.62);
		backdrop-filter: blur(12px) saturate(1.1);
		-webkit-backdrop-filter: blur(12px) saturate(1.1);
		@starting-style {
			background-color: rgba(4, 6, 12, 0);
			backdrop-filter: blur(0px) saturate(1);
			-webkit-backdrop-filter: blur(0px) saturate(1);
		}
	}

	dialog.pf-conflict-dialog[data-theme='light'][open]::backdrop {
		background-color: rgba(15, 23, 42, 0.38);
	}

	dialog.pf-conflict-dialog[data-theme='vice'][open]::backdrop {
		background-color: rgba(8, 4, 18, 0.68);
	}

	.pf-panel-context {
		position: relative;
	}

	.pf-cat-trigger {
		display: inline-flex;
		align-items: center;
		gap: 0.42rem;
		max-width: 100%;
		margin-top: 0.14rem;
		padding: 0.22rem 0.5rem 0.22rem 0.42rem;
		border-radius: 999px;
		border: 0.5px solid var(--pf-border);
		background: var(--pf-subtle);
		color: var(--pf-text);
		font-size: 0.78rem;
		font-weight: 600;
		line-height: 1.2;
		cursor: pointer;
		transition: border-color 140ms ease, background 140ms ease;
	}

	.pf-cat-trigger:hover {
		border-color: color-mix(in srgb, var(--pf-accent) 45%, var(--pf-border));
	}

	.pf-cat-label {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.pf-cat-dot {
		flex-shrink: 0;
		width: 0.48rem;
		height: 0.48rem;
		border-radius: 999px;
	}

	.pf-cat-caret {
		flex-shrink: 0;
		width: 0.75rem;
		height: 0.75rem;
		color: var(--pf-muted);
		transition: transform 140ms ease;
	}

	.pf-cat-caret.is-open {
		transform: rotate(180deg);
	}

	.pf-cat-menu {
		position: absolute;
		top: calc(100% + 0.38rem);
		left: 0;
		z-index: 60;
		min-width: 12.75rem;
		padding: 0.36rem;
		border-radius: 0.85rem;
		border: 1px solid rgba(255, 255, 255, 0.14);
		background: rgba(14, 18, 28, 0.96);
		box-shadow: 0 18px 42px rgba(0, 0, 0, 0.62);
		backdrop-filter: blur(22px) saturate(1.4);
		-webkit-backdrop-filter: blur(22px) saturate(1.4);
		display: flex;
		flex-direction: column;
		gap: 0.12rem;
	}

	.pf-dock[data-theme='light'] .pf-cat-menu {
		background: rgba(255, 255, 255, 0.95);
		box-shadow: 0 12px 30px rgba(15, 23, 42, 0.16);
	}

	.pf-dock[data-theme='vice'] .pf-cat-menu {
		background: rgba(20, 12, 40, 0.95);
		border-color: rgba(255, 61, 154, 0.32);
	}

	.pf-cat-option {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		width: 100%;
		padding: 0.42rem 0.58rem;
		border: 0;
		border-radius: 0.55rem;
		background: transparent;
		color: var(--pf-text);
		font-size: 0.76rem;
		font-weight: 500;
		text-align: left;
		cursor: pointer;
		transition: background 120ms ease;
	}

	.pf-cat-option:hover,
	.pf-cat-option.is-selected {
		background: var(--pf-subtle);
	}

	.pf-cat-option.is-selected {
		font-weight: 600;
	}

	.pf-cat-check {
		margin-left: auto;
		width: 0.8rem;
		height: 0.8rem;
		color: var(--pf-accent);
	}

	@media (prefers-reduced-motion: reduce) {
		dialog.pf-conflict-dialog,
		dialog.pf-conflict-dialog::backdrop {
			transition-duration: 0.1s;
		}
	}

	.pf-conflict-body {
		padding: 1.25rem;
	}

	.pf-conflict-title {
		margin: 0;
		font-size: 1.05rem;
		font-weight: 700;
		color: var(--pf-text);
	}

	.pf-conflict-desc {
		margin: 0.6rem 0 1.1rem;
		font-size: 0.88rem;
		line-height: 1.5;
		color: var(--pf-muted);
	}

	.pf-conflict-actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 0.5rem;
	}

	.pf-panel-context {
		position: relative;
	}

	.pf-cat-trigger {
		display: inline-flex;
		align-items: center;
		gap: 0.42rem;
		max-width: 100%;
		margin-top: 0.14rem;
		padding: 0.22rem 0.5rem 0.22rem 0.42rem;
		border-radius: 999px;
		border: 0.5px solid var(--pf-border);
		background: var(--pf-subtle);
		color: var(--pf-text);
		font-size: 0.78rem;
		font-weight: 600;
		line-height: 1.2;
		cursor: pointer;
		transition: border-color 140ms ease, background 140ms ease;
	}

	.pf-cat-trigger:hover {
		border-color: color-mix(in srgb, var(--pf-accent) 45%, var(--pf-border));
	}

	.pf-cat-label {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.pf-cat-dot {
		flex-shrink: 0;
		width: 0.48rem;
		height: 0.48rem;
		border-radius: 999px;
	}

	.pf-cat-caret {
		flex-shrink: 0;
		width: 0.75rem;
		height: 0.75rem;
		color: var(--pf-muted);
		transition: transform 140ms ease;
	}

	.pf-cat-caret.is-open {
		transform: rotate(180deg);
	}

	.pf-cat-menu {
		position: absolute;
		top: calc(100% + 0.38rem);
		left: 0;
		z-index: 60;
		min-width: 12.75rem;
		padding: 0.36rem;
		border-radius: 0.85rem;
		border: 1px solid rgba(255, 255, 255, 0.14);
		background: rgba(14, 18, 28, 0.96);
		box-shadow: 0 18px 42px rgba(0, 0, 0, 0.62);
		backdrop-filter: blur(22px) saturate(1.4);
		-webkit-backdrop-filter: blur(22px) saturate(1.4);
		display: flex;
		flex-direction: column;
		gap: 0.12rem;
	}

	.pf-dock[data-theme='light'] .pf-cat-menu {
		background: rgba(255, 255, 255, 0.95);
		box-shadow: 0 12px 30px rgba(15, 23, 42, 0.16);
	}

	.pf-dock[data-theme='vice'] .pf-cat-menu {
		background: rgba(20, 12, 40, 0.95);
		border-color: rgba(255, 61, 154, 0.32);
	}

	.pf-cat-option {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		width: 100%;
		padding: 0.42rem 0.58rem;
		border: 0;
		border-radius: 0.55rem;
		background: transparent;
		color: var(--pf-text);
		font-size: 0.76rem;
		font-weight: 500;
		text-align: left;
		cursor: pointer;
		transition: background 120ms ease;
	}

	.pf-cat-option:hover,
	.pf-cat-option.is-selected {
		background: var(--pf-subtle);
	}

	.pf-cat-option.is-selected {
		font-weight: 600;
	}

	.pf-cat-check {
		margin-left: auto;
		width: 0.8rem;
		height: 0.8rem;
		color: var(--pf-accent);
	}

	@media (prefers-reduced-motion: reduce) {
		.pf-ring-arc,
		.pf-primary-pill,
		.pf-icon-pill,
		.pf-ghost-btn,
		.pf-switch,
		.pf-switch-thumb,
		.pf-swatch,
		.pf-seg-pill,
		.pf-mode-tab {
			transition: none !important;
		}
	}
</style>
