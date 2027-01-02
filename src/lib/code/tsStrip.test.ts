import { describe, expect, it } from 'vitest';
import { stripTypeScriptTypes } from './tsStrip';

describe('stripTypeScriptTypes', () => {
	it('strips parameter, variable, return types, interfaces, and type aliases into runnable JS', () => {
		const tsSource = `
interface Pair {
  index: number;
  val: number;
}

type NumList = number[];

function twoSum<T extends number>(nums: number[], target: number): number[] {
  const seen: Map<number, number> = new Map();
  for (let i: number = 0; i < nums.length; i++) {
    const need = target - nums[i];
    if (seen.has(need)) return [seen.get(need) as number, i];
    seen.set(nums[i], i);
  }
  return [];
}
return twoSum([2, 7, 11, 15], 9);
`;

		const js = stripTypeScriptTypes(tsSource);
		expect(js).not.toContain('interface Pair');
		expect(js).not.toContain('type NumList');

		const fn = new Function(js);
		expect(fn()).toEqual([0, 1]);
	});

	it('preserves colons and `as` inside string literals and comments', () => {
		const tsSource = `
// note: keep "x: number" intact
const msg: string = "type: number as string";
return msg;
`;
		const js = stripTypeScriptTypes(tsSource);
		expect(js).toContain('"type: number as string"');
		expect(js).toContain('// note: keep "x: number" intact');

		const fn = new Function(js);
		expect(fn()).toBe('type: number as string');
	});
});
