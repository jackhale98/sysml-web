/**
 * The branches of an `if` step (`action check if c { … } else { … }`), which
 * have no name of their own: found in its text, and read as places a step
 * can be put in.
 */
import { utf16ToByte, type ModelElement } from '#lib/project/elements.ts';
import { rangeOf } from './splices.ts';
import { bodyOf } from './textpatch.ts';

export interface Clause {
	/** `then`, `else if`, `else if 2`, …, `else`. */
	id: string;
	/** The condition of an `else if`. */
	condition?: string;
	/** Its `{ … }` as UTF-16 offsets; where it would go, for an `else` not written yet. */
	from: number;
	to: number;
	missing?: true;
}

/** `if …` in what comes before a step's body, whatever its name. */
const IF = /(?:^|\s)if\s/;

/** The branches of `element`, in order, with the `else` it could have; none when it isn't an `if`. */
export function clausesIn(text: string, element: ModelElement): Clause[] {
	const [from, to] = rangeOf(text, element);
	let body = bodyOf(text, from, to);
	if (!body || !IF.test(text.slice(from, body.open).replace(/'[^']*'/g, 'x'))) return [];
	const clauses: Clause[] = [{ id: 'then', from: body.open, to: body.close + 1 }];
	for (;;) {
		const end = clauses.at(-1)!.to;
		const next = /^\s*else\b\s*(if\b)?/.exec(text.slice(end, to));
		if (!next) return [...clauses, { id: 'else', from: end, to: end, missing: true }];
		const at = end + next[0].length;
		body = bodyOf(text, at, to);
		if (!body) return clauses;
		const block = { from: body.open, to: body.close + 1 };
		if (!next[1]) return [...clauses, { id: 'else', ...block }];
		const count = clauses.length;
		clauses.push({
			id: count > 1 ? `else if ${count}` : 'else if',
			condition: text.slice(at, body.open).trim(),
			...block
		});
	}
}

/** `element` as one of its clauses: the same element, spanning only that `{ … }`. */
export function within(text: string, element: ModelElement, { from, to }: Clause): ModelElement {
	return {
		...element,
		span: {
			...element.span,
			start_byte: utf16ToByte(text, from),
			end_byte: utf16ToByte(text, to),
			from,
			to
		}
	};
}

/** `owner`, or the clause of it that holds all of `steps`; null when they are in different ones. */
export function clauseAround(
	text: string,
	owner: ModelElement,
	steps: readonly ModelElement[]
): ModelElement | null {
	const clauses = clausesIn(text, owner);
	if (!clauses.length || !steps.length) return owner;
	const at = clauses.find((c) =>
		steps.every((s) => {
			const [from, to] = rangeOf(text, s);
			return from >= c.from && to <= c.to;
		})
	);
	return at ? within(text, owner, at) : null;
}
