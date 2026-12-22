/**
 * Text patches as splices: the statements of a body, and new ones beside
 * them, indented alike. Used by the plans that draw behaviour and
 * sequences; like `textpatch.ts`, offsets are UTF-16 string offsets.
 */
import { byteToUtf16 } from '#lib/project/elements.ts';
import type { EditStep } from '#lib/workbench/actions.ts';
import type { Plan } from './relationships.ts';
import { bodyOf, directText, headerEnd, matchBrace } from './textpatch.ts';

const INDENT = '    ';
/** Keep one-line bodies on one line while they stay this short. */
const INLINE_MAX = 100;

/** A change to a text, against its original offsets. */
export interface Splice {
	from: number;
	to: number;
	insert: string;
}

/** Apply splices that don't overlap; at one offset, the earlier splice's text comes first. */
export function applySplices(text: string, splices: Splice[]): string {
	const ordered = splices.map((s, i) => ({ ...s, i })).sort((a, b) => b.from - a.from || b.i - a.i);
	let out = text;
	for (const s of ordered) out = out.slice(0, s.from) + s.insert + out.slice(s.to);
	return out;
}

export function rangeOf(text: string, e: { span: { start_byte: number; end_byte: number } }) {
	return [byteToUtf16(text, e.span.start_byte), byteToUtf16(text, e.span.end_byte)] as const;
}

export function lineStart(text: string, at: number): number {
	return text.lastIndexOf('\n', at - 1) + 1;
}

export function indentOf(text: string, at: number): string {
	return /^[ \t]*/.exec(text.slice(lineStart(text, at)))?.[0] ?? '';
}

export function lineEnd(text: string, at: number): number {
	const end = text.indexOf('\n', at);
	return end < 0 ? text.length : end;
}

/** `lines` on new lines after the line containing `at`, indented like it. */
export function linesAfter(text: string, at: number, lines: string[]): Splice {
	const end = lineEnd(text, at);
	const indent = indentOf(text, at);
	return { from: end, to: end, insert: lines.map((l) => `\n${indent}${l}`).join('') };
}

/** `lines` on new lines before the line containing `at`, indented like it. */
export function linesBefore(text: string, at: number, lines: string[]): Splice {
	const start = lineStart(text, at);
	const indent = indentOf(text, at);
	return { from: start, to: start, insert: lines.map((l) => `${indent}${l}\n`).join('') };
}

/**
 * `members` as the last statements in the body of the declaration at
 * [from, to). A declaration ending in `;` gains a body; a short one-line
 * body stays on one line.
 */
export function appendMembers(
	text: string,
	from: number,
	to: number,
	members: string[]
): Splice | null {
	const head = headerEnd(text, from, to);
	if (!head) return null;
	const base = indentOf(text, from);
	const indent = base + INDENT;
	if (head.char === ';') {
		return {
			from: head.index,
			to: head.index + 1,
			insert: ` {\n${members.map((m) => `${indent}${m}\n`).join('')}${base}}`
		};
	}
	const open = head.index;
	const close = matchBrace(text, open);
	if (close < 0) return null;
	const inner = text.slice(open + 1, close);
	if (!inner.includes('\n')) {
		const content = inner.trim();
		const joined = members.join(' ');
		const length = lineEnd(text, close) - lineStart(text, open);
		if (length + joined.length + 2 <= INLINE_MAX) {
			return { from: open + 1, to: close, insert: ` ${content ? `${content} ` : ''}${joined} ` };
		}
		const lines = [...(content ? [content] : []), ...members];
		return {
			from: open + 1,
			to: close,
			insert: `${lines.map((l) => `\n${indent}${l}`).join('')}\n${base}`
		};
	}
	const own = /\n([ \t]+)\S/.exec(inner)?.[1] ?? indent;
	const closeLine = lineStart(text, close);
	if (/^[ \t]*$/.test(text.slice(closeLine, close))) {
		return { from: closeLine, to: closeLine, insert: members.map((m) => `${own}${m}\n`).join('') };
	}
	return {
		from: close,
		to: close,
		insert: `${members.map((m) => `\n${own}${m}`).join('')}\n${base}`
	};
}

/** A direct statement of a body, as UTF-16 offsets into the whole text. */
export interface Statement {
	from: number;
	to: number;
	/** The statement with comments and nested bodies blanked. */
	masked: string;
}

/** The body of `element` and its direct statements matching `pattern` (anchored at a statement start). */
export function statementsIn(
	text: string,
	element: { span: { start_byte: number; end_byte: number } },
	pattern: RegExp
): { body: { open: number; close: number } | null; found: Statement[] } {
	const [from, to] = rangeOf(text, element);
	const body = bodyOf(text, from, to);
	if (!body) return { body: null, found: [] };
	const masked = directText(text, body.open, body.close);
	// A statement starts the body, or follows a `;`, a body's `}` or a doc comment.
	const re = new RegExp(`(?<=^|[;}]|\\bdoc\\s*)(\\s*)(${pattern.source})`, 'g');
	const found: Statement[] = [];
	for (let m = re.exec(masked); m; m = re.exec(masked)) {
		const start = m.index + m[1]!.length;
		const end = start + m[2]!.length;
		found.push({ from: body.open + 1 + start, to: body.open + 1 + end, masked: m[2]! });
		re.lastIndex = end;
	}
	return { body, found };
}

/** Every direct statement of `element`'s body, in order, without its doc comments. */
export function directStatements(
	text: string,
	element: { span: { start_byte: number; end_byte: number } }
): Statement[] {
	const body = bodyOf(text, ...rangeOf(text, element));
	if (!body) return [];
	const masked = directText(text, body.open, body.close);
	const re = /\s*(?:(?:doc|comment)\s+)*([^\s;{}][^;{}]*(?:;|\{\s*\}(?:\s*;)?))/y;
	const found: Statement[] = [];
	for (let m = re.exec(masked); m; m = re.exec(masked)) {
		const to = body.open + 1 + re.lastIndex;
		found.push({ from: to - m[1]!.length, to, masked: m[1]! });
	}
	return found;
}

/** One direct statement: `;`-terminated, or a declaration with a `{ … }` body. */
export const STATEMENT = /[^;{}]*(?:;|\{\s*\}\s*;?)/;

export function patchPlan(
	path: string,
	before: string,
	after: string,
	label: string,
	statement: string
): Plan {
	const steps: EditStep[] = [{ kind: 'patch', path, before, after }];
	return { label, statement, steps };
}
