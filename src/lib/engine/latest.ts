/**
 * Work asked for again before it is done (a drawing of text being typed): one
 * at a time, and of those waiting only the newest. The engine does one thing
 * at a time, so a queue of outdated requests would hold up everything after
 * them, the model's own analysis included.
 *
 * Resolves to `undefined` for work that newer work took the place of.
 */
export function latestOnly(): <T>(work: () => Promise<T>) => Promise<T | undefined> {
	let running: Promise<unknown> | null = null;
	let newest = 0;
	return async (work) => {
		const mine = ++newest;
		while (running) {
			await running.catch(() => undefined);
			if (mine !== newest) return undefined;
		}
		const run = work();
		running = run;
		try {
			return await run;
		} finally {
			running = null;
		}
	};
}
