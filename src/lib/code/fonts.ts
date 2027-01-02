export interface DetectedFontInfo {
	family: string;
	monospace: boolean;
}

export interface LocalFontQueryResult {
	fonts: DetectedFontInfo[];
	status: 'ok' | 'unsupported' | 'denied' | 'empty';
	message?: string;
}

export const DEFAULT_CODE_FONT_ID = 'system';

export const CURATED_CODING_FONTS: readonly string[] = [
	'JetBrains Mono',
	'Fira Code',
	'Cascadia Code',
	'Cascadia Mono',
	'SF Mono',
	'Menlo',
	'Monaco',
	'Consolas',
	'Iosevka',
	'Hack',
	'Source Code Pro',
	'IBM Plex Mono',
	'Victor Mono',
	'Maple Mono',
	'Monaspace Neon',
	'Monaspace Argon',
	'Monaspace Xenon',
	'Monaspace Radon',
	'Monaspace Krypton',
	'Berkeley Mono',
	'Geist Mono',
	'Commit Mono',
	'0xProto',
	'Ubuntu Mono',
	'DejaVu Sans Mono',
	'Liberation Mono',
	'Roboto Mono',
	'Inconsolata',
	'Anonymous Pro',
	'Droid Sans Mono',
	'MesloLGS NF',
	'Cousine',
	'Lucida Console',
	'Courier New'
] as const;

interface LocalFontDataLike {
	family?: string;
	style?: string;
	blob?: () => Promise<Blob>;
}

const localFontHandleCache = new Map<string, LocalFontDataLike>();
const loadedFontFamilies = new Set<string>();

export function sanitizeFontFamily(raw: string): string {
	return raw
		.replace(/[\r\n\0;"'`<>\\{}()]/g, '')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, 80);
}

export function buildFontStack(fontIdOrFamily?: string | null): string {
	const clean = sanitizeFontFamily(fontIdOrFamily ?? '');
	if (!clean || clean === DEFAULT_CODE_FONT_ID) {
		return 'var(--os-font-mono)';
	}
	return `"${clean}", var(--os-font-mono)`;
}

export function formatFontLabel(fontIdOrFamily?: string | null): string {
	const clean = sanitizeFontFamily(fontIdOrFamily ?? '');
	if (!clean || clean === DEFAULT_CODE_FONT_ID) return 'System Mono';
	return clean;
}

let measureCtx: CanvasRenderingContext2D | null | undefined;

function getMeasureContext(): CanvasRenderingContext2D | null {
	if (typeof document === 'undefined') return null;
	if (measureCtx !== undefined) return measureCtx;
	try {
		const canvas = document.createElement('canvas');
		measureCtx = canvas.getContext('2d');
	} catch {
		measureCtx = null;
	}
	return measureCtx;
}

export function isMonospaceFont(family?: string | null): boolean {
	const clean = sanitizeFontFamily(family ?? '');
	if (!clean || clean === DEFAULT_CODE_FONT_ID) return true;
	const ctx = getMeasureContext();
	if (!ctx) return true;

	ctx.font = `24px "${clean}", monospace`;
	const narrow = ctx.measureText('iiiiiiiiii').width;
	const wide = ctx.measureText('WWWWWWWWWW').width;
	return Math.abs(narrow - wide) < 0.5;
}

/**
 * Probes which curated coding fonts are installed on the local OS using Canvas width
 * comparison against generic fallback families (zero permissions required).
 */
export function detectInstalledCodingFonts(): DetectedFontInfo[] {
	const ctx = getMeasureContext();
	if (!ctx) return [];

	const probeText = 'mmmmmmmmmmlli10O{}[]()';
	const baselines = ['monospace', 'sans-serif', 'serif'] as const;
	const baselineWidths = new Map<string, number>();

	for (const base of baselines) {
		ctx.font = `72px ${base}`;
		baselineWidths.set(base, ctx.measureText(probeText).width);
	}

	const installed: DetectedFontInfo[] = [];
	for (const family of CURATED_CODING_FONTS) {
		let matched = false;
		for (const base of baselines) {
			ctx.font = `72px "${family}", ${base}`;
			const w = ctx.measureText(probeText).width;
			if (w !== baselineWidths.get(base)) {
				matched = true;
				break;
			}
		}
		if (matched) {
			installed.push({
				family,
				monospace: isMonospaceFont(family)
			});
		}
	}

	return installed;
}

function isPreferredRegularStyle(style?: string): boolean {
	const s = (style ?? '').trim().toLowerCase();
	return s === 'regular' || s === 'normal' || s === 'book' || s === 'roman';
}

function cacheLocalFontHandles(rawList: LocalFontDataLike[]): DetectedFontInfo[] {
	const seen = new Set<string>();
	const fonts: DetectedFontInfo[] = [];

	for (const item of rawList) {
		const clean = sanitizeFontFamily(item?.family ?? '');
		if (!clean) continue;
		const lower = clean.toLowerCase();
		const prev = localFontHandleCache.get(lower);
		if (!prev || (!isPreferredRegularStyle(prev.style) && isPreferredRegularStyle(item?.style))) {
			localFontHandleCache.set(lower, item);
		}
		if (seen.has(lower)) continue;
		seen.add(lower);
		fonts.push({
			family: clean,
			monospace: isMonospaceFont(clean)
		});
	}

	fonts.sort((a, b) => {
		if (a.monospace !== b.monospace) return a.monospace ? -1 : 1;
		return a.family.localeCompare(b.family);
	});

	return fonts;
}

/**
 * Loads an OS-scanned font into `document.fonts` using its `FontData.blob()` so that
 * user-installed fonts, Nerd Fonts, and local-only fonts render reliably in CSS.
 */
export async function ensureLocalFontLoaded(family?: string | null): Promise<boolean> {
	if (typeof document === 'undefined' || typeof FontFace === 'undefined') return false;
	const clean = sanitizeFontFamily(family ?? '');
	if (!clean || clean === DEFAULT_CODE_FONT_ID) return false;
	const lower = clean.toLowerCase();
	if (loadedFontFamilies.has(lower)) return true;

	let handle = localFontHandleCache.get(lower);

	// If page reloaded with a saved scanned font and permission is already granted, hydrate silently
	if (!handle && typeof window !== 'undefined' && typeof navigator !== 'undefined') {
		const win = window as unknown as {
			queryLocalFonts?: () => Promise<LocalFontDataLike[]>;
		};
		if (typeof win.queryLocalFonts === 'function' && navigator.permissions?.query) {
			try {
				const perm = await navigator.permissions.query({
					name: 'local-fonts' as PermissionName
				});
				if (perm.state === 'granted') {
					const rawList = await win.queryLocalFonts();
					if (Array.isArray(rawList)) {
						cacheLocalFontHandles(rawList);
						handle = localFontHandleCache.get(lower);
					}
				}
			} catch {
				// Ignore permission query errors
			}
		}
	}

	if (handle && typeof handle.blob === 'function') {
		try {
			const blob = await handle.blob();
			const buf = await blob.arrayBuffer();
			const face = new FontFace(clean, buf, { weight: '400', style: 'normal' });
			await face.load();
			document.fonts.add(face);
			loadedFontFamilies.add(lower);
			return true;
		} catch {
			// Fall back to CSS local() lookup below
		}
	}

	loadedFontFamilies.add(lower);
	return false;
}

/**
 * Queries all OS-installed fonts via the Local Font Access API (`window.queryLocalFonts`)
 * when supported (Chromium desktop), returning a deduplicated list sorted with monospace first.
 */
export async function queryAllLocalFonts(): Promise<LocalFontQueryResult> {
	if (typeof window === 'undefined') {
		return { fonts: [], status: 'unsupported', message: 'Browser environment required.' };
	}

	const win = window as unknown as {
		queryLocalFonts?: () => Promise<LocalFontDataLike[]>;
	};

	if (typeof win.queryLocalFonts !== 'function') {
		return {
			fonts: [],
			status: 'unsupported',
			message:
				'Full OS font enumeration requires Chrome/Edge. Showing auto-detected coding fonts (or type any installed font name below).'
		};
	}

	try {
		const rawList = await win.queryLocalFonts();
		if (!Array.isArray(rawList) || rawList.length === 0) {
			return {
				fonts: [],
				status: 'empty',
				message: 'No local fonts returned. Permission may have been dismissed.'
			};
		}

		const fonts = cacheLocalFontHandles(rawList);
		return { fonts, status: 'ok' };
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		const denied = /permission|notallowed|denied/i.test(msg);
		return {
			fonts: [],
			status: denied ? 'denied' : 'unsupported',
			message: denied
				? 'Local font access permission was denied. Showing auto-detected coding fonts instead.'
				: 'Unable to query system fonts in this browser.'
		};
	}
}
