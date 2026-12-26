/**
 * Two versions of a SysML file made from the same one, combined element by
 * element: what only one side changed is taken from it, wherever it is and
 * however close to the other's changes. What is left are the elements both
 * changed, each a question for the person with the two versions of it.
 *
 * It works on the text (`members.ts`), so the result is the two sides' own
 * SysML, notes and layout kept. When it can't tell (brackets that don't
 * pair up, both sides putting the same things in another order), it gives
 * null and the files are compared as text instead.
 *
 * Members are matched within the element they are in: by the name they
 * declare, by their whole text when they have none, and else by where they
 * are and how alike they are (a rename, a changed `satisfy`). A doubtful
 * match only matters when both sides changed the element, and then it asks.
 */
import { lineBreakOf, withLineBreak, type LineBreak } from '#lib/project/lineBreaks.ts';
import { isReservedWord } from '#lib/project/names.ts';
import { tokenize } from '#lib/engine/toolkit/header.ts';
import { merge3 } from './diff.ts';
import {
	coreText,
	memberText,
	normalized,
	splitMembers,
	type Body,
	type Member
} from './members.ts';

export type Side = 'mine' | 'theirs' | 'both';

/** An element both sides changed, differently. */
export interface ElementConflict {
	id: string;
	/** `part def Arm`, `satisfy 'Flight endurance' by drone`. */
	what: string;
	/** The elements it is in, outermost first: `['Rig', 'Frame']`. */
	where: string[];
	/** Its text in the version both started from (null: it wasn't there), here, and there (null: not there now). */
	base: string | null;
	mine: string | null;
	theirs: string | null;
	/** What each choice writes; `both` when they can stand one after the other. */
	write: { mine: string; theirs: string; both?: string };
}

export interface ElementMerge {
	/** The combined text, with the open questions in their places. */
	pieces: (string | ElementConflict)[];
	conflicts: ElementConflict[];
	/** The file's line endings; the pieces are written with `\n`. */
	lineBreak: LineBreak;
	/** How many changes combine without asking: yours, and theirs. */
	combined: { mine: number; theirs: number };
}

/** The combined text, each conflict written as chosen (not chosen: as it is here). */
export function mergedText(
	merge: ElementMerge,
	choice: (id: string) => Side | undefined = () => 'mine'
): string {
	const text = merge.pieces
		.map((p) => (typeof p === 'string' ? p : written(p, choice(p.id) ?? 'mine')))
		.join('');
	return withLineBreak(text, merge.lineBreak);
}
const written = ({ write }: ElementConflict, side: Side) => write[side] ?? write.mine;

/** Combine the changes from `base` to `mine` and to `theirs`; null when they can't be told apart by element. */
export function mergeElements(base: string, mine: string, theirs: string): ElementMerge | null {
	const [b, m, t] = [base, mine, theirs].map((text) => splitMembers(withLineBreak(text, '\n')));
	if (!b || !m || !t) return null;
	const merger = new Merger();
	const pieces = merger.body(b, m, t, []);
	if (!pieces) return null;
	const [was, here, there] = [base, mine, theirs].map(lineBreakOf);
	const merge = {
		lineBreak: (here === was ? there : here)!,
		pieces: joined(pieces),
		conflicts: pieces.filter((p) => typeof p !== 'string'),
		combined: merger.combined
	};
	return (['mine', 'theirs', 'both'] as const).every((side) => holds(merge, side)) ? merge : null;
}

/** The combined text reads as the pieces it is made of: no note runs into what follows it. */
function holds(merge: ElementMerge, side: Side): boolean {
	const whole = mergedText(merge, () => side);
	const parts = merge.pieces.map((p) => normalized(typeof p === 'string' ? p : written(p, side)));
	return splitMembers(whole) !== null && normalized(whole) === parts.filter(Boolean).join(' ');
}

type Piece = string | ElementConflict;

function joined(pieces: Piece[]): Piece[] {
	const out: Piece[] = [];
	for (const p of pieces) {
		if (typeof p === 'string' && typeof out.at(-1) === 'string') out[out.length - 1] += p;
		else if (p !== '') out.push(p);
	}
	return out;
}

/** A member of the result: the same element in the versions that have it. */
interface Item {
	b?: Member;
	m?: Member;
	t?: Member;
	/** `b` was matched to `m` or `t` by where it is, on little evidence. */
	doubtful?: boolean;
}

/** Members between two others, where both sides changed what follows what. */
interface Steps {
	steps: Item[];
	/** The member before them; null at the start of the body. */
	after: Item | null;
}

class Merger {
	readonly combined = { mine: 0, theirs: 0 };
	private count = 0;

	/** The members of an element (or a file) combined; null when their order can't be. */
	body(base: Body, mine: Body, theirs: Body, where: string[]): Piece[] | null {
		const items = this.arrange(base, mine, theirs);
		if (!items) return null;
		const layout = layoutOf(mine, theirs);
		const out: Piece[] = [];
		let open = false; // What is written so far ends in a `//` note.
		const add = (pieces: Piece[]) => {
			if (open) pieces[0] = pieces.length > 1 && !pieces[0] ? '\n' : onNewLine(pieces[0]!);
			out.push(...pieces);
			const last = pieces.at(-1)!;
			if (typeof last === 'string') open = last ? endsInNote(last) : open;
			else open ||= Object.values(last.write).some(endsInNote);
		};
		for (const part of this.steps(items, mine, theirs))
			add(
				'steps' in part
					? [this.stepsConflict(part, where, layout)]
					: this.member(part, where, layout)
			);
		const tail = this.trivia(base.tail, mine.tail, theirs.tail);
		add([layout && !tail.includes('\n') ? layout.tail : tail]);
		return out;
	}

	// ---- Which member is which, and in what order ------------------------------

	private arrange(base: Body, mine: Body, theirs: Body): Item[] | null {
		const toMine = matched(base.members, mine.members);
		const toTheirs = matched(base.members, theirs.members);
		const items: Item[] = base.members.map((b, i) => ({
			b,
			m: toMine.get(i)?.member,
			t: toTheirs.get(i)?.member,
			doubtful: !!(toMine.get(i)?.doubtful || toTheirs.get(i)?.doubtful)
		}));

		// What each side added, by the element of the base it follows.
		const added = (side: Body, key: 'm' | 't') => {
			const of = new Map<Member, number>();
			items.forEach((item, i) => item[key] && of.set(item[key], i));
			const groups = new Map<number, Item[]>();
			const order: number[] = [];
			let after = -1;
			for (const member of side.members) {
				const i = of.get(member);
				if (i !== undefined) order.push((after = i));
				else groups.set(after, [...(groups.get(after) ?? []), { [key]: member }]);
			}
			return { groups, order };
		};
		const m = added(mine, 'm');
		const t = added(theirs, 't');

		// The order: a side that put the elements in another one decides.
		const sorted = (order: number[]) => order.every((n, i) => !i || order[i - 1]! < n);
		const moved = { m: !sorted(m.order), t: !sorted(t.order) };
		if (moved.m || moved.t) {
			const steps = [base, mine, theirs].some((v) => v.members.some((x) => x.attached));
			if (steps) return null;
			const common = (order: number[], other: number[]) =>
				order.filter((n) => other.includes(n)).join();
			if (moved.m && moved.t && common(m.order, t.order) !== common(t.order, m.order)) return null;
		}
		const lead = moved.t && !moved.m ? t.order : m.order;
		const order = sorted(lead) ? items.map((_, i) => i) : withMissing(lead, items.length);

		// The same element added on both sides is one element.
		const theirsNew = [...t.groups.values()].flat();
		for (const item of [...m.groups.values()].flat()) {
			const twin = theirsNew.find((x) => x.t && !x.m && sameAddition(item.m!, x.t));
			if (twin) {
				item.t = twin.t;
				twin.m = item.m;
			}
		}
		const out: Item[] = [];
		for (const i of [-1, ...order]) {
			if (i >= 0) out.push(items[i]!);
			const ours = m.groups.get(i) ?? [];
			const others = (t.groups.get(i) ?? []).filter((x) => !x.m);
			if (ours.length && others.length) out.push(...sideBySide(ours, others, items[i + 1]?.b));
			else out.push(...ours, ...others);
		}
		// A result expression comes last: it has no `;`.
		const result = (x: Item) => (x.m ?? x.t ?? x.b)!.kind === 'expression';
		return [...out.filter((x) => !result(x)), ...out.filter(result)];
	}

	/**
	 * Members that say something about the one before them (`then land;`,
	 * `accept off then idle;`) keep that meaning only next to it. Where both
	 * sides changed what is between two members, the stretch between them is
	 * one question, given here as a list of its members.
	 */
	private steps(items: Item[], mine: Body, theirs: Body): (Item | Steps)[] {
		if (!items.some((x) => (x.m ?? x.t ?? x.b)!.attached)) return items;
		const shown = items.filter((x) => x.m || x.t);
		/** The member before each one in a version, by the item it is in the result. */
		const before = (members: Member[], key: 'b' | 'm' | 't') => {
			const of = new Map(items.filter((x) => x[key]).map((x) => [x[key]!, x]));
			return new Map(
				members.map((member, i) => [of.get(member)!, of.get(members[i - 1]!) ?? null])
			);
		};
		const inBase = before(
			items.flatMap((x) => x.b ?? []),
			'b'
		);
		const inMine = before(mine.members, 'm');
		const inTheirs = before(theirs.members, 't');
		const present = shown.filter((x) => !gone(x));
		const shared = (i: number) => !!present[i]?.m && !!present[i].t;
		const out: (Item | Steps | null)[] = [...present];
		for (const [i, x] of present.entries()) {
			if (!(x.m ?? x.t)!.attached) continue;
			const now = present[i - 1] ?? null;
			const [pb, pm, pt] = [inBase.get(x), inMine.get(x), inTheirs.get(x)];
			// What it follows where it was put: as it is, unless both sides changed that.
			let meant: Item | null | undefined;
			if (!x.t || !x.m) meant = x.m ? pm : pt;
			else if (pt === pb || pm === pt) meant = pm;
			else if (pm === pb) meant = pt;
			if (meant === now) continue;
			// From the nearest member both sides have to the next one.
			let from = i;
			while (from > 0 && !shared(from - 1)) from--;
			let to = i;
			while (to < present.length && !shared(to)) to++;
			if (from === to) continue;
			const after = present[from - 1] ?? null;
			const end = to < present.length ? shown.indexOf(present[to]!) : shown.length;
			out.fill(null, from, to);
			out[from] = { steps: shown.slice(after ? shown.indexOf(after) + 1 : 0, end), after };
		}
		return out.filter((x) => x !== null);
	}

	private stepsConflict({ steps, after }: Steps, where: string[], layout: Layout | null) {
		const of = (key: 'b' | 'm' | 't') => steps.flatMap((x) => x[key] ?? []);
		const [base, mine, theirs] = [of('b'), of('m'), of('t')];
		const text = (members: Member[]) => (members.length ? shown(members) : null);
		const write = (members: Member[]) => members.map((x) => placed(x, layout)).join('');
		const what = after ? `After ${nameOf((after.m ?? after.t)!)}` : 'At the start';
		return this.conflict(what, where, text(base), text(mine), text(theirs), {
			mine: write(mine),
			theirs: write(theirs),
			...(mine.length && theirs.length && !base.length ? { both: write([...mine, ...theirs]) } : {})
		});
	}

	// ---- One member --------------------------------------------------------------

	private member({ b, m, t, doubtful }: Item, where: string[], layout: Layout | null): Piece[] {
		if (!b) {
			if (m && t) return this.bothAdded(m, t, where, layout);
			this.combined[m ? 'mine' : 'theirs']++;
			return [placed((m ?? t)!, layout)];
		}
		if (!m && !t) return [''];
		if (!m || !t) {
			const kept = (m ?? t)!;
			if (gone({ b, m, t })) {
				this.combined[m ? 'theirs' : 'mine']++;
				return [''];
			}
			const text = placed(kept, layout);
			return [
				this.conflict(titleOf(b), where, shown([b]), m ? shown([m]) : null, t ? shown([t]) : null, {
					mine: m ? text : '',
					theirs: t ? text : ''
				})
			];
		}
		const lead = this.trivia(b.lead, m.lead, t.lead);
		const trail = this.trivia(b.trail, m.trail, t.trail);
		const core = this.core(b, m, t, !!doubtful, where);
		return [layout && !lead.includes('\n') ? layout.lead + lead.trimStart() : lead, ...core, trail];
	}

	private core(b: Member, m: Member, t: Member, doubtful: boolean, where: string[]): Piece[] {
		const [was, ours, others] = [coreText(b), coreText(m), coreText(t)];
		const changed = { mine: m.norm !== b.norm, theirs: t.norm !== b.norm };
		const only = (side: 'mine' | 'theirs') => {
			if (changed[side]) this.combined[side]++;
			return [side === 'mine' ? ours : others];
		};
		if (others === was || ours === others) return only('mine');
		if (ours === was) return only('theirs');
		const whole = () => [this.elementConflict(b, m, t, where)];
		const both = changed.mine && changed.theirs && m.norm !== t.norm;
		if (both && doubtful) return whole();
		if (!b.body && !m.body && !t.body) {
			// Where one side only laid it out anew, the other's words are taken.
			if (!both) return only(changed.mine || !changed.theirs ? 'mine' : 'theirs');
			const text = b.kind === 'doc' ? merge3(was, ours, others) : null;
			return text === null ? whole() : [text];
		}
		// Can't be read as a head and its members (`if … { } else { }`): one piece.
		if ([b, m, t].some((x) => !x.body && x.end !== ';'))
			return both ? whole() : only(changed.mine || !changed.theirs ? 'mine' : 'theirs');

		const none: Body = { members: [], tail: '' };
		const inside = this.body(b.body ?? none, m.body ?? none, t.body ?? none, [
			...where,
			nameOf(m.name === b.name ? t : m)
		]);
		if (!inside) return whole();
		const headChanged = { m: m.headNorm !== b.headNorm, t: t.headNorm !== b.headNorm };
		const head: Piece[] =
			headChanged.m && headChanged.t && m.headNorm !== t.headNorm
				? [this.headConflict(b, m, t, where)]
				: [headChanged.m || (m.head !== b.head && !headChanged.t) ? m.head : t.head];
		if (headChanged.m !== headChanged.t) this.combined[headChanged.m ? 'mine' : 'theirs']++;
		if (!inside.some((p) => typeof p !== 'string' || p.trim()) && (!m.body || !t.body))
			return [...head, ';'];
		const gap =
			m.body && t.body && b.body ? this.trivia(b.gap, m.gap, t.gap) : (m.body ? m : t).gap;
		return [...head, gap, '{', ...inside, '}'];
	}

	private bothAdded(m: Member, t: Member, where: string[], layout: Layout | null): Piece[] {
		if (m.norm === t.norm) return [placed(m, layout)];
		const texts = { mine: placed(m, layout), theirs: placed(t, layout) };
		return [
			this.conflict(titleOf(m), where, null, shown([m]), shown([t]), {
				...texts,
				...(m.name === null && m.kind !== 'expression' && !ONCE.test(m.kind)
					? { both: texts.mine + texts.theirs }
					: {})
			})
		];
	}

	private elementConflict(b: Member, m: Member, t: Member, where: string[]): ElementConflict {
		const text = (x: Member) => dedented(coreText(x), x.lead);
		return this.conflict(titleOf(b), where, text(b), text(m), text(t), {
			mine: coreText(m),
			theirs: coreText(t)
		});
	}

	private headConflict(b: Member, m: Member, t: Member, where: string[]): ElementConflict {
		const text = (x: Member) => dedented(x.head, x.lead) + (x.body ? ' { … }' : ';');
		return this.conflict(titleOf(b), where, text(b), text(m), text(t), {
			mine: m.head,
			theirs: t.head
		});
	}

	private conflict(
		what: string,
		where: string[],
		base: string | null,
		mine: string | null,
		theirs: string | null,
		write: ElementConflict['write']
	): ElementConflict {
		return { id: `e${++this.count}`, what, where, base, mine, theirs, write };
	}

	/** Blank space and notes: whichever side changed them; both sides' notes when both did. */
	private trivia(b: string, m: string, t: string): string {
		if (m === b || m === t) return t;
		if (t === b) return m;
		const [was, ours, others] = [b, m, t].map(normalized);
		if (ours === was && others !== was) return t;
		if (others === was && ours !== was) return m;
		if (ours === others) return m.includes('\n') || !t.includes('\n') ? m : t;
		return merge3(b, m, t) ?? m.trimEnd() + (/^\s*\n/.test(t) ? t : `\n${t}`);
	}
}

/** Taken out by one side and left as it was by the other. */
function gone({ b, m, t }: Item): boolean {
	const kept = m ?? t;
	if (!b || !kept || (m && t)) return !kept;
	return kept.norm === b.norm && !notesAdded(b.lead + b.trail, kept.lead + kept.trail);
}
const notes = (text: string) =>
	tokenize(text)
		.filter((x) => x.kind === 'comment')
		.map((x) => normalized(x.text));
const notesAdded = (before: string, after: string) => {
	const was = notes(before);
	return notes(after).some((x) => !was.includes(x));
};

/** Kinds an element has at most one of. */
const ONCE = /^(subject|objective|return|entry|do|exit|render)$/;

/** Both sides added this element: the same name, the same text, or a thing there is one of. */
function sameAddition(m: Member, t: Member): boolean {
	if (m.name !== null || t.name !== null) return m.name === t.name;
	if (m.norm === t.norm) return true;
	return m.kind === t.kind && (ONCE.test(m.kind) || /^(doc|expression|@.*)$/.test(m.kind));
}

/** Both sides added after the same element: mine, then theirs, under a heading they share. */
function sideBySide(ours: Item[], others: Item[], next: Member | undefined): Item[] {
	const heading = next ? notes(next.lead) : [];
	const under = (member: Member) => notes(member.lead).some((x) => heading.includes(x));
	const [m, t] = [ours[0]!.m!, others[0]!.t!];
	// Theirs is above a heading that mine is under.
	if (under(m) && !under(t)) return [...others, ...ours];
	if (!under(m) || !under(t)) return [...ours, ...others];
	// Both are under it: it stays once, with the first.
	const lines = t.lead.split('\n');
	const last = lines.findLastIndex((line) => heading.includes(normalized(line)));
	if (last < 0) return [...ours, ...others];
	const lead = `\n${lines.slice(last + 1).join('\n')}`;
	return [...ours, { t: { ...t, lead } }, ...others.slice(1)];
}

/** `order` with the numbers up to `length` it lacks, each after the one before it. */
function withMissing(order: number[], length: number): number[] {
	const out = [...order];
	for (let i = 0; i < length; i++)
		if (!order.includes(i)) out.splice(i ? out.indexOf(i - 1) + 1 : 0, 0, i);
	return out;
}

// ---- Matching -------------------------------------------------------------------

interface Match {
	member: Member;
	doubtful?: boolean;
}

/** For each member of the base, by its place, the same one in the other version. */
function matched(base: Member[], side: Member[]): Map<number, Match> {
	const out = new Map<number, Match>();
	const taken = new Map<number, number>(); // Place in `side` → place in `base`.
	const link = (b: number, s: number, doubtful = false) => {
		out.set(b, { member: side[s]!, doubtful });
		taken.set(s, b);
	};
	const pass = (key: (m: Member) => string | null) => {
		const free = new Map<string, number[]>();
		side.forEach((m, s) => {
			const k = taken.has(s) ? null : key(m);
			if (k !== null) free.set(k, [...(free.get(k) ?? []), s]);
		});
		base.forEach((m, b) => {
			const k = out.has(b) ? null : key(m);
			const s = k === null ? undefined : free.get(k)?.shift();
			if (s !== undefined) link(b, s);
		});
	};
	pass((m) => m.norm);
	pass((m) => (m.name === null ? null : `${m.kind} ${m.name}`));
	pass((m) => m.name);
	pass((m) => m.shortName);
	pass((m) => (m.name === null && m.body ? m.headNorm : null));

	// What is left: alike, of the same kind, and between the same neighbours.
	const place = (i: number, has: (i: number) => number | undefined) => {
		for (let j = i - 1; j >= 0; j--) if (has(j) !== undefined) return has(j)!;
		return -1;
	};
	const pairs: { b: number; s: number; score: number }[] = [];
	const left = side.flatMap((m, s) =>
		taken.has(s) ? [] : [{ m, s, after: place(s, (j) => taken.get(j)) }]
	);
	if (!left.length) return out;
	base.forEach((m, b) => {
		if (out.has(b)) return;
		const after = place(b, (j) => (out.has(j) ? j : undefined));
		for (const x of left)
			if (x.after === after && x.m.kind === m.kind && (x.m.name === null) === (m.name === null))
				pairs.push({ b, s: x.s, score: likeness(m, x.m) });
	});
	pairs.sort((x, y) => y.score - x.score || Math.abs(x.b - x.s) - Math.abs(y.b - y.s));
	for (const { b, s, score } of pairs) {
		if (out.has(b) || taken.has(s)) continue;
		// An element has one of these: the other version's is the same one.
		const single = /^(doc|expression)$/.test(base[b]!.kind);
		if (score < 0.4 && !single) continue;
		link(b, s, !single && (score < 0.6 || words(base[b]!).length < (score === 1 ? 3 : 8)));
	}
	return out;
}

/** What a member says besides its keywords and its name. */
function words(m: Member): string[] {
	return tokenize(m.norm)
		.filter((t) => !(t.kind === 'word' && isReservedWord(t.text)) && !';{}'.includes(t.text))
		.map((t) => t.text)
		.filter((text) => m.name === null || text.replace(/^'|'$/g, '') !== m.name);
}

/** 1 when two members say the same, 0 when they share no word. */
function likeness(a: Member, b: Member): number {
	const [x, y] = [words(a), words(b)];
	if (!x.length && !y.length) return 1;
	const left = [...y];
	let common = 0;
	for (const word of x) {
		const i = left.indexOf(word);
		if (i >= 0) {
			left.splice(i, 1);
			common++;
		}
	}
	return (2 * common) / (x.length + y.length);
}

// ---- Text -------------------------------------------------------------------------

/** How members are laid out where one side has them on one line and the other doesn't. */
interface Layout {
	lead: string;
	tail: string;
}

function layoutOf(mine: Body, theirs: Body): Layout | null {
	const lines = (body: Body) => body.members.some((m) => m.lead.includes('\n'));
	const flat = (body: Body) => body.members.length > 0 && !lines(body) && !body.tail.includes('\n');
	const tall = lines(mine) && flat(theirs) ? mine : lines(theirs) && flat(mine) ? theirs : null;
	if (!tall) return null;
	const lead = tall.members.find((m) => m.lead.includes('\n'))!.lead;
	const tail = tall.tail.slice(tall.tail.lastIndexOf('\n'));
	return { lead: `\n${indentOf(lead)}`, tail: /^\n\s*$/.test(tail) ? tail : '\n' };
}

/** Whether the text ends in a `//` note, which would go on into what comes after it. */
function endsInNote(text: string): boolean {
	const line = text.slice(text.lastIndexOf('\n') + 1);
	if (!line.includes('//')) return false;
	const last = tokenize(text).at(-1);
	return !!last && last.kind === 'comment' && last.end === text.length && !last.text.endsWith('*/');
}
function onNewLine(piece: Piece): Piece {
	const apart = (text: string) => (!text || /^[^\S\n]*\n/.test(text) ? text : `\n${text}`);
	if (typeof piece === 'string') return apart(piece);
	const { mine, theirs, both } = piece.write;
	return {
		...piece,
		write: {
			mine: apart(mine),
			theirs: apart(theirs),
			...(both === undefined ? {} : { both: apart(both) })
		}
	};
}

const indentOf = (lead: string) => /[^\S\n]*$/.exec(lead)![0];

function placed(m: Member, layout: Layout | null): string {
	if (!layout || m.lead.includes('\n')) return memberText(m);
	return layout.lead + memberText(m).trimStart();
}

/** Members as they are read on their own: without the indent they share. */
function shown(members: Member[]): string {
	const lead = members[0]!.lead;
	return members
		.map((m, i) => dedented((i ? m.lead : '') + coreText(m) + m.trail, lead))
		.join('')
		.trim();
}
function dedented(text: string, lead: string): string {
	const indent = indentOf(lead);
	return indent ? text.replaceAll(`\n${indent}`, '\n') : text;
}

/** `part def Arm`; what has no name is called by what it says. */
function titleOf(m: Member): string {
	if (m.kind === 'doc') return 'Description';
	if (m.name !== null) return `${m.kind} ${m.name}`.trim();
	if (m.kind.startsWith('@')) return m.kind;
	const text = m.head.replace(/\s+/g, ' ');
	return text.length > 60 ? `${text.slice(0, 59)}…` : text;
}
const nameOf = (m: Member) => m.name ?? titleOf(m);
