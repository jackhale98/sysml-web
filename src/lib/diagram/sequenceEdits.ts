/**
 * Editing a sequence diagram: the SysML each gesture writes. A message is
 * one statement of the interaction (`then message arm of ArmCommand from
 * groundStation to drone;`), and `then` says it comes after the one before
 * it, so the text reads top to bottom as the diagram does. A lifeline is a
 * part the interaction refers to (`ref part drone : DeliveryDrone;`).
 *
 * Pure, like `behaviorEdits.ts`: each edit comes back as a `Plan`, or as a
 * message when the text does not have the shape it expects.
 */
import { byteToUtf16, type ModelElement } from '#lib/project/elements.ts';
import { sysmlName } from '#lib/project/names.ts';
import { findSignal, packageOf, signalName, signalSplice } from './behaviorEdits.ts';
import { referenceFrom } from './model.ts';
import { memberNames, type ModelContext, type Plan } from './relationships.ts';
import {
	appendMembers,
	applySplices,
	directStatements,
	indentOf,
	lineEnd,
	lineStart,
	patchPlan,
	rangeOf,
	type Splice,
	type Statement
} from './splices.ts';
import { headerEnd, removeStatement } from './textpatch.ts';

/** A message as the diagram draws it, in time order. */
export interface DrawnMessage {
	/** Where it is declared. */
	element: { file: string; start_byte: number };
	name: string | null;
	/** What it carries, as written (`Telemetry`). */
	payload: string | null;
	/** The lifelines it joins, by their path (`drone`, `vehicle.engine`). */
	from: string;
	to: string;
}

/** What the form asks for. */
export interface MessageSpec {
	name: string;
	/** What it carries: a definition's name, or a new one; empty for nothing. */
	payload: string;
	from: string;
	to: string;
}

/** A plan that says in which order the messages come once it is made (see `messageId`). */
export interface SequencePlan extends Plan {
	order: string[];
}

const plain = (name: string) => name.replace(/^'|'$/g, '');

/** What tells a message from the others when the diagram is drawn again. */
export const messageId = (m: Pick<DrawnMessage, 'name' | 'payload' | 'from' | 'to'>) =>
	m.name ? plain(m.name) : `${m.from} > ${m.to} ${m.payload ?? ''}`.trim();

/** A lifeline's path as SysML writes it: names with spaces quoted. */
const pathText = (path: string) => path.split('.').map(sysmlName).join('.');

const THEN = /^then\s+/;

/** The message in the text, when it is one of the interaction's own statements. */
function statementOf(
	text: string,
	statements: readonly Statement[],
	m: DrawnMessage,
	subject: ModelElement
): Statement | string {
	const from = byteToUtf16(text, m.element.start_byte);
	const found =
		m.element.file === subject.file ? statements.find((s) => s.from === from) : undefined;
	return (
		found ??
		`${m.name ? plain(m.name) : 'This message'} is not written in ${subject.label} itself. Change it in the text.`
	);
}

/** Where a statement starts with the `//` lines above it, which are about it. */
function withComments(text: string, from: number): number {
	let start = lineStart(text, from);
	if (text.slice(start, from).trim()) return from;
	while (start > 0) {
		const above = lineStart(text, start - 1);
		if (!text.slice(above, start).trimStart().startsWith('//')) break;
		start = above;
	}
	return start + /^[ \t]*/.exec(text.slice(start))![0].length;
}

/** `statement` right after the one ending at `to`: on its own line, else on the same. */
function after(text: string, to: number, statement: string): Splice {
	const rest = text.slice(to, lineEnd(text, to));
	// What follows on the line may be a comment about the statement before it.
	if (/^\s*(\/\/.*|\/\*.*\*\/\s*)?$/.test(rest)) {
		const at = lineEnd(text, to);
		return { from: at, to: at, insert: `\n${indentOf(text, to - 1)}${statement}` };
	}
	return { from: to, to, insert: ` ${statement}` };
}

/** What `payload` is written as in the interaction, with the item def it needs when it is new. */
function payloadOf(
	payload: string,
	subject: ModelElement,
	text: string,
	ctx: ModelContext
): { ref: string; splices: Splice[]; declares: string | null } | string {
	const name = signalName(payload);
	if (!name) return { ref: '', splices: [], declares: null };
	const existing = findSignal(name, ctx);
	if (existing)
		return {
			ref: referenceFrom(existing, subject, ctx.owners, ctx.textOf),
			splices: [],
			declares: null
		};
	if (name.includes('::')) return { ref: name, splices: [], declares: null };
	const pkg = packageOf(subject, ctx);
	const splice = pkg?.file === subject.file ? signalSplice(text, pkg, name) : null;
	if (!splice) return `There is no package to declare ${name} in; add it as an item def first.`;
	return { ref: name, splices: [splice], declares: name };
}

/** Whether a payload typed in the form is new: it will be declared as an item definition. */
export function newPayload(payload: string, ctx: ModelContext): string | null {
	const name = signalName(payload);
	return name && !name.includes('::') && !findSignal(name, ctx) ? name : null;
}

const labelOf = (name: string) => plain(name);

/**
 * A new message, after `previous` (null: before all others). It is written
 * right after that one with `then`, so what followed it now follows the new
 * one.
 */
export function planAddMessage(
	subject: ModelElement,
	messages: readonly DrawnMessage[],
	previous: DrawnMessage | null,
	spec: MessageSpec,
	ctx: ModelContext
): SequencePlan | string {
	const text = ctx.textOf(subject.file);
	if (text === undefined) return `${subject.file} is not in the project.`;
	if (!spec.name.trim()) return 'Give the message a name.';
	if (!spec.from || !spec.to) return 'Choose who sends it and who receives it.';
	const name = sysmlName(spec.name);
	if (memberNames(subject, ctx).includes(name))
		return `${subject.label} already has something called ${labelOf(name)}.`;
	const payload = payloadOf(spec.payload, subject, text, ctx);
	if (typeof payload === 'string') return payload;
	const message =
		`message ${name}${payload.ref ? ` of ${payload.ref}` : ''}` +
		` from ${pathText(spec.from)} to ${pathText(spec.to)};`;

	const statements = directStatements(text, subject);
	const splices = [...payload.splices];
	let statement = message;
	if (previous) {
		const at = statementOf(text, statements, previous, subject);
		if (typeof at === 'string') return at;
		statement = `then ${message}`;
		splices.push(after(text, at.to, statement));
	} else if (messages.length) {
		const first = statementOf(text, statements, messages[0]!, subject);
		if (typeof first === 'string') return first;
		const chained = THEN.test(first.masked);
		if (chained) statement = `then ${message}`;
		const at = withComments(text, first.from);
		const own = !text.slice(lineStart(text, at), at).trim();
		const gap = own ? `\n${indentOf(text, at)}` : ' ';
		splices.push({ from: at, to: at, insert: statement + gap });
		if (!chained) splices.push({ from: first.from, to: first.from, insert: 'then ' });
	} else {
		const splice = appendMembers(text, ...rangeOf(text, subject), [message]);
		if (!splice) return `Could not read the body of ${subject.label}.`;
		splices.push(splice);
	}
	const order = messages.map(messageId);
	order.splice(previous ? messages.indexOf(previous) + 1 : 0, 0, labelOf(name));
	return {
		...patchPlan(
			subject.file,
			text,
			applySplices(text, splices),
			`Added the message ${labelOf(name)}`,
			(payload.declares ? `item def ${payload.declares};\n` : '') + statement
		),
		order
	};
}

interface Word {
	text: string;
	from: number;
	to: number;
}

/** A message's header, by where its parts are in the text. */
function readHeader(text: string, from: number) {
	const head = headerEnd(text, from);
	if (!head) return null;
	const words: Word[] = [
		...text.slice(from, head.index).matchAll(/(?:'(?:[^'\\]|\\.)*'|[^\s'])+/g)
	].map((m) => ({ text: m[0], from: from + m.index, to: from + m.index + m[0].length }));
	const at = (word: string, after = 0) => {
		const i = words.findIndex((w, i) => i >= after && w.text === word);
		return i < 0 ? null : i;
	};
	const of = at('of');
	const sender = at('from', of ?? 0);
	const receiver = sender === null ? null : at('to', sender);
	const end = words.at(-1)?.to ?? from;
	const between = (a: number | null, b: number | null) =>
		a === null || !words[a + 1]
			? null
			: { from: words[a + 1]!.from, to: b === null ? end : words[b - 1]!.to };
	return {
		end,
		/** Where `of …` goes, or is. */
		of: of === null ? null : words[of]!,
		payload: between(of, sender),
		sender: sender === null ? null : words[sender]!,
		from: between(sender, receiver),
		to: between(receiver, null)
	};
}

/**
 * Change what a message carries and who it goes between; an end that stays
 * keeps its event (`from drone.sent`). Its name is changed by a rename,
 * which finds its references.
 */
export function planEditMessage(
	subject: ModelElement,
	messages: readonly DrawnMessage[],
	message: DrawnMessage,
	spec: MessageSpec,
	ctx: ModelContext
): SequencePlan | string {
	const text = ctx.textOf(subject.file);
	if (text === undefined) return `${subject.file} is not in the project.`;
	const at = statementOf(text, directStatements(text, subject), message, subject);
	if (typeof at === 'string') return at;
	const head = readHeader(text, at.from);
	if (!head) return 'Could not read this message.';
	const splices: Splice[] = [];
	let declares: string | null = null;
	const inside: Splice[] = [];
	if (spec.payload.trim() !== (message.payload ?? '')) {
		const payload = payloadOf(spec.payload, subject, text, ctx);
		if (typeof payload === 'string') return payload;
		declares = payload.declares;
		splices.push(...payload.splices);
		if (!head.payload || !head.of) {
			const here = head.sender ? head.sender.from : head.end;
			const insert = head.sender ? `of ${payload.ref} ` : ` of ${payload.ref}`;
			inside.push({ from: here, to: here, insert });
		} else if (!payload.ref) {
			const to = head.sender ? head.sender.from : head.payload.to;
			inside.push({ from: head.sender ? head.of.from : head.of.from - 1, to, insert: '' });
		} else {
			// `of report : Telemetry[1]`: only the type changes.
			const written = text.slice(head.payload.from, head.payload.to);
			const before = /^(?:'(?:[^'\\]|\\.)*'|[^:']|::)*?:(?!:)\s*/.exec(written)?.[0].length ?? 0;
			const type = /^(?:'(?:[^'\\]|\\.)*'|[\w:])+/.exec(written.slice(before))?.[0].length ?? 0;
			const from = head.payload.from + before;
			inside.push({ from, to: from + type, insert: payload.ref });
		}
	}
	for (const end of ['from', 'to'] as const) {
		if (spec[end] === message[end]) continue;
		const written = head[end];
		if (!written) return 'Its ends are said by events in the text. Change them there.';
		inside.push({ ...written, insert: pathText(spec[end]) });
	}
	const local = inside.map((s) => ({ ...s, from: s.from - at.from, to: s.to - at.from }));
	const statement = applySplices(text.slice(at.from, at.to), local);
	const label = message.name ? plain(message.name) : 'the message';
	return {
		...patchPlan(
			subject.file,
			text,
			applySplices(text, [...splices, ...inside]),
			`Changed ${label}`,
			(declares ? `item def ${declares};\n` : '') + firstLine(statement)
		),
		order: messages.map((m) =>
			messageId(m === message ? { ...spec, name: m.name, payload: spec.payload.trim() || null } : m)
		)
	};
}

/** A statement without its body, for a preview. */
function firstLine(statement: string): string {
	const head = headerEnd(statement, 0);
	return head?.char === '{' ? `${statement.slice(0, head.index).trimEnd()} { … }` : statement;
}

/**
 * Move a message one earlier or later: it trades places in the text with
 * the one beside it, comments and all. `then` belongs to the place, so the
 * order stays as firm, or as loose, as it was.
 */
export function planMoveMessage(
	subject: ModelElement,
	messages: readonly DrawnMessage[],
	message: DrawnMessage,
	by: -1 | 1,
	ctx: ModelContext
): SequencePlan | string {
	const text = ctx.textOf(subject.file);
	if (text === undefined) return `${subject.file} is not in the project.`;
	const index = messages.indexOf(message);
	const other = messages[index + by];
	if (!other) return `It is already the ${by < 0 ? 'first' : 'last'} message.`;
	const statements = directStatements(text, subject);
	const units = [];
	for (const m of [message, other]) {
		const at = statementOf(text, statements, m, subject);
		if (typeof at === 'string') return at;
		const then = THEN.exec(at.masked)?.[0].length ?? 0;
		units.push({
			comments: { from: withComments(text, at.from), to: at.from },
			body: { from: at.from + then, to: at.to }
		});
	}
	const [a, b] = units as [(typeof units)[number], (typeof units)[number]];
	const read = (r: { from: number; to: number }) => text.slice(r.from, r.to);
	const after = applySplices(text, [
		{ ...a.comments, insert: read(b.comments) },
		{ ...a.body, insert: read(b.body) },
		{ ...b.comments, insert: read(a.comments) },
		{ ...b.body, insert: read(a.body) }
	]);
	const order = messages.map(messageId);
	[order[index], order[index + by]] = [order[index + by]!, order[index]!];
	const name = (m: DrawnMessage) => (m.name ? plain(m.name) : 'The message');
	return {
		...patchPlan(
			subject.file,
			text,
			after,
			`${name(message)} now comes ${by < 0 ? 'before' : 'after'} ${name(other)}`,
			firstLine(read(a.body))
		),
		order
	};
}

/**
 * Remove messages, and the lifeline they belong to when it goes. A `then`
 * that followed the first of them would follow something else: it goes too,
 * and so do successions that name a message (`first arm then launch;`).
 */
function removal(
	subject: ModelElement,
	text: string,
	messages: readonly DrawnMessage[],
	lifeline?: ModelElement
): { text: string; removed: string } | string {
	const statements = directStatements(text, subject);
	const gone = new Set<Statement>();
	for (const m of messages) {
		const at = statementOf(text, statements, m, subject);
		if (typeof at === 'string') return at;
		gone.add(at);
	}
	if (lifeline) {
		const [from] = rangeOf(text, lifeline);
		const at = statements.find((s) => s.from === from);
		if (!at) return `${lifeline.label} is not written in ${subject.label} itself.`;
		gone.add(at);
	}
	const names = new Set(messages.flatMap((m) => (m.name ? [plain(m.name)] : [])));
	const root = (path: string) => plain(/^(?:'[^']*'|[^.\s]+)/.exec(path)?.[0] ?? '');
	for (const s of statements) {
		const pair = /^(?:succession\b.*?\b)?first\s+(.+?)\s+then\s+(.+?)\s*;$/s.exec(
			text.slice(s.from, s.to)
		);
		if (pair && (names.has(root(pair[1]!)) || names.has(root(pair[2]!)))) gone.add(s);
	}
	// Back to front, so the places before stay right.
	const edits: { from: number; to: number; whole: boolean }[] = [];
	let loose = false;
	for (const s of statements) {
		const then = THEN.exec(s.masked)?.[0].length ?? 0;
		if (gone.has(s)) {
			if (!then) loose = true;
			edits.push({ from: s.from, to: s.to, whole: true });
			continue;
		}
		if (loose && then) edits.push({ from: s.from, to: s.from + then, whole: false });
		loose = false;
	}
	let out = text;
	for (const e of edits.reverse())
		out = e.whole ? removeStatement(out, e.from, e.to) : out.slice(0, e.from) + out.slice(e.to);
	const removed = statements
		.filter((s) => gone.has(s))
		.map((s) => firstLine(text.slice(s.from, s.to)))
		.join('\n');
	return { text: out, removed };
}

export function planRemoveMessage(
	subject: ModelElement,
	messages: readonly DrawnMessage[],
	message: DrawnMessage,
	ctx: ModelContext
): SequencePlan | string {
	const text = ctx.textOf(subject.file);
	if (text === undefined) return `${subject.file} is not in the project.`;
	const done = removal(subject, text, [message]);
	if (typeof done === 'string') return done;
	const label = message.name ? `the message ${plain(message.name)}` : 'a message';
	return {
		...patchPlan(subject.file, text, done.text, `Deleted ${label}`, done.removed),
		order: messages.filter((m) => m !== message).map(messageId)
	};
}

/** Remove a lifeline, with the messages to and from it (or a part of it). */
export function planRemoveLifeline(
	subject: ModelElement,
	messages: readonly DrawnMessage[],
	lifeline: { path: string; element: ModelElement },
	ctx: ModelContext
): SequencePlan | string {
	const text = ctx.textOf(subject.file);
	if (text === undefined) return `${subject.file} is not in the project.`;
	const { path, element } = lifeline;
	if (ctx.owners.get(element.key)?.key !== subject.key)
		return `${path} is part of something else. Delete its messages to take it off this diagram.`;
	const at = (end: string) => end === path || end.startsWith(`${path}.`);
	const lost = messages.filter((m) => at(m.from) || at(m.to));
	const done = removal(subject, text, lost, element);
	if (typeof done === 'string') return done;
	const with_ = lost.length
		? ` and ${lost.length === 1 ? 'its message' : `its ${lost.length} messages`}`
		: '';
	return {
		...patchPlan(subject.file, text, done.text, `Deleted ${element.label}${with_}`, done.removed),
		order: messages.filter((m) => !lost.includes(m)).map(messageId)
	};
}
