export interface TemplateQuestionInput {
	title: string;
	slug?: string;
	category: string;
	difficulty?: string;
	brief?: string;
	code?: string;
}

export function defaultCodeLanguageForQuestion(
	category: string,
	preferredLang?: string | null
): string {
	const cat = category.toLowerCase();
	if (cat === 'python') return 'python';
	if (cat === 'database') return 'sql';
	if (cat === 'javascript' || cat === 'react' || cat === 'machine') return 'javascript';
	if (preferredLang && preferredLang.trim()) return preferredLang;
	return 'javascript';
}

function slugToCamelCase(slug: string): string {
	const parts = slug
		.toLowerCase()
		.replace(/[^a-z0-9-]+/g, '-')
		.split('-')
		.filter(Boolean);
	if (parts.length === 0) return 'solve';
	const [first, ...rest] = parts;
	const safeFirst = /^\d/.test(first) ? `solve${first}` : first;
	return (
		safeFirst +
		rest.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('')
	);
}

function slugToSnakeCase(slug: string): string {
	const cleaned = slug
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '_')
		.replace(/^_+|_+$/g, '');
	if (!cleaned) return 'solve';
	return /^\d/.test(cleaned) ? `solve_${cleaned}` : cleaned;
}

export function buildStarterTemplate(q: TemplateQuestionInput, language: string): string {
	const fnCamel = slugToCamelCase(q.slug || q.title);
	const fnSnake = slugToSnakeCase(q.slug || q.title);
	const diffTag = q.difficulty ? ` (${q.difficulty})` : '';

	if (!q.slug && q.code && (language === 'javascript' || language === 'typescript' || language === 'python' || language === 'sql')) {
		return q.code.trimEnd() + '\n';
	}

	switch (language) {
		case 'javascript':
			return [
				`// ${q.title}${diffTag}`,
				`// Time: O(?) · Space: O(?)`,
				``,
				`function ${fnCamel}(/* args */) {`,
				`  `,
				`}`,
				``,
				`// Quick local test`,
				`console.log(${fnCamel}());`,
				``
			].join('\n');

		case 'typescript':
			return [
				`// ${q.title}${diffTag}`,
				`// Time: O(?) · Space: O(?)`,
				``,
				`function ${fnCamel}(/* args */): unknown {`,
				`  return null;`,
				`}`,
				``,
				`console.log(${fnCamel}());`,
				``
			].join('\n');

		case 'python':
			return [
				`# ${q.title}${diffTag}`,
				`# Time: O(?) · Space: O(?)`,
				``,
				`class Solution:`,
				`    def ${fnCamel}(self):`,
				`        pass`,
				``
			].join('\n');

		case 'cpp':
			return [
				`// ${q.title}${diffTag}`,
				`// Time: O(?) · Space: O(?)`,
				``,
				`class Solution {`,
				`public:`,
				`    // Implement ${fnCamel}`,
				`};`,
				``
			].join('\n');

		case 'java':
			return [
				`// ${q.title}${diffTag}`,
				`// Time: O(?) · Space: O(?)`,
				``,
				`class Solution {`,
				`    // Implement ${fnCamel}`,
				`}`,
				``
			].join('\n');

		case 'go':
			return [
				`// ${q.title}${diffTag}`,
				`// Time: O(?) · Space: O(?)`,
				``,
				`func ${fnCamel}() {`,
				`    `,
				`}`,
				``
			].join('\n');

		case 'rust':
			return [
				`// ${q.title}${diffTag}`,
				`// Time: O(?) · Space: O(?)`,
				``,
				`impl Solution {`,
				`    pub fn ${fnSnake}() {`,
				`        `,
				`    }`,
				`}`,
				``
			].join('\n');

		case 'c':
			return [
				`// ${q.title}${diffTag}`,
				`// Time: O(?) · Space: O(?)`,
				``,
				`// Implement ${fnSnake}`,
				``
			].join('\n');

		case 'sql':
			return [
				`-- ${q.title}${diffTag}`,
				``,
				`SELECT 1;`,
				``
			].join('\n');

		default:
			return `// ${q.title}${diffTag}\n\n`;
	}
}
