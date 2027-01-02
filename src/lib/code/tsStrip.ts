/**
 * Lightweight, zero-dependency TypeScript syntax stripper for browser Worker execution.
 * Preserves string literals, template literals, and comments verbatim while stripping
 * common TS-only syntax (`interface`, `type` aliases, parameter/return/variable type
 * annotations, `as Type`, non-null `!`, and generic parameters on declarations).
 */

interface ProtectedSegment {
	placeholder: string;
	raw: string;
}

function maskStringsAndComments(source: string): {
	masked: string;
	segments: ProtectedSegment[];
} {
	const segments: ProtectedSegment[] = [];
	let out = '';
	let i = 0;

	const pushSegment = (raw: string) => {
		const placeholder = `__PREPIN_SEG_${segments.length}__`;
		segments.push({ placeholder, raw });
		out += placeholder;
	};

	while (i < source.length) {
		const ch = source[i];
		const next = source[i + 1] ?? '';

		// Line comment
		if (ch === '/' && next === '/') {
			const end = source.indexOf('\n', i);
			const slice = end === -1 ? source.slice(i) : source.slice(i, end);
			pushSegment(slice);
			i += slice.length;
			continue;
		}

		// Block comment
		if (ch === '/' && next === '*') {
			const end = source.indexOf('*/', i + 2);
			const slice = end === -1 ? source.slice(i) : source.slice(i, end + 2);
			pushSegment(slice);
			i += slice.length;
			continue;
		}

		// Quotes & template literals
		if (ch === '"' || ch === "'" || ch === '`') {
			const quote = ch;
			let j = i + 1;
			while (j < source.length) {
				if (source[j] === '\\') {
					j += 2;
					continue;
				}
				if (quote === '`' && source[j] === '$' && source[j + 1] === '{') {
					// Preserve interpolation expressions unmasked so TS inside ${...} can still be stripped
					break;
				}
				if (source[j] === quote) {
					j++;
					break;
				}
				j++;
			}
			if (quote === '`' && source[j] === '$' && source[j + 1] === '{') {
				// Mask only up to `${`, leave expression unmasked, and let closing `}` stay valid JS
				pushSegment(source.slice(i, j));
				out += '${';
				i = j + 2;
				continue;
			}
			pushSegment(source.slice(i, j));
			i = j;
			continue;
		}

		out += ch;
		i++;
	}

	return { masked: out, segments };
}

function restoreSegments(text: string, segments: ProtectedSegment[]): string {
	let result = text;
	for (let idx = segments.length - 1; idx >= 0; idx--) {
		result = result.replace(segments[idx].placeholder, () => segments[idx].raw);
	}
	return result;
}

function stripBalancedBlock(code: string, pattern: RegExp): string {
	let current = code;
	let guard = 0;
	while (guard++ < 100) {
		pattern.lastIndex = 0;
		const match = pattern.exec(current);
		if (!match) break;
		const start = match.index;
		const braceOpen = current.indexOf('{', start + match[0].length - 1);
		if (braceOpen === -1) break;
		let depth = 0;
		let pos = braceOpen;
		while (pos < current.length) {
			if (current[pos] === '{') depth++;
			else if (current[pos] === '}') {
				depth--;
				if (depth === 0) {
					pos++;
					break;
				}
			}
			pos++;
		}
		current = `${current.slice(0, start)}${current.slice(pos)}`;
	}
	return current;
}

function stripReturnTypeBeforeBody(code: string): string {
	// Matches `): SomeType {` or `): SomeType =>` without touching ternary `:`
	let out = '';
	let i = 0;
	while (i < code.length) {
		if (code[i] === ')' && code.slice(i + 1).match(/^\s*:/)) {
			const colonOffset = code.indexOf(':', i + 1);
			let j = colonOffset + 1;
			let angle = 0;
			let paren = 0;
			let bracket = 0;
			let brace = 0;
			let foundEnd = -1;
			while (j < code.length) {
				const c = code[j];
				if (c === '<') angle++;
				else if (c === '>') {
					if (angle > 0) angle--;
				} else if (c === '(') paren++;
				else if (c === ')') {
					if (paren > 0) paren--;
				} else if (c === '[') bracket++;
				else if (c === ']') {
					if (bracket > 0) bracket--;
				} else if (c === '{') {
					if (angle === 0 && paren === 0 && bracket === 0 && brace === 0) {
						foundEnd = j;
						break;
					}
					brace++;
				} else if (c === '}') {
					if (brace > 0) brace--;
				} else if (c === '=' && code[j + 1] === '>' && angle === 0 && paren === 0 && bracket === 0 && brace === 0) {
					foundEnd = j;
					break;
				} else if (c === ';' || c === '\n') {
					if (angle === 0 && paren === 0 && bracket === 0 && brace === 0) break;
				}
				j++;
			}
			if (foundEnd !== -1) {
				out += ') ';
				i = foundEnd;
				continue;
			}
		}
		out += code[i];
		i++;
	}
	return out;
}

function stripSimpleParameterAndVarTypes(code: string): string {
	// Strip `: Type` in function parameters and variable declarations (`let x: number = 1`)
	const typeExpr = String.raw`[A-Za-z_$][\w$.]*(?:<[^()={}\n;]+>)?(?:\[\])*(?:\s*\|\s*[A-Za-z_$][\w$.]*(?:<[^()={}\n;]+>)?(?:\[\])*)*`;

	// Variable declarations: const/let/var name: Type =
	let next = code.replace(
		new RegExp(String.raw`\b(const|let|var)\s+([A-Za-z_$][\w$]*)\s*:\s*${typeExpr}(\s*=)`, 'g'),
		'$1 $2$3'
	);

	// Optional & typed parameters inside (...) — handles `(a: number, b?: string = 'x')`
	next = next.replace(
		new RegExp(String.raw`([(,]\s*(?:\.\.\.)?[A-Za-z_$][\w$]*)\??\s*:\s*(?:${typeExpr}|\{[^}\n]*\}|\[[^\]\n]*\])`, 'g'),
		'$1'
	);

	// Generic type params on function/class declarations: `function foo<T extends X>(...)`
	next = next.replace(
		/\b(function\s+[A-Za-z_$][\w$]*|class\s+[A-Za-z_$][\w$]*)\s*<[^()\n{}]+>/g,
		'$1'
	);

	// `as Type` assertions (e.g. `arr as number[]`, `x as const`)
	next = next.replace(
		new RegExp(String.raw`\s+as\s+(?:const\b|${typeExpr})`, 'g'),
		''
	);

	// Access modifiers & readonly inside classes
	next = next.replace(/\b(public|private|protected|readonly)\s+/g, '');

	return next;
}

export function stripTypeScriptTypes(source: string): string {
	if (!source.trim()) return source;
	const { masked, segments } = maskStringsAndComments(source);

	let code = masked;
	// Remove `export type ...` and `type Foo = ...;` (single-line or object block)
	code = stripBalancedBlock(code, /(?:^|\n)\s*(?:export\s+)?interface\s+[A-Za-z_$][\w$]*(?:<[^>{}\n]+>)?(?:\s+extends\s+[^{}\n]+)?\s*\{/g);
	code = stripBalancedBlock(code, /(?:^|\n)\s*(?:export\s+)?type\s+[A-Za-z_$][\w$]*(?:<[^>{}\n]+>)?\s*=\s*\{/g);
	code = code.replace(/(?:^|\n)\s*(?:export\s+)?type\s+[A-Za-z_$][\w$]*(?:<[^>\n]+>)?\s*=[^\n;]+;?/g, '');

	code = stripReturnTypeBeforeBody(code);
	code = stripSimpleParameterAndVarTypes(code);

	return restoreSegments(code, segments);
}
