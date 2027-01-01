<script lang="ts">
	import { onMount } from 'svelte';
	import {
		isAnalyticsOptedOut,
		KEY_ANALYTICS_OPT_OUT,
		setAnalyticsOptOut
	} from '$lib/analytics/posthog';
	import {
		appearanceStore,
		BG_PRESETS,
		type BgPresetKey,
		type LinkPlatform
	} from '$lib/stores/appearance.svelte';
	import { dashboardGoalsStore } from '$lib/stores/dashboardGoals.svelte';
	import { roadmapStore } from '$lib/stores/roadmap.svelte';
	import { viceStore } from '$lib/stores/vice.svelte';
	import { createSheetDialogController } from '$lib/utils/dialogSheet';

	interface Props {
		open: boolean;
		onClose: () => void;
		onOpenExport?: () => void;
	}

	let { open, onClose, onOpenExport }: Props = $props();

	let dialogEl = $state<HTMLDialogElement | undefined>();
	let bgUrlInput = $state('');
	let fileInputEl = $state<HTMLInputElement | undefined>();
	let analyticsOptedOut = $state(false);
	const sheet = createSheetDialogController();

	const s = $derived(appearanceStore.settings);
	const hasCustomBg = $derived(Boolean(s.bgImage));

	function sliderPct(value: number, min: number, max: number): string {
		const pct = Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
		return `--slider-pct:${pct.toFixed(2)}%`;
	}

	const THEME_OPTIONS: { id: 'dark' | 'vice' | 'light' | 'system'; label: string; dot: string }[] = [
		{ id: 'dark', label: 'Dark Glass', dot: 'linear-gradient(135deg, #1e293b, #3b82f6)' },
		{ id: 'vice', label: 'Vice City', dot: 'linear-gradient(135deg, #ff3d9a, #ffb84d)' },
		{ id: 'light', label: 'Light', dot: 'linear-gradient(135deg, #f8fafc, #93c5fd)' },
		{ id: 'system', label: 'System', dot: 'linear-gradient(135deg, #0f172a 50%, #e2e8f0 50%)' }
	];

	onMount(() => {
		analyticsOptedOut = isAnalyticsOptedOut();
		const onStorageOptOut = (e: StorageEvent) => {
			if (e.key === KEY_ANALYTICS_OPT_OUT) {
				analyticsOptedOut = isAnalyticsOptedOut();
			}
		};
		window.addEventListener('storage', onStorageOptOut);
		return () => window.removeEventListener('storage', onStorageOptOut);
	});

	$effect(() => {
		if (!dialogEl) return;
		if (open && !dialogEl.open) {
			dashboardGoalsStore.init();
			bgUrlInput = s.bgImage && !s.bgImage.startsWith('data:') ? s.bgImage : '';
			analyticsOptedOut = isAnalyticsOptedOut();
			sheet.resetOnOpen(dialogEl);
			dialogEl.showModal();
		} else if (!open && dialogEl.open && !sheet.isClosing) {
			void sheet.close(dialogEl);
		}
	});

	function handleCloseEvent() {
		sheet.resetOnClose(dialogEl);
		onClose();
	}

	function handleBgFileUpload(e: Event) {
		try {
			const input = e.currentTarget as HTMLInputElement;
			const file = input.files && input.files[0];
			if (!file) return;
			if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') {
				roadmapStore.showToast('Please select a PNG, JPG, WebP, or GIF image');
				return;
			}
			const reader = new FileReader();
			reader.onload = (ev) => {
				const result = ev.target?.result;
				if (typeof result !== 'string') {
					roadmapStore.showToast('Could not read the selected image');
					return;
				}
				const res = appearanceStore.applyCustomBgImage(result);
				if (!res.ok) {
					roadmapStore.showToast('Unsupported image format');
					return;
				}
				roadmapStore.showToast(
					res.persisted
						? 'Custom background applied!'
						: 'Background applied (too large to persist across reload)'
				);
			};
			reader.onerror = () => {
				roadmapStore.showToast('Could not read the selected image');
			};
			reader.onloadend = () => {
				input.value = '';
			};
			reader.readAsDataURL(file);
		} catch {
			roadmapStore.showToast('Could not read the selected image');
		}
	}

	function applyBgUrl() {
		const trimmed = bgUrlInput.trim();
		if (!trimmed) return;
		const res = appearanceStore.applyCustomBgImage(trimmed);
		if (!res.ok) {
			roadmapStore.showToast('Enter a valid http(s) image URL');
			return;
		}
		roadmapStore.showToast('Background image URL applied');
	}

	function clearBgImage() {
		bgUrlInput = '';
		if (fileInputEl) fileInputEl.value = '';
		appearanceStore.clearBgImage();
		roadmapStore.showToast('Backdrop reset to Midnight Aurora');
	}

	function selectPreset(key: BgPresetKey) {
		bgUrlInput = '';
		if (fileInputEl) fileInputEl.value = '';
		appearanceStore.applyPreset(key);
		roadmapStore.showToast(`Backdrop switched to ${BG_PRESETS[key].label}`);
	}

	function resetAllAppearance() {
		bgUrlInput = '';
		if (fileInputEl) fileInputEl.value = '';
		appearanceStore.reset();
		roadmapStore.showToast('Appearance reset to defaults');
	}

	function switchPlatform(platform: LinkPlatform) {
		appearanceStore.setLinkPlatform(platform);
		roadmapStore.showToast(
			`Problem titles now link to ${platform === 'leetcode' ? 'LeetCode' : 'NeetCode'}`
		);
	}

	function toggleAnalytics() {
		const nextOptOut = !analyticsOptedOut;
		setAnalyticsOptOut(nextOptOut);
		analyticsOptedOut = nextOptOut;
		roadmapStore.showToast(nextOptOut ? 'Usage analytics paused' : 'Usage analytics enabled');
	}
</script>

<dialog
	bind:this={dialogEl}
	class="os-dialog glass-elevated settings-modal"
	closedby="any"
	aria-labelledby="settings-modal-title"
	data-theme={roadmapStore.resolvedTheme}
	oncancel={(e) => sheet.onCancel(e, dialogEl)}
	onpointerdown={(e) => sheet.onPointerDown(e, dialogEl)}
	onpointerup={(e) => sheet.onPointerUp(e, dialogEl)}
	onclose={handleCloseEvent}
>
	<header class="os-dialog-head">
		<div>
			<h2 id="settings-modal-title">Appearance &amp; Settings</h2>
		</div>
		<button
			type="button"
			class="os-dialog-close"
			aria-label="Close settings modal"
			onclick={() => void sheet.close(dialogEl)}
		>
			✕
		</button>
	</header>

	<div class="settings-modal-body">
		<div class="settings-col">
			<!-- 1. Theme -->
			<section class="settings-sec" aria-label="Theme">
				<div class="settings-sec-head">
					<span class="settings-sec-label">Theme Mode</span>
					{#if roadmapStore.resolvedTheme === 'vice' || viceStore.hudEnabled}
						<button
							type="button"
							class="settings-link-btn"
							onclick={() => {
								void sheet.close(dialogEl);
								viceStore.openHub('settings');
							}}
						>
							Vice Crew &amp; HUD →
						</button>
					{/if}
				</div>
				<div class="settings-theme-grid" role="group" aria-label="Color theme">
					{#each THEME_OPTIONS as opt (opt.id)}
						<button
							type="button"
							class="settings-theme-btn"
							aria-pressed={roadmapStore.themePreference === opt.id}
							onclick={() => roadmapStore.setTheme(opt.id)}
						>
							<span class="settings-theme-dot" style={`background: ${opt.dot};`} aria-hidden="true"></span>
							<span>{opt.label}</span>
						</button>
					{/each}
				</div>
			</section>

			<!-- 2. Background Image & Ambient Presets -->
			<section class="settings-sec" aria-label="Background Image">
				<div class="settings-sec-head">
					<span class="settings-sec-label">Backdrop</span>
					<button
						type="button"
						class="settings-clear-bg-btn"
						onclick={clearBgImage}
					>
						Use default mesh
					</button>
				</div>

				<label class="settings-dropzone" class:has-preview={hasCustomBg}>
					{#if hasCustomBg && s.bgImage}
						<span
							class="settings-dropzone-thumb"
							style={`background-image: url("${s.bgImage.replace(/"/g, '\\"')}");`}
							aria-hidden="true"
						></span>
					{:else}
						<span class="settings-dropzone-icon" aria-hidden="true">
							<svg
								width="16"
								height="16"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="1.9"
								stroke-linecap="round"
								stroke-linejoin="round"
							>
								<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
								<polyline points="17 8 12 3 7 8" />
								<line x1="12" y1="3" x2="12" y2="15" />
							</svg>
						</span>
					{/if}
					<span class="settings-dropzone-copy">
						<span class="settings-dropzone-title">
							{hasCustomBg ? 'Replace custom image' : 'Upload custom image'}
						</span>
						<span class="settings-dropzone-sub">
							{hasCustomBg ? 'Custom backdrop active · click to change' : 'PNG, JPG, WebP, GIF or AVIF — local only'}
						</span>
					</span>
					<input
						bind:this={fileInputEl}
						type="file"
						accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
						style="display:none;"
						onchange={handleBgFileUpload}
					/>
				</label>

				<div class="settings-url-row">
					<input
						type="url"
						class="settings-input"
						placeholder="Or paste an image URL…"
						aria-label="Background image URL"
						bind:value={bgUrlInput}
					/>
					<button type="button" class="cr-btn cr-btn--sm" onclick={applyBgUrl}>Apply</button>
				</div>

				<div class="settings-presets-wrap">
					<span class="settings-sub-label">Anime &amp; warm</span>
					<div class="settings-presets-grid">
						{#each Object.entries(BG_PRESETS).filter(([, p]) => p.group === 'scene') as [key, preset] (key)}
							<button
								type="button"
								class="settings-preset-swatch settings-preset-swatch--image"
								class:is-active={!s.bgImage && s.bgPreset === key}
								title={preset.label}
								aria-label={preset.label}
								style={`background: ${preset.previewCss};`}
								onclick={() => selectPreset(key as BgPresetKey)}
							>
								<span class="settings-preset-name">{preset.shortLabel}</span>
							</button>
						{/each}
					</div>
				</div>

				<div class="settings-presets-wrap">
					<span class="settings-sub-label">Ambient presets</span>
					<div class="settings-presets-grid">
						{#each Object.entries(BG_PRESETS).filter(([, p]) => p.group === 'ambient') as [key, preset] (key)}
							<button
								type="button"
								class="settings-preset-swatch"
								class:is-active={!s.bgImage && s.bgPreset === key}
								title={preset.label}
								aria-label={preset.label}
								style={`background: ${preset.previewCss};`}
								onclick={() => selectPreset(key as BgPresetKey)}
							>
								<span class="settings-preset-name">{preset.shortLabel}</span>
							</button>
						{/each}
					</div>
				</div>
			</section>
		</div>

		<div class="settings-col">
			<!-- 3. Backdrop & Glass Sliders -->
			<section class="settings-sec" aria-label="Backdrop and Glass Controls">
				<div class="settings-sec-head">
					<span class="settings-sec-label">Glass &amp; Optics</span>
					<span class="settings-sub-label">Live preview</span>
				</div>

				<div class="settings-sliders-grid">
					<div class="settings-slider-row">
						<div class="settings-slider-head">
							<span>Background blur</span>
							<span class="settings-slider-val">{s.bgBlur}px</span>
						</div>
						<input
							type="range"
							min="0"
							max="40"
							step="1"
							value={s.bgBlur}
							style={sliderPct(s.bgBlur, 0, 40)}
							aria-label="Background blur"
							class="glass-slider"
							oninput={(e) => appearanceStore.update('bgBlur', Number(e.currentTarget.value))}
						/>
					</div>

					<div class="settings-slider-row">
						<div class="settings-slider-head">
							<span>Overlay dim</span>
							<span class="settings-slider-val">{s.bgDim}%</span>
						</div>
						<input
							type="range"
							min="0"
							max="90"
							step="1"
							value={s.bgDim}
							style={sliderPct(s.bgDim, 0, 90)}
							aria-label="Background overlay dim"
							class="glass-slider"
							oninput={(e) => appearanceStore.update('bgDim', Number(e.currentTarget.value))}
						/>
					</div>

					<div class="settings-slider-row">
						<div class="settings-slider-head">
							<span>Card opacity</span>
							<span class="settings-slider-val">{s.glassOpacity}%</span>
						</div>
						<input
							type="range"
							min="8"
							max="85"
							step="1"
							value={s.glassOpacity}
							style={sliderPct(s.glassOpacity, 8, 85)}
							aria-label="Glass card opacity"
							class="glass-slider"
							oninput={(e) => appearanceStore.update('glassOpacity', Number(e.currentTarget.value))}
						/>
					</div>

					<div class="settings-slider-row">
						<div class="settings-slider-head">
							<span>Frost blur</span>
							<span class="settings-slider-val">{s.glassBlur}px</span>
						</div>
						<input
							type="range"
							min="0"
							max="36"
							step="1"
							value={s.glassBlur}
							style={sliderPct(s.glassBlur, 0, 36)}
							aria-label="Glass frost blur"
							class="glass-slider"
							oninput={(e) => appearanceStore.update('glassBlur', Number(e.currentTarget.value))}
						/>
					</div>

					<div class="settings-slider-row">
						<div class="settings-slider-head">
							<span>Edge highlight</span>
							<span class="settings-slider-val">{s.glassBorder}%</span>
						</div>
						<input
							type="range"
							min="4"
							max="35"
							step="1"
							value={s.glassBorder}
							style={sliderPct(s.glassBorder, 4, 35)}
							aria-label="Glass edge highlight"
							class="glass-slider"
							oninput={(e) => appearanceStore.update('glassBorder', Number(e.currentTarget.value))}
						/>
					</div>

					<div class="settings-slider-row">
						<div class="settings-slider-head">
							<span>Corner radius</span>
							<span class="settings-slider-val">{s.radius}px</span>
						</div>
						<input
							type="range"
							min="8"
							max="28"
							step="1"
							value={s.radius}
							style={sliderPct(s.radius, 8, 28)}
							aria-label="Corner roundness"
							class="glass-slider"
							oninput={(e) => appearanceStore.update('radius', Number(e.currentTarget.value))}
						/>
					</div>
				</div>

				<div class="settings-pref-row settings-pref-row--inline">
					<span>Subtle background grid</span>
					<button
						type="button"
						role="switch"
						aria-checked={s.showGrid}
						aria-label="Subtle background grid"
						class="settings-toggle-btn"
						onclick={() => appearanceStore.update('showGrid', !s.showGrid)}
					>
						<span class="settings-toggle-knob"></span>
					</button>
				</div>
			</section>

			<!-- 4. Workspace, Goals & Privacy Settings -->
			<section class="settings-sec" aria-label="Workspace and Study Settings">
				<span class="settings-sec-label">Workspace &amp; Study</span>

				<div class="settings-pref-list">
					<div class="settings-pref-row">
						<span>Problem platform</span>
						<div class="eq-platform-pill">
							<button
								type="button"
								class="eq-platform-btn"
								class:is-leetcode={appearanceStore.linkPlatform === 'leetcode'}
								onclick={() => switchPlatform('leetcode')}
							>
								<span class="eq-dot eq-dot--amber"></span>
								<span>LeetCode</span>
							</button>
							<button
								type="button"
								class="eq-platform-btn"
								class:is-neetcode={appearanceStore.linkPlatform === 'neetcode'}
								onclick={() => switchPlatform('neetcode')}
							>
								<span class="eq-dot eq-dot--emerald"></span>
								<span>NeetCode</span>
							</button>
						</div>
					</div>

					<div class="settings-pref-row">
						<span>Daily solve target</span>
						<div class="kpi-target-grid settings-target-grid">
							{#each [1, 2, 3, 4, 5] as n (n)}
								<button
									type="button"
									class="kpi-target-opt"
									class:is-active={dashboardGoalsStore.goals.dailyExercises === n}
									onclick={() => {
										dashboardGoalsStore.updateGoals({ dailyExercises: n });
										roadmapStore.showToast(`Daily target set to ${n} problem${n > 1 ? 's' : ''}/day`);
									}}
								>
									{n}
								</button>
							{/each}
						</div>
					</div>

					<div class="settings-pref-row">
						<span>Interview date</span>
						<div class="settings-date-wrap">
							<input
								type="date"
								class="kpi-date-input settings-date-input"
								aria-label="Target interview date"
								value={dashboardGoalsStore.goals.targetDate}
								onchange={(e) =>
									dashboardGoalsStore.updateGoals({ targetDate: e.currentTarget.value })}
							/>
							{#if dashboardGoalsStore.goals.targetDate}
								<button
									type="button"
									class="settings-clear-bg-btn"
									onclick={() => dashboardGoalsStore.updateGoals({ targetDate: '' })}
								>
									Clear
								</button>
							{/if}
						</div>
					</div>

					<div class="settings-pref-row">
						<span>Usage analytics</span>
						<button
							type="button"
							role="switch"
							aria-checked={!analyticsOptedOut}
							aria-label="First-party usage analytics"
							class="settings-toggle-btn"
							onclick={toggleAnalytics}
						>
							<span class="settings-toggle-knob"></span>
						</button>
					</div>
				</div>

				{#if onOpenExport || roadmapStore.resolvedTheme === 'vice'}
					<div class="settings-quick-actions">
						{#if onOpenExport}
							<button
								type="button"
								class="cr-btn cr-btn--sm"
								onclick={() => {
									void sheet.close(dialogEl);
									onOpenExport();
								}}
							>
								Export &amp; Restore
							</button>
						{/if}
						{#if roadmapStore.resolvedTheme === 'vice'}
							<button
								type="button"
								class="cr-btn cr-btn--sm"
								onclick={() => {
									void sheet.close(dialogEl);
									viceStore.openHub('settings');
								}}
							>
								Vice Crew &amp; HUD
							</button>
						{/if}
					</div>
				{/if}
			</section>
		</div>
	</div>

	<footer class="settings-modal-foot">
		<button type="button" class="cr-btn cr-btn--sm" onclick={resetAllAppearance}>
			Reset defaults
		</button>
		<button
			type="button"
			class="cr-btn cr-btn--primary cr-btn--sm"
			onclick={() => void sheet.close(dialogEl)}
		>
			Done
		</button>
	</footer>
</dialog>
