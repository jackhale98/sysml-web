/**
 * Which imports are in force at a place in a file's text. An import belongs
 * to the package (or element) whose body it is written in, and reaches all
 * that is in that body: one in package A does nothing for package B of the
 * same file. Text in comments and quoted names is never read as an import.
 */
import type { Span } from '#lib/engine/types.ts';
import { byteToUtf16 } from './elements';

/** Past a comment, string or quoted name starting at `i` (or `i` itself). */
export function skipTrivia(text: string, i: number): number {
	const c = text[i];
	if (c === '/' && text[i + 1] === '*') {
		const end = text.indexOf('*/', i + 2);
		return end < 0 ? text.length : end + 2;
	}
	if (c === '/' && text[i + 1] === '/') {
		const end = text.indexOf('\n', i);
		return end < 0 ? text.length : end;
	}
	if (c === '"' || c === "'") {
		for (let j = i + 1; j < text.length; j++) {
			if (text[j] === '\\') j++;
			else if (text[j] === c) return j + 1;
		}
		return text.length;
	}
	return i;
}

/** A `{ … }` of the text (or all of it), with the imports written directly in it. */
interface Body {
	/** The offsets of its braces. */
	open: number;
	close: number;
	imports: string[];
}

/** What an import statement imports (`SI::*`), or null for another statement. */
function importTarget(statement: string): string | null {
	if (!statement.includes('import')) return null;
	const plain = statement.replace(/'(?:[^'\\]|\\.)*'|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (m) =>
		m[0] === "'" ? m : ' '
	);
	const target = /(?:^|\s)import\s+(?:all\s+)?(\S[\s\S]*)$/.exec(plain)?.[1];
	return target ? target.trim().replace(/\s*::\s*/g, '::') : null;
}

/** The latest text's bodies: a form or a diagram asks about many names in one text. */
let latest: { text: string; bodies: Body[] } | null = null;

function bodiesOf(text: string): Body[] {
	if (latest?.text === text) return latest.bodies;
	const all: Body = { open: -1, close: text.length, imports: [] };
	const bodies = [all];
	const around = [all];
	let start = 0;
	for (let i = 0; i < text.length; i++) {
		const past = skipTrivia(text, i);
		if (past !== i) {
			i = past - 1;
			continue;
		}
		const c = text[i];
		if (c !== '{' && c !== '}' && c !== ';') continue;
		const target = c === '}' ? null : importTarget(text.slice(start, i));
		if (target) around.at(-1)!.imports.push(target);
		if (c === '{') {
			const body = { open: i, close: text.length, imports: [] };
			bodies.push(body);
			around.push(body);
		} else if (c === '}' && around.length > 1) around.pop()!.close = i;
		start = i + 1;
	}
	latest = { text, bodies };
	return bodies;
}

/** What the imports in force at `offset` (UTF-16) import: those of each body around it. */
export function importsAt(text: string, offset: number): string[] {
	return bodiesOf(text)
		.filter((b) => b.open < offset && offset <= b.close)
		.flatMap((b) => b.imports);
}

/** What the imports in force inside an element import; `text` is the one its place is in. */
export function importsIn(element: { span: Span }, text: string | undefined): string[] {
	if (!text) return [];
	const end = element.span.to ?? byteToUtf16(text, element.span.end_byte);
	return importsAt(text, text.slice(0, end).trimEnd().length - 1);
}

/** Whether one of `imports` brings in `target`: a name (`SI::kg`) or a package's (`SI::*`). */
export function isImported(imports: readonly string[], target: string): boolean {
	const owner = target.slice(0, Math.max(0, target.lastIndexOf('::')));
	return imports.some(
		(i) =>
			i === target ||
			(!!owner && i === `${owner}::*`) ||
			// `P::**`: what is in P, and in what is in it.
			(i.endsWith('::**') && `${owner}::`.startsWith(i.slice(0, -2)))
	);
}
