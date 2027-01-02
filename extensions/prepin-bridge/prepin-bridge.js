const ALLOWED_ORIGINS = new Set([
	'https://prepin.pawel.in',
	'https://prepin.pages.dev'
]);

function isTrustedPrepinOrigin(origin) {
	if (!origin || origin === 'null') return false;
	if (ALLOWED_ORIGINS.has(origin)) return true;
	try {
		const url = new URL(origin);
		return (
			url.protocol === 'http:' &&
			(url.hostname === 'localhost' || url.hostname === '127.0.0.1')
		);
	} catch {
		return false;
	}
}

window.addEventListener('message', (event) => {
	if (event.source !== window) return;
	if (!isTrustedPrepinOrigin(event.origin) || event.origin !== window.location.origin) return;

	const data = event.data;
	if (!data || typeof data !== 'object') return;

	if (data.type === 'PREPIN_BRIDGE_PING') {
		window.postMessage(
			{
				type: 'PREPIN_BRIDGE_PONG',
				requestId: data.requestId,
				version: chrome.runtime.getManifest().version
			},
			window.location.origin
		);
		return;
	}

	if (data.type === 'PREPIN_SUBMIT_SOLUTION' && data.payload) {
		chrome.runtime.sendMessage(
			{ type: 'PREPIN_DISPATCH_SOLUTION', payload: data.payload },
			(response) => {
				const err = chrome.runtime.lastError;
				window.postMessage(
					{
						type: 'PREPIN_SUBMIT_ACK',
						requestId: data.requestId,
						ok: Boolean(!err && response?.ok),
						message: err
							? err.message
							: response?.message || 'Dispatched to target tab.'
					},
					window.location.origin
				);
			}
		);
	}
});
