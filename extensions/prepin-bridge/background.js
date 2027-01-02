const PENDING_TTL_MS = 120_000;

function pendingStorageKey(target, slug) {
	return `pending:${target}:${slug}`;
}

function buildTargetUrlPattern(target, slug) {
	const cleanSlug = encodeURIComponent(slug);
	return target === 'neetcode'
		? `https://neetcode.io/problems/${cleanSlug}*`
		: `https://leetcode.com/problems/${cleanSlug}*`;
}

function injectCodeIntoPageMainWorld(code) {
	try {
		const monaco = window.monaco;
		if (monaco?.editor?.getModels) {
			const models = monaco.editor.getModels();
			if (Array.isArray(models) && models.length > 0) {
				const targetModel =
					models.find((m) => !m.isDisposed?.()) ?? models[0];
				if (targetModel && typeof targetModel.setValue === 'function') {
					targetModel.setValue(code);
					return { ok: true, method: 'monaco' };
				}
			}
		}
		return { ok: false, reason: 'monaco-unavailable' };
	} catch (err) {
		return { ok: false, reason: err instanceof Error ? err.message : String(err) };
	}
}

async function waitForTabComplete(tabId, timeoutMs = 15_000) {
	const tab = await chrome.tabs.get(tabId);
	if (tab.status === 'complete') return;

	await new Promise((resolve) => {
		let settled = false;
		const finish = () => {
			if (settled) return;
			settled = true;
			chrome.tabs.onUpdated.removeListener(onUpdated);
			clearTimeout(timer);
			resolve();
		};
		const onUpdated = (updatedId, changeInfo) => {
			if (updatedId === tabId && changeInfo.status === 'complete') {
				finish();
			}
		};
		const timer = setTimeout(finish, timeoutMs);
		chrome.tabs.onUpdated.addListener(onUpdated);
	});
}

async function applySolutionToTab(tabId, payload) {
	await waitForTabComplete(tabId);
	// Give SPA frameworks (LeetCode / NeetCode) a short moment to mount Monaco
	await new Promise((r) => setTimeout(r, 900));

	const execResults = await chrome.scripting.executeScript({
		target: { tabId },
		world: 'MAIN',
		func: injectCodeIntoPageMainWorld,
		args: [payload.code]
	});

	const mainResult = execResults?.[0]?.result ?? { ok: false };
	await chrome.tabs.sendMessage(tabId, {
		type: 'PREPIN_APPLY_ACTION',
		payload,
		injected: Boolean(mainResult.ok)
	}).catch(() => {});

	return mainResult;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
	if (message?.type === 'PREPIN_DISPATCH_SOLUTION') {
		(async () => {
			const payload = message.payload;
			if (!payload?.slug || !payload?.code || !payload?.url) {
				sendResponse({ ok: false, message: 'Missing problem slug or code.' });
				return;
			}

			const key = pendingStorageKey(payload.target, payload.slug);
			await chrome.storage.local.set({
				[key]: { ...payload, createdAt: Date.now() }
			});

			const pattern = buildTargetUrlPattern(payload.target, payload.slug);
			const existingTabs = await chrome.tabs.query({ url: pattern });
			let targetTab;

			if (existingTabs.length > 0) {
				targetTab = existingTabs[0];
				await chrome.tabs.update(targetTab.id, { active: true });
				if (targetTab.windowId !== undefined) {
					await chrome.windows.update(targetTab.windowId, { focused: true });
				}
			} else {
				targetTab = await chrome.tabs.create({ url: payload.url, active: true });
			}

			const result = await applySolutionToTab(targetTab.id, payload);
			if (result.ok) {
				await chrome.storage.local.remove(key);
				const verb =
					payload.action === 'submit'
						? 'Sent & clicked Submit'
						: payload.action === 'run'
							? 'Sent & clicked Run'
							: 'Filled editor';
				sendResponse({
					ok: true,
					message: `${verb} on ${payload.target === 'neetcode' ? 'NeetCode' : 'LeetCode'}.`
				});
			} else {
				sendResponse({
					ok: true,
					message: 'Opened tab. Paste if editor was still loading.'
				});
			}
		})().catch((err) => {
			sendResponse({
				ok: false,
				message: err instanceof Error ? err.message : 'Bridge error.'
			});
		});
		return true;
	}

	if (message?.type === 'PREPIN_CHECK_PENDING') {
		(async () => {
			const key = pendingStorageKey(message.target, message.slug);
			const stored = await chrome.storage.local.get(key);
			const entry = stored[key];
			if (!entry || Date.now() - Number(entry.createdAt ?? 0) > PENDING_TTL_MS) {
				if (entry) await chrome.storage.local.remove(key);
				sendResponse({ payload: null });
				return;
			}
			sendResponse({ payload: entry });
		})();
		return true;
	}
});
