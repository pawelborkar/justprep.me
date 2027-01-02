import { trackEvent } from '$lib/analytics/posthog';
import { DEFAULT_CODE_FONT_ID, sanitizeFontFamily } from '$lib/code/fonts';
import { DEFAULT_CODE_THEME_ID, getCodeTheme } from '$lib/code/themes';
import { getStudyDB, type CodeSolutionRecord } from '$lib/db/dexie';
import { markSolutionChanged } from '$lib/sync/d1Sync';

const PREFERRED_LANG_KEY = 'prepin_code_lang_v1';
const EDITOR_THEME_KEY = 'prepin_code_theme_v1';
const EDITOR_FONT_KEY = 'prepin_code_font_v1';
const EDITOR_VIM_KEY = 'prepin_code_vim_v1';

export function buildSolutionKey(pKey: string, language: string): string {
	return `${pKey}:${language}`;
}

class CodeStore {
	solutionsByKey = $state<Map<string, CodeSolutionRecord>>(new Map());
	preferredLanguage = $state<string>('javascript');
	editorTheme = $state<string>(DEFAULT_CODE_THEME_ID);
	editorFont = $state<string>(DEFAULT_CODE_FONT_ID);
	vimEnabled = $state<boolean>(false);
	loaded = $state(false);
	private loadPromise: Promise<void> | null = null;
	private mutationListeners = new Set<() => void>();

	constructor() {
		if (typeof window !== 'undefined') {
			try {
				const saved = window.localStorage.getItem(PREFERRED_LANG_KEY);
				if (saved && saved.trim()) {
					this.preferredLanguage = saved.trim();
				}
				const savedTheme = window.localStorage.getItem(EDITOR_THEME_KEY);
				if (savedTheme && savedTheme.trim()) {
					this.editorTheme = getCodeTheme(savedTheme.trim()).id;
				}
				const savedFont = window.localStorage.getItem(EDITOR_FONT_KEY);
				if (savedFont && savedFont.trim()) {
					this.editorFont = sanitizeFontFamily(savedFont) || DEFAULT_CODE_FONT_ID;
				}
				const savedVim = window.localStorage.getItem(EDITOR_VIM_KEY);
				if (savedVim === 'true') {
					this.vimEnabled = true;
				}
			} catch {
				// Ignore storage errors
			}
		}
	}

	onMutation(listener: () => void): () => void {
		this.mutationListeners.add(listener);
		return () => this.mutationListeners.delete(listener);
	}

	private notifyMutation(): void {
		for (const listener of this.mutationListeners) {
			try {
				listener();
			} catch {
				// Ignore listener errors
			}
		}
	}

	solutionCount = $derived(
		[...this.solutionsByKey.values()].filter((s) => s.code.trim().length > 0).length
	);

	setPreferredLanguage(language: string): void {
		this.preferredLanguage = language;
		if (typeof window !== 'undefined') {
			try {
				window.localStorage.setItem(PREFERRED_LANG_KEY, language);
			} catch {
				// Ignore storage errors
			}
		}
	}

	setEditorTheme(themeId: string): void {
		const resolved = getCodeTheme(themeId).id;
		this.editorTheme = resolved;
		if (typeof window !== 'undefined') {
			try {
				window.localStorage.setItem(EDITOR_THEME_KEY, resolved);
			} catch {
				// Ignore storage errors
			}
		}
	}

	setEditorFont(font: string): void {
		const clean = sanitizeFontFamily(font) || DEFAULT_CODE_FONT_ID;
		this.editorFont = clean;
		if (typeof window !== 'undefined') {
			try {
				window.localStorage.setItem(EDITOR_FONT_KEY, clean);
			} catch {
				// Ignore storage errors
			}
		}
	}

	setVimEnabled(enabled: boolean): void {
		this.vimEnabled = enabled;
		if (typeof window !== 'undefined') {
			try {
				window.localStorage.setItem(EDITOR_VIM_KEY, String(enabled));
			} catch {
				// Ignore storage errors
			}
		}
	}

	async ensureLoaded(): Promise<void> {
		if (this.loaded) return;
		if (this.loadPromise) return this.loadPromise;
		this.loadPromise = this.reload();
		return this.loadPromise;
	}

	async reload(): Promise<void> {
		const db = getStudyDB();
		if (!db) {
			this.loaded = true;
			return;
		}
		const solutions = await db.solutions.toArray();
		this.solutionsByKey = new Map(solutions.map((s) => [s.key, s]));
		this.loaded = true;
	}

	getSolution(pKey: string, language: string): CodeSolutionRecord | undefined {
		return this.solutionsByKey.get(buildSolutionKey(pKey, language));
	}

	getSavedLanguages(pKey: string): string[] {
		const prefix = `${pKey}:`;
		const langs: string[] = [];
		for (const rec of this.solutionsByKey.values()) {
			if (rec.key.startsWith(prefix) && rec.code.trim().length > 0) {
				langs.push(rec.language);
			}
		}
		return langs;
	}

	hasAnySolution(pKey: string): boolean {
		const prefix = `${pKey}:`;
		for (const rec of this.solutionsByKey.values()) {
			if (rec.key.startsWith(prefix) && rec.code.trim().length > 0) {
				return true;
			}
		}
		return false;
	}

	getMostRecentForQuestion(pKey: string): CodeSolutionRecord | undefined {
		const prefix = `${pKey}:`;
		let latest: CodeSolutionRecord | undefined;
		for (const rec of this.solutionsByKey.values()) {
			if (!rec.key.startsWith(prefix) || !rec.code.trim()) continue;
			if (!latest || rec.updatedAt > latest.updatedAt) {
				latest = rec;
			}
		}
		return latest;
	}

	getRecentSolutions(limit = 20): CodeSolutionRecord[] {
		const list = [...this.solutionsByKey.values()].filter((s) => s.code.trim().length > 0);
		list.sort((a, b) => b.updatedAt - a.updatedAt);
		return list.slice(0, limit);
	}

	async saveSolution(params: {
		pKey: string;
		language: string;
		title: string;
		code: string;
		lastRunStatus?: 'pass' | 'error' | null;
	}): Promise<void> {
		await this.ensureLoaded();
		const key = buildSolutionKey(params.pKey, params.language);
		const now = Date.now();
		const prev = this.solutionsByKey.get(key);
		const db = getStudyDB();

		if (!params.code.trim()) {
			if (!prev) return;
			const next = new Map(this.solutionsByKey);
			next.delete(key);
			this.solutionsByKey = next;
			if (db) await db.solutions.delete(key);
			markSolutionChanged(key, now);
			this.notifyMutation();
			return;
		}

		const record: CodeSolutionRecord = {
			key,
			pKey: params.pKey,
			language: params.language,
			title: params.title,
			code: params.code,
			lastRunStatus: params.lastRunStatus !== undefined ? params.lastRunStatus : prev?.lastRunStatus,
			createdAt: prev?.createdAt ?? now,
			updatedAt: now
		};

		const next = new Map(this.solutionsByKey);
		next.set(key, record);
		this.solutionsByKey = next;
		if (db) await db.solutions.put(record);
		markSolutionChanged(key);
		this.notifyMutation();

		if (!prev) {
			trackEvent('code_solution_created', {
				p_key: params.pKey,
				language: params.language
			});
		}
	}

	async deleteSolution(pKey: string, language: string): Promise<void> {
		await this.ensureLoaded();
		const key = buildSolutionKey(pKey, language);
		if (!this.solutionsByKey.has(key)) return;
		const next = new Map(this.solutionsByKey);
		next.delete(key);
		this.solutionsByKey = next;
		const db = getStudyDB();
		if (db) await db.solutions.delete(key);
		markSolutionChanged(key, Date.now());
		this.notifyMutation();
	}
}

export const codeStore = new CodeStore();
