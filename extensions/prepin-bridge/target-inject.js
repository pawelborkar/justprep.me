function showToast(text) {
	const existing = document.getElementById('prepin-bridge-toast');
	if (existing) existing.remove();
	const el = document.createElement('div');
	el.id = 'prepin-bridge-toast';
	el.textContent = text;
	el.style.cssText = [
		'position:fixed',
		'bottom:20px',
		'right:20px',
		'z-index:2147483647',
		'padding:10px 14px',
		'border-radius:10px',
		'background:#0f172a',
		'color:#f8fafc',
		'border:1px solid rgba(148,163,184,0.35)',
		'font:600 13px/1.4 system-ui,-apple-system,sans-serif',
		'box-shadow:0 10px 28px rgba(0,0,0,0.35)'
	].join(';');
	document.body.append(el);
	setTimeout(() => el.remove(), 4000);
}

function findActionButton(target, action) {
	if (action !== 'run' && action !== 'submit') return null;

	if (target === 'leetcode') {
		const locator =
			action === 'submit'
				? '[data-e2e-locator="console-submit-button"]'
				: '[data-e2e-locator="console-run-button"]';
		const direct = document.querySelector(locator);
		if (direct instanceof HTMLElement) return direct;
	}

	const wantedText = action === 'submit' ? 'submit' : 'run';
	const buttons = Array.from(document.querySelectorAll('button'));
	return (
		buttons.find((btn) => {
			if (btn.disabled) return false;
			const label = (btn.textContent || '').trim().toLowerCase();
			return label === wantedText || label.startsWith(`${wantedText} `);
		}) ?? null
	);
}

function handleApplyAction(payload, injected) {
	if (!injected) {
		showToast('Prepin: Tab opened. Use Cmd/Ctrl+V if editor was still loading.');
		return;
	}

	if (payload.action === 'run' || payload.action === 'submit') {
		setTimeout(() => {
			const btn = findActionButton(payload.target, payload.action);
			if (btn) {
				btn.click();
				showToast(
					`Prepin: Code injected & ${payload.action === 'submit' ? 'Submitted' : 'Run triggered'}.`
				);
			} else {
				showToast('Prepin: Code injected. Click Run/Submit in the editor.');
			}
		}, 350);
		return;
	}

	showToast('Prepin: Solution filled into editor.');
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
	if (message?.type === 'PREPIN_APPLY_ACTION' && message.payload) {
		handleApplyAction(message.payload, Boolean(message.injected));
		sendResponse({ ok: true });
	}
});
