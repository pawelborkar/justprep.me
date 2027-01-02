/// <reference lib="webworker" />

export interface SandboxLogEntry {
	level: 'log' | 'info' | 'warn' | 'error';
	text: string;
}

export interface SandboxRunResponse {
	id: number;
	ok: boolean;
	logs: SandboxLogEntry[];
	returnValue?: string;
	durationMs: number;
	error?: string;
	cspBlocked?: boolean;
}

const MAX_LOGS = 200;
const MAX_LINE_CHARS = 2000;

function formatValue(val: unknown, seen = new WeakSet<object>(), depth = 0): string {
	if (val === undefined) return 'undefined';
	if (val === null) return 'null';
	if (typeof val === 'string') return depth === 0 ? val : JSON.stringify(val);
	if (typeof val === 'number' || typeof val === 'boolean') return String(val);
	if (typeof val === 'bigint') return `${val}n`;
	if (typeof val === 'symbol') return val.toString();
	if (typeof val === 'function') return `[Function ${val.name || 'anonymous'}]`;
	if (val instanceof Error) return `${val.name}: ${val.message}`;

	if (typeof val === 'object') {
		if (seen.has(val)) return '[Circular]';
		if (depth >= 4) return Array.isArray(val) ? '[Array]' : '[Object]';
		seen.add(val);

		if (val instanceof Map) {
			const entries = [...val.entries()]
				.slice(0, 30)
				.map(([k, v]) => `${formatValue(k, seen, depth + 1)} => ${formatValue(v, seen, depth + 1)}`);
			return `Map(${val.size}) { ${entries.join(', ')} }`;
		}
		if (val instanceof Set) {
			const items = [...val.values()].slice(0, 30).map((v) => formatValue(v, seen, depth + 1));
			return `Set(${val.size}) { ${items.join(', ')} }`;
		}
		if (Array.isArray(val)) {
			const items = val.slice(0, 60).map((v) => formatValue(v, seen, depth + 1));
			if (val.length > 60) items.push(`… +${val.length - 60} more`);
			return `[${items.join(', ')}]`;
		}
		const keys = Object.keys(val as Record<string, unknown>);
		const pairs = keys.slice(0, 40).map((k) => {
			const v = (val as Record<string, unknown>)[k];
			return `${k}: ${formatValue(v, seen, depth + 1)}`;
		});
		if (keys.length > 40) pairs.push(`… +${keys.length - 40} keys`);
		return `{ ${pairs.join(', ')} }`;
	}

	return String(val);
}

function formatArgs(args: unknown[]): string {
	const raw = args.map((a) => formatValue(a)).join(' ');
	return raw.length > MAX_LINE_CHARS ? `${raw.slice(0, MAX_LINE_CHARS)}…` : raw;
}

self.addEventListener('message', (event: MessageEvent<{ id: number; code: string }>) => {
	const { id, code } = event.data ?? { id: 0, code: '' };
	const logs: SandboxLogEntry[] = [];
	const pushLog = (level: SandboxLogEntry['level'], args: unknown[]) => {
		if (logs.length >= MAX_LOGS) {
			if (logs.length === MAX_LOGS) {
				logs.push({ level: 'warn', text: `… output truncated at ${MAX_LOGS} lines` });
			}
			return;
		}
		logs.push({ level, text: formatArgs(args) });
	};

	const sandboxConsole = {
		log: (...args: unknown[]) => pushLog('log', args),
		info: (...args: unknown[]) => pushLog('info', args),
		warn: (...args: unknown[]) => pushLog('warn', args),
		error: (...args: unknown[]) => pushLog('error', args),
		table: (data: unknown) => pushLog('log', [data]),
		dir: (data: unknown) => pushLog('log', [data])
	};

	const start = performance.now();
	try {
		const runner = new Function(
			'console',
			'fetch',
			'XMLHttpRequest',
			'WebSocket',
			'EventSource',
			'importScripts',
			'navigator',
			`"use strict";\n${code}`
		);
		const result = runner(
			sandboxConsole,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined
		);
		const durationMs = Math.max(0, Math.round((performance.now() - start) * 10) / 10);
		const response: SandboxRunResponse = {
			id,
			ok: true,
			logs,
			durationMs,
			...(result !== undefined ? { returnValue: formatValue(result) } : {})
		};
		self.postMessage(response);
	} catch (err) {
		const durationMs = Math.max(0, Math.round((performance.now() - start) * 10) / 10);
		const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
		const cspBlocked =
			err instanceof EvalError ||
			/Content Security Policy|unsafe-eval/i.test(message);
		const response: SandboxRunResponse = {
			id,
			ok: false,
			logs,
			durationMs,
			error: message,
			cspBlocked
		};
		self.postMessage(response);
	}
});
