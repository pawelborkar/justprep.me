export type VimMode = 'normal' | 'insert' | 'visual' | 'visual-line';

export type VimOperator = '' | 'd' | 'c' | 'y' | '>' | '<' | 'gu' | 'gU';
export type VimPrefix = '' | 'g' | 'f' | 'F' | 't' | 'T' | 'r' | 'i' | 'a' | 'm' | "'" | '`' | '"' | 'q' | '@';

export interface VimRegister {
	text: string;
	linewise: boolean;
}

export interface VimSearchState {
	pattern: string;
	backward: boolean;
	active: boolean;
}

export interface VimCmdlineState {
	kind: ':' | '/' | '?';
	text: string;
}

export interface VimLastEdit {
	kind: 'command' | 'insert';
	keys: VimKeyInput[];
	deletedBefore?: number;
	insertedText?: string;
}

export interface VimState {
	mode: VimMode;
	count: string;
	operator: VimOperator;
	pendingPrefix: VimPrefix;
	pendingRegister: string;
	visualAnchor: number;
	visualHead: number;
	preferredCol: number | null;
	register: VimRegister;
	namedRegisters: Record<string, VimRegister>;
	marks: Record<string, number>;
	jumpList: number[];
	jumpIndex: number;
	lastFind: { kind: 'f' | 'F' | 't' | 'T'; ch: string } | null;
	lastSearch: VimSearchState | null;
	recordingMacro: string | null;
	macroBuffer: VimKeyInput[];
	macros: Record<string, VimKeyInput[]>;
	lastMacro: string | null;
	lastEdit: VimLastEdit | null;
	cmdline: VimCmdlineState | null;
	statusMsg: string | null;
}

export interface VimKeyInput {
	key: string;
	ctrlKey?: boolean;
	metaKey?: boolean;
	altKey?: boolean;
	shiftKey?: boolean;
}

export interface VimCommandResult {
	handled: boolean;
	state: VimState;
	nextText?: string;
	selectionStart: number;
	selectionEnd: number;
	undo?: boolean;
	redo?: boolean;
	yanked?: string;
	enteredInsertWithKeys?: VimKeyInput[];
	replayMacro?: string;
	replayLastEdit?: boolean;
	centerScroll?: boolean;
	jumpDelta?: number;
}

export interface ExCommandOutcome {
	handled: boolean;
	nextText?: string;
	selectionStart?: number;
	selectionEnd?: number;
	saveRequested?: boolean;
	closeRequested?: boolean;
	runRequested?: boolean;
	clearSearchHighlight?: boolean;
	setWrap?: boolean;
	statusMsg: string;
}

export function createVimState(): VimState {
	return {
		mode: 'normal',
		count: '',
		operator: '',
		pendingPrefix: '',
		pendingRegister: '',
		visualAnchor: 0,
		visualHead: 0,
		preferredCol: null,
		register: { text: '', linewise: false },
		namedRegisters: {},
		marks: {},
		jumpList: [],
		jumpIndex: 0,
		lastFind: null,
		lastSearch: null,
		recordingMacro: null,
		macroBuffer: [],
		macros: {},
		lastMacro: null,
		lastEdit: null,
		cmdline: null,
		statusMsg: null
	};
}

export function getVimStatusBadge(state: VimState): {
	modeLabel: string;
	pendingLabel: string;
} {
	const modeLabel =
		state.mode === 'insert'
			? 'INSERT'
			: state.mode === 'visual'
				? 'VISUAL'
				: state.mode === 'visual-line'
					? 'V-LINE'
					: 'NORMAL';
	const reg = state.pendingRegister ? `"${state.pendingRegister}` : '';
	const rec = state.recordingMacro ? `rec @${state.recordingMacro} ` : '';
	const pendingLabel = `${rec}${reg}${state.count}${state.operator}${state.pendingPrefix}`.trim();
	return { modeLabel, pendingLabel };
}

function getLineBounds(text: string, pos: number): { start: number; end: number } {
	const clamped = Math.max(0, Math.min(pos, text.length));
	const prevNl = text.lastIndexOf('\n', Math.max(0, clamped - 1));
	const start = prevNl === -1 ? 0 : prevNl + 1;
	const nextNl = text.indexOf('\n', clamped);
	const end = nextNl === -1 ? text.length : nextNl;
	return { start, end };
}

export function clampNormalCursor(text: string, pos: number): number {
	const { start, end } = getLineBounds(text, pos);
	if (end === start) return start;
	return Math.max(start, Math.min(pos, end - 1));
}

function firstNonWhitespaceOnLine(text: string, lineStart: number, lineEnd: number): number {
	let i = lineStart;
	while (i < lineEnd && (text[i] === ' ' || text[i] === '\t')) i++;
	return i < lineEnd ? i : Math.max(lineStart, lineEnd - 1);
}

function offsetToLineStart(text: string, lineIndexZeroBased: number): number {
	const lines = text.split('\n');
	const clamped = Math.max(0, Math.min(lineIndexZeroBased, lines.length - 1));
	let offset = 0;
	for (let i = 0; i < clamped; i++) offset += lines[i].length + 1;
	return offset;
}

function moveVertical(
	text: string,
	pos: number,
	deltaLines: number,
	preferredCol: number | null
): { pos: number; preferredCol: number } {
	const curBounds = getLineBounds(text, pos);
	const col = preferredCol ?? pos - curBounds.start;
	let targetStart = curBounds.start;
	let targetEnd = curBounds.end;

	if (deltaLines > 0) {
		for (let i = 0; i < deltaLines; i++) {
			if (targetEnd >= text.length) break;
			const nextBounds = getLineBounds(text, targetEnd + 1);
			targetStart = nextBounds.start;
			targetEnd = nextBounds.end;
		}
	} else if (deltaLines < 0) {
		for (let i = 0; i < -deltaLines; i++) {
			if (targetStart <= 0) break;
			const prevBounds = getLineBounds(text, targetStart - 1);
			targetStart = prevBounds.start;
			targetEnd = prevBounds.end;
		}
	}

	const maxCol = Math.max(0, targetEnd - targetStart - 1);
	return {
		pos: targetStart + Math.min(col, maxCol),
		preferredCol: col
	};
}

function charClass(ch: string): 'ws' | 'word' | 'punct' {
	if (!ch || /\s/.test(ch)) return 'ws';
	if (/[A-Za-z0-9_]/.test(ch)) return 'word';
	return 'punct';
}

function moveWordForward(text: string, pos: number, bigWord: boolean): number {
	let i = pos;
	const len = text.length;
	if (i >= len) return len;

	if (bigWord) {
		while (i < len && !/\s/.test(text[i])) i++;
		while (i < len && /\s/.test(text[i])) i++;
		return Math.min(i, Math.max(0, len - 1));
	}

	const startCls = charClass(text[i]);
	if (startCls !== 'ws') {
		while (i < len && charClass(text[i]) === startCls) i++;
	}
	while (i < len && charClass(text[i]) === 'ws') i++;
	return i < len ? i : Math.max(0, len - 1);
}

function moveWordEnd(text: string, pos: number, bigWord: boolean): number {
	let i = pos + 1;
	const len = text.length;
	if (i >= len) return Math.max(0, len - 1);

	while (i < len && /\s/.test(text[i])) i++;
	if (i >= len) return Math.max(0, len - 1);

	if (bigWord) {
		while (i + 1 < len && !/\s/.test(text[i + 1])) i++;
		return i;
	}

	const cls = charClass(text[i]);
	while (i + 1 < len && charClass(text[i + 1]) === cls) i++;
	return i;
}

function moveWordBackward(text: string, pos: number, bigWord: boolean): number {
	let i = pos - 1;
	if (i <= 0) return 0;

	while (i > 0 && /\s/.test(text[i])) i--;
	if (i <= 0) return 0;

	if (bigWord) {
		while (i > 0 && !/\s/.test(text[i - 1])) i--;
		return i;
	}

	const cls = charClass(text[i]);
	while (i > 0 && charClass(text[i - 1]) === cls) i--;
	return i;
}

function findMatchingBracket(text: string, pos: number): number | null {
	const pairs: Record<string, string> = {
		'(': ')',
		'[': ']',
		'{': '}',
		')': '(',
		']': '[',
		'}': '{'
	};
	const forward = new Set(['(', '[', '{']);
	const { end } = getLineBounds(text, pos);
	let start = pos;
	while (start < end && !pairs[text[start]]) start++;
	if (start >= end || !pairs[text[start]]) return null;

	const openCh = text[start];
	const closeCh = pairs[openCh];
	const step = forward.has(openCh) ? 1 : -1;
	let depth = 0;

	for (let i = start; i >= 0 && i < text.length; i += step) {
		if (text[i] === openCh) depth++;
		else if (text[i] === closeCh) {
			depth--;
			if (depth === 0) return i;
		}
	}
	return null;
}

function findCharOnLine(
	text: string,
	pos: number,
	kind: 'f' | 'F' | 't' | 'T',
	ch: string,
	count: number
): number | null {
	const { start, end } = getLineBounds(text, pos);
	let remaining = count;
	if (kind === 'f' || kind === 't') {
		for (let i = pos + 1; i < end; i++) {
			if (text[i] === ch) {
				remaining--;
				if (remaining === 0) return kind === 't' ? Math.max(pos, i - 1) : i;
			}
		}
	} else {
		for (let i = pos - 1; i >= start; i--) {
			if (text[i] === ch) {
				remaining--;
				if (remaining === 0) return kind === 'T' ? Math.min(pos, i + 1) : i;
			}
		}
	}
	return null;
}

function moveParagraph(text: string, pos: number, forward: boolean, count: number): number {
	const lines = text.split('\n');
	const curLine = text.slice(0, pos).split('\n').length - 1;
	let idx = curLine;

	for (let c = 0; c < count; c++) {
		if (forward) {
			while (idx < lines.length - 1 && lines[idx].trim() === '') idx++;
			while (idx < lines.length - 1 && lines[idx].trim() !== '') idx++;
		} else {
			while (idx > 0 && lines[idx].trim() === '') idx--;
			while (idx > 0 && lines[idx].trim() !== '') idx--;
		}
	}

	return offsetToLineStart(text, idx);
}

function resolveTextObject(
	text: string,
	pos: number,
	modifier: 'i' | 'a',
	obj: string
): { start: number; end: number } | null {
	if (obj === 'w') {
		if (!text.length) return null;
		const cls = charClass(text[pos] ?? '');
		let start = pos;
		let end = pos + 1;
		while (start > 0 && charClass(text[start - 1]) === cls) start--;
		while (end < text.length && charClass(text[end]) === cls) end++;
		if (modifier === 'a') {
			while (end < text.length && (text[end] === ' ' || text[end] === '\t')) end++;
		}
		return { start, end };
	}

	if (obj === '"' || obj === "'" || obj === '`') {
		const { start: lineStart, end: lineEnd } = getLineBounds(text, pos);
		let left = text.lastIndexOf(obj, pos);
		if (left < lineStart) left = text.indexOf(obj, pos);
		if (left === -1 || left >= lineEnd) return null;
		const right = text.indexOf(obj, left + 1);
		if (right === -1 || right >= lineEnd) return null;
		return modifier === 'i'
			? { start: left + 1, end: right }
			: { start: left, end: right + 1 };
	}

	const bracketPairs: Record<string, [string, string]> = {
		'(': ['(', ')'],
		')': ['(', ')'],
		b: ['(', ')'],
		'[': ['[', ']'],
		']': ['[', ']'],
		'{': ['{', '}'],
		'}': ['{', '}'],
		B: ['{', '}']
	};
	const pair = bracketPairs[obj];
	if (!pair) return null;

	const [openCh, closeCh] = pair;
	let depth = 0;
	let left = -1;
	for (let i = pos; i >= 0; i--) {
		if (text[i] === closeCh && i !== pos) depth++;
		else if (text[i] === openCh) {
			if (depth === 0) {
				left = i;
				break;
			}
			depth--;
		}
	}
	if (left === -1) return null;

	depth = 0;
	let right = -1;
	for (let i = left + 1; i < text.length; i++) {
		if (text[i] === openCh) depth++;
		else if (text[i] === closeCh) {
			if (depth === 0) {
				right = i;
				break;
			}
			depth--;
		}
	}
	if (right === -1) return null;

	return modifier === 'i'
		? { start: left + 1, end: right }
		: { start: left, end: right + 1 };
}

function getVisualSelectionRange(
	text: string,
	mode: VimMode,
	anchor: number,
	head: number
): { start: number; end: number } {
	if (mode === 'visual-line') {
		const lo = Math.min(anchor, head);
		const hi = Math.max(anchor, head);
		const loBounds = getLineBounds(text, lo);
		const hiBounds = getLineBounds(text, hi);
		const endWithNl = hiBounds.end < text.length ? hiBounds.end + 1 : hiBounds.end;
		return { start: loBounds.start, end: endWithNl };
	}
	const lo = Math.min(anchor, head);
	const hi = Math.max(anchor, head);
	return { start: lo, end: Math.min(text.length, hi + 1) };
}

function getLineRangeForCount(
	text: string,
	pos: number,
	count: number
): { start: number; end: number; includesTrailingNl: boolean } {
	const first = getLineBounds(text, pos);
	let end = first.end;
	for (let i = 1; i < count; i++) {
		if (end >= text.length) break;
		end = getLineBounds(text, end + 1).end;
	}
	if (end < text.length) {
		return { start: first.start, end: end + 1, includesTrailingNl: true };
	}
	if (first.start > 0) {
		return { start: first.start - 1, end, includesTrailingNl: false };
	}
	return { start: first.start, end, includesTrailingNl: false };
}

function indentLineRange(
	text: string,
	startPos: number,
	endPos: number,
	indentUnit: string,
	outdent: boolean
): { nextText: string; cursor: number } {
	const blockStart = getLineBounds(text, Math.min(startPos, endPos)).start;
	const blockEnd = getLineBounds(text, Math.max(startPos, endPos)).end;
	const lines = text.slice(blockStart, blockEnd).split('\n');
	const updated = lines.map((line) => {
		if (!outdent) return line.length ? `${indentUnit}${line}` : line;
		if (line.startsWith(indentUnit)) return line.slice(indentUnit.length);
		if (line.startsWith('\t')) return line.slice(1);
		const m = line.match(/^ +/);
		return m ? line.slice(Math.min(m[0].length, indentUnit.length)) : line;
	});
	const nextText = `${text.slice(0, blockStart)}${updated.join('\n')}${text.slice(blockEnd)}`;
	const lineStart = getLineBounds(nextText, blockStart).start;
	return {
		nextText,
		cursor: firstNonWhitespaceOnLine(nextText, lineStart, getLineBounds(nextText, lineStart).end)
	};
}

function pushJump(state: VimState, fromPos: number): Pick<VimState, 'jumpList' | 'jumpIndex'> {
	const base =
		state.jumpIndex < state.jumpList.length
			? state.jumpList.slice(0, state.jumpIndex)
			: [...state.jumpList];
	if (base[base.length - 1] !== fromPos) {
		base.push(fromPos);
		if (base.length > 60) base.shift();
	}
	return {
		jumpList: base,
		jumpIndex: base.length
	};
}

function writeRegister(
	state: VimState,
	regName: string,
	reg: VimRegister
): Pick<VimState, 'register' | 'namedRegisters'> {
	if (regName === '_') {
		return { register: state.register, namedRegisters: state.namedRegisters };
	}
	if (/^[a-z]$/.test(regName)) {
		return {
			register: reg,
			namedRegisters: { ...state.namedRegisters, [regName]: reg }
		};
	}
	if (/^[A-Z]$/.test(regName)) {
		const lower = regName.toLowerCase();
		const prev = state.namedRegisters[lower] ?? { text: '', linewise: reg.linewise };
		const combined: VimRegister = {
			text: `${prev.text}${reg.text}`,
			linewise: reg.linewise || prev.linewise
		};
		return {
			register: combined,
			namedRegisters: { ...state.namedRegisters, [lower]: combined }
		};
	}
	return { register: reg, namedRegisters: state.namedRegisters };
}

function readRegister(state: VimState, regName: string): VimRegister {
	if (!regName || regName === '"' || regName === '+' || regName === '*') {
		return state.register;
	}
	const lower = regName.toLowerCase();
	return state.namedRegisters[lower] ?? { text: '', linewise: false };
}

function applyOperatorRange(
	text: string,
	state: VimState,
	op: VimOperator,
	rangeStart: number,
	rangeEnd: number,
	linewise: boolean,
	indentUnit: string,
	commandKeys?: VimKeyInput[]
): VimCommandResult {
	const start = Math.max(0, Math.min(rangeStart, rangeEnd));
	const end = Math.min(text.length, Math.max(rangeStart, rangeEnd));
	const regName = state.pendingRegister;
	const clearedState: VimState = {
		...state,
		count: '',
		operator: '',
		pendingPrefix: '',
		pendingRegister: '',
		preferredCol: null,
		statusMsg: null
	};

	if (op === '>' || op === '<') {
		const { nextText, cursor } = indentLineRange(
			text,
			start,
			Math.max(start, end - 1),
			indentUnit,
			op === '<'
		);
		return {
			handled: true,
			state: {
				...clearedState,
				mode: 'normal',
				lastEdit: commandKeys ? { kind: 'command', keys: commandKeys } : state.lastEdit
			},
			nextText,
			selectionStart: cursor,
			selectionEnd: cursor
		};
	}

	if (op === 'gu' || op === 'gU') {
		const transformed =
			op === 'gu' ? text.slice(start, end).toLowerCase() : text.slice(start, end).toUpperCase();
		const nextText = `${text.slice(0, start)}${transformed}${text.slice(end)}`;
		const cursor = clampNormalCursor(nextText, start);
		return {
			handled: true,
			state: {
				...clearedState,
				mode: 'normal',
				lastEdit: commandKeys ? { kind: 'command', keys: commandKeys } : state.lastEdit
			},
			nextText,
			selectionStart: cursor,
			selectionEnd: cursor
		};
	}

	const sliced = text.slice(start, end);
	const nextRegValue: VimRegister = { text: sliced, linewise };
	const regs = writeRegister(state, regName, nextRegValue);
	const shouldCopyClipboard = regName !== '_';

	if (op === 'y') {
		const cursor = clampNormalCursor(text, start);
		return {
			handled: true,
			state: { ...clearedState, mode: 'normal', ...regs },
			selectionStart: cursor,
			selectionEnd: cursor,
			...(shouldCopyClipboard ? { yanked: sliced } : {})
		};
	}

	if (op === 'c' && linewise) {
		const bounds = getLineBounds(text, start);
		const indent = text.slice(bounds.start, bounds.end).match(/^[ \t]*/)?.[0] ?? '';
		const replaceEnd = text[end - 1] === '\n' ? end - 1 : end;
		const nextText = `${text.slice(0, start)}${indent}${text.slice(replaceEnd)}`;
		const caret = start + indent.length;
		return {
			handled: true,
			state: { ...clearedState, mode: 'insert', ...regs },
			nextText,
			selectionStart: caret,
			selectionEnd: caret,
			enteredInsertWithKeys: commandKeys,
			...(shouldCopyClipboard ? { yanked: sliced } : {})
		};
	}

	const nextText = `${text.slice(0, start)}${text.slice(end)}`;
	if (op === 'c') {
		return {
			handled: true,
			state: { ...clearedState, mode: 'insert', ...regs },
			nextText,
			selectionStart: start,
			selectionEnd: start,
			enteredInsertWithKeys: commandKeys,
			...(shouldCopyClipboard ? { yanked: sliced } : {})
		};
	}

	const cursor = clampNormalCursor(nextText, start);
	return {
		handled: true,
		state: {
			...clearedState,
			mode: 'normal',
			...regs,
			lastEdit: commandKeys ? { kind: 'command', keys: commandKeys } : state.lastEdit
		},
		nextText,
		selectionStart: cursor,
		selectionEnd: cursor,
		...(shouldCopyClipboard ? { yanked: sliced } : {})
	};
}

export function findSearchMatches(
	text: string,
	pattern: string,
	caseSensitive = false
): Array<{ start: number; end: number }> {
	if (!pattern) return [];
	const matches: Array<{ start: number; end: number }> = [];
	if (pattern.startsWith('\\b') && pattern.endsWith('\\b') && pattern.length > 4) {
		const word = pattern.slice(2, -2).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		const re = new RegExp(`\\b${word}\\b`, 'g');
		for (const m of text.matchAll(re)) {
			if (m.index !== undefined && m[0].length > 0) {
				matches.push({ start: m.index, end: m.index + m[0].length });
			}
		}
		return matches;
	}

	const hay = caseSensitive ? text : text.toLowerCase();
	const needle = caseSensitive ? pattern : pattern.toLowerCase();
	let idx = 0;
	while (idx <= hay.length) {
		const found = hay.indexOf(needle, idx);
		if (found === -1) break;
		matches.push({ start: found, end: found + needle.length });
		idx = found + Math.max(1, needle.length);
		if (matches.length >= 500) break;
	}
	return matches;
}

export function jumpToSearchMatch(
	text: string,
	cursor: number,
	pattern: string,
	backward: boolean,
	count = 1
): { pos: number; matchIndex: number; total: number } | null {
	const matches = findSearchMatches(text, pattern);
	if (matches.length === 0) return null;

	let idx = -1;
	if (!backward) {
		idx = matches.findIndex((m) => m.start > cursor);
		if (idx === -1) idx = 0;
		idx = (idx + count - 1) % matches.length;
	} else {
		for (let i = matches.length - 1; i >= 0; i--) {
			if (matches[i].start < cursor) {
				idx = i;
				break;
			}
		}
		if (idx === -1) idx = matches.length - 1;
		idx = ((idx - (count - 1)) % matches.length + matches.length) % matches.length;
	}

	return {
		pos: matches[idx].start,
		matchIndex: idx + 1,
		total: matches.length
	};
}

function wordUnderCursor(text: string, pos: number): string | null {
	if (!text.length) return null;
	const p = clampNormalCursor(text, pos);
	if (!/[A-Za-z0-9_]/.test(text[p] ?? '')) return null;
	let start = p;
	let end = p + 1;
	while (start > 0 && /[A-Za-z0-9_]/.test(text[start - 1])) start--;
	while (end < text.length && /[A-Za-z0-9_]/.test(text[end])) end++;
	return text.slice(start, end);
}

function adjustNumberOnLine(
	text: string,
	pos: number,
	delta: number
): { nextText: string; cursor: number } | null {
	const { start, end } = getLineBounds(text, pos);
	const line = text.slice(start, end);
	const col = pos - start;
	const re = /-?\d+/g;
	for (const m of line.matchAll(re)) {
		if (m.index === undefined) continue;
		const mStart = m.index;
		const mEnd = mStart + m[0].length;
		if (mEnd > col || (col >= mStart && col < mEnd)) {
			const val = Number.parseInt(m[0], 10);
			if (!Number.isFinite(val)) continue;
			const nextNum = String(val + delta);
			const absStart = start + mStart;
			const absEnd = start + mEnd;
			const nextText = `${text.slice(0, absStart)}${nextNum}${text.slice(absEnd)}`;
			return {
				nextText,
				cursor: Math.max(absStart, absStart + nextNum.length - 1)
			};
		}
	}
	return null;
}

export function executeExCommand(
	rawCommand: string,
	text: string,
	cursor: number
): ExCommandOutcome {
	const cmd = rawCommand.trim();
	if (!cmd) return { handled: false, statusMsg: '' };

	if (/^\d+$/.test(cmd)) {
		const lineNum = Math.max(1, Number.parseInt(cmd, 10));
		const lineStart = offsetToLineStart(text, lineNum - 1);
		const bounds = getLineBounds(text, lineStart);
		const target = firstNonWhitespaceOnLine(text, bounds.start, bounds.end);
		return {
			handled: true,
			selectionStart: target,
			selectionEnd: target,
			statusMsg: `Line ${lineNum}`
		};
	}

	if (cmd === 'w' || cmd === 'write') {
		return { handled: true, saveRequested: true, statusMsg: 'Saved' };
	}
	if (cmd === 'q' || cmd === 'quit' || cmd === 'q!') {
		return { handled: true, closeRequested: true, statusMsg: 'Closed' };
	}
	if (cmd === 'wq' || cmd === 'x') {
		return { handled: true, saveRequested: true, closeRequested: true, statusMsg: 'Saved & closed' };
	}
	if (cmd === 'run') {
		return { handled: true, runRequested: true, statusMsg: 'Running…' };
	}
	if (cmd === 'noh' || cmd === 'nohlsearch') {
		return { handled: true, clearSearchHighlight: true, statusMsg: 'Search highlight cleared' };
	}
	if (cmd === 'set wrap') {
		return { handled: true, setWrap: true, statusMsg: 'Wrap enabled' };
	}
	if (cmd === 'set nowrap') {
		return { handled: true, setWrap: false, statusMsg: 'Wrap disabled' };
	}

	// Substitution: :%s/pattern/replacement/[gi] or :s/pattern/replacement/[gi]
	const subMatch = cmd.match(/^(%?)s(.)([\s\S]*)$/);
	if (subMatch) {
		const globalScope = subMatch[1] === '%';
		const delim = subMatch[2];
		const rest = subMatch[3];
		const parts: string[] = [];
		let buf = '';
		for (let i = 0; i < rest.length; i++) {
			if (rest[i] === '\\' && rest[i + 1] === delim) {
				buf += delim;
				i++;
				continue;
			}
			if (rest[i] === delim && parts.length < 2) {
				parts.push(buf);
				buf = '';
				continue;
			}
			buf += rest[i];
		}
		parts.push(buf);

		if (parts.length < 2) {
			return { handled: true, statusMsg: 'Usage: :%s/find/replace/g' };
		}

		const [pattern, replacement, flagsRaw = ''] = parts;
		if (!pattern) {
			return { handled: true, statusMsg: 'Empty search pattern' };
		}
		const replaceAllInLine = flagsRaw.includes('g');
		const ignoreCase = flagsRaw.includes('i');
		let re: RegExp;
		try {
			re = new RegExp(pattern, `${replaceAllInLine || globalScope ? 'g' : ''}${ignoreCase ? 'i' : ''}`);
		} catch {
			return { handled: true, statusMsg: 'Invalid regex pattern' };
		}

		if (globalScope) {
			const lines = text.split('\n');
			let count = 0;
			const lineRe = new RegExp(pattern, `${replaceAllInLine ? 'g' : ''}${ignoreCase ? 'i' : ''}`);
			const updated = lines.map((line) =>
				line.replace(lineRe, () => {
					count++;
					return replacement;
				})
			);
			if (count === 0) {
				return { handled: true, statusMsg: `Pattern not found: ${pattern}` };
			}
			const nextText = updated.join('\n');
			const nextPos = clampNormalCursor(nextText, cursor);
			return {
				handled: true,
				nextText,
				selectionStart: nextPos,
				selectionEnd: nextPos,
				statusMsg: `${count} substitution${count === 1 ? '' : 's'}`
			};
		}

		const bounds = getLineBounds(text, cursor);
		const line = text.slice(bounds.start, bounds.end);
		let count = 0;
		const lineRe = new RegExp(pattern, `${replaceAllInLine ? 'g' : ''}${ignoreCase ? 'i' : ''}`);
		const nextLine = line.replace(lineRe, () => {
			count++;
			return replacement;
		});
		if (count === 0) {
			return { handled: true, statusMsg: `Pattern not found: ${pattern}` };
		}
		const nextText = `${text.slice(0, bounds.start)}${nextLine}${text.slice(bounds.end)}`;
		const nextPos = clampNormalCursor(nextText, bounds.start);
		return {
			handled: true,
			nextText,
			selectionStart: nextPos,
			selectionEnd: nextPos,
			statusMsg: `${count} substitution${count === 1 ? '' : 's'}`
		};
	}

	return { handled: true, statusMsg: `Not an editor command: ${cmd}` };
}

/**
 * Pure Vim key processor. Returns `{ handled: false }` when the key should fall through
 * to standard browser editing (e.g. printable characters in Insert mode).
 */
export function handleVimKey(
	text: string,
	selectionStart: number,
	selectionEnd: number,
	keyInput: VimKeyInput,
	state: VimState,
	indentUnit: string,
	options: { isReplay?: boolean } = {}
): VimCommandResult {
	const { key, ctrlKey = false, metaKey = false, altKey = false } = keyInput;

	if (metaKey || altKey) {
		return { handled: false, state, selectionStart, selectionEnd };
	}

	const isEscape = key === 'Escape' || (ctrlKey && key === '[');

	if (state.mode === 'insert') {
		if (isEscape) {
			const left =
				selectionStart > getLineBounds(text, selectionStart).start
					? selectionStart - 1
					: selectionStart;
			const cursor = clampNormalCursor(text, left);
			return {
				handled: true,
				state: {
					...state,
					mode: 'normal',
					count: '',
					operator: '',
					pendingPrefix: '',
					pendingRegister: '',
					preferredCol: null
				},
				selectionStart: cursor,
				selectionEnd: cursor
			};
		}
		return { handled: false, state, selectionStart, selectionEnd };
	}

	if (key === 'Shift' || key === 'Control' || key === 'Meta' || key === 'Alt') {
		return { handled: true, state, selectionStart, selectionEnd };
	}

	const cursor =
		state.mode === 'visual' || state.mode === 'visual-line'
			? clampNormalCursor(text, state.visualHead)
			: clampNormalCursor(text, selectionStart);

	// Stop macro recording on `q` before recording `q` itself
	if (
		!options.isReplay &&
		state.recordingMacro &&
		key === 'q' &&
		!ctrlKey &&
		!state.pendingPrefix &&
		!state.operator
	) {
		const regName = state.recordingMacro;
		return {
			handled: true,
			state: {
				...state,
				recordingMacro: null,
				macroBuffer: [],
				macros: { ...state.macros, [regName]: state.macroBuffer },
				statusMsg: `Recorded @${regName}`
			},
			selectionStart: cursor,
			selectionEnd: cursor
		};
	}

	// Record keystroke into macro buffer if active
	let workingState = state;
	if (!options.isReplay && state.recordingMacro) {
		workingState = {
			...state,
			macroBuffer: [...state.macroBuffer, keyInput]
		};
	}

	if (isEscape) {
		return {
			handled: true,
			state: {
				...workingState,
				mode: 'normal',
				count: '',
				operator: '',
				pendingPrefix: '',
				pendingRegister: '',
				preferredCol: null,
				cmdline: null,
				statusMsg: null
			},
			selectionStart: cursor,
			selectionEnd: cursor
		};
	}

	if (ctrlKey) {
		const lowerKey = key.toLowerCase();
		if (lowerKey === 'r') {
			return {
				handled: true,
				state: { ...workingState, count: '', operator: '', pendingPrefix: '', statusMsg: null },
				selectionStart: cursor,
				selectionEnd: cursor,
				redo: true
			};
		}
		if (lowerKey === 'd' || lowerKey === 'u') {
			const delta = lowerKey === 'd' ? 10 : -10;
			const moved = moveVertical(text, cursor, delta, workingState.preferredCol);
			const nextState = { ...workingState, count: '', preferredCol: moved.preferredCol };
			if (workingState.mode === 'visual' || workingState.mode === 'visual-line') {
				const range = getVisualSelectionRange(
					text,
					workingState.mode,
					workingState.visualAnchor,
					moved.pos
				);
				return {
					handled: true,
					state: { ...nextState, visualHead: moved.pos },
					selectionStart: range.start,
					selectionEnd: range.end
				};
			}
			return {
				handled: true,
				state: nextState,
				selectionStart: moved.pos,
				selectionEnd: moved.pos
			};
		}
		if (lowerKey === 'o' || lowerKey === 'i') {
			if (workingState.jumpList.length === 0) {
				return { handled: true, state: workingState, selectionStart: cursor, selectionEnd: cursor };
			}
			const delta = lowerKey === 'o' ? -1 : 1;
			let list = workingState.jumpList;
			let idx = workingState.jumpIndex;
			if (delta === -1 && idx >= list.length && list[list.length - 1] !== cursor) {
				list = [...list, cursor];
				idx = list.length - 1;
			}
			const nextIdx = Math.max(0, Math.min(list.length - 1, idx + delta));
			const targetPos = clampNormalCursor(text, list[nextIdx] ?? cursor);
			return {
				handled: true,
				state: { ...workingState, jumpList: list, jumpIndex: nextIdx, count: '', pendingPrefix: '' },
				selectionStart: targetPos,
				selectionEnd: targetPos,
				jumpDelta: delta
			};
		}
		if ((lowerKey === 'a' || lowerKey === 'x') && workingState.mode === 'normal') {
			const cnt = Math.max(1, Number(workingState.count || '1'));
			const adj = adjustNumberOnLine(text, cursor, lowerKey === 'a' ? cnt : -cnt);
			if (!adj) {
				return {
					handled: true,
					state: { ...workingState, count: '', operator: '', pendingPrefix: '' },
					selectionStart: cursor,
					selectionEnd: cursor
				};
			}
			const cmdKeys: VimKeyInput[] = [
				...(workingState.count ? [...workingState.count].map((k) => ({ key: k })) : []),
				keyInput
			];
			return {
				handled: true,
				state: {
					...workingState,
					count: '',
					operator: '',
					pendingPrefix: '',
					lastEdit: options.isReplay
						? workingState.lastEdit
						: { kind: 'command', keys: cmdKeys }
				},
				nextText: adj.nextText,
				selectionStart: adj.cursor,
				selectionEnd: adj.cursor
			};
		}
		return { handled: false, state: workingState, selectionStart, selectionEnd };
	}

	// Pending single-character prefixes
	if (workingState.pendingPrefix) {
		const prefix = workingState.pendingPrefix;
		const countNum = Math.max(1, Number(workingState.count || '1'));

		if (prefix === '"') {
			if (/^[a-zA-Z0-9_+*"]$/.test(key)) {
				return {
					handled: true,
					state: { ...workingState, pendingPrefix: '', pendingRegister: key },
					selectionStart: cursor,
					selectionEnd: cursor
				};
			}
			return {
				handled: true,
				state: { ...workingState, pendingPrefix: '', pendingRegister: '' },
				selectionStart: cursor,
				selectionEnd: cursor
			};
		}

		if (prefix === 'm') {
			if (/^[a-zA-Z]$/.test(key)) {
				return {
					handled: true,
					state: {
						...workingState,
						pendingPrefix: '',
						count: '',
						marks: { ...workingState.marks, [key]: cursor },
						statusMsg: `Mark '${key}' set`
					},
					selectionStart: cursor,
					selectionEnd: cursor
				};
			}
			return {
				handled: true,
				state: { ...workingState, pendingPrefix: '', count: '' },
				selectionStart: cursor,
				selectionEnd: cursor
			};
		}

		if (prefix === "'" || prefix === '`') {
			const rawMark =
				key === "'" || key === '`'
					? workingState.jumpList[Math.min(workingState.jumpIndex, workingState.jumpList.length - 1)] ?? null
					: workingState.marks[key] ?? null;
			if (rawMark === null) {
				return {
					handled: true,
					state: {
						...workingState,
						pendingPrefix: '',
						count: '',
						operator: '',
						statusMsg: `Mark '${key}' not set`
					},
					selectionStart: cursor,
					selectionEnd: cursor
				};
			}
			const clampedMark = clampNormalCursor(text, rawMark);
			const target =
				prefix === "'"
					? firstNonWhitespaceOnLine(
							text,
							getLineBounds(text, clampedMark).start,
							getLineBounds(text, clampedMark).end
						)
					: clampedMark;
			const jumps = pushJump(workingState, cursor);
			const nextState: VimState = {
				...workingState,
				...jumps,
				pendingPrefix: '',
				count: '',
				preferredCol: null
			};
			if (workingState.operator) {
				const lo = Math.min(cursor, target);
				const hi = Math.max(cursor, target);
				return applyOperatorRange(
					text,
					nextState,
					workingState.operator,
					lo,
					hi,
					prefix === "'",
					indentUnit
				);
			}
			return {
				handled: true,
				state: nextState,
				selectionStart: target,
				selectionEnd: target
			};
		}

		if (prefix === 'q') {
			if (/^[a-z]$/.test(key)) {
				return {
					handled: true,
					state: {
						...workingState,
						pendingPrefix: '',
						count: '',
						recordingMacro: key,
						macroBuffer: [],
						statusMsg: `Recording @${key}`
					},
					selectionStart: cursor,
					selectionEnd: cursor
				};
			}
			return {
				handled: true,
				state: { ...workingState, pendingPrefix: '', count: '' },
				selectionStart: cursor,
				selectionEnd: cursor
			};
		}

		if (prefix === '@') {
			const regName = key === '@' ? workingState.lastMacro : key;
			if (regName && workingState.macros[regName]) {
				return {
					handled: true,
					state: {
						...workingState,
						pendingPrefix: '',
						count: '',
						lastMacro: regName
					},
					selectionStart: cursor,
					selectionEnd: cursor,
					replayMacro: regName
				};
			}
			return {
				handled: true,
				state: {
					...workingState,
					pendingPrefix: '',
					count: '',
					statusMsg: regName ? `Macro @${regName} empty` : null
				},
				selectionStart: cursor,
				selectionEnd: cursor
			};
		}

		if (prefix === 'r') {
			if (key.length !== 1 || !text.length || cursor >= text.length || text[cursor] === '\n') {
				return {
					handled: true,
					state: { ...workingState, count: '', pendingPrefix: '' },
					selectionStart: cursor,
					selectionEnd: cursor
				};
			}
			const repEnd = Math.min(getLineBounds(text, cursor).end, cursor + countNum);
			const replacement = key.repeat(repEnd - cursor);
			const nextText = `${text.slice(0, cursor)}${replacement}${text.slice(repEnd)}`;
			const nextPos = Math.max(cursor, repEnd - 1);
			return {
				handled: true,
				state: {
					...workingState,
					count: '',
					pendingPrefix: '',
					lastEdit: options.isReplay
						? workingState.lastEdit
						: { kind: 'command', keys: [{ key: 'r' }, { key }] }
				},
				nextText,
				selectionStart: nextPos,
				selectionEnd: nextPos
			};
		}

		if (prefix === 'f' || prefix === 'F' || prefix === 't' || prefix === 'T') {
			if (key.length !== 1) {
				return {
					handled: true,
					state: { ...workingState, count: '', operator: '', pendingPrefix: '' },
					selectionStart: cursor,
					selectionEnd: cursor
				};
			}
			const found = findCharOnLine(text, cursor, prefix, key, countNum);
			const nextStateBase: VimState = {
				...workingState,
				lastFind: { kind: prefix, ch: key },
				pendingPrefix: ''
			};
			if (found === null) {
				return {
					handled: true,
					state: { ...nextStateBase, count: '', operator: '' },
					selectionStart: cursor,
					selectionEnd: cursor
				};
			}
			if (workingState.operator) {
				const inclusiveEnd = prefix === 'f' || prefix === 't' ? found + 1 : cursor + 1;
				const lo = Math.min(cursor, found);
				const hi = prefix === 'f' || prefix === 't' ? inclusiveEnd : Math.max(cursor, found);
				const cmdKeys: VimKeyInput[] = [
					{ key: workingState.operator },
					{ key: prefix },
					{ key }
				];
				return applyOperatorRange(
					text,
					nextStateBase,
					workingState.operator,
					lo,
					hi,
					false,
					indentUnit,
					options.isReplay ? undefined : cmdKeys
				);
			}
			if (workingState.mode === 'visual' || workingState.mode === 'visual-line') {
				const range = getVisualSelectionRange(
					text,
					workingState.mode,
					workingState.visualAnchor,
					found
				);
				return {
					handled: true,
					state: { ...nextStateBase, count: '', visualHead: found },
					selectionStart: range.start,
					selectionEnd: range.end
				};
			}
			return {
				handled: true,
				state: { ...nextStateBase, count: '' },
				selectionStart: found,
				selectionEnd: found
			};
		}

		if (prefix === 'g') {
			if (key === 'g') {
				const targetLine = Math.max(1, countNum) - 1;
				const lineStart = offsetToLineStart(text, targetLine);
				const bounds = getLineBounds(text, lineStart);
				const target = firstNonWhitespaceOnLine(text, bounds.start, bounds.end);
				const jumps = pushJump(workingState, cursor);
				const nextState: VimState = {
					...workingState,
					...jumps,
					count: '',
					pendingPrefix: '',
					preferredCol: null
				};
				if (workingState.operator) {
					const lo = Math.min(getLineBounds(text, cursor).start, bounds.start);
					const hi = Math.max(getLineBounds(text, cursor).end, bounds.end);
					return applyOperatorRange(
						text,
						nextState,
						workingState.operator,
						lo,
						Math.min(text.length, hi + 1),
						true,
						indentUnit,
						options.isReplay ? undefined : [{ key: workingState.operator }, { key: 'g' }, { key: 'g' }]
					);
				}
				if (workingState.mode === 'visual' || workingState.mode === 'visual-line') {
					const range = getVisualSelectionRange(
						text,
						workingState.mode,
						workingState.visualAnchor,
						target
					);
					return {
						handled: true,
						state: { ...nextState, visualHead: target },
						selectionStart: range.start,
						selectionEnd: range.end
					};
				}
				return { handled: true, state: nextState, selectionStart: target, selectionEnd: target };
			}
			if (key === 'u' || key === 'U') {
				const caseOp: VimOperator = key === 'u' ? 'gu' : 'gU';
				if (workingState.operator === caseOp) {
					const lineRange = getLineRangeForCount(text, cursor, countNum);
					return applyOperatorRange(
						text,
						workingState,
						caseOp,
						lineRange.start,
						lineRange.end,
						true,
						indentUnit,
						options.isReplay ? undefined : [{ key: 'g' }, { key }, { key }]
					);
				}
				if (workingState.mode === 'visual' || workingState.mode === 'visual-line') {
					const visRange = getVisualSelectionRange(
						text,
						workingState.mode,
						workingState.visualAnchor,
						cursor
					);
					return applyOperatorRange(
						text,
						workingState,
						caseOp,
						visRange.start,
						visRange.end,
						workingState.mode === 'visual-line',
						indentUnit
					);
				}
				return {
					handled: true,
					state: { ...workingState, operator: caseOp, pendingPrefix: '' },
					selectionStart: cursor,
					selectionEnd: cursor
				};
			}
			return {
				handled: true,
				state: { ...workingState, count: '', operator: '', pendingPrefix: '' },
				selectionStart: cursor,
				selectionEnd: cursor
			};
		}

		if (prefix === 'i' || prefix === 'a') {
			const objRange = resolveTextObject(text, cursor, prefix, key);
			if (!objRange) {
				return {
					handled: true,
					state: { ...workingState, count: '', operator: '', pendingPrefix: '' },
					selectionStart: cursor,
					selectionEnd: cursor
				};
			}
			if (workingState.operator) {
				const cmdKeys: VimKeyInput[] = [
					{ key: workingState.operator },
					{ key: prefix },
					{ key }
				];
				return applyOperatorRange(
					text,
					workingState,
					workingState.operator,
					objRange.start,
					objRange.end,
					false,
					indentUnit,
					options.isReplay ? undefined : cmdKeys
				);
			}
			return {
				handled: true,
				state: {
					...workingState,
					mode: 'visual',
					visualAnchor: objRange.start,
					visualHead: Math.max(objRange.start, objRange.end - 1),
					count: '',
					pendingPrefix: ''
				},
				selectionStart: objRange.start,
				selectionEnd: objRange.end
			};
		}
	}

	// Count accumulation
	if (/^[1-9]$/.test(key) || (key === '0' && workingState.count.length > 0)) {
		return {
			handled: true,
			state: { ...workingState, count: (workingState.count + key).slice(0, 4) },
			selectionStart:
				workingState.mode === 'visual' || workingState.mode === 'visual-line'
					? selectionStart
					: cursor,
			selectionEnd:
				workingState.mode === 'visual' || workingState.mode === 'visual-line'
					? selectionEnd
					: cursor
		};
	}

	const count = Math.max(1, Number(workingState.count || '1'));

	// Prefix triggers
	if (
		key === 'g' ||
		key === 'f' ||
		key === 'F' ||
		key === 't' ||
		key === 'T' ||
		key === 'm' ||
		key === "'" ||
		key === '`' ||
		key === '"' ||
		key === '@'
	) {
		return {
			handled: true,
			state: { ...workingState, pendingPrefix: key },
			selectionStart:
				workingState.mode === 'visual' || workingState.mode === 'visual-line'
					? selectionStart
					: cursor,
			selectionEnd:
				workingState.mode === 'visual' || workingState.mode === 'visual-line'
					? selectionEnd
					: cursor
		};
	}

	if (key === 'q' && workingState.mode === 'normal' && !workingState.operator) {
		return {
			handled: true,
			state: { ...workingState, pendingPrefix: 'q' },
			selectionStart: cursor,
			selectionEnd: cursor
		};
	}

	if (key === 'r' && workingState.mode === 'normal' && !workingState.operator) {
		return {
			handled: true,
			state: { ...workingState, pendingPrefix: 'r' },
			selectionStart: cursor,
			selectionEnd: cursor
		};
	}

	if ((key === 'i' || key === 'a') && (workingState.operator || workingState.mode === 'visual')) {
		return {
			handled: true,
			state: { ...workingState, pendingPrefix: key },
			selectionStart,
			selectionEnd
		};
	}

	// Command-line & Search entry (`:`, `/`, `?`)
	if ((key === ':' || key === '/' || key === '?') && !workingState.operator) {
		return {
			handled: true,
			state: {
				...workingState,
				count: '',
				pendingPrefix: '',
				cmdline: { kind: key, text: '' },
				statusMsg: null
			},
			selectionStart:
				workingState.mode === 'visual' || workingState.mode === 'visual-line'
					? selectionStart
					: cursor,
			selectionEnd:
				workingState.mode === 'visual' || workingState.mode === 'visual-line'
					? selectionEnd
					: cursor
		};
	}

	// Visual mode actions
	if (workingState.mode === 'visual' || workingState.mode === 'visual-line') {
		const visRange = getVisualSelectionRange(
			text,
			workingState.mode,
			workingState.visualAnchor,
			cursor
		);
		if (
			key === 'd' ||
			key === 'x' ||
			key === 'c' ||
			key === 'y' ||
			key === '>' ||
			key === '<' ||
			key === 'u' ||
			key === 'U'
		) {
			const op: VimOperator =
				key === 'x' ? 'd' : key === 'u' ? 'gu' : key === 'U' ? 'gU' : key;
			return applyOperatorRange(
				text,
				workingState,
				op,
				visRange.start,
				visRange.end,
				workingState.mode === 'visual-line',
				indentUnit
			);
		}
		if (key === '~') {
			const sliced = text.slice(visRange.start, visRange.end);
			const toggled = [...sliced]
				.map((ch) => (ch === ch.toLowerCase() ? ch.toUpperCase() : ch.toLowerCase()))
				.join('');
			const nextText = `${text.slice(0, visRange.start)}${toggled}${text.slice(visRange.end)}`;
			const nextCur = clampNormalCursor(nextText, visRange.start);
			return {
				handled: true,
				state: { ...workingState, mode: 'normal', count: '', preferredCol: null },
				nextText,
				selectionStart: nextCur,
				selectionEnd: nextCur
			};
		}
		if (key === 'v' && workingState.mode === 'visual') {
			return {
				handled: true,
				state: { ...workingState, mode: 'normal', count: '', preferredCol: null },
				selectionStart: cursor,
				selectionEnd: cursor
			};
		}
		if (key === 'V' && workingState.mode === 'visual-line') {
			return {
				handled: true,
				state: { ...workingState, mode: 'normal', count: '', preferredCol: null },
				selectionStart: cursor,
				selectionEnd: cursor
			};
		}
		if (key === 'v' || key === 'V') {
			const nextMode: VimMode = key === 'V' ? 'visual-line' : 'visual';
			const range = getVisualSelectionRange(
				text,
				nextMode,
				workingState.visualAnchor,
				cursor
			);
			return {
				handled: true,
				state: { ...workingState, mode: nextMode, count: '' },
				selectionStart: range.start,
				selectionEnd: range.end
			};
		}
	}

	if (
		workingState.mode === 'normal' &&
		((workingState.operator === 'gu' && key === 'u') ||
			(workingState.operator === 'gU' && key === 'U'))
	) {
		const lineRange = getLineRangeForCount(text, cursor, count);
		const cmdKeys: VimKeyInput[] = [
			...(workingState.count ? [...workingState.count].map((k) => ({ key: k })) : []),
			{ key: 'g' },
			{ key },
			{ key }
		];
		return applyOperatorRange(
			text,
			workingState,
			workingState.operator,
			lineRange.start,
			lineRange.end,
			true,
			indentUnit,
			options.isReplay ? undefined : cmdKeys
		);
	}

	// Normal mode operators (`d`, `c`, `y`, `>`, `<`) & doubled linewise (`dd`, `cc`, `yy`, `>>`, `<<`)
	if (
		workingState.mode === 'normal' &&
		(key === 'd' || key === 'c' || key === 'y' || key === '>' || key === '<')
	) {
		if (workingState.operator === key) {
			const lineRange = getLineRangeForCount(text, cursor, count);
			const cmdKeys: VimKeyInput[] = [
				...(workingState.count ? [...workingState.count].map((k) => ({ key: k })) : []),
				{ key },
				{ key }
			];
			if (key === '>' || key === '<') {
				const endLinePos = getLineBounds(
					text,
					lineRange.end > lineRange.start ? lineRange.end - 1 : lineRange.start
				).end;
				return applyOperatorRange(
					text,
					workingState,
					key,
					lineRange.start,
					endLinePos,
					true,
					indentUnit,
					options.isReplay ? undefined : cmdKeys
				);
			}
			const yankedText = text.slice(lineRange.start, lineRange.end);
			const normalizedLine = yankedText.endsWith('\n') ? yankedText : `${yankedText}\n`;
			const res = applyOperatorRange(
				text,
				workingState,
				key,
				lineRange.start,
				lineRange.end,
				true,
				indentUnit,
				options.isReplay ? undefined : cmdKeys
			);
			const regs = writeRegister(workingState, workingState.pendingRegister, {
				text: normalizedLine,
				linewise: true
			});
			return {
				...res,
				state: { ...res.state, ...regs },
				...(workingState.pendingRegister !== '_' ? { yanked: normalizedLine } : {})
			};
		}
		if (!workingState.operator) {
			return {
				handled: true,
				state: { ...workingState, operator: key },
				selectionStart: cursor,
				selectionEnd: cursor
			};
		}
	}

	// Motions
	let motionTarget: number | null = null;
	let motionInclusive = false;
	let motionLinewise = false;
	let nextPreferredCol: number | null = null;
	let recordJump = false;
	let nextSearchState = workingState.lastSearch;
	let statusMsg: string | null = null;

	const bounds = getLineBounds(text, cursor);

	switch (key) {
		case 'h':
		case 'ArrowLeft': {
			motionTarget = Math.max(bounds.start, cursor - count);
			break;
		}
		case 'l':
		case 'ArrowRight': {
			const maxEnd = Math.max(bounds.start, bounds.end - 1);
			motionTarget = Math.min(maxEnd, cursor + count);
			break;
		}
		case 'j':
		case 'ArrowDown': {
			const moved = moveVertical(text, cursor, count, workingState.preferredCol);
			motionTarget = moved.pos;
			nextPreferredCol = moved.preferredCol;
			motionLinewise = true;
			break;
		}
		case 'k':
		case 'ArrowUp': {
			const moved = moveVertical(text, cursor, -count, workingState.preferredCol);
			motionTarget = moved.pos;
			nextPreferredCol = moved.preferredCol;
			motionLinewise = true;
			break;
		}
		case '0': {
			motionTarget = bounds.start;
			break;
		}
		case '^': {
			motionTarget = firstNonWhitespaceOnLine(text, bounds.start, bounds.end);
			break;
		}
		case '$': {
			motionTarget = Math.max(bounds.start, bounds.end - (workingState.operator ? 0 : 1));
			break;
		}
		case 'w':
		case 'W': {
			let p = cursor;
			for (let i = 0; i < count; i++) p = moveWordForward(text, p, key === 'W');
			motionTarget = p;
			break;
		}
		case 'e':
		case 'E': {
			let p = cursor;
			for (let i = 0; i < count; i++) p = moveWordEnd(text, p, key === 'E');
			motionTarget = p;
			motionInclusive = true;
			break;
		}
		case 'b':
		case 'B': {
			let p = cursor;
			for (let i = 0; i < count; i++) p = moveWordBackward(text, p, key === 'B');
			motionTarget = p;
			break;
		}
		case 'G': {
			recordJump = true;
			if (workingState.count) {
				const lineStart = offsetToLineStart(text, Math.max(0, count - 1));
				const b = getLineBounds(text, lineStart);
				motionTarget = firstNonWhitespaceOnLine(text, b.start, b.end);
			} else {
				const lastBounds = getLineBounds(text, Math.max(0, text.length - 1));
				motionTarget = firstNonWhitespaceOnLine(text, lastBounds.start, lastBounds.end);
			}
			motionLinewise = true;
			break;
		}
		case '{':
		case '}': {
			recordJump = true;
			motionTarget = moveParagraph(text, cursor, key === '}', count);
			motionLinewise = true;
			break;
		}
		case '%': {
			const match = findMatchingBracket(text, cursor);
			if (match !== null) {
				recordJump = true;
				motionTarget = match;
				motionInclusive = true;
			}
			break;
		}
		case ';':
		case ',': {
			if (workingState.lastFind) {
				const reverseMap: Record<'f' | 'F' | 't' | 'T', 'f' | 'F' | 't' | 'T'> = {
					f: 'F',
					F: 'f',
					t: 'T',
					T: 't'
				};
				const kind = key === ';' ? workingState.lastFind.kind : reverseMap[workingState.lastFind.kind];
				const found = findCharOnLine(text, cursor, kind, workingState.lastFind.ch, count);
				if (found !== null) {
					motionTarget = found;
					motionInclusive = kind === 'f' || kind === 't';
				}
			}
			break;
		}
		case '*':
		case '#': {
			const word = wordUnderCursor(text, cursor);
			if (word) {
				const pat = `\\b${word}\\b`;
				const backward = key === '#';
				const res = jumpToSearchMatch(text, cursor, pat, backward, count);
				nextSearchState = { pattern: pat, backward, active: true };
				if (res) {
					recordJump = true;
					motionTarget = res.pos;
					statusMsg = `[${res.matchIndex}/${res.total}] /${word}/`;
				} else {
					statusMsg = `Pattern not found: ${word}`;
				}
			}
			break;
		}
		case 'n':
		case 'N': {
			if (workingState.lastSearch?.pattern) {
				const backward = key === 'N' ? !workingState.lastSearch.backward : workingState.lastSearch.backward;
				const res = jumpToSearchMatch(text, cursor, workingState.lastSearch.pattern, backward, count);
				nextSearchState = { ...workingState.lastSearch, active: true };
				if (res) {
					recordJump = true;
					motionTarget = res.pos;
					statusMsg = `[${res.matchIndex}/${res.total}]`;
				} else {
					statusMsg = `Pattern not found: ${workingState.lastSearch.pattern}`;
				}
			}
			break;
		}
	}

	if (motionTarget !== null) {
		const jumpState = recordJump ? pushJump(workingState, cursor) : {};
		const baseNext: VimState = {
			...workingState,
			...jumpState,
			lastSearch: nextSearchState,
			statusMsg
		};

		if (workingState.operator) {
			const cmdKeys: VimKeyInput[] = [
				...(workingState.count ? [...workingState.count].map((k) => ({ key: k })) : []),
				{ key: workingState.operator },
				{ key }
			];
			if (motionLinewise) {
				const loLine = getLineBounds(text, Math.min(cursor, motionTarget)).start;
				const hiLineBounds = getLineBounds(text, Math.max(cursor, motionTarget));
				const hiEnd = hiLineBounds.end < text.length ? hiLineBounds.end + 1 : hiLineBounds.end;
				return applyOperatorRange(
					text,
					baseNext,
					workingState.operator,
					loLine,
					hiEnd,
					true,
					indentUnit,
					options.isReplay ? undefined : cmdKeys
				);
			}
			const lo = Math.min(cursor, motionTarget);
			const hi =
				Math.max(cursor, motionTarget) + (motionInclusive && motionTarget >= cursor ? 1 : 0);
			return applyOperatorRange(
				text,
				baseNext,
				workingState.operator,
				lo,
				hi,
				false,
				indentUnit,
				options.isReplay ? undefined : cmdKeys
			);
		}
		if (workingState.mode === 'visual' || workingState.mode === 'visual-line') {
			const range = getVisualSelectionRange(
				text,
				workingState.mode,
				workingState.visualAnchor,
				motionTarget
			);
			return {
				handled: true,
				state: { ...baseNext, count: '', visualHead: motionTarget, preferredCol: nextPreferredCol },
				selectionStart: range.start,
				selectionEnd: range.end
			};
		}
		return {
			handled: true,
			state: { ...baseNext, count: '', preferredCol: nextPreferredCol },
			selectionStart: motionTarget,
			selectionEnd: motionTarget
		};
	}

	// Normal mode single-key commands
	if (workingState.mode === 'normal') {
		const resetBase: VimState = {
			...workingState,
			count: '',
			operator: '',
			pendingPrefix: '',
			pendingRegister: '',
			preferredCol: null,
			lastSearch: nextSearchState,
			statusMsg
		};

		switch (key) {
			case '.': {
				return {
					handled: true,
					state: { ...resetBase, count: workingState.count },
					selectionStart: cursor,
					selectionEnd: cursor,
					replayLastEdit: true
				};
			}
			case 'z': {
				return {
					handled: true,
					state: resetBase,
					selectionStart: cursor,
					selectionEnd: cursor,
					centerScroll: true
				};
			}
			case 'i':
				return {
					handled: true,
					state: { ...resetBase, mode: 'insert' },
					selectionStart: cursor,
					selectionEnd: cursor,
					enteredInsertWithKeys: [{ key: 'i' }]
				};
			case 'I': {
				const ins = firstNonWhitespaceOnLine(text, bounds.start, bounds.end);
				return {
					handled: true,
					state: { ...resetBase, mode: 'insert' },
					selectionStart: ins,
					selectionEnd: ins,
					enteredInsertWithKeys: [{ key: 'I' }]
				};
			}
			case 'a': {
				const after = bounds.end > bounds.start ? Math.min(bounds.end, cursor + 1) : bounds.start;
				return {
					handled: true,
					state: { ...resetBase, mode: 'insert' },
					selectionStart: after,
					selectionEnd: after,
					enteredInsertWithKeys: [{ key: 'a' }]
				};
			}
			case 'A':
				return {
					handled: true,
					state: { ...resetBase, mode: 'insert' },
					selectionStart: bounds.end,
					selectionEnd: bounds.end,
					enteredInsertWithKeys: [{ key: 'A' }]
				};
			case 'o': {
				const indent = text.slice(bounds.start, bounds.end).match(/^[ \t]*/)?.[0] ?? '';
				const trimmed = text.slice(bounds.start, bounds.end).trimEnd();
				const last = trimmed.slice(-1);
				const extra = last === '{' || last === ':' || last === '[' || last === '(' ? indentUnit : '';
				const nextIndent = `${indent}${extra}`;
				const nextText = `${text.slice(0, bounds.end)}\n${nextIndent}${text.slice(bounds.end)}`;
				const caret = bounds.end + 1 + nextIndent.length;
				return {
					handled: true,
					state: { ...resetBase, mode: 'insert' },
					nextText,
					selectionStart: caret,
					selectionEnd: caret,
					enteredInsertWithKeys: [{ key: 'o' }]
				};
			}
			case 'O': {
				const indent = text.slice(bounds.start, bounds.end).match(/^[ \t]*/)?.[0] ?? '';
				const nextText = `${text.slice(0, bounds.start)}${indent}\n${text.slice(bounds.start)}`;
				const caret = bounds.start + indent.length;
				return {
					handled: true,
					state: { ...resetBase, mode: 'insert' },
					nextText,
					selectionStart: caret,
					selectionEnd: caret,
					enteredInsertWithKeys: [{ key: 'O' }]
				};
			}
			case 'v': {
				const end = Math.min(text.length, cursor + 1);
				return {
					handled: true,
					state: { ...resetBase, mode: 'visual', visualAnchor: cursor, visualHead: cursor },
					selectionStart: cursor,
					selectionEnd: end
				};
			}
			case 'V': {
				const range = getVisualSelectionRange(text, 'visual-line', cursor, cursor);
				return {
					handled: true,
					state: { ...resetBase, mode: 'visual-line', visualAnchor: cursor, visualHead: cursor },
					selectionStart: range.start,
					selectionEnd: range.end
				};
			}
			case 'x': {
				if (bounds.end === bounds.start) {
					return { handled: true, state: resetBase, selectionStart: cursor, selectionEnd: cursor };
				}
				const delEnd = Math.min(bounds.end, cursor + count);
				const deleted = text.slice(cursor, delEnd);
				const nextText = `${text.slice(0, cursor)}${text.slice(delEnd)}`;
				const nextCur = clampNormalCursor(nextText, cursor);
				const regs = writeRegister(workingState, workingState.pendingRegister, {
					text: deleted,
					linewise: false
				});
				return {
					handled: true,
					state: {
						...resetBase,
						...regs,
						lastEdit: options.isReplay
							? workingState.lastEdit
							: { kind: 'command', keys: [{ key: 'x' }] }
					},
					nextText,
					selectionStart: nextCur,
					selectionEnd: nextCur,
					...(workingState.pendingRegister !== '_' ? { yanked: deleted } : {})
				};
			}
			case 'X': {
				if (cursor <= bounds.start) {
					return { handled: true, state: resetBase, selectionStart: cursor, selectionEnd: cursor };
				}
				const delStart = Math.max(bounds.start, cursor - count);
				const deleted = text.slice(delStart, cursor);
				const nextText = `${text.slice(0, delStart)}${text.slice(cursor)}`;
				const regs = writeRegister(workingState, workingState.pendingRegister, {
					text: deleted,
					linewise: false
				});
				return {
					handled: true,
					state: {
						...resetBase,
						...regs,
						lastEdit: options.isReplay
							? workingState.lastEdit
							: { kind: 'command', keys: [{ key: 'X' }] }
					},
					nextText,
					selectionStart: delStart,
					selectionEnd: delStart,
					...(workingState.pendingRegister !== '_' ? { yanked: deleted } : {})
				};
			}
			case '~': {
				if (bounds.end === bounds.start) {
					return { handled: true, state: resetBase, selectionStart: cursor, selectionEnd: cursor };
				}
				const endIdx = Math.min(bounds.end, cursor + count);
				const flipped = [...text.slice(cursor, endIdx)]
					.map((ch) => (ch === ch.toLowerCase() ? ch.toUpperCase() : ch.toLowerCase()))
					.join('');
				const nextText = `${text.slice(0, cursor)}${flipped}${text.slice(endIdx)}`;
				const nextCur = clampNormalCursor(nextText, endIdx);
				return {
					handled: true,
					state: {
						...resetBase,
						lastEdit: options.isReplay
							? workingState.lastEdit
							: { kind: 'command', keys: [{ key: '~' }] }
					},
					nextText,
					selectionStart: nextCur,
					selectionEnd: nextCur
				};
			}
			case 's': {
				const delEnd = bounds.end > bounds.start ? Math.min(bounds.end, cursor + count) : cursor;
				const nextText = `${text.slice(0, cursor)}${text.slice(delEnd)}`;
				return {
					handled: true,
					state: { ...resetBase, mode: 'insert' },
					nextText,
					selectionStart: cursor,
					selectionEnd: cursor,
					enteredInsertWithKeys: [{ key: 's' }]
				};
			}
			case 'S': {
				const indent = text.slice(bounds.start, bounds.end).match(/^[ \t]*/)?.[0] ?? '';
				const nextText = `${text.slice(0, bounds.start)}${indent}${text.slice(bounds.end)}`;
				const caret = bounds.start + indent.length;
				return {
					handled: true,
					state: { ...resetBase, mode: 'insert' },
					nextText,
					selectionStart: caret,
					selectionEnd: caret,
					enteredInsertWithKeys: [{ key: 'S' }]
				};
			}
			case 'D':
				return applyOperatorRange(
					text,
					workingState,
					'd',
					cursor,
					bounds.end,
					false,
					indentUnit,
					options.isReplay ? undefined : [{ key: 'D' }]
				);
			case 'C':
				return applyOperatorRange(
					text,
					workingState,
					'c',
					cursor,
					bounds.end,
					false,
					indentUnit,
					options.isReplay ? undefined : [{ key: 'C' }]
				);
			case 'Y': {
				const lineRange = getLineRangeForCount(text, cursor, count);
				const yankedText = text.slice(lineRange.start, lineRange.end);
				const normalized = yankedText.endsWith('\n') ? yankedText : `${yankedText}\n`;
				const regs = writeRegister(workingState, workingState.pendingRegister, {
					text: normalized,
					linewise: true
				});
				return {
					handled: true,
					state: { ...resetBase, ...regs },
					selectionStart: cursor,
					selectionEnd: cursor,
					...(workingState.pendingRegister !== '_' ? { yanked: normalized } : {})
				};
			}
			case 'p':
			case 'P': {
				const reg = readRegister(workingState, workingState.pendingRegister);
				if (!reg.text) {
					return { handled: true, state: resetBase, selectionStart: cursor, selectionEnd: cursor };
				}
				const cmdKeys: VimKeyInput[] = [{ key }];
				if (reg.linewise) {
					const body = reg.text.endsWith('\n') ? reg.text : `${reg.text}\n`;
					if (key === 'P') {
						const repeated = body.repeat(count);
						const nextText = `${text.slice(0, bounds.start)}${repeated}${text.slice(bounds.start)}`;
						const caret = firstNonWhitespaceOnLine(
							nextText,
							bounds.start,
							getLineBounds(nextText, bounds.start).end
						);
						return {
							handled: true,
							state: {
								...resetBase,
								lastEdit: options.isReplay
									? workingState.lastEdit
									: { kind: 'command', keys: cmdKeys }
							},
							nextText,
							selectionStart: caret,
							selectionEnd: caret
						};
					}
					const insertAt = bounds.end < text.length ? bounds.end + 1 : bounds.end;
					const prefix = bounds.end < text.length ? '' : '\n';
					const repeated = body.repeat(count);
					const pasteBody = bounds.end < text.length ? repeated : repeated.replace(/\n$/, '');
					const nextText = `${text.slice(0, insertAt)}${prefix}${pasteBody}${text.slice(insertAt)}`;
					const lineStart = insertAt + prefix.length;
					const caret = firstNonWhitespaceOnLine(
						nextText,
						lineStart,
						getLineBounds(nextText, lineStart).end
					);
					return {
						handled: true,
						state: {
							...resetBase,
							lastEdit: options.isReplay
								? workingState.lastEdit
								: { kind: 'command', keys: cmdKeys }
						},
						nextText,
						selectionStart: caret,
						selectionEnd: caret
					};
				}
				const insertAt =
					key === 'p' && bounds.end > bounds.start ? Math.min(bounds.end, cursor + 1) : cursor;
				const repeated = reg.text.repeat(count);
				const nextText = `${text.slice(0, insertAt)}${repeated}${text.slice(insertAt)}`;
				const caret = clampNormalCursor(nextText, insertAt + Math.max(0, repeated.length - 1));
				return {
					handled: true,
					state: {
						...resetBase,
						lastEdit: options.isReplay
							? workingState.lastEdit
							: { kind: 'command', keys: cmdKeys }
					},
					nextText,
					selectionStart: caret,
					selectionEnd: caret
				};
			}
			case 'J': {
				if (bounds.end >= text.length) {
					return { handled: true, state: resetBase, selectionStart: cursor, selectionEnd: cursor };
				}
				let nextText = text;
				let joinPos = bounds.end;
				for (let i = 0; i < count; i++) {
					const curB = getLineBounds(nextText, joinPos);
					if (curB.end >= nextText.length) break;
					const nextB = getLineBounds(nextText, curB.end + 1);
					const nextTrimmed = nextText.slice(nextB.start, nextB.end).trimStart();
					const joiner =
						nextText.slice(curB.start, curB.end).length > 0 && nextTrimmed.length > 0 ? ' ' : '';
					nextText = `${nextText.slice(0, curB.end)}${joiner}${nextTrimmed}${nextText.slice(nextB.end)}`;
					joinPos = curB.end;
				}
				return {
					handled: true,
					state: {
						...resetBase,
						lastEdit: options.isReplay
							? workingState.lastEdit
							: { kind: 'command', keys: [{ key: 'J' }] }
					},
					nextText,
					selectionStart: joinPos,
					selectionEnd: joinPos
				};
			}
			case 'u':
				return {
					handled: true,
					state: resetBase,
					selectionStart: cursor,
					selectionEnd: cursor,
					undo: true
				};
		}
	}

	return {
		handled: true,
		state: {
			...workingState,
			count: '',
			operator: '',
			pendingPrefix: '',
			pendingRegister: '',
			lastSearch: nextSearchState,
			statusMsg
		},
		selectionStart:
			workingState.mode === 'visual' || workingState.mode === 'visual-line'
				? selectionStart
				: cursor,
		selectionEnd:
			workingState.mode === 'visual' || workingState.mode === 'visual-line'
				? selectionEnd
				: cursor
	};
}
