import { describe, expect, it } from 'vitest';
import {
	applyAutoPair,
	applyPairBackspace,
	applySmartEnter,
	applyTabIndent,
	computeCursorPosition,
	getCodeLanguageConfig,
	toggleLineComments
} from './codeEditorEngine';

describe('codeEditorEngine', () => {
	it('indents single carets and multi-line selections with Tab and Shift+Tab', () => {
		const single = applyTabIndent('const a = 1;', 0, 0, '  ', false);
		expect(single).toEqual({ next: '  const a = 1;', selectionStart: 2, selectionEnd: 2 });

		const block = 'let a = 1;\nlet b = 2;';
		const indented = applyTabIndent(block, 0, block.length, '  ', false);
		expect(indented.next).toBe('  let a = 1;\n  let b = 2;');

		const dedented = applyTabIndent(indented.next, 0, indented.next.length, '  ', true);
		expect(dedented.next).toBe(block);
	});

	it('auto-indents on Enter after braces/colons and splits matching brackets', () => {
		const afterColon = applySmartEnter('def solve():', 12, 12, '    ');
		expect(afterColon).toEqual({
			next: 'def solve():\n    ',
			selectionStart: 17,
			selectionEnd: 17
		});

		const splitBrace = applySmartEnter('function f() {}', 14, 14, '  ');
		expect(splitBrace).toEqual({
			next: 'function f() {\n  \n}',
			selectionStart: 17,
			selectionEnd: 17
		});
	});

	it('auto-pairs delimiters, wraps selections, skips closers, and deletes empty pairs', () => {
		const openParen = applyAutoPair('solve', 5, 5, '(');
		expect(openParen).toEqual({ next: 'solve()', selectionStart: 6, selectionEnd: 6 });

		const wrapSel = applyAutoPair('nums', 0, 4, '[');
		expect(wrapSel).toEqual({ next: '[nums]', selectionStart: 1, selectionEnd: 5 });

		const skipCloser = applyAutoPair('solve()', 6, 6, ')');
		expect(skipCloser).toEqual({ next: 'solve()', selectionStart: 7, selectionEnd: 7 });

		const apostrophe = applyAutoPair("don", 3, 3, "'");
		expect(apostrophe).toBeNull();

		const backspace = applyPairBackspace('solve()', 6, 6);
		expect(backspace).toEqual({ next: 'solve', selectionStart: 5, selectionEnd: 5 });
	});

	it('toggles language-aware line comments across multi-line blocks', () => {
		const py = 'x = 1\ny = 2';
		const commented = toggleLineComments(py, 0, py.length, getCodeLanguageConfig('python').commentPrefix);
		expect(commented.next).toBe('# x = 1\n# y = 2');

		const uncommented = toggleLineComments(
			commented.next,
			0,
			commented.next.length,
			getCodeLanguageConfig('python').commentPrefix
		);
		expect(uncommented.next).toBe(py);

		const sql = 'SELECT 1;';
		expect(toggleLineComments(sql, 0, sql.length, getCodeLanguageConfig('sql').commentPrefix).next).toBe(
			'-- SELECT 1;'
		);
	});

	it('computes 1-indexed cursor line, column, and total line count', () => {
		const src = 'line1\n  line2\nline3';
		expect(computeCursorPosition(src, 0)).toEqual({ line: 1, col: 1, lineCount: 3 });
		expect(computeCursorPosition(src, 8)).toEqual({ line: 2, col: 3, lineCount: 3 });
		expect(computeCursorPosition(src, src.length)).toEqual({ line: 3, col: 6, lineCount: 3 });
	});
});
