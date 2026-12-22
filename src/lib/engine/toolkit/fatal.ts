/**
 * Whether an error leaves the toolkit's instance unusable, so the worker has
 * to be replaced: a trap, or memory that couldn't grow. Told by the error's
 * type, never by its words: an ordinary refusal can name an element called
 * `unreachable`.
 */
export function isFatal(error: unknown): boolean {
	return (
		error instanceof WebAssembly.RuntimeError ||
		(error instanceof RangeError && /memory|allocation/i.test(error.message))
	);
}
