import { describe, expect, it } from 'vitest';
import {
	CODE_THEMES,
	DEFAULT_CODE_THEME_ID,
	getCodeTheme,
	themeToCssVars
} from './themes';

describe('editor themes', () => {
	it('provides 10 popular themes with JellyFish as the default canonical palette', () => {
		expect(CODE_THEMES).toHaveLength(10);
		expect(DEFAULT_CODE_THEME_ID).toBe('jellyfish');

		const jellyfish = getCodeTheme();
		expect(jellyfish.id).toBe('jellyfish');
		expect(jellyfish.bg).toBe('#00002c');
		expect(jellyfish.gutterBg).toBe('#0a0025');
		expect(jellyfish.cursor).toBe('#00f7ff');
		expect(jellyfish.keyword).toBe('#ff0062');
		expect(jellyfish.fn).toBe('#00ffff');
		expect(jellyfish.string).toBe('#eeff00');
		expect(jellyfish.number).toBe('#ff7e34');

		expect(getCodeTheme('unknown-theme').id).toBe('jellyfish');
		expect(getCodeTheme('github-light').isDark).toBe(false);
	});

	it('serializes all theme CSS custom properties cleanly', () => {
		const vars = themeToCssVars(getCodeTheme('tokyo-night'));
		expect(vars).toContain('--ed-bg:#1a1b26');
		expect(vars).toContain('--ed-keyword:#bb9af7');
		expect(vars).toContain('--ed-cursor:#7aa2f7');
	});
});
