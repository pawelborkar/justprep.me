import { describe, expect, it } from 'vitest';
import {
	CURATED_CODING_FONTS,
	DEFAULT_CODE_FONT_ID,
	buildFontStack,
	ensureLocalFontLoaded,
	formatFontLabel,
	queryAllLocalFonts,
	sanitizeFontFamily
} from './fonts';

describe('code editor local font helpers', () => {
	it('sanitizes font family names against CSS injection and builds safe stacks', () => {
		expect(sanitizeFontFamily('  JetBrains Mono  ')).toBe('JetBrains Mono');
		expect(sanitizeFontFamily('Fira Code"; } body { display:none')).toBe(
			'Fira Code body display:none'
		);
		expect(buildFontStack(DEFAULT_CODE_FONT_ID)).toBe('var(--os-font-mono)');
		expect(buildFontStack('JetBrains Mono')).toBe('"JetBrains Mono", var(--os-font-mono)');
		expect(formatFontLabel('system')).toBe('System Mono');
		expect(formatFontLabel('Cascadia Code')).toBe('Cascadia Code');
	});

	it('keeps curated coding font list deduplicated', () => {
		const lower = CURATED_CODING_FONTS.map((f) => f.toLowerCase());
		expect(new Set(lower).size).toBe(CURATED_CODING_FONTS.length);
	});

	it('returns an unsupported status cleanly outside a browser with queryLocalFonts', async () => {
		const res = await queryAllLocalFonts();
		expect(res.status).toBe('unsupported');
		expect(res.fonts).toEqual([]);
		expect(await ensureLocalFontLoaded('JetBrains Mono')).toBe(false);
	});
});
