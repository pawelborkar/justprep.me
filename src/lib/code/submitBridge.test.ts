import { describe, expect, it } from 'vitest';
import { isSameWindowOrigin, resolveTargetUrls } from './submitBridge';
import { isValidSnapshot } from '$lib/sync/backup';

describe('submitBridge & solution snapshot validation', () => {
	it('resolves LeetCode and NeetCode target URLs and detects NeetCode/Blind75 priority', () => {
		const nc = resolveTargetUrls({
			slug: 'two-sum',
			ref: 'https://leetcode.com/problems/two-sum/',
			lists: ['NeetCode 150', 'Blind 75']
		});
		expect(nc).toEqual({
			leetcodeUrl: 'https://leetcode.com/problems/two-sum/',
			neetcodeUrl: 'https://neetcode.io/problems/two-sum',
			fallbackUrl: null,
			isNeetCodePriority: true
		});

		const custom = resolveTargetUrls({
			ref: 'https://docs.python.org/3/library/collections.html'
		});
		expect(custom).toEqual({
			leetcodeUrl: null,
			neetcodeUrl: null,
			fallbackUrl: 'https://docs.python.org/3/library/collections.html',
			isNeetCodePriority: false
		});
	});

	it('validates strict same-origin postMessage events and rejects opaque/foreign origins', () => {
		const okEvent = { origin: 'https://prepin.pawel.in' } as MessageEvent;
		const subEvent = { origin: 'https://evil.prepin.pawel.in' } as MessageEvent;
		const nullEvent = { origin: 'null' } as MessageEvent;

		expect(isSameWindowOrigin(okEvent, 'https://prepin.pawel.in')).toBe(true);
		expect(isSameWindowOrigin(subEvent, 'https://prepin.pawel.in')).toBe(false);
		expect(isSameWindowOrigin(nullEvent, 'https://prepin.pawel.in')).toBe(false);
	});

	it('validates WorkspaceSnapshot with optional solutions array', () => {
		expect(
			isValidSnapshot({
				version: 2,
				exportedAt: 1,
				localStorage: {},
				notes: [],
				cards: [],
				revlogs: [],
				solutions: [
					{
						key: 'lc:two-sum:javascript',
						pKey: 'lc:two-sum',
						language: 'javascript',
						title: 'Two Sum',
						code: 'function twoSum() {}',
						createdAt: 1,
						updatedAt: 1
					}
				]
			})
		).toBe(true);

		expect(
			isValidSnapshot({
				version: 2,
				exportedAt: 1,
				localStorage: {},
				notes: [],
				cards: [],
				revlogs: [],
				solutions: [{ key: 'bad', code: 123 }]
			})
		).toBe(false);
	});
});
