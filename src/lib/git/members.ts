/**
 * A SysML text cut into its members — packages, definitions, usages,
 * relationships, comments — and theirs, for merging two versions of a file
 * element by element (`elementMerge.ts`). It reads the punctuation only
 * (`;`, `{ … }`, comments), so it needs no engine, and it keeps every
 * character: put back together, the members are the text.
 *
 * A member is its lead (the blank space and notes before it), its head
 * (`part def Arm :> Limb`), a body or a `;`, and its trail (a note after it
 * on the same line).
 */
import { tokenize, type Token } from '#lib/engine/toolkit/header.ts';
import { isReservedWord, unescapeName } from '#lib/project/names.ts';

export interface Body {
	members: Member[];
	/** Blank space and notes between the last member and the end of the body. */
	tail: string;
}

export interface Member {
	/** Blank space and notes before it. */
	lead: string;
	/** From its first word to its body or `;`. */
	head: string;
	/** Between the head and the `{` or `;`. */
	gap: string;
	body: Body | null;
	/** `;`, or nothing after a body, a `doc` or a result expression. */
	end: ';' | '';
	/** A note after it, on the same line. */
	trail: string;

	/** Its keywords without modifiers: `part def`, `satisfy`, `@Status`, `doc`, `expression`. */
	kind: string;
	/** The name it declares (or redefines: `:>> mass`), as people read it; null when it has none. */
	name: string | null;
	shortName: string | null;
	/** `then …`, `accept … then …`: it says something about the member before it. */
	attached: boolean;
	/** The head and all of it as tokens, however laid out: equal when only the layout differs. */
	headNorm: string;
	norm: string;
}

/** Text as tokens, one space apart, with comments' line breaks and indents evened out. */
export function normalized(text: string): string {
	return normalizedTokens(tokenize(text));
}
const normalizedTokens = (tokens: Token[]) =>
	tokens.map((t) => (t.kind === 'comment' ? t.text.replace(/\s+/g, ' ').trim() : t.text)).join(' ');

/** A member's text without its lead and trail. */
export function coreText(m: Member): string {
	return m.head + m.gap + (m.body ? `{${bodyText(m.body)}}` : m.end);
}
export function memberText(m: Member): string {
	return m.lead + coreText(m) + m.trail;
}
export function bodyText(body: Body): string {
	return body.members.map(memberText).join('') + body.tail;
}

const CLOSING: Record<string, string> = { '{': '}', '(': ')', '[': ']' };
const VISIBILITY = new Set(['public', 'private', 'protected']);
/** Words before the kind that don't change what kind of element it is. */
const MODIFIERS = new Set(
	(
		'in out inout abstract derived constant readonly end ref variation variant individual ' +
		'snapshot timeslice composite portion then'
	).split(' ')
);
/** These end with their `/* … *\/` text, without a `;`. */
const TEXTUAL = new Set(['doc', 'comment', 'locale', 'language', 'rep']);
/** A name right after one of these refers to another element; it declares none. */
const REFERRING = new Set(
	(
		'satisfy verify connect bind import expose allocate first then perform exhibit include ' +
		'assign send accept render filter if else while until for frame dependency about to of from ' +
		'by via assert require assume event entry do exit all terminate'
	).split(' ')
);
/** After a `}`, these go on with the same member: `if … { } else { }`, `->select { … }.mass`. */
const GOES_ON = new Set(
	(
		'; . :: , -> .. + - * / ** ^ % = == != === !== <= >= > & | ? ) ] else until and or xor ' +
		'implies as istype hastype'
	).split(' ')
);

/** The members of a text, or null when its brackets, comments or quotes don't pair up. */
export function splitMembers(text: string): Body | null {
	const tokens = tokenize(text);
	const partner = pairs(tokens);
	return partner && readBody(text, tokens, partner, 0, tokens.length, 0, text.length, true);
}

/** For each opening bracket, the token that closes it; null when something is left open. */
function pairs(tokens: Token[]): Map<number, number> | null {
	const partner = new Map<number, number>();
	const open: number[] = [];
	for (const [i, t] of tokens.entries()) {
		if (t.kind === 'comment' && /^\/\/?\*/.test(t.text)) {
			if (!t.text.endsWith('*/') || t.text === '/*/') return null;
		} else if (t.kind === 'name' || t.kind === 'string') {
			if (t.text.length < 2 || !t.text.endsWith(t.text[0]!)) return null;
		} else if (t.kind === 'op') {
			if (t.text in CLOSING) open.push(i);
			else if ('})]'.includes(t.text)) {
				const start = open.pop();
				if (start === undefined || CLOSING[tokens[start]!.text] !== t.text) return null;
				partner.set(start, i);
			}
		}
	}
	return open.length ? null : partner;
}

/** The members among tokens [i, end), whose text runs from `at` to `to`. */
function readBody(
	text: string,
	tokens: Token[],
	partner: Map<number, number>,
	i: number,
	end: number,
	at: number,
	to: number,
	file = false
): Body | null {
	const members: Member[] = [];
	for (;;) {
		while (i < end && tokens[i]!.kind === 'comment') i++;
		if (i >= end) return { members, tail: text.slice(at, to) };
		const found = extent(tokens, partner, i, end);
		// Only the last thing in a body can go without a `;`: its result expression.
		if (found.open && file) return null;
		const { brace, last } = found;
		const start = tokens[i]!.start;
		const lead = text.slice(at, start);
		const hasBody = brace !== null;
		const ends = !hasBody && tokens[last]!.text === ';' && tokens[last]!.kind === 'op';
		// The head ends with its last word; notes after it are in the gap.
		let headLast = hasBody ? brace - 1 : ends ? last - 1 : last;
		while (headLast > i && (hasBody || ends) && tokens[headLast]!.kind === 'comment') headLast--;
		const headEnd = headLast >= i ? tokens[headLast]!.end : start;
		let body: Body | null = null;
		if (hasBody) {
			const inner = tokens[brace]!.end;
			body = readBody(text, tokens, partner, brace + 1, last, inner, tokens[last]!.start);
			if (!body) return null;
		}
		at = tokens[last]!.end;
		const next = last + 1;
		const trailTo = trailEnd(text, tokens, next, end, at);
		const head = tokens.slice(i, headLast + 1);
		members.push({
			lead,
			head: text.slice(start, headEnd),
			gap: hasBody || ends ? text.slice(headEnd, tokens[hasBody ? brace : last]!.start) : '',
			body,
			end: ends ? ';' : '',
			trail: text.slice(at, trailTo),
			// `xs->forAll { … }` is a result expression too.
			...identify(head, !ends && (!hasBody || head.some((t) => t.text === '->'))),
			headNorm: normalizedTokens(head),
			norm: normalizedTokens(tokens.slice(i, next))
		});
		at = trailTo;
		i = next;
	}
}

/**
 * Where the member starting at token `i` ends: its last token, and the `{`
 * of its body when it is a head and one body. `open`: it runs to the end of
 * the text around it without a `;`.
 */
function extent(
	tokens: Token[],
	partner: Map<number, number>,
	i: number,
	end: number
): { last: number; brace: number | null; open?: boolean } {
	let first = i;
	while (first < end - 1 && VISIBILITY.has(tokens[first]!.text)) first++;
	const textual = tokens[first]!.kind === 'word' && TEXTUAL.has(tokens[first]!.text);
	let braces = 0;
	let solid = i; // The last token that isn't a note.
	for (let j = i; j < end; j++) {
		const t = tokens[j]!;
		if (t.kind === 'comment') {
			if (textual && t.text.startsWith('/*')) return { last: j, brace: null };
			continue;
		}
		solid = j;
		if (t.kind !== 'op') continue;
		if (t.text === ';') return { last: j, brace: null };
		const close = partner.get(j);
		if (close === undefined) continue;
		if (t.text === '{') {
			braces++;
			let after = close + 1;
			while (after < end && tokens[after]!.kind === 'comment') after++;
			const next = after < end ? tokens[after]! : null;
			if (!next || next.kind === 'name' || next.kind === 'string' || !GOES_ON.has(next.text))
				return { last: close, brace: braces === 1 ? j : null };
		}
		solid = j = close;
	}
	return { last: solid, brace: null, open: true };
}

/** The end of the notes after a member on its last line, when nothing else follows there. */
function trailEnd(text: string, tokens: Token[], i: number, end: number, at: number): number {
	let to = at;
	for (; i < end; i++) {
		const t = tokens[i]!;
		if (text.slice(to, t.start).includes('\n')) return to;
		if (t.kind !== 'comment' || t.text.includes('\n')) return at;
		to = t.end;
	}
	return to;
}

type Identity = Pick<Member, 'kind' | 'name' | 'shortName' | 'attached'>;

/** What a member is and is called, from the tokens of its head. */
function identify(head: Token[], bare: boolean): Identity {
	const tokens = head.filter((t) => t.kind !== 'comment');
	let i = 0;
	while (VISIBILITY.has(tokens[i]?.text ?? '')) i++;
	const first = tokens[i]?.kind === 'word' ? tokens[i]!.text : '';
	const has = (word: string) => tokens.some((t) => t.kind === 'word' && t.text === word);
	const attached =
		first === 'then' ||
		first === 'else' ||
		(/^(accept|if|do|transition)$/.test(first) && has('then') && !has('first'));
	if (TEXTUAL.has(first) && first !== 'comment')
		return { kind: first === 'doc' ? 'doc' : 'rep', name: null, shortName: null, attached };
	if (bare && first !== 'comment')
		return { kind: 'expression', name: null, shortName: null, attached };

	const kind: string[] = [];
	let shortName: string | null = null;
	let before = '';
	const nameAt = (j: number) => {
		const t = tokens[j];
		return !!t && (t.kind === 'name' || (t.kind === 'word' && !isReservedWord(t.text)));
	};
	/** The end of a qualified name or feature chain starting at `j`. */
	const pathEnd = (j: number) => {
		while (nameAt(j) && /^(::|\.)$/.test(tokens[j + 1]?.text ?? '') && nameAt(j + 2)) j += 2;
		return j;
	};
	const done = (name: string | null): Identity => ({
		kind: kind.join(' '),
		name: name === null ? null : unescapeName(name),
		shortName,
		attached
	});
	for (; i < tokens.length; i++) {
		const t = tokens[i]!;
		if (t.kind === 'op' && t.text === '#' && nameAt(i + 1)) i = pathEnd(i + 1);
		else if (t.kind === 'op' && t.text === '[')
			while (i < tokens.length - 1 && tokens[i]!.text !== ']') i++;
		else if (t.kind === 'op' && t.text === '<' && tokens[i + 2]?.text === '>') {
			shortName = unescapeName(tokens[i + 1]!.text);
			i += 2;
		} else if (
			(t.text === '@' || t.text === 'metadata') &&
			nameAt(i + 1) &&
			tokens[pathEnd(i + 1) + 1]?.text !== ':'
		) {
			const to = pathEnd(i + 1);
			kind.push(`@${unescapeName(tokens[to]!.text)}`);
			return done(null);
		} else if ((t.text === ':>>' || t.text === 'redefines') && nameAt(i + 1))
			return done(tokens[pathEnd(i + 1)]!.text);
		else if (nameAt(i)) {
			const next = tokens[i + 1]?.text ?? '';
			const refers = REFERRING.has(before) || /^(::|\.|to|then)$/.test(next);
			return done(refers ? null : t.text);
		} else if (t.kind === 'word') {
			before = t.text;
			if (!MODIFIERS.has(t.text)) kind.push(t.text);
		} else break;
	}
	return done(null);
}
