export interface CodeTheme {
	id: string;
	name: string;
	isDark: boolean;
	bg: string;
	gutterBg: string;
	fg: string;
	muted: string;
	activeLineNum: string;
	activeLineBg: string;
	border: string;
	cursor: string;
	selection: string;
	keyword: string;
	string: string;
	comment: string;
	number: string;
	fn: string;
	type: string;
	attr: string;
	variable: string;
	operator: string;
	regexp: string;
	symbol: string;
}

export const DEFAULT_CODE_THEME_ID = 'jellyfish';

export const CODE_THEMES: readonly CodeTheme[] = [
	{
		// Canonical palette from github.com/pawelborkar/jellyfish (packages/core/palette.json)
		id: 'jellyfish',
		name: 'JellyFish (Default)',
		isDark: true,
		bg: '#00002c',
		gutterBg: '#0a0025',
		fg: '#ffffff',
		muted: '#9b9b9b',
		activeLineNum: '#ffffffd9',
		activeLineBg: 'rgba(255, 0, 128, 0.08)',
		border: '#28002b',
		cursor: '#00f7ff',
		selection: 'rgba(255, 0, 136, 0.36)',
		keyword: '#ff0062',
		string: '#eeff00',
		comment: '#838383',
		number: '#ff7e34',
		fn: '#00ffff',
		type: '#FFCB6B',
		attr: '#00fff2',
		variable: '#EEFFFF',
		operator: '#ffffff',
		regexp: '#89DDFF',
		symbol: '#C792EA'
	},
	{
		id: 'tokyo-night',
		name: 'Tokyo Night',
		isDark: true,
		bg: '#1a1b26',
		gutterBg: '#16161e',
		fg: '#c0caf5',
		muted: '#565f89',
		activeLineNum: '#a9b1d6',
		activeLineBg: 'rgba(122, 162, 247, 0.08)',
		border: '#292e42',
		cursor: '#7aa2f7',
		selection: 'rgba(51, 70, 124, 0.55)',
		keyword: '#bb9af7',
		string: '#9ece6a',
		comment: '#565f89',
		number: '#ff9e64',
		fn: '#7aa2f7',
		type: '#2ac3de',
		attr: '#73daca',
		variable: '#c0caf5',
		operator: '#89ddff',
		regexp: '#b4f9f8',
		symbol: '#f7768e'
	},
	{
		id: 'catppuccin-mocha',
		name: 'Catppuccin Mocha',
		isDark: true,
		bg: '#1e1e2e',
		gutterBg: '#181825',
		fg: '#cdd6f4',
		muted: '#6c7086',
		activeLineNum: '#b4befe',
		activeLineBg: 'rgba(203, 166, 247, 0.07)',
		border: '#313244',
		cursor: '#f5e0dc',
		selection: 'rgba(88, 91, 112, 0.45)',
		keyword: '#cba6f7',
		string: '#a6e3a1',
		comment: '#6c7086',
		number: '#fab387',
		fn: '#89b4fa',
		type: '#f9e2af',
		attr: '#94e2d5',
		variable: '#cdd6f4',
		operator: '#89dceb',
		regexp: '#f5c2e7',
		symbol: '#f38ba8'
	},
	{
		id: 'dracula',
		name: 'Dracula',
		isDark: true,
		bg: '#282a36',
		gutterBg: '#21222c',
		fg: '#f8f8f2',
		muted: '#6272a4',
		activeLineNum: '#f8f8f2',
		activeLineBg: 'rgba(68, 71, 90, 0.45)',
		border: '#44475a',
		cursor: '#f8f8f2',
		selection: 'rgba(68, 71, 90, 0.75)',
		keyword: '#ff79c6',
		string: '#f1fa8c',
		comment: '#6272a4',
		number: '#bd93f9',
		fn: '#50fa7b',
		type: '#8be9fd',
		attr: '#50fa7b',
		variable: '#f8f8f2',
		operator: '#ff79c6',
		regexp: '#ffb86c',
		symbol: '#bd93f9'
	},
	{
		id: 'one-dark',
		name: 'One Dark Pro',
		isDark: true,
		bg: '#282c34',
		gutterBg: '#21252b',
		fg: '#abb2bf',
		muted: '#5c6370',
		activeLineNum: '#abb2bf',
		activeLineBg: 'rgba(171, 178, 191, 0.07)',
		border: '#3e4451',
		cursor: '#528bff',
		selection: 'rgba(62, 68, 81, 0.65)',
		keyword: '#c678dd',
		string: '#98c379',
		comment: '#5c6370',
		number: '#d19a66',
		fn: '#61afef',
		type: '#e5c07b',
		attr: '#d19a66',
		variable: '#e06c75',
		operator: '#56b6c2',
		regexp: '#56b6c2',
		symbol: '#61afef'
	},
	{
		id: 'github-dark',
		name: 'GitHub Dark',
		isDark: true,
		bg: '#0d1117',
		gutterBg: '#090c10',
		fg: '#e6edf3',
		muted: '#6e7681',
		activeLineNum: '#e6edf3',
		activeLineBg: 'rgba(110, 118, 129, 0.12)',
		border: '#30363d',
		cursor: '#58a6ff',
		selection: 'rgba(56, 139, 253, 0.3)',
		keyword: '#ff7b72',
		string: '#a5d6ff',
		comment: '#8b949e',
		number: '#79c0ff',
		fn: '#d2a8ff',
		type: '#ffa657',
		attr: '#79c0ff',
		variable: '#e6edf3',
		operator: '#ff7b72',
		regexp: '#7ee787',
		symbol: '#d2a8ff'
	},
	{
		id: 'nord',
		name: 'Nord',
		isDark: true,
		bg: '#2e3440',
		gutterBg: '#272c36',
		fg: '#d8dee9',
		muted: '#616e88',
		activeLineNum: '#eceff4',
		activeLineBg: 'rgba(136, 192, 208, 0.08)',
		border: '#3b4252',
		cursor: '#88c0d0',
		selection: 'rgba(76, 86, 106, 0.6)',
		keyword: '#81a1c1',
		string: '#a3be8c',
		comment: '#616e88',
		number: '#b48ead',
		fn: '#88c0d0',
		type: '#ebcb8b',
		attr: '#8fbcbb',
		variable: '#d8dee9',
		operator: '#81a1c1',
		regexp: '#ebcb8b',
		symbol: '#b48ead'
	},
	{
		id: 'gruvbox-dark',
		name: 'Gruvbox Dark',
		isDark: true,
		bg: '#282828',
		gutterBg: '#1d2021',
		fg: '#ebdbb2',
		muted: '#928374',
		activeLineNum: '#fabd2f',
		activeLineBg: 'rgba(235, 219, 178, 0.06)',
		border: '#3c3836',
		cursor: '#fe8019',
		selection: 'rgba(80, 73, 69, 0.7)',
		keyword: '#fb4934',
		string: '#b8bb26',
		comment: '#928374',
		number: '#d3869b',
		fn: '#8ec07c',
		type: '#fabd2f',
		attr: '#fe8019',
		variable: '#ebdbb2',
		operator: '#fe8019',
		regexp: '#8ec07c',
		symbol: '#d3869b'
	},
	{
		id: 'monokai',
		name: 'Monokai Pro',
		isDark: true,
		bg: '#2d2a2e',
		gutterBg: '#221f22',
		fg: '#fcfcfa',
		muted: '#727072',
		activeLineNum: '#ffd866',
		activeLineBg: 'rgba(255, 255, 255, 0.05)',
		border: '#403e41',
		cursor: '#fcfcfa',
		selection: 'rgba(91, 89, 92, 0.6)',
		keyword: '#ff6188',
		string: '#ffd866',
		comment: '#727072',
		number: '#ab9df2',
		fn: '#a9dc76',
		type: '#78dce8',
		attr: '#a9dc76',
		variable: '#fcfcfa',
		operator: '#ff6188',
		regexp: '#fc9867',
		symbol: '#ab9df2'
	},
	{
		id: 'github-light',
		name: 'GitHub Light',
		isDark: false,
		bg: '#ffffff',
		gutterBg: '#f6f8fa',
		fg: '#24292f',
		muted: '#6e7781',
		activeLineNum: '#24292f',
		activeLineBg: 'rgba(9, 105, 218, 0.06)',
		border: '#d0d7de',
		cursor: '#0969da',
		selection: 'rgba(9, 105, 218, 0.2)',
		keyword: '#cf222e',
		string: '#0a3069',
		comment: '#6e7781',
		number: '#0550ae',
		fn: '#8250df',
		type: '#953800',
		attr: '#0550ae',
		variable: '#24292f',
		operator: '#cf222e',
		regexp: '#116329',
		symbol: '#8250df'
	}
] as const;

const THEME_MAP = new Map<string, CodeTheme>(CODE_THEMES.map((t) => [t.id, t]));

export function getCodeTheme(id?: string | null): CodeTheme {
	if (!id) return CODE_THEMES[0];
	return THEME_MAP.get(id) ?? CODE_THEMES[0];
}

export function themeToCssVars(theme: CodeTheme): string {
	return [
		`--ed-bg:${theme.bg}`,
		`--ed-gutter-bg:${theme.gutterBg}`,
		`--ed-fg:${theme.fg}`,
		`--ed-muted:${theme.muted}`,
		`--ed-active-ln:${theme.activeLineNum}`,
		`--ed-active-bg:${theme.activeLineBg}`,
		`--ed-border:${theme.border}`,
		`--ed-cursor:${theme.cursor}`,
		`--ed-selection:${theme.selection}`,
		`--ed-keyword:${theme.keyword}`,
		`--ed-string:${theme.string}`,
		`--ed-comment:${theme.comment}`,
		`--ed-number:${theme.number}`,
		`--ed-fn:${theme.fn}`,
		`--ed-type:${theme.type}`,
		`--ed-attr:${theme.attr}`,
		`--ed-variable:${theme.variable}`,
		`--ed-operator:${theme.operator}`,
		`--ed-regexp:${theme.regexp}`,
		`--ed-symbol:${theme.symbol}`
	].join(';');
}
