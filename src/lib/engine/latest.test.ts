import { describe, expect, it } from 'vitest';
import { latestOnly } from './latest';

/** Work that finishes when told to. */
function job<T>(value: T, started: T[]) {
	let done!: () => void;
	let fail!: (error: Error) => void;
	const finished = new Promise<T>((resolve, reject) => {
		done = () => resolve(value);
		fail = reject;
	});
	return {
		work: () => {
			started.push(value);
			return finished;
		},
		done,
		fail
	};
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('latestOnly', () => {
	it('does one thing at a time, and of those waiting only the newest', async () => {
		const run = latestOnly();
		const started: number[] = [];
		const jobs = [1, 2, 3, 4].map((n) => job(n, started));
		const results = jobs.map((j) => run(j.work));
		await settle();
		expect(started).toEqual([1]);
		jobs[0]!.done();
		await settle();
		expect(started).toEqual([1, 4]);
		jobs[3]!.done();
		expect(await Promise.all(results)).toEqual([1, undefined, undefined, 4]);
	});

	it('goes on after work that failed', async () => {
		const run = latestOnly();
		const started: number[] = [];
		const [first, second] = [job(1, started), job(2, started)];
		const failed = run(first.work);
		const next = run(second.work);
		first.fail(new Error('stopped'));
		await expect(failed).rejects.toThrow('stopped');
		second.done();
		expect(await next).toBe(2);
	});
});
