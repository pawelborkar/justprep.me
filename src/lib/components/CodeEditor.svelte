<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { trackEvent } from '$lib/analytics/posthog';
	import {
		CODE_LANGUAGES,
		applyAutoPair,
		applyPairBackspace,
		applySmartEnter,
		applyTabIndent,
		computeCursorPosition,
		createCodeHistory,
		getCodeLanguageConfig,
		pushCodeHistory,
		redoCodeHistory,
		toggleLineComments,
		undoCodeHistory,
		type CodeHistory
	} from '$lib/code/codeEditorEngine';
	import {
		DEFAULT_CODE_FONT_ID,
		buildFontStack,
		detectInstalledCodingFonts,
		ensureLocalFontLoaded,
		formatFontLabel,
		isMonospaceFont,
		queryAllLocalFonts,
		sanitizeFontFamily,
		type DetectedFontInfo
	} from '$lib/code/fonts';
	import {
		CODE_THEMES,
		getCodeTheme,
		themeToCssVars
	} from '$lib/code/themes';
	import {
		clampNormalCursor,
		createVimState,
		executeExCommand,
		findSearchMatches,
		getVimStatusBadge,
		handleVimKey,
		jumpToSearchMatch,
		type VimKeyInput,
		type VimState
	} from '$lib/code/vimEngine';
	import {
		isLanguageRunnable,
		runCodeInSandbox,
		stopActiveSandboxRun,
		type CodeRunResult
	} from '$lib/code/codeRunner';
	import {
		copyAndOpenTarget,
		copyCodeToClipboard,
		probePrepinBridge,
		resolveTargetUrls,
		sendSolutionViaBridge,
		type BridgeStatus,
		type SubmitBridgeAction,
		type SubmitPlatform
	} from '$lib/code/submitBridge';
	import { buildStarterTemplate, defaultCodeLanguageForQuestion } from '$lib/code/templates';
	import { highlightCode } from '$lib/markdown/highlight';
	import { formatRelativeNoteTime } from '$lib/markdown/render';
	import { codeStore } from '$lib/stores/code.svelte';
	import { roadmapStore } from '$lib/stores/roadmap.svelte';
	import { studyStore } from '$lib/stores/study.svelte';
	import { attachPopoverToggle, handleToolbarArrowKeydown } from '$lib/utils/popoverAnchor';

	interface Props {
		pKey: string;
		title: string;
		category: string;
		difficulty?: string;
		brief?: string;
		slug?: string;
		ref?: string;
		code?: string;
		lists?: string[];
		variant?: 'embedded' | 'drawer';
		autoFocus?: boolean;
		expanded?: boolean;
		onToggleExpand?: () => void;
		onPopOut?: () => void;
		onClose?: () => void;
	}

	let {
		pKey,
		title,
		category,
		difficulty,
		brief,
		slug,
		ref,
		code: sampleCode,
		lists = [],
		variant = 'embedded',
		autoFocus = false,
		expanded = false,
		onToggleExpand,
		onPopOut,
		onClose
	}: Props = $props();

	const instanceId = $props.id();

	let language = $state('javascript');
	let draft = $state('');
	let wrapLines = $state(false);
	let saveStatus = $state<'idle' | 'saving' | 'saved'>('idle');
	let copyStatus = $state('');
	let bridgeFeedback = $state<string | null>(null);
	let running = $state(false);
	let runResult = $state<CodeRunResult | null>(null);
	let consoleOpen = $state(false);
	let bridgeStatus = $state<BridgeStatus>({ installed: false });

	let loadedSignature = $state('');
	let lastLoadedUpdatedAt = $state(0);
	let hasLocalDirty = $state(false);
	let undoResetCode = $state<string | null>(null);
	let cursorPos = $state({ line: 1, col: 1, lineCount: 1 });
	let history = $state<CodeHistory>(createCodeHistory('', 0, 0));
	let vimState = $state<VimState>(createVimState());

	let saveTimer: ReturnType<typeof setTimeout> | undefined;
	let undoTimer: ReturnType<typeof setTimeout> | undefined;
	let copyTimer: ReturnType<typeof setTimeout> | undefined;
	let bridgeTimer: ReturnType<typeof setTimeout> | undefined;
	let lastCopyMsg = '';

	let textareaEl = $state<HTMLTextAreaElement | undefined>();
	let surfaceEl = $state<HTMLDivElement | undefined>();
	let codeBackdropEl = $state<HTMLElement | undefined>();
	let cmdlineEl = $state<HTMLInputElement | undefined>();
	let toolbarEl = $state<HTMLDivElement | undefined>();
	let cmdlineHistory = $state<string[]>([]);
	let cmdlineHistoryIdx = $state(-1);
	let insertRecording = $state<{
		entryKeys: VimKeyInput[];
		startDraft: string;
		startPos: number;
		typedKeys: VimKeyInput[];
	} | null>(null);
	let toolbarActiveIndex = $state(0);
	let submitMenuTriggerEl = $state<HTMLButtonElement | undefined>();
	let submitMenuPopoverEl = $state<HTMLDivElement | undefined>();
	let bridgeInfoTriggerEl = $state<HTMLButtonElement | undefined>();
	let bridgeInfoPopoverEl = $state<HTMLDivElement | undefined>();
	let fontTriggerEl = $state<HTMLButtonElement | undefined>();
	let fontPopoverEl = $state<HTMLDivElement | undefined>();
	let fontSearchEl = $state<HTMLInputElement | undefined>();

	let fontQuery = $state('');
	let customFontInput = $state('');
	let monoOnly = $state(true);
	let scanningFonts = $state(false);
	let fontStatusMessage = $state<string | null>(null);
	let availableFonts = $state<DetectedFontInfo[]>([]);
	let hasScannedAllLocal = $state(false);
	let fontLoadVersion = $state(0);

	let pendingPayload: {
		pKey: string;
		language: string;
		title: string;
		code: string;
	} | null = null;

	const langConfig = $derived(getCodeLanguageConfig(language));
	const savedLanguages = $derived(codeStore.getSavedLanguages(pKey));
	const savedRecord = $derived(codeStore.getSolution(pKey, language));
	const targetUrls = $derived(resolveTargetUrls({ slug, ref, lists }));
	const runnable = $derived(isLanguageRunnable(language));
	const highlighted = $derived(highlightCode(draft, language, { autoDetect: false }));
	const highlightedHtml = $derived(
		draft.endsWith('\n') || draft === '' ? `${highlighted.html} ` : highlighted.html
	);
	const lineNumbers = $derived.by(() => {
		const count = Math.max(1, draft.split('\n').length);
		return Array.from({ length: count }, (_, idx) => idx + 1);
	});
	const activeTheme = $derived(getCodeTheme(codeStore.editorTheme));
	const activeFontStack = $derived(buildFontStack(codeStore.editorFont));
	const fontIsMonospace = $derived.by(() => {
		void fontLoadVersion;
		return isMonospaceFont(codeStore.editorFont);
	});
	const activeFontLabel = $derived(formatFontLabel(codeStore.editorFont));
	const editorStyleVars = $derived(
		`${themeToCssVars(activeTheme)};--ed-font-family:${activeFontStack}`
	);
	const filteredFonts = $derived.by(() => {
		const q = fontQuery.trim().toLowerCase();
		return availableFonts.filter((f) => {
			if (monoOnly && !f.monospace) return false;
			if (!q) return true;
			return f.family.toLowerCase().includes(q);
		});
	});
	const vimEnabled = $derived(codeStore.vimEnabled);
	const vimBadge = $derived(getVimStatusBadge(vimState));
	const vimNormalOrVisual = $derived(vimEnabled && vimState.mode !== 'insert');
	const showVimBlockCaret = $derived(vimNormalOrVisual && !wrapLines && fontIsMonospace);
	const vimTrapEscape = $derived(
		vimEnabled &&
			(vimState.mode !== 'normal' ||
				Boolean(
					vimState.count ||
						vimState.operator ||
						vimState.pendingPrefix ||
						vimState.pendingRegister ||
						vimState.cmdline
				))
	);

	function flushPendingSave() {
		if (!pendingPayload) return;
		const payload = pendingPayload;
		pendingPayload = null;
		clearTimeout(saveTimer);
		saveTimer = undefined;
		hasLocalDirty = false;
		void codeStore.saveSolution(payload);
	}

	onMount(() => {
		void codeStore.ensureLoaded();
		void studyStore.ensureLoaded();
		void ensureLocalFontLoaded(codeStore.editorFont).then((loaded) => {
			if (loaded) fontLoadVersion += 1;
		});
		void probePrepinBridge().then((status) => {
			bridgeStatus = status;
		});
	});

	onDestroy(() => {
		clearTimeout(undoTimer);
		clearTimeout(copyTimer);
		clearTimeout(bridgeTimer);
		stopActiveSandboxRun();
		flushPendingSave();
		if (typeof CSS !== 'undefined' && 'highlights' in CSS) {
			CSS.highlights.delete('prepin-vim-search');
		}
	});

	$effect(() => {
		if (typeof CSS === 'undefined' || !('highlights' in CSS) || typeof Highlight === 'undefined') {
			return;
		}
		if (!vimEnabled || !vimState.lastSearch?.active || !vimState.lastSearch.pattern || !codeBackdropEl) {
			CSS.highlights.delete('prepin-vim-search');
			return;
		}
		void highlightedHtml;
		const pattern = vimState.lastSearch.pattern;
		void tick().then(() => {
			if (!codeBackdropEl) return;
			const matches = findSearchMatches(draft, pattern);
			if (matches.length === 0) {
				CSS.highlights.delete('prepin-vim-search');
				return;
			}
			const ranges: Range[] = [];
			const walker = document.createTreeWalker(codeBackdropEl, NodeFilter.SHOW_TEXT);
			let node = walker.nextNode() as Text | null;
			let pos = 0;
			let matchIdx = 0;
			while (node && matchIdx < matches.length) {
				const len = node.nodeValue?.length ?? 0;
				const nodeEnd = pos + len;
				while (matchIdx < matches.length && matches[matchIdx].start < nodeEnd) {
					const m = matches[matchIdx];
					if (m.end > pos) {
						const r = document.createRange();
						r.setStart(node, Math.max(0, m.start - pos));
						r.setEnd(node, Math.min(len, m.end - pos));
						ranges.push(r);
					}
					if (m.end <= nodeEnd) {
						matchIdx++;
					} else {
						break;
					}
				}
				pos = nodeEnd;
				node = walker.nextNode() as Text | null;
			}
			if (ranges.length > 0) {
				CSS.highlights.set('prepin-vim-search', new Highlight(...ranges));
			} else {
				CSS.highlights.delete('prepin-vim-search');
			}
		});
	});

	$effect(() => {
		const cleanups = [
			attachPopoverToggle(submitMenuPopoverEl, submitMenuTriggerEl, { align: 'end' }),
			attachPopoverToggle(bridgeInfoPopoverEl, bridgeInfoTriggerEl, { align: 'end' }),
			attachPopoverToggle(fontPopoverEl, fontTriggerEl, {
				align: 'start',
				onOpen: () => {
					fontQuery = '';
					if (availableFonts.length === 0) {
						availableFonts = detectInstalledCodingFonts();
					}
					void tick().then(() => fontSearchEl?.focus({ preventScroll: true }));
				}
			})
		];
		return () => {
			for (const fn of cleanups) fn();
		};
	});

	function resolveInitialLanguage(): string {
		const recent = codeStore.getMostRecentForQuestion(pKey);
		if (recent) return recent.language;
		return defaultCodeLanguageForQuestion(category, codeStore.preferredLanguage);
	}

	function loadBuffer(nextPKey: string, nextLang: string) {
		const existing = codeStore.getSolution(nextPKey, nextLang);
		const starter = buildStarterTemplate(
			{ title, slug, category, difficulty, brief, code: sampleCode },
			nextLang
		);
		draft = existing?.code ?? starter;
		lastLoadedUpdatedAt = existing?.updatedAt ?? 0;
		hasLocalDirty = false;
		undoResetCode = null;
		saveStatus = existing ? 'saved' : 'idle';
		cursorPos = computeCursorPosition(draft, 0);
		history = createCodeHistory(draft, 0, 0);
		vimState = createVimState();
	}

	$effect(() => {
		const sig = `${pKey}`;
		if (loadedSignature !== sig) {
			flushPendingSave();
			loadedSignature = sig;
			runResult = null;
			consoleOpen = false;
			const nextLang = resolveInitialLanguage();
			language = nextLang;
			loadBuffer(pKey, nextLang);
			if (autoFocus) {
				void tick().then(() => textareaEl?.focus({ preventScroll: true }));
			}
			return;
		}

		// Hydrate once Dexie finishes loading or after a cloud sync restore
		const currentRec = codeStore.getSolution(pKey, language);
		const currentTs = currentRec?.updatedAt ?? 0;
		if (!hasLocalDirty && !pendingPayload && currentTs !== lastLoadedUpdatedAt) {
			lastLoadedUpdatedAt = currentTs;
			if (currentRec?.code !== undefined) {
				draft = currentRec.code;
				cursorPos = computeCursorPosition(draft, textareaEl?.selectionStart ?? 0);
				history = createCodeHistory(draft, textareaEl?.selectionStart ?? 0, textareaEl?.selectionEnd ?? 0);
				saveStatus = 'saved';
			}
		}
	});

	function scheduleSave(nextCode: string, targetLang = language) {
		hasLocalDirty = true;
		saveStatus = 'saving';
		clearTimeout(saveTimer);
		const payload = {
			pKey,
			language: targetLang,
			title,
			code: nextCode
		};
		pendingPayload = payload;
		saveTimer = setTimeout(async () => {
			if (pendingPayload === payload) pendingPayload = null;
			await codeStore.saveSolution(payload);
			if (loadedSignature === payload.pKey && language === payload.language) {
				hasLocalDirty = false;
				lastLoadedUpdatedAt =
					codeStore.getSolution(payload.pKey, payload.language)?.updatedAt ?? 0;
				saveStatus = payload.code.trim() ? 'saved' : 'idle';
			}
		}, 320);
	}

	function handleInput(value: string) {
		undoResetCode = null;
		draft = value;
		const selStart = textareaEl?.selectionStart ?? 0;
		const selEnd = textareaEl?.selectionEnd ?? 0;
		history = pushCodeHistory(history, value, selStart, selEnd, 450);
		updateCursorFromElement();
		scheduleSave(value);
	}

	function updateCursorFromElement() {
		if (!textareaEl) return;
		cursorPos = computeCursorPosition(draft, textareaEl.selectionStart ?? 0);
	}

	function applySelection(selectionStart: number, selectionEnd: number) {
		void tick().then(() => {
			if (!textareaEl) return;
			textareaEl.selectionStart = selectionStart;
			textareaEl.selectionEnd = selectionEnd;
			cursorPos = computeCursorPosition(draft, selectionStart);
		});
	}

	function applyEditResult(
		res: { next: string; selectionStart: number; selectionEnd: number },
		coalesceMs = 0
	) {
		draft = res.next;
		history = pushCodeHistory(history, res.next, res.selectionStart, res.selectionEnd, coalesceMs);
		scheduleSave(res.next);
		applySelection(res.selectionStart, res.selectionEnd);
	}

	function handleUndo() {
		const res = undoCodeHistory(history);
		if (!res.entry) return;
		history = res.history;
		draft = res.entry.text;
		scheduleSave(res.entry.text);
		applySelection(res.entry.selectionStart, res.entry.selectionEnd);
	}

	function handleRedo() {
		const res = redoCodeHistory(history);
		if (!res.entry) return;
		history = res.history;
		draft = res.entry.text;
		scheduleSave(res.entry.text);
		applySelection(res.entry.selectionStart, res.entry.selectionEnd);
	}

	function handleThemeChange(nextThemeId: string) {
		codeStore.setEditorTheme(nextThemeId);
		trackEvent('code_editor_theme_changed', {
			theme: nextThemeId,
			variant
		});
	}

	function selectEditorFont(font: string) {
		const clean = sanitizeFontFamily(font) || DEFAULT_CODE_FONT_ID;
		codeStore.setEditorFont(clean);
		closePopover(fontPopoverEl);
		void ensureLocalFontLoaded(clean).then((loaded) => {
			if (loaded) fontLoadVersion += 1;
		});
		trackEvent('code_editor_font_changed', {
			font: clean,
			variant
		});
		void tick().then(() => textareaEl?.focus({ preventScroll: true }));
	}

	function applyCustomFont(e: Event) {
		e.preventDefault();
		const clean = sanitizeFontFamily(customFontInput);
		if (!clean) return;
		selectEditorFont(clean);
		customFontInput = '';
	}

	async function scanSystemFonts() {
		if (scanningFonts) return;
		scanningFonts = true;
		fontStatusMessage = null;
		const res = await queryAllLocalFonts();
		scanningFonts = false;
		if (res.status === 'ok' && res.fonts.length > 0) {
			availableFonts = res.fonts;
			hasScannedAllLocal = true;
			fontStatusMessage = `Found ${res.fonts.length} installed fonts (${res.fonts.filter((f) => f.monospace).length} monospace).`;
		} else {
			if (availableFonts.length === 0) {
				availableFonts = detectInstalledCodingFonts();
			}
			fontStatusMessage = res.message ?? 'Showing auto-detected coding fonts.';
		}
	}

	function toggleVimMode() {
		const next = !vimEnabled;
		codeStore.setVimEnabled(next);
		vimState = createVimState();
		if (next && textareaEl) {
			const pos = textareaEl.selectionStart ?? 0;
			textareaEl.setSelectionRange(pos, pos);
			cursorPos = computeCursorPosition(draft, pos);
		}
		trackEvent('code_editor_vim_toggled', {
			enabled: next,
			variant
		});
		void tick().then(() => textareaEl?.focus({ preventScroll: true }));
	}

	function handleKeydown(e: KeyboardEvent) {
		if (!textareaEl) return;
		const start = textareaEl.selectionStart ?? 0;
		const end = textareaEl.selectionEnd ?? 0;
		const mod = e.metaKey || e.ctrlKey;

		if (mod && e.key === 'Enter') {
			e.preventDefault();
			if (runnable) {
				void handleRun();
			} else if (targetUrls.leetcodeUrl || targetUrls.neetcodeUrl) {
				const preferredUrl =
					targetUrls.isNeetCodePriority && targetUrls.neetcodeUrl
						? targetUrls.neetcodeUrl
						: targetUrls.leetcodeUrl || targetUrls.neetcodeUrl!;
				void handleCopyAndOpen(preferredUrl, targetUrls.isNeetCodePriority ? 'NeetCode' : 'LeetCode');
			}
			return;
		}

		if (mod && e.key.toLowerCase() === 's') {
			e.preventDefault();
			flushPendingSave();
			saveStatus = 'saved';
			return;
		}

		if (vimEnabled) {
			const prevMode = vimState.mode;
			if (prevMode === 'insert' && insertRecording && e.key !== 'Escape' && !(e.ctrlKey && e.key === '[')) {
				if (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Enter' || e.key === 'Tab') {
					insertRecording = {
						...insertRecording,
						typedKeys: [
							...insertRecording.typedKeys,
							{ key: e.key, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey }
						]
					};
				}
			}

			const vimRes = handleVimKey(
				draft,
				start,
				end,
				{
					key: e.key,
					ctrlKey: e.ctrlKey,
					metaKey: e.metaKey,
					altKey: e.altKey,
					shiftKey: e.shiftKey
				},
				vimState,
				langConfig.indentUnit
			);

			if (vimRes.handled) {
				e.preventDefault();
				if (e.key === 'Escape') {
					e.stopPropagation();
				}

				let nextState = vimRes.state;

				// Capture Insert session diff for `.` repeat and append Insert keys to active macro
				if (prevMode === 'insert' && nextState.mode === 'normal' && insertRecording) {
					const { entryKeys, startDraft, startPos, typedKeys } = insertRecording;
					let prefix = 0;
					const maxPrefix = Math.min(startPos, startDraft.length, draft.length);
					while (prefix < maxPrefix && startDraft[prefix] === draft[prefix]) prefix++;
					let suffix = 0;
					const maxSuffix = Math.min(startDraft.length - startPos, draft.length - prefix);
					while (
						suffix < maxSuffix &&
						startDraft[startDraft.length - 1 - suffix] === draft[draft.length - 1 - suffix]
					) {
						suffix++;
					}
					const deletedBefore = Math.max(0, startPos - prefix);
					const insertedText = draft.slice(prefix, draft.length - suffix);
					nextState = {
						...nextState,
						lastEdit: {
							kind: 'insert',
							keys: entryKeys,
							deletedBefore,
							insertedText
						},
						...(nextState.recordingMacro
							? {
									macroBuffer: [
										...nextState.macroBuffer,
										...typedKeys,
										{ key: 'Escape' }
									]
								}
							: {})
					};
					insertRecording = null;
				}

				vimState = nextState;

				if (nextState.cmdline) {
					cmdlineHistoryIdx = -1;
					void tick().then(() => cmdlineEl?.focus({ preventScroll: true }));
					return;
				}

				if (vimRes.enteredInsertWithKeys) {
					const baseDraft = vimRes.nextText ?? draft;
					insertRecording = {
						entryKeys: vimRes.enteredInsertWithKeys,
						startDraft: baseDraft,
						startPos: vimRes.selectionStart,
						typedKeys: []
					};
				}

				if (vimRes.undo) {
					handleUndo();
					return;
				}
				if (vimRes.redo) {
					handleRedo();
					return;
				}
				if (vimRes.centerScroll) {
					centerCaretInSurface();
					return;
				}
				if (vimRes.replayLastEdit) {
					replayLastEdit(Math.max(1, Number(vimState.count || '1')));
					return;
				}
				if (vimRes.replayMacro) {
					replayMacro(vimRes.replayMacro, Math.max(1, Number(vimState.count || '1')));
					return;
				}
				if (vimRes.yanked && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
					void navigator.clipboard.writeText(vimRes.yanked).catch(() => {});
				}
				if (vimRes.nextText !== undefined) {
					applyEditResult(
						{
							next: vimRes.nextText,
							selectionStart: vimRes.selectionStart,
							selectionEnd: vimRes.selectionEnd
						},
						0
					);
				} else {
					applySelection(vimRes.selectionStart, vimRes.selectionEnd);
				}
				return;
			}
		}

		if (mod && e.key.toLowerCase() === 'z') {
			e.preventDefault();
			if (e.shiftKey) handleRedo();
			else handleUndo();
			return;
		}

		if (e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'y') {
			e.preventDefault();
			handleRedo();
			return;
		}

		if (mod && e.key === '/') {
			e.preventDefault();
			applyEditResult(toggleLineComments(draft, start, end, langConfig.commentPrefix));
			return;
		}

		if (e.key === 'Tab') {
			e.preventDefault();
			applyEditResult(applyTabIndent(draft, start, end, langConfig.indentUnit, e.shiftKey));
			return;
		}

		if (e.key === 'Enter' && !e.shiftKey && !mod && !e.altKey) {
			e.preventDefault();
			applyEditResult(applySmartEnter(draft, start, end, langConfig.indentUnit));
			return;
		}

		if (e.key === 'Backspace' && !mod && !e.altKey && !e.shiftKey) {
			const res = applyPairBackspace(draft, start, end);
			if (res) {
				e.preventDefault();
				applyEditResult(res);
			}
			return;
		}

		if (!mod && !e.altKey && e.key.length === 1 && '()[]{}"\'`'.includes(e.key)) {
			const res = applyAutoPair(draft, start, end, e.key);
			if (res) {
				e.preventDefault();
				applyEditResult(res);
			}
		}
	}

	function centerCaretInSurface() {
		if (!surfaceEl) return;
		const linePx = 13.44 * 1.55;
		const targetTop = (cursorPos.line - 1) * linePx + 12 - surfaceEl.clientHeight / 2;
		surfaceEl.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
	}

	function replaySequence(
		keys: VimKeyInput[],
		startText: string,
		startSel: number,
		startEnd: number,
		startState: VimState,
		maxSteps = 500
	): { text: string; selStart: number; selEnd: number; state: VimState } {
		let curText = startText;
		let curStart = startSel;
		let curEnd = startEnd;
		let curState = startState;
		let steps = 0;

		for (const k of keys) {
			if (++steps > maxSteps) break;
			if (curState.mode === 'insert') {
				if (k.key === 'Escape' || (k.ctrlKey && k.key === '[')) {
					const exitRes = handleVimKey(
						curText,
						curStart,
						curEnd,
						k,
						curState,
						langConfig.indentUnit,
						{ isReplay: true }
					);
					curState = exitRes.state;
					curStart = exitRes.selectionStart;
					curEnd = exitRes.selectionEnd;
					continue;
				}
				if (k.key === 'Backspace') {
					if (curStart > 0) {
						curText = `${curText.slice(0, curStart - 1)}${curText.slice(curEnd)}`;
						curStart = curEnd = curStart - 1;
					}
					continue;
				}
				if (k.key === 'Enter') {
					const ent = applySmartEnter(curText, curStart, curEnd, langConfig.indentUnit);
					curText = ent.next;
					curStart = ent.selectionStart;
					curEnd = ent.selectionEnd;
					continue;
				}
				if (k.key === 'Tab') {
					const tab = applyTabIndent(curText, curStart, curEnd, langConfig.indentUnit, Boolean(k.shiftKey));
					curText = tab.next;
					curStart = tab.selectionStart;
					curEnd = tab.selectionEnd;
					continue;
				}
				if (k.key.length === 1 && !k.ctrlKey) {
					curText = `${curText.slice(0, curStart)}${k.key}${curText.slice(curEnd)}`;
					curStart = curEnd = curStart + 1;
					continue;
				}
				continue;
			}

			const res = handleVimKey(
				curText,
				curStart,
				curEnd,
				k,
				curState,
				langConfig.indentUnit,
				{ isReplay: true }
			);
			curState = res.state;
			if (res.nextText !== undefined) curText = res.nextText;
			curStart = res.selectionStart;
			curEnd = res.selectionEnd;
		}

		return { text: curText, selStart: curStart, selEnd: curEnd, state: curState };
	}

	function replayLastEdit(repeatCount: number) {
		const last = vimState.lastEdit;
		if (!last || !textareaEl) {
			vimState = { ...vimState, count: '' };
			return;
		}
		let curText = draft;
		let curStart = textareaEl.selectionStart ?? 0;
		let curEnd = textareaEl.selectionEnd ?? 0;
		let curState: VimState = { ...vimState, count: '', operator: '', pendingPrefix: '' };

		for (let i = 0; i < Math.min(repeatCount, 50); i++) {
			const step = replaySequence(last.keys, curText, curStart, curEnd, curState, 100);
			curText = step.text;
			curStart = step.selStart;
			curEnd = step.selEnd;
			curState = step.state;

			if (last.kind === 'insert' && curState.mode === 'insert') {
				const del = Math.min(curStart, last.deletedBefore ?? 0);
				const ins = last.insertedText ?? '';
				curText = `${curText.slice(0, curStart - del)}${ins}${curText.slice(curEnd)}`;
				const caret = curStart - del + ins.length;
				const exitRes = handleVimKey(
					curText,
					caret,
					caret,
					{ key: 'Escape' },
					curState,
					langConfig.indentUnit,
					{ isReplay: true }
				);
				curState = exitRes.state;
				curStart = exitRes.selectionStart;
				curEnd = exitRes.selectionEnd;
			}
		}

		vimState = { ...curState, lastEdit: last };
		if (curText !== draft) {
			applyEditResult({ next: curText, selectionStart: curStart, selectionEnd: curEnd }, 0);
		} else {
			applySelection(curStart, curEnd);
		}
	}

	function replayMacro(regName: string, repeatCount: number) {
		const keys = vimState.macros[regName];
		if (!keys || keys.length === 0 || !textareaEl) {
			vimState = { ...vimState, count: '' };
			return;
		}
		let curText = draft;
		let curStart = textareaEl.selectionStart ?? 0;
		let curEnd = textareaEl.selectionEnd ?? 0;
		let curState: VimState = { ...vimState, count: '', operator: '', pendingPrefix: '' };

		for (let i = 0; i < Math.min(repeatCount, 100); i++) {
			const step = replaySequence(keys, curText, curStart, curEnd, curState, 500);
			curText = step.text;
			curStart = step.selStart;
			curEnd = step.selEnd;
			curState = step.state;
		}

		vimState = { ...curState, count: '', mode: curState.mode === 'insert' ? 'normal' : curState.mode };
		if (curText !== draft) {
			applyEditResult({ next: curText, selectionStart: curStart, selectionEnd: curEnd }, 0);
		} else {
			applySelection(curStart, curEnd);
		}
	}

	function submitCmdline(e: Event) {
		e.preventDefault();
		const cmd = vimState.cmdline;
		if (!cmd) return;
		const val = cmd.text;
		if (val.trim()) {
			cmdlineHistory = [val, ...cmdlineHistory.filter((x) => x !== val)].slice(0, 40);
		}
		const curPos = textareaEl?.selectionStart ?? 0;

		if (cmd.kind === '/' || cmd.kind === '?') {
			const backward = cmd.kind === '?';
			if (!val) {
				vimState = { ...vimState, cmdline: null };
				void tick().then(() => textareaEl?.focus({ preventScroll: true }));
				return;
			}
			const found = jumpToSearchMatch(draft, curPos, val, backward, 1);
			vimState = {
				...vimState,
				cmdline: null,
				lastSearch: { pattern: val, backward, active: Boolean(found) },
				statusMsg: found
					? `[${found.matchIndex}/${found.total}] ${cmd.kind}${val}`
					: `Pattern not found: ${val}`
			};
			if (found) {
				applySelection(found.pos, found.pos);
			}
			void tick().then(() => textareaEl?.focus({ preventScroll: true }));
			return;
		}

		const outcome = executeExCommand(val, draft, curPos);
		vimState = {
			...vimState,
			cmdline: null,
			...(outcome.clearSearchHighlight && vimState.lastSearch
				? { lastSearch: { ...vimState.lastSearch, active: false } }
				: {}),
			statusMsg: outcome.statusMsg || null
		};
		if (outcome.setWrap !== undefined) {
			wrapLines = outcome.setWrap;
		}
		if (outcome.nextText !== undefined) {
			applyEditResult(
				{
					next: outcome.nextText,
					selectionStart: outcome.selectionStart ?? curPos,
					selectionEnd: outcome.selectionEnd ?? curPos
				},
				0
			);
		} else if (outcome.selectionStart !== undefined) {
			applySelection(outcome.selectionStart, outcome.selectionEnd ?? outcome.selectionStart);
		}
		if (outcome.saveRequested) {
			flushPendingSave();
			saveStatus = 'saved';
		}
		if (outcome.runRequested && runnable) {
			void handleRun();
		}
		if (outcome.closeRequested) {
			onClose?.();
			return;
		}
		void tick().then(() => textareaEl?.focus({ preventScroll: true }));
	}

	function handleCmdlineKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			vimState = { ...vimState, cmdline: null };
			void tick().then(() => textareaEl?.focus({ preventScroll: true }));
			return;
		}
		if (e.key === 'ArrowUp' && cmdlineHistory.length > 0 && vimState.cmdline) {
			e.preventDefault();
			const nextIdx = Math.min(cmdlineHistoryIdx + 1, cmdlineHistory.length - 1);
			cmdlineHistoryIdx = nextIdx;
			vimState = {
				...vimState,
				cmdline: { ...vimState.cmdline, text: cmdlineHistory[nextIdx] }
			};
			return;
		}
		if (e.key === 'ArrowDown' && vimState.cmdline) {
			e.preventDefault();
			const nextIdx = cmdlineHistoryIdx - 1;
			cmdlineHistoryIdx = Math.max(-1, nextIdx);
			vimState = {
				...vimState,
				cmdline: {
					...vimState.cmdline,
					text: nextIdx >= 0 ? cmdlineHistory[nextIdx] : ''
				}
			};
		}
	}

	function handleLanguageChange(nextLang: string) {
		if (nextLang === language) return;
		flushPendingSave();
		language = nextLang;
		codeStore.setPreferredLanguage(nextLang);
		loadBuffer(pKey, nextLang);
		runResult = null;
		consoleOpen = false;
		trackEvent('code_editor_language_changed', {
			p_key: pKey,
			language: nextLang,
			variant
		});
		void tick().then(() => textareaEl?.focus({ preventScroll: true }));
	}

	async function handleRun() {
		if (!runnable) return;
		if (running) {
			stopActiveSandboxRun();
			running = false;
			return;
		}
		flushPendingSave();
		consoleOpen = true;
		running = true;
		const res = await runCodeInSandbox(draft, language, 2000);
		running = false;
		runResult = res;
		if (draft.trim()) {
			void codeStore.saveSolution({
				pKey,
				language,
				title,
				code: draft,
				lastRunStatus: res.ok ? 'pass' : 'error'
			});
		}
		trackEvent('code_editor_run', {
			p_key: pKey,
			language,
			ok: res.ok,
			timed_out: Boolean(res.timedOut),
			duration_ms: res.durationMs
		});
	}

	async function handleCopy() {
		const ok = await copyCodeToClipboard(draft);
		let msg = ok ? 'Copied' : 'Copy failed';
		if (msg === lastCopyMsg) msg += '\u00A0';
		lastCopyMsg = msg;
		copyStatus = '';
		await tick();
		copyStatus = msg;
		clearTimeout(copyTimer);
		copyTimer = setTimeout(() => {
			copyStatus = '';
		}, 2200);
		if (ok) {
			trackEvent('code_editor_copied', { p_key: pKey, language, variant });
		}
	}

	async function handleCopyAndOpen(url: string, label: string) {
		flushPendingSave();
		const res = await copyAndOpenTarget(draft, url);
		if (res.copied) {
			roadmapStore.showToast(`Code copied — paste on ${label} with Cmd/Ctrl+V`);
		} else {
			roadmapStore.showToast(`Opened ${label} (clipboard unavailable)`);
		}
		trackEvent('code_editor_copy_open', {
			p_key: pKey,
			language,
			target: label.toLowerCase(),
			copied: res.copied
		});
	}

	function closePopover(el: HTMLElement | undefined) {
		try {
			if (el && el.matches(':popover-open')) el.hidePopover();
		} catch {
			// Ignore if unsupported
		}
	}

	async function handleBridgeSubmit(target: SubmitPlatform, action: SubmitBridgeAction) {
		closePopover(submitMenuPopoverEl);
		const url = target === 'neetcode' ? targetUrls.neetcodeUrl : targetUrls.leetcodeUrl;
		if (!url || !slug) return;
		flushPendingSave();
		bridgeFeedback = `Sending to ${target === 'neetcode' ? 'NeetCode' : 'LeetCode'}…`;
		const res = await sendSolutionViaBridge({
			target,
			slug,
			language,
			code: draft,
			action,
			url
		});
		bridgeFeedback = res.message;
		clearTimeout(bridgeTimer);
		bridgeTimer = setTimeout(() => {
			bridgeFeedback = null;
		}, 3800);
		trackEvent('code_editor_bridge_submit', {
			p_key: pKey,
			language,
			target,
			action,
			ok: res.ok
		});
	}

	async function handleSaveToNote() {
		if (!draft.trim()) return;
		const noteKey = `item:${pKey}`;
		const existing = studyStore.getNote(noteKey);
		const block = `\`\`\`${language}\n${draft.trimEnd()}\n\`\`\``;
		const nextMarkdown = existing?.markdown?.trim()
			? `${existing.markdown.trimEnd()}\n\n${block}`
			: block;
		await studyStore.saveNote({
			key: noteKey,
			scope: 'item',
			page: 'interview-questions',
			title,
			markdown: nextMarkdown,
			tags: existing?.tags ?? []
		});
		roadmapStore.showToast('Solution appended to personal Note');
		trackEvent('code_editor_saved_to_note', { p_key: pKey, language });
	}

	function handleResetTemplate() {
		const starter = buildStarterTemplate(
			{ title, slug, category, difficulty, brief, code: sampleCode },
			language
		);
		if (draft === starter) return;
		undoResetCode = draft;
		draft = starter;
		history = pushCodeHistory(history, starter, 0, 0, 0);
		scheduleSave(starter);
		clearTimeout(undoTimer);
		undoTimer = setTimeout(() => {
			undoResetCode = null;
		}, 8000);
		trackEvent('code_editor_reset_template', { p_key: pKey, language });
	}

	function restoreReset() {
		if (undoResetCode === null) return;
		const restored = undoResetCode;
		undoResetCode = null;
		clearTimeout(undoTimer);
		draft = restored;
		history = pushCodeHistory(history, restored, 0, 0, 0);
		scheduleSave(restored);
	}
</script>

<div
	class="os-code-box"
	class:os-code-box--drawer={variant === 'drawer'}
	class:os-code-box--embedded={variant === 'embedded'}
	class:is-vim-normal={showVimBlockCaret}
	data-ed-dark={activeTheme.isDark}
	data-vim-trap-escape={vimTrapEscape ? 'true' : undefined}
	style={editorStyleVars}
>
	{#if variant === 'embedded'}
		<div class="os-note-head">
			<div class="os-note-heading-group">
				<span class="os-note-title">
					<svg class="os-note-ico" viewBox="0 0 24 24" aria-hidden="true">
						<path d="m8 17-5-5 5-5m8 0 5 5-5 5m-5 4 2-18" />
					</svg>
					<span>Code Scratchpad</span>
				</span>
				{#if savedRecord?.lastRunStatus === 'pass'}
					<span class="os-code-status-pill is-pass">Ran OK</span>
				{:else if savedRecord?.lastRunStatus === 'error'}
					<span class="os-code-status-pill is-err">Last run error</span>
				{/if}
			</div>
			{#if onPopOut}
				<button
					type="button"
					class="os-md-tool os-note-expand-btn"
					title="Open in code drawer"
					aria-label="Open in code drawer"
					onclick={onPopOut}
				>
					<svg class="os-note-ico" viewBox="0 0 24 24" aria-hidden="true">
						<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
					</svg>
				</button>
			{/if}
		</div>
	{/if}

	<div class="os-code-toolbar-row">
		<div
			bind:this={toolbarEl}
			class="os-md-toolbar os-code-toolbar"
			role="toolbar"
			aria-label="Code editor actions"
			aria-controls={`code-ta-${instanceId}`}
			{...({ focusgroup: 'toolbar wrap' } as Record<string, string>)}
			onkeydown={(e) => handleToolbarArrowKeydown(e, toolbarEl, (i) => (toolbarActiveIndex = i))}
		>
			<div class="os-code-lang-wrap" role="group" aria-label="Language and theme">
				<label class="visually-hidden" for={`code-lang-${instanceId}`}>Language</label>
				<select
					id={`code-lang-${instanceId}`}
					class="os-note-select os-code-lang-select"
					value={language}
					onchange={(e) => handleLanguageChange(e.currentTarget.value)}
				>
					{#each CODE_LANGUAGES as opt (opt.id)}
						<option value={opt.id}>
							{opt.label}{savedLanguages.includes(opt.id) ? ' ●' : ''}
						</option>
					{/each}
				</select>

				<label class="visually-hidden" for={`code-theme-${instanceId}`}>Editor theme</label>
				<select
					id={`code-theme-${instanceId}`}
					class="os-note-select os-code-theme-select"
					title="Editor color theme"
					value={codeStore.editorTheme}
					onchange={(e) => handleThemeChange(e.currentTarget.value)}
				>
					{#each CODE_THEMES as th (th.id)}
						<option value={th.id}>{th.name}</option>
					{/each}
				</select>

				<div class="os-note-anchor-wrap">
					<button
						bind:this={fontTriggerEl}
						type="button"
						class="os-note-pill-ctrl os-code-font-trigger"
						aria-expanded="false"
						popovertarget={`font-menu-${instanceId}`}
						title={`Editor font: ${activeFontLabel}`}
					>
						<span aria-hidden="true" class="os-code-font-glyph">Aa</span>
						<span class="os-code-font-name">{activeFontLabel}</span>
						<svg class="os-note-ico os-note-ico--xs" viewBox="0 0 24 24" aria-hidden="true">
							<path d="m6 9 6 6 6-6" />
						</svg>
					</button>

					<div
						bind:this={fontPopoverEl}
						id={`font-menu-${instanceId}`}
						class="os-note-popover os-code-font-pop"
						popover="auto"
					>
						<div class="os-code-font-top">
							<input
								bind:this={fontSearchEl}
								type="search"
								class="os-switcher-search"
								placeholder="Filter installed fonts…"
								aria-label="Filter installed fonts"
								autocomplete="off"
								bind:value={fontQuery}
							/>
							<div class="os-code-font-controls">
								<label class="os-code-font-mono-toggle">
									<input type="checkbox" bind:checked={monoOnly} />
									<span>Monospace only</span>
								</label>
								<button
									type="button"
									class="os-code-font-scan-btn"
									disabled={scanningFonts}
									onclick={() => void scanSystemFonts()}
								>
									{scanningFonts
										? 'Scanning…'
										: hasScannedAllLocal
											? 'Rescan OS'
											: 'Scan all OS fonts'}
								</button>
							</div>
							{#if fontStatusMessage}
								<p class="os-code-font-msg">{fontStatusMessage}</p>
							{/if}
						</div>

						<div class="os-code-font-list" role="group" aria-label="Installed system fonts">
							<button
								type="button"
								class="os-switcher-item os-code-font-item"
								aria-current={codeStore.editorFont === DEFAULT_CODE_FONT_ID ? 'true' : undefined}
								onclick={() => selectEditorFont(DEFAULT_CODE_FONT_ID)}
							>
								<span class="os-switcher-item-top">
									<strong>System Mono (Default)</strong>
									<span class="os-switcher-badge">Mono</span>
								</span>
							</button>

							{#each filteredFonts as f (f.family)}
								<button
									type="button"
									class="os-switcher-item os-code-font-item"
									aria-current={codeStore.editorFont.toLowerCase() === f.family.toLowerCase() ? 'true' : undefined}
									onclick={() => selectEditorFont(f.family)}
								>
									<span class="os-switcher-item-top">
										<strong style={`font-family:"${f.family}", var(--os-font-mono)`}>{f.family}</strong>
										<span class="os-switcher-badge">{f.monospace ? 'Mono' : 'Sans'}</span>
									</span>
								</button>
							{/each}

							{#if filteredFonts.length === 0}
								<p class="os-switcher-empty">
									{fontQuery.trim()
										? `No ${monoOnly ? 'monospace ' : ''}fonts match "${fontQuery.trim()}".`
										: 'No fonts listed. Try "Scan all OS fonts" or enter a font name below.'}
								</p>
							{/if}
						</div>

						<div class="os-note-popover-sep"></div>
						<form class="os-new-note-form" onsubmit={applyCustomFont}>
							<label class="os-note-popover-label" for={`custom-font-${instanceId}`}>
								Or type any installed font name
							</label>
							<div class="os-new-note-row">
								<input
									id={`custom-font-${instanceId}`}
									type="text"
									class="os-switcher-search"
									maxlength="80"
									placeholder="e.g. Berkeley Mono, Menlo…"
									bind:value={customFontInput}
								/>
								<button type="submit" class="os-new-note-create">Use</button>
							</div>
						</form>
					</div>
				</div>
			</div>

			<div class="os-md-toolbar-group" role="group" aria-label="Execution and edit actions">
				<button
					type="button"
					class="os-code-run-btn"
					class:is-running={running}
					aria-disabled={!runnable}
					tabindex={toolbarActiveIndex === 0 ? 0 : -1}
					title={runnable
						? running
							? 'Stop execution'
							: 'Run JavaScript/TypeScript in sandbox (Cmd/Ctrl+Enter)'
						: `In-browser Run supports JS/TS; copy & submit ${langConfig.label} on LeetCode/NeetCode`}
					onfocus={() => (toolbarActiveIndex = 0)}
					onclick={() => {
						if (runnable) void handleRun();
						else {
							consoleOpen = true;
							runResult = {
								ok: false,
								logs: [],
								durationMs: 0,
								error: `Local browser execution supports JavaScript & TypeScript. Use Copy & Open to test ${langConfig.label} on LeetCode or NeetCode.`
							};
						}
					}}
				>
					<svg class="os-note-ico os-note-ico--xs" viewBox="0 0 24 24" aria-hidden="true">
						{#if running}
							<rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" stroke="none" />
						{:else}
							<path d="M6 4l14 8-14 8V4Z" fill="currentColor" stroke="none" />
						{/if}
					</svg>
					<span>{running ? 'Stop' : 'Run'}</span>
				</button>

				<button
					type="button"
					class="os-md-tool os-code-tool-btn"
					tabindex={toolbarActiveIndex === 1 ? 0 : -1}
					aria-label="Copy code"
					title="Copy code to clipboard"
					onfocus={() => (toolbarActiveIndex = 1)}
					onclick={() => void handleCopy()}
				>
					<svg class="os-note-ico os-note-ico--xs" viewBox="0 0 24 24" aria-hidden="true">
						<rect x="9" y="9" width="12" height="12" rx="2" />
						<path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
					</svg>
					<span>Copy</span>
				</button>
				<span class="os-code-live-bubble" role="status" aria-live="polite">{copyStatus}</span>

				<button
					type="button"
					class="os-md-tool os-code-tool-btn os-code-vim-btn"
					tabindex={toolbarActiveIndex === 2 ? 0 : -1}
					aria-pressed={vimEnabled}
					title="Toggle Vim navigation mode (Normal / Insert / Visual)"
					onfocus={() => (toolbarActiveIndex = 2)}
					onclick={toggleVimMode}
				>
					<span>Vim</span>
				</button>

				<button
					type="button"
					class="os-md-tool os-code-tool-btn"
					tabindex={toolbarActiveIndex === 3 ? 0 : -1}
					aria-pressed={wrapLines}
					title="Toggle line wrap"
					onfocus={() => (toolbarActiveIndex = 3)}
					onclick={() => (wrapLines = !wrapLines)}
				>
					<span>Wrap</span>
				</button>

				<button
					type="button"
					class="os-md-tool os-code-tool-btn"
					tabindex={toolbarActiveIndex === 4 ? 0 : -1}
					title="Append code block to personal Note"
					onfocus={() => (toolbarActiveIndex = 4)}
					onclick={() => void handleSaveToNote()}
				>
					<span>Save to Note</span>
				</button>

				<button
					type="button"
					class="os-md-tool os-code-tool-btn"
					tabindex={toolbarActiveIndex === 5 ? 0 : -1}
					title="Reset to starter template"
					onfocus={() => (toolbarActiveIndex = 5)}
					onclick={handleResetTemplate}
				>
					<span>Reset</span>
				</button>
			</div>
		</div>

		<div class="os-code-submit-group">
			{#if targetUrls.leetcodeUrl || targetUrls.neetcodeUrl}
				{#if bridgeStatus.installed && slug}
					<div class="os-note-anchor-wrap">
						<button
							bind:this={submitMenuTriggerEl}
							type="button"
							class="os-code-submit-btn os-code-submit-btn--primary"
							aria-expanded="false"
							popovertarget={`submit-menu-${instanceId}`}
							title="Send directly to LeetCode or NeetCode via Prepin Bridge extension"
						>
							<span>Send / Submit</span>
							<svg class="os-note-ico os-note-ico--xs" viewBox="0 0 24 24" aria-hidden="true">
								<path d="m6 9 6 6 6-6" />
							</svg>
						</button>
						<div
							bind:this={submitMenuPopoverEl}
							id={`submit-menu-${instanceId}`}
							class="os-note-popover os-note-popover--end os-note-popover--wide"
							popover="auto"
						>
							<div class="os-note-popover-head">
								Prepin Bridge {bridgeStatus.version ? `v${bridgeStatus.version}` : 'Connected'}
							</div>
							<div class="os-note-popover-list">
								{#if targetUrls.leetcodeUrl}
									<button
										type="button"
										class="os-note-popover-item"
										onclick={() => void handleBridgeSubmit('leetcode', 'fill')}
									>
										<span>Fill in LeetCode Editor</span>
									</button>
									<button
										type="button"
										class="os-note-popover-item"
										onclick={() => void handleBridgeSubmit('leetcode', 'run')}
									>
										<span>Fill &amp; Run on LeetCode</span>
									</button>
									<button
										type="button"
										class="os-note-popover-item"
										onclick={() => void handleBridgeSubmit('leetcode', 'submit')}
									>
										<span>Fill &amp; Submit on LeetCode</span>
									</button>
								{/if}
								{#if targetUrls.neetcodeUrl}
									<div class="os-note-popover-sep"></div>
									<button
										type="button"
										class="os-note-popover-item"
										onclick={() => void handleBridgeSubmit('neetcode', 'fill')}
									>
										<span>Fill in NeetCode Editor</span>
									</button>
									<button
										type="button"
										class="os-note-popover-item"
										onclick={() => void handleBridgeSubmit('neetcode', 'run')}
									>
										<span>Fill &amp; Run on NeetCode</span>
									</button>
									<button
										type="button"
										class="os-note-popover-item"
										onclick={() => void handleBridgeSubmit('neetcode', 'submit')}
									>
										<span>Fill &amp; Submit on NeetCode</span>
									</button>
								{/if}
							</div>
						</div>
					</div>
				{:else}
					{#if targetUrls.isNeetCodePriority && targetUrls.neetcodeUrl}
						<button
							type="button"
							class="os-code-submit-btn os-code-submit-btn--primary"
							title="Copy code to clipboard and open problem on NeetCode"
							onclick={() => void handleCopyAndOpen(targetUrls.neetcodeUrl!, 'NeetCode')}
						>
							<span>Copy &amp; Open NeetCode</span>
							<svg class="os-note-ico os-note-ico--xs" viewBox="0 0 24 24" aria-hidden="true">
								<path d="M14 4h6v6M10 14 20 4M20 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h5" />
							</svg>
						</button>
					{/if}
					{#if targetUrls.leetcodeUrl}
						<button
							type="button"
							class="os-code-submit-btn"
							class:os-code-submit-btn--primary={!targetUrls.isNeetCodePriority}
							title="Copy code to clipboard and open problem on LeetCode"
							onclick={() => void handleCopyAndOpen(targetUrls.leetcodeUrl!, 'LeetCode')}
						>
							<span>Copy &amp; Open LeetCode</span>
							<svg class="os-note-ico os-note-ico--xs" viewBox="0 0 24 24" aria-hidden="true">
								<path d="M14 4h6v6M10 14 20 4M20 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h5" />
							</svg>
						</button>
					{/if}
					{#if !targetUrls.isNeetCodePriority && targetUrls.neetcodeUrl}
						<button
							type="button"
							class="os-code-submit-btn"
							title="Copy code to clipboard and open problem on NeetCode"
							onclick={() => void handleCopyAndOpen(targetUrls.neetcodeUrl!, 'NeetCode')}
						>
							<span>NeetCode</span>
							<svg class="os-note-ico os-note-ico--xs" viewBox="0 0 24 24" aria-hidden="true">
								<path d="M14 4h6v6M10 14 20 4M20 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h5" />
							</svg>
						</button>
					{/if}
				{/if}

				<div class="os-note-anchor-wrap">
					<button
						bind:this={bridgeInfoTriggerEl}
						type="button"
						class="os-md-tool"
						aria-expanded="false"
						popovertarget={`bridge-info-${instanceId}`}
						aria-label="Submission bridge info"
						title="How LeetCode & NeetCode submission works"
					>
						<svg class="os-note-ico os-note-ico--xs" viewBox="0 0 24 24" aria-hidden="true">
							<circle cx="12" cy="12" r="9" />
							<path d="M12 16v-4M12 8h.01" />
						</svg>
					</button>
					<div
						bind:this={bridgeInfoPopoverEl}
						id={`bridge-info-${instanceId}`}
						class="os-note-popover os-note-popover--end os-note-popover--wide os-code-info-pop"
						popover="auto"
					>
						<div class="os-note-popover-head">
							{bridgeStatus.installed ? 'Prepin Bridge Connected' : 'Direct Submit Workaround'}
						</div>
						<p class="os-code-info-copy">
							{#if bridgeStatus.installed}
								Companion extension active. Click <strong>Send / Submit</strong> to auto-fill and run/submit in your logged-in LeetCode or NeetCode tab.
							{:else}
								LeetCode &amp; NeetCode block third-party API submissions via auth/CSRF/Turnstile. Use <strong>Copy &amp; Open</strong> anywhere, or load the optional MV3 extension from <code>extensions/prepin-bridge</code> for 1-click auto-fill &amp; submit.
							{/if}
						</p>
					</div>
				</div>
			{:else if targetUrls.fallbackUrl}
				<button
					type="button"
					class="os-code-submit-btn"
					title="Copy code and open reference page"
					onclick={() => void handleCopyAndOpen(targetUrls.fallbackUrl!, 'Reference')}
				>
					<span>Copy &amp; Open Reference</span>
					<svg class="os-note-ico os-note-ico--xs" viewBox="0 0 24 24" aria-hidden="true">
						<path d="M14 4h6v6M10 14 20 4M20 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h5" />
					</svg>
				</button>
			{/if}

			{#if onToggleExpand}
				<button
					type="button"
					class="os-md-tool os-note-expand-btn"
					aria-pressed={expanded}
					aria-label={expanded ? 'Restore drawer size' : 'Expand drawer'}
					title={expanded ? 'Restore drawer size' : 'Expand drawer'}
					onclick={onToggleExpand}
				>
					{#if expanded}
						<svg class="os-note-ico" viewBox="0 0 24 24" aria-hidden="true">
							<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M10 14l-7 7" />
						</svg>
					{:else}
						<svg class="os-note-ico" viewBox="0 0 24 24" aria-hidden="true">
							<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
						</svg>
					{/if}
				</button>
			{/if}
		</div>
	</div>

	<div bind:this={surfaceEl} class="os-code-surface" class:is-wrap={wrapLines}>
		<div class="os-code-gutter" aria-hidden="true" style:font-family={activeFontStack}>
			{#each lineNumbers as ln (ln)}
				<div class="os-code-ln" class:is-active={ln === cursorPos.line}>{ln}</div>
			{/each}
		</div>

		<div class="os-code-grid" style={`--code-tab-size:${langConfig.tabSize}`}>
			<pre class="os-code-backdrop" aria-hidden="true" style:font-family={activeFontStack}><code
					bind:this={codeBackdropEl}
					class={`hljs language-${language}`}
					style:font-family={activeFontStack}>{@html highlightedHtml}</code></pre>
			{#if showVimBlockCaret}
				<span
					class="os-code-block-caret"
					class:is-visual={vimState.mode === 'visual' || vimState.mode === 'visual-line'}
					aria-hidden="true"
					style={`--caret-line:${cursorPos.line - 1};--caret-col:${cursorPos.col - 1}`}
				></span>
			{/if}
			<label class="visually-hidden" for={`code-ta-${instanceId}`}>Code solution for {title}</label>
			<textarea
				bind:this={textareaEl}
				id={`code-ta-${instanceId}`}
				class="os-code-input"
				style:font-family={activeFontStack}
				wrap={wrapLines ? 'soft' : 'off'}
				spellcheck="false"
				autocapitalize="off"
				autocomplete="off"
				autocorrect="off"
				value={draft}
				oninput={(e) => handleInput(e.currentTarget.value)}
				onkeydown={handleKeydown}
				onclick={updateCursorFromElement}
				onkeyup={updateCursorFromElement}
			></textarea>
		</div>
	</div>

	{#if vimEnabled && vimState.cmdline}
		<form class="os-code-cmdline" onsubmit={submitCmdline}>
			<span class="os-code-cmdline-prefix" aria-hidden="true">{vimState.cmdline.kind}</span>
			<input
				bind:this={cmdlineEl}
				type="text"
				class="os-code-cmdline-input"
				aria-label={vimState.cmdline.kind === ':' ? 'Vim Ex command' : 'Vim search pattern'}
				autocomplete="off"
				spellcheck="false"
				value={vimState.cmdline.text}
				oninput={(e) => {
					if (vimState.cmdline) {
						vimState = {
							...vimState,
							cmdline: { ...vimState.cmdline, text: e.currentTarget.value }
						};
					}
				}}
				onkeydown={handleCmdlineKeydown}
			/>
		</form>
	{/if}

	{#if consoleOpen && runResult}
		<div class="os-code-console" role="region" aria-label="Execution console">
			<div class="os-code-console-head">
				<span class="os-code-console-title">
					Console
					{#if runResult.ok}
						<span class="os-code-console-badge is-ok">OK · {runResult.durationMs}ms</span>
					{:else}
						<span class="os-code-console-badge is-err">
							{runResult.timedOut ? 'Timeout' : 'Error'} · {runResult.durationMs}ms
						</span>
					{/if}
				</span>
				<div class="os-code-console-actions">
					<button
						type="button"
						class="os-link-inline"
						onclick={() => {
							runResult = null;
							consoleOpen = false;
						}}
					>
						Hide
					</button>
				</div>
			</div>

			<div class="os-code-console-body">
				{#each runResult.logs as entry, idx (idx)}
					<div class={`os-code-log os-code-log--${entry.level}`}>{entry.text}</div>
				{/each}
				{#if runResult.returnValue !== undefined}
					<div class="os-code-log os-code-log--ret">↳ {runResult.returnValue}</div>
				{/if}
				{#if runResult.error}
					<div class="os-code-log os-code-log--error">{runResult.error}</div>
				{/if}
				{#if runResult.ok && runResult.logs.length === 0 && runResult.returnValue === undefined}
					<div class="os-code-log os-code-log--muted">
						Executed cleanly with no console output. Add <code>console.log(...)</code> to inspect values.
					</div>
				{/if}
			</div>
		</div>
	{/if}

	<div class="os-note-foot">
		<div class="os-note-status-left" role="status" aria-live="polite">
			{#if undoResetCode !== null}
				<span class="os-note-undo">
					Reset to template ·
					<button type="button" class="os-link-inline" onclick={restoreReset}>Undo</button>
				</span>
			{:else if vimEnabled && vimState.statusMsg}
				<span class="os-code-vim-status">{vimState.statusMsg}</span>
			{:else if bridgeFeedback}
				<span class="os-note-saved-copy">{bridgeFeedback}</span>
			{:else if saveStatus === 'saving'}
				<span class="os-note-saving-copy">Saving…</span>
			{:else}
				<span class="os-note-saved-copy">
					<svg class="os-note-ico os-note-ico--xs" viewBox="0 0 24 24" aria-hidden="true">
						<path d="m5 12 5 5L20 7" />
					</svg>
					<span>Saved on this device</span>
					{#if savedRecord?.updatedAt}
						<span class="os-note-rel-time">· {formatRelativeNoteTime(savedRecord.updatedAt)}</span>
					{/if}
				</span>
			{/if}
		</div>

		<div class="os-note-meta-right">
			{#if vimEnabled}
				<span
					class="os-code-vim-badge"
					class:is-insert={vimState.mode === 'insert'}
					class:is-visual={vimState.mode === 'visual' || vimState.mode === 'visual-line'}
				>
					{vimBadge.modeLabel}{#if vimBadge.pendingLabel}&nbsp;{vimBadge.pendingLabel}{/if}
				</span>
			{/if}
			<span>{activeTheme.name.replace(' (Default)', '')}</span>
			<span>Ln {cursorPos.line}, Col {cursorPos.col}</span>
			<span>{cursorPos.lineCount} {cursorPos.lineCount === 1 ? 'line' : 'lines'}</span>
			<span>{runnable ? 'Cmd/Ctrl+Enter to Run' : langConfig.label}</span>
		</div>
	</div>
</div>

<style>
	.visually-hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
