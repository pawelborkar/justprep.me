import { describe, expect, it } from 'vitest';
import {
	createCodeHistory,
	pushCodeHistory,
	redoCodeHistory,
	undoCodeHistory
} from './codeEditorEngine';
import {
	createVimState,
	executeExCommand,
	findSearchMatches,
	getVimStatusBadge,
	handleVimKey,
	jumpToSearchMatch,
	type VimState
} from './vimEngine';

function pressKeys(
	initialText: string,
	initialPos: number,
	keys: Array<string | { key: string; ctrlKey?: boolean }>,
	indentUnit = '  '
): { text: string; start: number; end: number; state: VimState } {
	let text = initialText;
	let start = initialPos;
	let end = initialPos;
	let state = createVimState();

	for (const k of keys) {
		const input = typeof k === 'string' ? { key: k } : k;
		const res = handleVimKey(text, start, end, input, state, indentUnit);
		state = res.state;
		if (res.nextText !== undefined) text = res.nextText;
		start = res.selectionStart;
		end = res.selectionEnd;
	}

	return { text, start, end, state };
}

describe('vimEngine', () => {
	it('navigates horizontally, vertically, by words, and by matching brackets', () => {
		const code = 'function twoSum(nums) {\n  return nums;\n}';
		const afterTwoW = pressKeys(code, 0, ['w', 'w']);
		expect(code[afterTwoW.start]).toBe('(');

		const afterThreeW = pressKeys(code, 0, ['w', 'w', 'w']);
		expect(code.slice(afterThreeW.start, afterThreeW.start + 4)).toBe('nums');

		const afterMatch = pressKeys(code, 15, ['%']);
		expect(code[afterMatch.start]).toBe(')');

		const afterBottom = pressKeys(code, 0, ['G', 'k', '^']);
		expect(code.slice(afterBottom.start, afterBottom.start + 6)).toBe('return');

		const afterFind = pressKeys(code, 0, ['f', '(', ';']);
		expect(afterFind.start).toBe(15);
	});

	it('supports Insert transitions (i, a, A, o, O) and exits cleanly on Escape', () => {
		const openBelow = pressKeys('function f() {\n}', 10, ['o']);
		expect(openBelow.state.mode).toBe('insert');
		expect(openBelow.text).toBe('function f() {\n  \n}');
		expect(openBelow.start).toBe(17);

		const exited = handleVimKey(
			openBelow.text,
			openBelow.start,
			openBelow.end,
			{ key: 'Escape' },
			openBelow.state,
			'  '
		);
		expect(exited.state.mode).toBe('normal');
		expect(exited.selectionStart).toBe(16);
	});

	it('supports operators (dd, yy+p, dw, >>, r) and inner text objects (ci", di()', () => {
		const deletedTwo = pressKeys('a\nb\nc', 0, ['2', 'd', 'd']);
		expect(deletedTwo.text).toBe('c');

		const yankedAndPasted = pressKeys('first\nsecond', 0, ['y', 'y', 'p']);
		expect(yankedAndPasted.text).toBe('first\nfirst\nsecond');

		const ciQuote = pressKeys('const s = "hello";', 12, ['c', 'i', '"']);
		expect(ciQuote.text).toBe('const s = "";');
		expect(ciQuote.state.mode).toBe('insert');
		expect(ciQuote.start).toBe(11);

		const indented = pressKeys('let x = 1;', 0, ['>', '>']);
		expect(indented.text).toBe('  let x = 1;');

		const replaced = pressKeys('foo', 0, ['r', 'b']);
		expect(replaced.text).toBe('boo');
		expect(replaced.state.lastEdit?.kind).toBe('command');
	});

	it('tracks visual and multi-line visual-line selections accurately', () => {
		const lines = 'line1\nline2\nline3';
		const visLine = pressKeys(lines, 2, ['V', 'j', 'd']);
		expect(visLine.text).toBe('line3');
		expect(visLine.state.mode).toBe('normal');

		const visChar = pressKeys('abcdef', 1, ['v', 'l', 'l', 'y']);
		expect(visChar.state.register).toEqual({ text: 'bcd', linewise: false });
		expect(getVimStatusBadge(visChar.state).modeLabel).toBe('NORMAL');
	});

	it('supports named & blackhole registers, marks, jump list, macros, case toggle, and Ctrl+a/x', () => {
		// Named register `"ayy` + blackhole `"_dd` + paste `"ap`
		const regs = pressKeys('keep\ndrop\ntail', 0, ['"', 'a', 'y', 'y', 'j', '"', '_', 'd', 'd', '"', 'a', 'p']);
		expect(regs.text).toBe('keep\ntail\nkeep');

		// Marks & jump list (`ma`, `G`, `'a`, Ctrl+o)
		const jumped = pressKeys('  first\nsecond\n  third', 2, ['m', 'a', 'G', "'", 'a']);
		expect(jumped.start).toBe(2);
		const jumpBack = handleVimKey(
			jumped.text,
			jumped.start,
			jumped.end,
			{ key: 'o', ctrlKey: true },
			jumped.state,
			'  '
		);
		expect(jumpBack.selectionStart).toBe(17);
		const jumpForward = handleVimKey(
			jumped.text,
			jumpBack.selectionStart,
			jumpBack.selectionEnd,
			{ key: 'i', ctrlKey: true },
			jumpBack.state,
			'  '
		);
		expect(jumpForward.selectionStart).toBe(2);

		// Macro recording `qa ... q`
		const recorded = pressKeys('hello', 0, ['q', 'a', 'l', '~', 'q']);
		expect(recorded.state.recordingMacro).toBeNull();
		expect(recorded.state.macros.a).toHaveLength(2);
		expect(recorded.text).toBe('hEllo');

		// Case transforms & Ctrl+a / Ctrl+x
		const cased = pressKeys('Hello', 0, ['g', 'U', 'U']);
		expect(cased.text).toBe('HELLO');

		const inc = pressKeys('const n = 9;', 10, ['5', { key: 'a', ctrlKey: true }]);
		expect(inc.text).toBe('const n = 14;');

		const dec = pressKeys(inc.text, 10, [{ key: 'x', ctrlKey: true }]);
		expect(dec.text).toBe('const n = 13;');
	});

	it('supports *, #, n, N search and :ex commands including :%s///g', () => {
		const src = 'let sum = 0;\nsum += 1;\nreturn sum;';
		expect(findSearchMatches(src, 'sum')).toHaveLength(3);

		const starJump = pressKeys(src, 4, ['*', 'n']);
		expect(src.slice(starJump.start, starJump.start + 3)).toBe('sum');
		expect(starJump.start).toBe(30);

		const nextWrap = jumpToSearchMatch(src, 30, 'sum', false, 1);
		expect(nextWrap).toEqual({ pos: 4, matchIndex: 1, total: 3 });

		const sub = executeExCommand('%s/sum/total/g', src, 0);
		expect(sub.nextText).toBe('let total = 0;\ntotal += 1;\nreturn total;');
		expect(sub.statusMsg).toBe('3 substitutions');

		expect(executeExCommand('2', src, 0).selectionStart).toBe(13);
		expect(executeExCommand('w', src, 0).saveRequested).toBe(true);
		expect(executeExCommand('wq', src, 0)).toMatchObject({
			saveRequested: true,
			closeRequested: true
		});
		expect(executeExCommand('set wrap', src, 0).setWrap).toBe(true);
	});

	it('handles undo and redo history snapshots deterministically', () => {
		let h = createCodeHistory('a', 1, 1);
		h = pushCodeHistory(h, 'ab', 2, 2, 0);
		h = pushCodeHistory(h, 'abc', 3, 3, 0);

		const u1 = undoCodeHistory(h);
		expect(u1.entry?.text).toBe('ab');
		const u2 = undoCodeHistory(u1.history);
		expect(u2.entry?.text).toBe('a');
		const r1 = redoCodeHistory(u2.history);
		expect(r1.entry?.text).toBe('ab');
	});
});
