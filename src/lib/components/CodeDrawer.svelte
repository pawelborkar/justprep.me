<script module lang="ts">
	export interface CodeDrawerTarget {
		pKey: string;
		title: string;
		category: string;
		difficulty?: string;
		brief?: string;
		slug?: string;
		ref?: string;
		code?: string;
		lists?: string[];
		href?: string;
		subtitle?: string;
	}
</script>

<script lang="ts">
	import { tick } from 'svelte';
	import { trackEvent } from '$lib/analytics/posthog';
	import CodeEditor from '$lib/components/CodeEditor.svelte';
	import { itemByProgressKey } from '$lib/data/interviewQuestions';
	import { formatLanguageLabel } from '$lib/markdown/highlight';
	import { formatRelativeNoteTime } from '$lib/markdown/render';
	import { categoryRouteByCategory, questionSlug } from '$lib/seo/catalog';
	import { codeStore } from '$lib/stores/code.svelte';
	import { roadmapStore } from '$lib/stores/roadmap.svelte';
	import { createSheetDialogController } from '$lib/utils/dialogSheet';
	import { attachPopoverToggle } from '$lib/utils/popoverAnchor';

	interface Props {
		open: boolean;
		target: CodeDrawerTarget | null;
		activePath?: string;
		onClose: () => void;
		onSelectTarget?: (next: CodeDrawerTarget) => void;
	}

	let { open, target, activePath = '', onClose, onSelectTarget }: Props = $props();

	const sheet = createSheetDialogController();

	let dialogEl = $state<HTMLDialogElement | undefined>();
	let dragHandleEl = $state<HTMLButtonElement | undefined>();
	let switcherBtnEl = $state<HTMLButtonElement | undefined>();
	let switcherPopoverEl = $state<HTMLDivElement | undefined>();
	let switcherSearchEl = $state<HTMLInputElement | undefined>();

	let switcherQuery = $state('');
	let expanded = $state(false);
	let sheetHeightPx = $state<number | null>(null);
	let isDragging = $state(false);
	let dragStartY = 0;
	let dragStartHeight = 0;
	let lastRawDragHeight = 0;
	let dragMoved = false;

	const currentTarget = $derived(target);

	$effect(() => {
		if (open) {
			void codeStore.ensureLoaded();
			void tick().then(() => {
				if (dialogEl && !dialogEl.open) {
					sheet.resetOnOpen(dialogEl);
					dialogEl.showModal();
				}
			});
		} else if (dialogEl?.open) {
			void sheet.close(dialogEl);
		}
	});

	$effect(() => {
		if (!open) return;
		return attachPopoverToggle(switcherPopoverEl, switcherBtnEl, {
			align: 'start',
			onOpen: () => {
				switcherQuery = '';
				void tick().then(() => switcherSearchEl?.focus({ preventScroll: true }));
			}
		});
	});

	const recentSolutions = $derived.by(() => {
		const list = codeStore.getRecentSolutions(30);
		const q = switcherQuery.trim().toLowerCase();
		if (!q) return list.slice(0, 20);
		return list
			.filter(
				(s) =>
					s.title.toLowerCase().includes(q) ||
					s.language.toLowerCase().includes(q) ||
					s.pKey.toLowerCase().includes(q)
			)
			.slice(0, 20);
	});

	const guideHref = $derived(
		currentTarget?.href && currentTarget.href !== activePath ? currentTarget.href : null
	);

	function closePopover(el: HTMLElement | undefined) {
		try {
			if (el && el.matches(':popover-open')) el.hidePopover();
		} catch {
			// Ignore
		}
	}

	function selectRecentSolution(pKey: string, fallbackTitle: string) {
		closePopover(switcherPopoverEl);
		const item = itemByProgressKey.get(pKey);
		if (!item) {
			onSelectTarget?.({
				pKey,
				title: fallbackTitle,
				category: 'dsa'
			});
			return;
		}
		const catRoute = categoryRouteByCategory(item.category);
		onSelectTarget?.({
			pKey: item.pKey,
			title: item.title,
			category: item.category,
			difficulty: item.difficulty,
			brief: item.brief,
			slug: item.slug,
			ref: item.ref,
			code: item.code,
			lists: item.lists,
			href: `/questions/${questionSlug(item)}`,
			subtitle: catRoute.navLabel
		});
		trackEvent('code_drawer_switched', { p_key: pKey });
	}

	function getHeightBounds(): { min: number; max: number } {
		const vh = typeof window !== 'undefined' ? window.innerHeight : 760;
		const max = Math.max(360, Math.round(vh * 0.94));
		const min = Math.min(280, max);
		return { min, max };
	}

	function clampHeight(px: number): number {
		const { min, max } = getHeightBounds();
		return Math.round(Math.max(min, Math.min(max, px)));
	}

	function toggleExpanded() {
		expanded = !expanded;
		sheetHeightPx = null;
	}

	function handlePointerDown(e: PointerEvent) {
		if (e.button !== 0 || !dragHandleEl || !dialogEl) return;
		dragStartY = e.clientY;
		dragStartHeight = dialogEl.getBoundingClientRect().height;
		lastRawDragHeight = dragStartHeight;
		dragMoved = false;
		dragHandleEl.setPointerCapture(e.pointerId);
	}

	function handlePointerMove(e: PointerEvent) {
		if (!dragHandleEl?.hasPointerCapture(e.pointerId)) return;
		const deltaY = dragStartY - e.clientY;
		if (!dragMoved && Math.abs(deltaY) < 4) return;
		dragMoved = true;
		isDragging = true;
		expanded = false;
		lastRawDragHeight = dragStartHeight + deltaY;
		sheetHeightPx = clampHeight(lastRawDragHeight);
	}

	function handleLostCapture() {
		const shouldDismiss = dragMoved && lastRawDragHeight < 160;
		isDragging = false;
		if (shouldDismiss) {
			sheetHeightPx = null;
			void sheet.close(dialogEl);
		}
		dragMoved = false;
	}

	function handleDragHandleKeydown(e: KeyboardEvent) {
		const { min, max } = getHeightBounds();
		const current = sheetHeightPx ?? (dialogEl?.getBoundingClientRect().height || 580);
		let next: number | null = null;
		if (e.key === 'ArrowUp') next = clampHeight(current + 36);
		else if (e.key === 'ArrowDown') next = clampHeight(current - 36);
		else if (e.key === 'Home') next = max;
		else if (e.key === 'End') next = min;
		else if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			toggleExpanded();
			return;
		}
		if (next !== null) {
			e.preventDefault();
			expanded = false;
			sheetHeightPx = next;
		}
	}

	function handleDialogCancel(e: Event) {
		if (switcherPopoverEl?.matches(':popover-open')) {
			e.preventDefault();
			closePopover(switcherPopoverEl);
			return;
		}
		if (dialogEl?.querySelector('[data-vim-trap-escape="true"]')) {
			e.preventDefault();
			return;
		}
		sheet.onCancel(e, dialogEl);
	}

	function handleDialogClose() {
		sheet.resetOnClose(dialogEl);
		isDragging = false;
		onClose();
	}

	function handleNavigate() {
		closePopover(switcherPopoverEl);
		void sheet.close(dialogEl);
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<dialog
	bind:this={dialogEl}
	class="os-dialog os-notes-sheet os-code-sheet"
	data-theme={roadmapStore.resolvedTheme}
	data-expanded={expanded}
	data-dragging={isDragging}
	closedby="any"
	aria-label={currentTarget ? `Code editor: ${currentTarget.title}` : 'Code editor'}
	style={sheetHeightPx ? `height:${sheetHeightPx}px` : undefined}
	oncancel={handleDialogCancel}
	onclose={handleDialogClose}
	onpointerdown={(e) => sheet.onPointerDown(e, dialogEl)}
	onpointerup={(e) => sheet.onPointerUp(e, dialogEl)}
>
	<button
		bind:this={dragHandleEl}
		type="button"
		class="os-sheet-handle"
		class:is-dragging={isDragging}
		aria-label="Resize code drawer. Drag or use Up and Down arrow keys to adjust height."
		ondblclick={toggleExpanded}
		onpointerdown={handlePointerDown}
		onpointermove={handlePointerMove}
		onlostpointercapture={handleLostCapture}
		onkeydown={handleDragHandleKeydown}
	>
		<span class="os-sheet-pill" aria-hidden="true"></span>
	</button>

	<header class="os-sheet-head">
		<div class="os-sheet-head-left">
			<div class="os-note-anchor-wrap">
				<button
					bind:this={switcherBtnEl}
					type="button"
					class="os-sheet-pill-btn os-sheet-switcher-btn"
					aria-expanded="false"
					popovertarget="os-code-switcher-pop"
					title="Switch recent solution"
				>
					<svg class="os-note-ico" viewBox="0 0 24 24" aria-hidden="true">
						<path d="m8 17-5-5 5-5m8 0 5 5-5 5m-5 4 2-18" />
					</svg>
					<span class="os-sheet-switcher-title">{currentTarget?.title ?? 'Code Scratchpad'}</span>
					<svg class="os-note-ico os-note-ico--xs" viewBox="0 0 24 24" aria-hidden="true">
						<path d="m6 9 6 6 6-6" />
					</svg>
				</button>

				<div
					bind:this={switcherPopoverEl}
					id="os-code-switcher-pop"
					class="os-note-popover os-note-popover--switcher"
					popover="auto"
				>
					<div class="os-switcher-search-wrap">
						<label class="cr-search os-switcher-search-box">
							<svg class="os-note-ico os-note-ico--xs" viewBox="0 0 24 24" aria-hidden="true">
								<circle cx="11" cy="11" r="7" />
								<path d="m16 16 5 5" />
							</svg>
							<input
								bind:this={switcherSearchEl}
								type="search"
								placeholder="Search saved solutions…"
								aria-label="Filter saved code solutions"
								autocomplete="off"
								bind:value={switcherQuery}
							/>
						</label>
					</div>

					<div class="os-switcher-list" role="group" aria-label="Saved solutions">
						{#if recentSolutions.length > 0}
							<div class="os-note-popover-head">Recent solutions ({codeStore.solutionCount})</div>
							{#each recentSolutions as sol (sol.key)}
								<button
									type="button"
									class="os-switcher-item"
									aria-current={currentTarget?.pKey === sol.pKey ? 'true' : undefined}
									onclick={() => selectRecentSolution(sol.pKey, sol.title)}
								>
									<span class="os-switcher-item-top">
										<strong>{sol.title}</strong>
										<span class="os-switcher-badge">{formatLanguageLabel(sol.language)}</span>
									</span>
									<span class="os-switcher-item-sub">
										<span>{sol.code.split('\n').length} lines</span>
										<span class="os-switcher-time">{formatRelativeNoteTime(sol.updatedAt)}</span>
									</span>
								</button>
							{/each}
						{:else}
							<p class="os-switcher-empty">No saved code solutions yet.</p>
						{/if}
					</div>
				</div>
			</div>

			{#if currentTarget?.difficulty}
				<span class="os-code-drawer-diff">{currentTarget.difficulty}</span>
			{/if}
		</div>

		<div class="os-sheet-head-right">
			{#if guideHref}
				<a class="os-sheet-pill-btn os-sheet-open-link" href={guideHref} onclick={handleNavigate}>
					<span>Guide</span>
					<svg class="os-note-ico os-note-ico--xs" viewBox="0 0 24 24" aria-hidden="true">
						<path d="M7 17 17 7M9 7h8v8" />
					</svg>
				</a>
			{/if}

			<button
				type="button"
				class="os-sheet-close"
				aria-label="Close code editor"
				title="Close (Esc)"
				onclick={() => sheet.close(dialogEl)}
			>
				<svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
					<path
						d="M2.5 2.5l9 9M11.5 2.5l-9 9"
						stroke="currentColor"
						stroke-width="1.65"
						stroke-linecap="round"
					/>
				</svg>
			</button>
		</div>
	</header>

	<div class="os-sheet-body">
		{#if open && currentTarget}
			<CodeEditor
				pKey={currentTarget.pKey}
				title={currentTarget.title}
				category={currentTarget.category}
				difficulty={currentTarget.difficulty}
				brief={currentTarget.brief}
				slug={currentTarget.slug}
				ref={currentTarget.ref}
				code={currentTarget.code}
				lists={currentTarget.lists}
				variant="drawer"
				autoFocus={true}
				{expanded}
				onToggleExpand={toggleExpanded}
				onClose={() => sheet.close(dialogEl)}
			/>
		{/if}
	</div>
</dialog>
