import { safeExternalUrl } from '$lib/markdown/render';
import { isTauriRuntime } from '$lib/sync/http';

export type SubmitPlatform = 'leetcode' | 'neetcode';
export type SubmitBridgeAction = 'fill' | 'run' | 'submit';

export interface TargetUrls {
	leetcodeUrl: string | null;
	neetcodeUrl: string | null;
	fallbackUrl: string | null;
	isNeetCodePriority: boolean;
}

export function resolveTargetUrls(input: {
	slug?: string | null;
	ref?: string | null;
	lists?: string[];
}): TargetUrls {
	const slug = input.slug?.trim() || '';
	const safeRef = safeExternalUrl(input.ref);

	let leetcodeUrl: string | null = null;
	if (safeRef && /(^|\.)leetcode\.com$/i.test(new URL(safeRef).hostname)) {
		leetcodeUrl = safeRef;
	} else if (slug) {
		leetcodeUrl = `https://leetcode.com/problems/${encodeURIComponent(slug)}/`;
	}

	const neetcodeUrl = slug ? `https://neetcode.io/problems/${encodeURIComponent(slug)}` : null;
	const fallbackUrl = safeRef && safeRef !== leetcodeUrl ? safeRef : null;
	const isNeetCodePriority = Boolean(
		input.lists?.some((l) => l === 'NeetCode 150' || l === 'Blind 75')
	);

	return {
		leetcodeUrl,
		neetcodeUrl,
		fallbackUrl,
		isNeetCodePriority
	};
}

function legacyCopyFallback(text: string): boolean {
	if (typeof document === 'undefined') return false;
	const previousFocus = document.activeElement as HTMLElement | null;
	const field = Object.assign(document.createElement('textarea'), { value: text });
	field.setAttribute('readonly', '');
	field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
	document.body.append(field);
	field.select();
	try {
		return document.execCommand('copy');
	} catch {
		return false;
	} finally {
		field.remove();
		previousFocus?.focus?.({ preventScroll: true });
	}
}

export async function copyCodeToClipboard(code: string): Promise<boolean> {
	if (!code) return false;
	if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
		try {
			await navigator.clipboard.writeText(code);
			return true;
		} catch {
			return legacyCopyFallback(code);
		}
	}
	return legacyCopyFallback(code);
}

export async function openExternalTargetUrl(rawUrl: string): Promise<boolean> {
	const safe = safeExternalUrl(rawUrl);
	if (!safe || typeof window === 'undefined') return false;

	if (isTauriRuntime()) {
		try {
			const { openUrl } = await import('@tauri-apps/plugin-opener');
			await openUrl(safe);
			return true;
		} catch {
			return false;
		}
	}

	const win = window.open(safe, '_blank', 'noopener,noreferrer');
	return Boolean(win);
}

export async function copyAndOpenTarget(
	code: string,
	targetUrl: string
): Promise<{ copied: boolean; opened: boolean }> {
	const copied = await copyCodeToClipboard(code);
	const opened = await openExternalTargetUrl(targetUrl);
	return { copied, opened };
}

/**
 * Validates that a postMessage MessageEvent matches the current window's exact origin
 * using the spec Origin API when available, with a normalized URL fallback.
 */
export function isSameWindowOrigin(event: MessageEvent, currentOrigin: string): boolean {
	if (!currentOrigin || currentOrigin === 'null') return false;
	const OriginCtor = (globalThis as unknown as {
		Origin?: { from: (val: unknown) => { isSameOrigin: (other: unknown) => boolean } };
	}).Origin;

	if (OriginCtor && typeof OriginCtor.from === 'function') {
		try {
			const expected = OriginCtor.from(currentOrigin);
			try {
				return OriginCtor.from(event).isSameOrigin(expected);
			} catch {
				return OriginCtor.from(event.origin).isSameOrigin(expected);
			}
		} catch {
			return false;
		}
	}

	try {
		return new URL(event.origin).origin === new URL(currentOrigin).origin;
	} catch {
		return false;
	}
}

export interface BridgeStatus {
	installed: boolean;
	version?: string;
}

export interface BridgeSubmitRequest {
	target: SubmitPlatform;
	slug: string;
	language: string;
	code: string;
	action: SubmitBridgeAction;
	url: string;
}

export interface BridgeSubmitResponse {
	ok: boolean;
	message: string;
}

/**
 * Probe the optional Prepin Bridge Chrome Extension via same-origin window.postMessage.
 */
export async function probePrepinBridge(timeoutMs = 500): Promise<BridgeStatus> {
	if (typeof window === 'undefined' || isTauriRuntime()) {
		return { installed: false };
	}
	const origin = window.location.origin;
	if (!origin || origin === 'null' || !/^https?:/i.test(origin)) {
		return { installed: false };
	}

	return new Promise<BridgeStatus>((resolve) => {
		let done = false;
		const requestId = `ping-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

		const cleanup = () => {
			window.removeEventListener('message', onMessage);
			clearTimeout(timer);
		};

		const onMessage = (event: MessageEvent) => {
			if (event.source !== window || !isSameWindowOrigin(event, origin)) return;
			const data = event.data as { type?: string; requestId?: string; version?: string } | null;
			if (data?.type === 'PREPIN_BRIDGE_PONG' && data.requestId === requestId) {
				done = true;
				cleanup();
				resolve({ installed: true, version: data.version });
			}
		};

		const timer = setTimeout(() => {
			if (!done) {
				cleanup();
				resolve({ installed: false });
			}
		}, timeoutMs);

		window.addEventListener('message', onMessage);
		window.postMessage({ type: 'PREPIN_BRIDGE_PING', requestId }, origin);
	});
}

export async function sendSolutionViaBridge(
	payload: BridgeSubmitRequest,
	timeoutMs = 3000
): Promise<BridgeSubmitResponse> {
	if (typeof window === 'undefined' || isTauriRuntime()) {
		return { ok: false, message: 'Browser extension bridge is only available on Web.' };
	}
	const origin = window.location.origin;
	if (!origin || origin === 'null') {
		return { ok: false, message: 'Unsupported origin.' };
	}

	return new Promise<BridgeSubmitResponse>((resolve) => {
		let done = false;
		const requestId = `sub-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

		const cleanup = () => {
			window.removeEventListener('message', onMessage);
			clearTimeout(timer);
		};

		const onMessage = (event: MessageEvent) => {
			if (event.source !== window || !isSameWindowOrigin(event, origin)) return;
			const data = event.data as {
				type?: string;
				requestId?: string;
				ok?: boolean;
				message?: string;
			} | null;
			if (data?.type === 'PREPIN_SUBMIT_ACK' && data.requestId === requestId) {
				done = true;
				cleanup();
				resolve({
					ok: Boolean(data.ok),
					message: data.message || (data.ok ? 'Sent to tab.' : 'Extension bridge failed.')
				});
			}
		};

		const timer = setTimeout(() => {
			if (!done) {
				cleanup();
				resolve({
					ok: false,
					message: 'Extension did not respond. Make sure Prepin Bridge is enabled.'
				});
			}
		}, timeoutMs);

		window.addEventListener('message', onMessage);
		window.postMessage({ type: 'PREPIN_SUBMIT_SOLUTION', requestId, payload }, origin);
	});
}
