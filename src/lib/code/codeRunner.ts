import type { SandboxLogEntry, SandboxRunResponse } from './sandbox.worker';
import { stripTypeScriptTypes } from './tsStrip';

export interface CodeRunResult {
	ok: boolean;
	logs: SandboxLogEntry[];
	returnValue?: string;
	durationMs: number;
	error?: string;
	timedOut?: boolean;
	cspBlocked?: boolean;
}

let activeWorker: Worker | null = null;
let runSeq = 0;

export function isLanguageRunnable(language: string): boolean {
	return language === 'javascript' || language === 'typescript';
}

export function stopActiveSandboxRun(): void {
	if (activeWorker) {
		activeWorker.terminate();
		activeWorker = null;
	}
}

export async function runCodeInSandbox(
	code: string,
	language: string,
	timeoutMs = 2000
): Promise<CodeRunResult> {
	if (typeof window === 'undefined' || typeof Worker === 'undefined') {
		return {
			ok: false,
			logs: [],
			durationMs: 0,
			error: 'Web Worker execution is not available in this environment.'
		};
	}

	if (!isLanguageRunnable(language)) {
		return {
			ok: false,
			logs: [],
			durationMs: 0,
			error: `In-browser execution supports JavaScript and TypeScript. Use Copy & Open to run ${language} on LeetCode or NeetCode.`
		};
	}

	stopActiveSandboxRun();

	const executableCode = language === 'typescript' ? stripTypeScriptTypes(code) : code;
	const id = ++runSeq;

	return new Promise<CodeRunResult>((resolve) => {
		let settled = false;
		let worker: Worker;

		try {
			worker = new Worker(new URL('./sandbox.worker.ts', import.meta.url), {
				type: 'module'
			});
			activeWorker = worker;
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			resolve({
				ok: false,
				logs: [],
				durationMs: 0,
				error: `Unable to start sandbox worker: ${msg}`,
				cspBlocked: /Content Security Policy|unsafe-eval/i.test(msg)
			});
			return;
		}

		const finish = (result: CodeRunResult) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			if (activeWorker === worker) {
				activeWorker = null;
			}
			worker.terminate();
			resolve(result);
		};

		const timer = setTimeout(() => {
			finish({
				ok: false,
				logs: [],
				durationMs: timeoutMs,
				timedOut: true,
				error: `Execution timed out after ${timeoutMs}ms (possible infinite loop).`
			});
		}, timeoutMs);

		worker.addEventListener('message', (event: MessageEvent<SandboxRunResponse>) => {
			const payload = event.data;
			if (!payload || payload.id !== id) return;
			if (payload.cspBlocked) {
				finish({
					ok: false,
					logs: payload.logs ?? [],
					durationMs: payload.durationMs ?? 0,
					cspBlocked: true,
					error:
						'In-app JS execution is blocked by the desktop app Content Security Policy. Use Web/PWA to run locally, or click Copy & Open to test on LeetCode/NeetCode.'
				});
				return;
			}
			finish({
				ok: payload.ok,
				logs: payload.logs ?? [],
				returnValue: payload.returnValue,
				durationMs: payload.durationMs ?? 0,
				error: payload.error
			});
		});

		worker.addEventListener('error', (err) => {
			const msg = err.message || 'Sandbox runtime error.';
			finish({
				ok: false,
				logs: [],
				durationMs: 0,
				error: msg,
				cspBlocked: /Content Security Policy|unsafe-eval/i.test(msg)
			});
		});

		worker.postMessage({ id, code: executableCode });
	});
}
