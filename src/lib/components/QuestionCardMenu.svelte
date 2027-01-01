<script lang="ts">
	import { trackEvent } from '$lib/analytics/posthog';
	import type { CardSeedInput } from '$lib/srs/fsrs';
	import { studyStore } from '$lib/stores/study.svelte';

	interface Props {
		menuId: string;
		title: string;
		href?: string;
		extHref?: string;
		extLabel?: string;
		hasNote?: boolean;
		noteSnippet?: string;
		onOpenNote?: () => void;
		showDetailsToggle?: boolean;
		detailsOpen?: boolean;
		onToggleDetails?: () => void;
		metaSummary?: string;
		listBadges?: string[];
		enrolledSeed?: CardSeedInput;
		onOpenReview?: (cardKey: string) => void;
		onReviewToggled?: (added: boolean) => void;
	}

	let {
		menuId,
		title,
		href,
		extHref,
		extLabel = 'Open external link',
		hasNote = false,
		noteSnippet = '',
		onOpenNote,
		showDetailsToggle = false,
		detailsOpen = false,
		onToggleDetails,
		metaSummary = '',
		listBadges = [],
		enrolledSeed,
		onOpenReview,
		onReviewToggled
	}: Props = $props();

	let wrapEl = $state<HTMLDivElement | undefined>(undefined);
	let open = $state(false);

	const card = $derived(enrolledSeed ? studyStore.cardsByKey.get(enrolledSeed.key) : undefined);
	const inDeck = $derived(Boolean(card));
	const isDueNow = $derived(enrolledSeed ? studyStore.isDue(enrolledSeed.key) : false);
	const hasHeader = $derived(Boolean(metaSummary || listBadges.length > 0));

	function toggleMenu(e: MouseEvent) {
		e.stopPropagation();
		open = !open;
	}

	function closeMenu() {
		open = false;
	}

	function handleOpenNote(e: MouseEvent) {
		e.stopPropagation();
		closeMenu();
		onOpenNote?.();
	}

	function handleToggleDetails(e: MouseEvent) {
		e.stopPropagation();
		closeMenu();
		onToggleDetails?.();
	}

	function handleOpenReview(e: MouseEvent) {
		e.stopPropagation();
		if (!enrolledSeed) return;
		closeMenu();
		onOpenReview?.(enrolledSeed.key);
	}

	async function handleToggleEnroll(e: MouseEvent) {
		e.stopPropagation();
		if (!enrolledSeed) return;
		closeMenu();
		if (inDeck) {
			await studyStore.removeCard(enrolledSeed.key);
			trackEvent('srs_card_removed', {
				card_key: enrolledSeed.key,
				category: enrolledSeed.category,
				title: enrolledSeed.title,
				priority: enrolledSeed.priority ?? null
			});
			onReviewToggled?.(false);
		} else {
			await studyStore.enrollCard(enrolledSeed);
			trackEvent('srs_card_enrolled', {
				card_key: enrolledSeed.key,
				category: enrolledSeed.category,
				title: enrolledSeed.title,
				priority: enrolledSeed.priority ?? null
			});
			onReviewToggled?.(true);
		}
	}

	function handleKeyDown(e: KeyboardEvent) {
		if (e.key === 'Escape' && open) {
			e.stopPropagation();
			closeMenu();
		}
	}

	$effect(() => {
		if (!open || typeof document === 'undefined') return;
		const onDocPointerDown = (e: PointerEvent) => {
			if (wrapEl && !wrapEl.contains(e.target as Node)) {
				closeMenu();
			}
		};
		const onDocKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				closeMenu();
			}
		};
		document.addEventListener('pointerdown', onDocPointerDown);
		document.addEventListener('keydown', onDocKeyDown);
		return () => {
			document.removeEventListener('pointerdown', onDocPointerDown);
			document.removeEventListener('keydown', onDocKeyDown);
		};
	});
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div bind:this={wrapEl} class="cr-q-menu-wrap" onkeydown={handleKeyDown}>
	<button
		type="button"
		class="cr-q-menu-trigger"
		aria-label={`More actions for ${title}`}
		aria-haspopup="menu"
		aria-expanded={open}
		aria-controls={menuId}
		onclick={toggleMenu}
	>
		<svg class="cr-ico cr-ico--sm" aria-hidden="true"><use href="#cr-i-more" /></svg>
	</button>

	{#if open}
		<div id={menuId} role="menu" class="cr-q-menu-popover cr-glass">
			{#if hasHeader}
				<div class="cr-q-menu-meta">
					{#if metaSummary}
						<div class="cr-q-menu-summary">{metaSummary}</div>
					{/if}
					{#if listBadges.length > 0}
						<div class="cr-q-menu-badges">
							{#each listBadges as badge}
								<span class="cr-q-menu-badge">{badge}</span>
							{/each}
						</div>
					{/if}
				</div>
			{/if}

			{#if showDetailsToggle && onToggleDetails}
				<button
					type="button"
					role="menuitem"
					class="cr-q-menu-item"
					onclick={handleToggleDetails}
				>
					<svg class="cr-ico cr-ico--xs" aria-hidden="true"><use href="#cr-i-chevron" /></svg>
					<span>{detailsOpen ? 'Hide details' : 'Show details'}</span>
				</button>
			{/if}

			{#if onOpenNote}
				<button type="button" role="menuitem" class="cr-q-menu-item" onclick={handleOpenNote}>
					<svg class="cr-ico cr-ico--xs" aria-hidden="true"><use href="#cr-i-note" /></svg>
					<span class="cr-q-menu-item-text">
						<span>{hasNote ? 'Edit note' : 'Add note'}</span>
						{#if hasNote && noteSnippet}
							<span class="cr-q-menu-snippet">{noteSnippet}</span>
						{/if}
					</span>
				</button>
			{/if}

			{#if enrolledSeed}
				{#if isDueNow && onOpenReview}
					<button
						type="button"
						role="menuitem"
						class="cr-q-menu-item is-accent"
						onclick={handleOpenReview}
					>
						<svg class="cr-ico cr-ico--xs" aria-hidden="true"><use href="#cr-i-cards" /></svg>
						<span>Practice now (Due)</span>
					</button>
				{/if}
				<button
					type="button"
					role="menuitem"
					class="cr-q-menu-item"
					class:is-good={inDeck}
					onclick={handleToggleEnroll}
				>
					<svg class="cr-ico cr-ico--xs" aria-hidden="true">
						<use href={inDeck ? '#cr-i-check' : '#cr-i-cards'} />
					</svg>
					<span>{inDeck ? 'Remove from Daily Review' : 'Add to Daily Review'}</span>
				</button>
			{/if}

			{#if href}
				<a role="menuitem" class="cr-q-menu-item" {href} onclick={closeMenu}>
					<svg class="cr-ico cr-ico--xs" aria-hidden="true"><use href="#cr-i-arrow" /></svg>
					<span>Open question</span>
				</a>
			{/if}

			{#if extHref}
				<a
					role="menuitem"
					class="cr-q-menu-item"
					href={extHref}
					target="_blank"
					rel="noopener noreferrer"
					aria-label={extLabel}
					onclick={closeMenu}
				>
					<svg class="cr-ico cr-ico--xs" aria-hidden="true"><use href="#cr-i-external" /></svg>
					<span>Solve externally</span>
				</a>
			{/if}
		</div>
	{/if}
</div>

<style>
	.cr-q-menu-wrap {
		position: relative;
		display: inline-flex;
		align-items: center;
		flex-shrink: 0;
	}

	.cr-q-menu-trigger {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		padding: 0;
		border-radius: 7px;
		border: 1px solid transparent;
		background: transparent;
		color: var(--cr-secondary);
		cursor: pointer;
		transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
	}

	.cr-q-menu-trigger:hover,
	.cr-q-menu-trigger:focus-visible,
	.cr-q-menu-trigger[aria-expanded='true'] {
		background: var(--cr-hover, var(--cr-subtle));
		border-color: var(--cr-border);
		color: var(--cr-text);
	}

	.cr-q-menu-popover {
		position: absolute;
		top: calc(100% + 6px);
		right: 0;
		z-index: 60;
		min-width: 210px;
		max-width: min(290px, calc(100vw - 24px));
		padding: 6px;
		border-radius: 10px;
		border: 1px solid var(--cr-border-strong, var(--cr-border));
		background: var(--cr-surface, #161b22);
		box-shadow: 0 14px 34px rgba(1, 4, 9, 0.45);
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.cr-q-menu-meta {
		padding: 6px 8px 8px;
		margin-bottom: 4px;
		border-bottom: 1px solid var(--cr-border);
		display: flex;
		flex-direction: column;
		gap: 5px;
	}

	.cr-q-menu-summary {
		font-size: 11px;
		color: var(--cr-secondary);
		line-height: 1.35;
	}

	.cr-q-menu-badges {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}

	.cr-q-menu-badge {
		font-size: 10px;
		font-weight: 600;
		padding: 2px 6px;
		border-radius: 999px;
		border: 1px solid var(--cr-border);
		background: var(--cr-elevated);
		color: var(--cr-secondary);
	}

	.cr-q-menu-item {
		width: 100%;
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 7px 9px;
		border: 0;
		border-radius: 7px;
		background: transparent;
		color: var(--cr-text);
		font-size: 12.5px;
		font-weight: 500;
		text-align: left;
		text-decoration: none;
		cursor: pointer;
		transition: background-color 120ms ease, color 120ms ease;
	}

	.cr-q-menu-item:hover,
	.cr-q-menu-item:focus-visible {
		background: var(--cr-hover, var(--cr-subtle));
		outline: none;
	}

	.cr-q-menu-item.is-accent {
		color: var(--cr-accent);
	}

	.cr-q-menu-item.is-good {
		color: var(--cr-good);
	}

	.cr-q-menu-item-text {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.cr-q-menu-snippet {
		font-size: 11px;
		color: var(--cr-secondary);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 190px;
	}
</style>
