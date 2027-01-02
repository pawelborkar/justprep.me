export interface CodeLanguageConfig {
	id: string;
	label: string;
	indentUnit: string;
	tabSize: number;
	commentPrefix: string;
	runnable: boolean;
}

export const CODE_LANGUAGES: readonly CodeLanguageConfig[] = [
	{ id: 'javascript', label: 'JavaScript', indentUnit: '  ', tabSize: 2, commentPrefix: '// ', runnable: true },
	{ id: 'typescript', label: 'TypeScript', indentUnit: '  ', tabSize: 2, commentPrefix: '// ', runnable: true },
	{ id: 'python', label: 'Python', indentUnit: '    ', tabSize: 4, commentPrefix: '# ', runnable: false },
	{ id: 'cpp', label: 'C++', indentUnit: '    ', tabSize: 4, commentPrefix: '// ', runnable: false },
	{ id: 'java', label: 'Java', indentUnit: '    ', tabSize: 4, commentPrefix: '// ', runnable: false },
	{ id: 'go', label: 'Go', indentUnit: '    ', tabSize: 4, commentPrefix: '// ', runnable: false },
	{ id: 'rust', label: 'Rust', indentUnit: '    ', tabSize: 4, commentPrefix: '// ', runnable: false },
	{ id: 'c', label: 'C', indentUnit: '    ', tabSize: 4, commentPrefix: '// ', runnable: false },
	{ id: 'sql', label: 'SQL', indentUnit: '  ', tabSize: 2, commentPrefix: '-- ', runnable: false }
] as const;

const LANG_MAP = new Map<string, CodeLanguageConfig>(CODE_LANGUAGES.map((l) => [l.id, l]));

export function getCodeLanguageConfig(lang: string): CodeLanguageConfig {
	return LANG_MAP.get(lang) ?? CODE_LANGUAGES[0];
}

export interface TextEditResult {
	next: string;
	selectionStart: number;
	selectionEnd: number;
}

export interface HistoryEntry {
	text: string;
	selectionStart: number;
	selectionEnd: number;
	timestamp: number;
}

export interface CodeHistory {
	undoStack: HistoryEntry[];
	redoStack: HistoryEntry[];
}

export function createCodeHistory(
	initialText = '',
	selectionStart = 0,
	selectionEnd = 0
): CodeHistory {
	return {
		undoStack: [{ text: initialText, selectionStart, selectionEnd, timestamp: Date.now() }],
		redoStack: []
	};
}

export function pushCodeHistory(
	history: CodeHistory,
	text: string,
	selectionStart: number,
	selectionEnd: number,
	coalesceMs = 450
): CodeHistory {
	const top = history.undoStack[history.undoStack.length - 1];
	const now = Date.now();
	if (top && top.text === text) {
		return history;
	}
	if (
		coalesceMs > 0 &&
		top &&
		history.undoStack.length > 1 &&
		now - top.timestamp < coalesceMs &&
		Math.abs(text.length - top.text.length) <= 2
	) {
		const updated = [...history.undoStack];
		updated[updated.length - 1] = { text, selectionStart, selectionEnd, timestamp: now };
		return { undoStack: updated, redoStack: [] };
	}
	const nextStack = [...history.undoStack, { text, selectionStart, selectionEnd, timestamp: now }];
	if (nextStack.length > 200) nextStack.shift();
	return { undoStack: nextStack, redoStack: [] };
}

export function undoCodeHistory(history: CodeHistory): {
	history: CodeHistory;
	entry: HistoryEntry | null;
} {
	if (history.undoStack.length <= 1) return { history, entry: null };
	const popped = history.undoStack[history.undoStack.length - 1];
	const nextUndo = history.undoStack.slice(0, -1);
	const prev = nextUndo[nextUndo.length - 1];
	return {
		history: {
			undoStack: nextUndo,
			redoStack: [...history.redoStack, popped]
		},
		entry: prev
	};
}

export function redoCodeHistory(history: CodeHistory): {
	history: CodeHistory;
	entry: HistoryEntry | null;
} {
	if (history.redoStack.length === 0) return { history, entry: null };
	const restored = history.redoStack[history.redoStack.length - 1];
	return {
		history: {
			undoStack: [...history.undoStack, restored],
			redoStack: history.redoStack.slice(0, -1)
		},
		entry: restored
	};
}

const PAIRS: Record<string, string> = {
	'(': ')',
	'[': ']',
	'{': '}',
	'"': '"',
	"'": "'",
	'`': '`'
};

const CLOSERS = new Set(Object.values(PAIRS));
const QUOTES = new Set(['"', "'", '`']);

/**
 * Indent or outdent at the current cursor or across all lines intersecting [start, end].
 */
export function applyTabIndent(
	text: string,
	start: number,
	end: number,
	indentUnit: string,
	shiftKey: boolean
): TextEditResult {
	const hasSelection = start !== end;
	const selectedText = text.slice(start, end);
	const isMultiLine = hasSelection && selectedText.includes('\n');

	if (!shiftKey && !isMultiLine) {
		const next = `${text.slice(0, start)}${indentUnit}${text.slice(end)}`;
		const pos = start + indentUnit.length;
		return { next, selectionStart: pos, selectionEnd: pos };
	}

	const blockStart = text.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
	const nextNewline = text.indexOf('\n', end);
	const blockEnd = nextNewline === -1 ? text.length : nextNewline;
	const block = text.slice(blockStart, blockEnd);
	const lines = block.split('\n');

	let firstLineDelta = 0;
	let totalDelta = 0;

	const updatedLines = lines.map((line, idx) => {
		if (!shiftKey) {
			if (idx === 0) firstLineDelta = indentUnit.length;
			totalDelta += indentUnit.length;
			return `${indentUnit}${line}`;
		}

		let removed = 0;
		if (line.startsWith(indentUnit)) {
			removed = indentUnit.length;
		} else if (line.startsWith('\t')) {
			removed = 1;
		} else {
			const match = line.match(/^ +/);
			if (match) removed = Math.min(match[0].length, indentUnit.length);
		}
		if (idx === 0) firstLineDelta = -removed;
		totalDelta -= removed;
		return line.slice(removed);
	});

	const next = `${text.slice(0, blockStart)}${updatedLines.join('\n')}${text.slice(blockEnd)}`;
	const nextStart = Math.max(blockStart, start + firstLineDelta);
	const nextEnd = Math.max(nextStart, end + totalDelta);
	return { next, selectionStart: nextStart, selectionEnd: nextEnd };
}

/**
 * Smart Enter: preserves indentation, adds an extra level after `{`, `:`, `[`, `(`,
 * and splits matching brackets `{|}` across an indented middle line.
 */
export function applySmartEnter(
	text: string,
	start: number,
	end: number,
	indentUnit: string
): TextEditResult {
	const lineStart = text.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
	const beforeCaretOnLine = text.slice(lineStart, start);
	const baseIndentMatch = beforeCaretOnLine.match(/^[ \t]*/);
	const baseIndent = baseIndentMatch ? baseIndentMatch[0] : '';

	const trimmedBefore = beforeCaretOnLine.trimEnd();
	const prevChar = trimmedBefore.slice(-1);
	const nextChar = text[end] ?? '';

	const isBracketSplit =
		start === end &&
		((prevChar === '{' && nextChar === '}') ||
			(prevChar === '[' && nextChar === ']') ||
			(prevChar === '(' && nextChar === ')'));

	if (isBracketSplit) {
		const innerIndent = `${baseIndent}${indentUnit}`;
		const insertion = `\n${innerIndent}\n${baseIndent}`;
		const next = `${text.slice(0, start)}${insertion}${text.slice(end)}`;
		const caret = start + 1 + innerIndent.length;
		return { next, selectionStart: caret, selectionEnd: caret };
	}

	const shouldIndent =
		prevChar === '{' || prevChar === ':' || prevChar === '[' || prevChar === '(';
	const nextIndent = shouldIndent ? `${baseIndent}${indentUnit}` : baseIndent;
	const next = `${text.slice(0, start)}\n${nextIndent}${text.slice(end)}`;
	const caret = start + 1 + nextIndent.length;
	return { next, selectionStart: caret, selectionEnd: caret };
}

/**
 * Auto-close brackets/quotes, wrap selections, or skip over a matching closing character.
 */
export function applyAutoPair(
	text: string,
	start: number,
	end: number,
	key: string
): TextEditResult | null {
	const nextChar = text[end] ?? '';
	const prevChar = start > 0 ? text[start - 1] : '';

	if (start === end && CLOSERS.has(key) && nextChar === key) {
		// Skip over closing delimiter if already present
		if (QUOTES.has(key) && prevChar === '\\') {
			return null;
		}
		return {
			next: text,
			selectionStart: start + 1,
			selectionEnd: start + 1
		};
	}

	const closer = PAIRS[key];
	if (!closer) return null;

	if (start !== end) {
		const selected = text.slice(start, end);
		const next = `${text.slice(0, start)}${key}${selected}${closer}${text.slice(end)}`;
		return {
			next,
			selectionStart: start + 1,
			selectionEnd: end + 1
		};
	}

	// Avoid auto-closing quotes immediately after word/digit characters (e.g., don't)
	if (QUOTES.has(key) && /[A-Za-z0-9_\\]/.test(prevChar)) {
		return null;
	}

	// Only auto-close if right of caret is whitespace, EOF, or a closing delimiter/punctuation
	if (nextChar && !/[\s)\]},;:]/.test(nextChar)) {
		return null;
	}

	const next = `${text.slice(0, start)}${key}${closer}${text.slice(end)}`;
	return {
		next,
		selectionStart: start + 1,
		selectionEnd: start + 1
	};
}

/**
 * Delete both characters of an empty pair `(|)` on Backspace.
 */
export function applyPairBackspace(
	text: string,
	start: number,
	end: number
): TextEditResult | null {
	if (start !== end || start === 0) return null;
	const prevChar = text[start - 1];
	const nextChar = text[start];
	if (PAIRS[prevChar] && PAIRS[prevChar] === nextChar) {
		const next = `${text.slice(0, start - 1)}${text.slice(start + 1)}`;
		return {
			next,
			selectionStart: start - 1,
			selectionEnd: start - 1
		};
	}
	return null;
}

/**
 * Toggle line comments (e.g. `// `, `# `, `-- `) across all lines intersecting [start, end].
 */
export function toggleLineComments(
	text: string,
	start: number,
	end: number,
	commentPrefix: string
): TextEditResult {
	const blockStart = text.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
	const nextNewline = text.indexOf('\n', end);
	const blockEnd = nextNewline === -1 ? text.length : nextNewline;
	const block = text.slice(blockStart, blockEnd);
	const lines = block.split('\n');
	const trimmedPrefix = commentPrefix.trimEnd();

	const nonEmptyLines = lines.filter((l) => l.trim().length > 0);
	const allCommented =
		nonEmptyLines.length > 0 &&
		nonEmptyLines.every((l) => l.trimStart().startsWith(trimmedPrefix));

	let firstLineDelta = 0;
	let totalDelta = 0;

	const updated = lines.map((line, idx) => {
		if (!line.trim()) return line;
		const leadingMatch = line.match(/^[ \t]*/);
		const leading = leadingMatch ? leadingMatch[0] : '';
		const rest = line.slice(leading.length);

		if (allCommented) {
			const removeLen = rest.startsWith(commentPrefix)
				? commentPrefix.length
				: rest.startsWith(trimmedPrefix)
					? trimmedPrefix.length
					: 0;
			if (idx === 0) firstLineDelta = -removeLen;
			totalDelta -= removeLen;
			return `${leading}${rest.slice(removeLen)}`;
		}

		if (idx === 0) firstLineDelta = commentPrefix.length;
		totalDelta += commentPrefix.length;
		return `${leading}${commentPrefix}${rest}`;
	});

	const next = `${text.slice(0, blockStart)}${updated.join('\n')}${text.slice(blockEnd)}`;
	const nextStart = Math.max(blockStart, start + firstLineDelta);
	const nextEnd = Math.max(nextStart, end + totalDelta);
	return { next, selectionStart: nextStart, selectionEnd: nextEnd };
}

export function computeCursorPosition(
	text: string,
	selectionStart: number
): { line: number; col: number; lineCount: number } {
	const clamped = Math.max(0, Math.min(selectionStart, text.length));
	let line = 1;
	let lastNewline = -1;
	for (let i = 0; i < clamped; i++) {
		if (text.charCodeAt(i) === 10) {
			line++;
			lastNewline = i;
		}
	}
	let totalLines = line;
	for (let i = clamped; i < text.length; i++) {
		if (text.charCodeAt(i) === 10) totalLines++;
	}
	return {
		line,
		col: clamped - lastNewline,
		lineCount: totalLines
	};
}
