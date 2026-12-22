/**
 * Steps of an action flow that say more than a name: what they send, wait
 * for or set, and what an `if` or a loop tests. Written as SysML for the
 * Add form, and read back and changed for the step's own.
 */
import { parseAction, type StepOf } from '#lib/sim/actions.ts';
import { byteToUtf16, type ModelElement } from '#lib/project/elements.ts';
import { sysmlName } from '#lib/project/names.ts';
import { formatName } from '#lib/workbench/templates.ts';
import type { AddPlace } from './BehaviorAddForm.svelte';
import {
	checkExpression,
	ownerChain,
	planAddFlowNode,
	secondsUnit,
	signalChoices,
	signalRef,
	triggerClause,
	valuesAround,
	type WrittenStep
} from './behaviorEdits.ts';
import { clausesIn } from './flowClauses.ts';
import type { ModelContext, Plan } from './relationships.ts';
import { applySplices, patchPlan, rangeOf, type Splice } from './splices.ts';
import { bodyOf } from './textpatch.ts';

export const STEP_KINDS = ['send', 'accept', 'assign', 'if', 'loop'] as const;
export type StepKind = (typeof STEP_KINDS)[number];
export const isStepKind = (kind: string): kind is StepKind =>
	(STEP_KINDS as readonly string[]).includes(kind);

/** A step as its form edits it; each kind uses its own fields. */
export interface StepSpec {
	/** Sent, or waited for: a definition's name, `alarm : Alarm`, `Alarm(3)`. */
	signal: string;
	/** `via radio`, `to camera`, or nothing. */
	route: string;
	/** What a wait is for. */
	wait: 'signal' | 'change' | 'after';
	seconds: string;
	/** Of an `if`, or of a wait for something to become true. */
	condition: string;
	/** Of a loop. */
	repeat: 'condition' | 'for';
	while: string;
	until: string;
	variable: string;
	collection: string;
	/** `target := value`. */
	target: string;
	value: string;
}

export const emptyStep = (): StepSpec => ({
	signal: '',
	route: '',
	wait: 'signal',
	seconds: '5',
	condition: '',
	repeat: 'condition',
	while: '',
	until: '',
	variable: 'i',
	collection: '',
	target: '',
	value: ''
});

/** The parts of a step's statement: before its body, and after it. */
interface Parts {
	head: string;
	/** `if` and loops hold steps. */
	holds: boolean;
	tail: string;
	splices: Splice[];
	declares: string | null;
}

/** The first problem of these expressions, if any. */
function problemOf(...checks: [text: string, what: string][]): string | null {
	for (const [text, what] of checks) {
		const error = checkExpression(text, what);
		if (error) return error;
	}
	return null;
}

function partsOf(
	kind: StepKind,
	spec: StepSpec,
	owner: ModelElement,
	text: string,
	ctx: ModelContext
): Parts | string {
	const plain = (head: string, more: Partial<Parts> = {}): Parts => ({
		head,
		holds: false,
		tail: '',
		splices: [],
		declares: null,
		...more
	});
	const route = spec.route.trim() ? ` ${spec.route.trim()}` : '';
	switch (kind) {
		case 'send': {
			const [, what = '', args = '()'] = /^([^(]*)(\([\s\S]*\))?$/.exec(spec.signal.trim()) ?? [];
			if (!what.trim()) return 'Say what it sends.';
			const signal = signalRef(what, owner, text, ctx);
			if (typeof signal === 'string') return signal;
			return plain(`send new ${signal.ref}${args}${route}`, signal);
		}
		case 'accept': {
			let ref = '';
			let signal: { splices: Splice[]; declares: string | null } = { splices: [], declares: null };
			if (spec.wait === 'signal' && spec.signal.trim()) {
				const [, name, type] = /^(?:([^:]+?)\s*:(?!:)\s*)?([\s\S]+)$/.exec(spec.signal.trim())!;
				const made = signalRef(type!, owner, text, ctx);
				if (typeof made === 'string') return made;
				signal = made;
				ref = `${name ? `${name} : ` : ''}${made.ref}${route}`;
			}
			const trigger = triggerClause(
				spec.wait === 'signal'
					? { kind: 'signal', signal: spec.signal }
					: spec.wait === 'change'
						? { kind: 'change', condition: spec.condition }
						: { kind: 'after', seconds: spec.seconds },
				ref,
				secondsUnit(owner, ctx)
			);
			if (typeof trigger !== 'string')
				return spec.wait === 'signal' ? 'Say what it waits for.' : trigger.error;
			return plain(`accept ${trigger}`, signal);
		}
		case 'assign': {
			const target = spec.target.trim();
			if (!target) return 'Say which value it sets.';
			if (!spec.value.trim()) return `Say what ${target} becomes.`;
			const problem = problemOf([target, 'The value to set'], [spec.value, 'The new value']);
			return problem ?? plain(`assign ${target} := ${spec.value.trim()}`);
		}
		case 'if': {
			if (!spec.condition.trim()) return 'Write the condition it checks.';
			const problem = problemOf([spec.condition, 'The condition']);
			return problem ?? plain(`if ${spec.condition.trim()}`, { holds: true });
		}
		case 'loop': {
			if (spec.repeat === 'for') {
				if (!spec.collection.trim()) return 'Say what it goes over, like 1..4.';
				const problem = problemOf([spec.collection.replace('..', ' + '), 'What it goes over']);
				const variable = sysmlName(spec.variable.trim() || 'i');
				return problem ?? plain(`for ${variable} in ${spec.collection.trim()}`, { holds: true });
			}
			const [before, after] = [spec.while.trim(), spec.until.trim()];
			if (!before && !after) return 'Write when it goes on, or when it stops.';
			const problem = problemOf(
				...(before ? [[before, 'The "while" condition'] as [string, string]] : []),
				...(after ? [[after, 'The "until" condition'] as [string, string]] : [])
			);
			return (
				problem ??
				plain(before ? `while ${before}` : 'loop', {
					holds: true,
					tail: after ? ` until ${after};` : ''
				})
			);
		}
	}
}

/** Add a step that says what it does, in `owner` or one `clause` of it. */
export function planAddStep(
	owner: ModelElement,
	kind: StepKind,
	name: string,
	spec: StepSpec,
	start: boolean,
	ctx: ModelContext,
	clause?: string
): Plan | string {
	const text = ctx.textOf(owner.file);
	if (text === undefined) return `${owner.file} is not in the project.`;
	if (!name.trim()) return 'Give it a name.';
	const parts = partsOf(kind, spec, owner, text, ctx);
	if (typeof parts === 'string') return parts;
	const statement = `action ${formatName(name)} ${parts.head}`;
	const written: WrittenStep = {
		lines: parts.holds ? [`${statement} {`, `}${parts.tail}`] : [`${statement};`],
		splices: parts.splices,
		declares: parts.declares
	};
	return planAddFlowNode(owner, kind, name, start, ctx, { clause, written });
}

/** A step as written, and which kind it is; null for one the form can't show without losing something. */
export function readStep(
	element: ModelElement,
	ctx: ModelContext
): { kind: StepKind; spec: StepSpec } | null {
	const text = ctx.textOf(element.file);
	if (text === undefined) return null;
	const written = text.slice(...rangeOf(text, element)).trim();
	const step = parseAction(written.replace(/;$/, ''))[0];
	if (!step) return null;
	const spec = emptyStep();
	const bare = written.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
	switch (step.kind) {
		case 'send': {
			if (!/\bsend\s+new\b/.test(bare)) return null;
			if (step.via && step.to) spec.route = `via ${step.via} to ${step.to}`;
			else if (step.via) spec.route = `via ${step.via}`;
			else if (step.to) spec.route = `to ${step.to}`;
			spec.signal = step.signal + (step.args.length ? `(${step.args.join(', ')})` : '');
			return { kind: 'send', spec };
		}
		case 'accept':
			return readWait(step, spec);
		case 'assign':
			return { kind: 'assign', spec: { ...spec, target: step.target, value: step.value } };
		case 'if':
			return { kind: 'if', spec: { ...spec, condition: step.branches[0]!.condition } };
		case 'loop':
			return {
				kind: 'loop',
				spec: { ...spec, while: step.condition ?? '', until: step.until ?? '' }
			};
		case 'for': {
			// A typed variable (`i : Integer`) stays the text's.
			if (!new RegExp(`\\bfor\\s+${step.variable.replace(/\$/g, '\\$')}\\s+in\\b`).test(bare))
				return null;
			const { variable, collection } = step;
			return { kind: 'loop', spec: { ...spec, repeat: 'for', variable, collection } };
		}
		default:
			return null;
	}
}

function readWait(step: StepOf<'accept'>, spec: StepSpec): ReturnType<typeof readStep> {
	const { trigger } = step;
	const change = /^when\b\s*([\s\S]+)$/.exec(trigger);
	if (change) return { kind: 'accept', spec: { ...spec, wait: 'change', condition: change[1]! } };
	const after = /^after\s+(\d+(?:\.\d+)?)\s*\[\s*(?:SI::)?s\s*\]$/.exec(trigger);
	if (after) return { kind: 'accept', spec: { ...spec, wait: 'after', seconds: after[1]! } };
	if (/^(after|at)\b/.test(trigger)) return null;
	const via = /\bvia\s+([\s\S]+)$/.exec(step.text)?.[1];
	return {
		kind: 'accept',
		spec: {
			...spec,
			signal: step.payload ? `${step.payload} : ${trigger}` : trigger,
			route: via ? `via ${via}` : ''
		}
	};
}

/** Change what a step does; its name, and the steps inside it, stay. */
export function planEditStep(
	element: ModelElement,
	spec: StepSpec,
	ctx: ModelContext
): Plan | string {
	const read = readStep(element, ctx);
	const text = ctx.textOf(element.file);
	const owner = ctx.owners.get(element.key);
	if (!read || text === undefined || !owner) return 'Change this step in the text.';
	const parts = partsOf(read.kind, spec, owner, text, ctx);
	if (typeof parts === 'string') return parts;
	const [from, to] = rangeOf(text, element);
	const body = bodyOf(text, from, to);
	const written = text.slice(from, body?.open ?? to);
	// What it does starts after `action name`.
	const starts = /^(?:then\s+)?(?:action\s+(?:'[^']*'|[\w$]+)\s+)?/.exec(written)![0].length;
	const end = from + written.replace(/\s*;?\s*$/, '').length;
	const splices: Splice[] = [
		...parts.splices,
		{ from: from + starts, to: end, insert: parts.head }
	];
	if (read.kind === 'loop' && body) {
		const tail = /^\s*until\b[^;]*;?/.exec(text.slice(body.close + 1))?.[0].length ?? 0;
		splices.push({ from: body.close + 1, to: body.close + 1 + tail, insert: parts.tail });
	}
	const statement = `${written.slice(0, starts)}${parts.head}${parts.holds ? ' { … }' : ''}${parts.tail || (parts.holds ? '' : ';')}`;
	return patchPlan(
		element.file,
		text,
		applySplices(text, splices),
		`Changed ${element.label}`,
		(parts.declares ? `item def ${parts.declares};\n` : '') + statement
	);
}

/** Give a step without a name one, so that lines can be drawn to it (`then action check if c { … }`). */
export function planNameStep(
	at: { file: string; start_byte: number },
	name: string,
	ctx: ModelContext
): Plan | string {
	if (!name.trim()) return 'Give it a name.';
	const text = ctx.textOf(at.file);
	if (text === undefined) return `${at.file} is not in the project.`;
	const from = byteToUtf16(text, at.start_byte);
	const step = /^(?:then\s+)?(?=(?:if|while|loop|for|send|accept|assign)\b)/.exec(text.slice(from));
	if (!step) return 'Name this step in the text.';
	const written = formatName(name);
	const insert = `action ${written} `;
	const place = from + step[0].length;
	const line = text.slice(place).split('\n', 1)[0]!.trim();
	return patchPlan(
		at.file,
		text,
		applySplices(text, [{ from: place, to: place, insert }]),
		`Named the step ${name.trim()}`,
		insert + line
	);
}

/** Where a step of `owner` can send, or receive through: the ports and parts around it. */
export function routesFrom(
	owner: ModelElement,
	ctx: ModelContext
): { ports: string[]; parts: string[] } {
	const ports: string[] = [];
	const parts: string[] = [];
	const usages = (of: ModelElement, kind: string) =>
		ctx.elements.filter(
			(e) => e.kind === kind && !e.isDefinition && ctx.owners.get(e.key)?.key === of.key
		);
	const typeOf = (e: ModelElement) =>
		ctx.elements.find((d) => d.isDefinition && d.label === e.typeRef?.split('::').pop());
	for (const at of [owner, ...ownerChain(owner, ctx)]) {
		if (at.kind === 'package') break;
		ports.push(...usages(at, 'port').map((p) => p.name));
		for (const part of [...usages(at, 'part'), ...usages(at, 'item')]) {
			parts.push(part.name);
			const type = typeOf(part);
			for (const p of [...usages(part, 'port'), ...(type ? usages(type, 'port') : [])])
				ports.push(`${part.name}.${p.name}`);
		}
	}
	return { ports: [...new Set(ports)], parts: [...new Set(parts)] };
}

/** What a step's fields can suggest inside `owner`. */
export const stepHelp = (owner: ModelElement, ctx: ModelContext) => ({
	signals: signalChoices(ctx).map((s) => s.label),
	values: valuesAround(owner, ctx),
	...routesFrom(owner, ctx)
});

/** What can hold steps: an action, an `if` or a loop, not one that sends, waits or sets. */
const holdsSteps = (e: ModelElement, ctx: ModelContext) =>
	e.kind === 'action' &&
	!e.isDefinition &&
	!['send', 'accept', 'assign'].includes(readStep(e, ctx)?.kind ?? '');

/** Where a new step of `subject` can go: the flow itself, then inside the selected step, or beside it. */
export function stepPlaces(
	subject: ModelElement,
	selected: ModelElement | undefined,
	ctx: ModelContext
): AddPlace[] {
	const places: AddPlace[] = [{ key: subject.key, label: subject.label, owner: subject }];
	if (!selected || selected.key === subject.key) return places;
	const chain = [selected, ...ownerChain(selected, ctx)];
	const end = chain.findIndex((e) => e.key === subject.key);
	if (end < 0) return places;
	for (const owner of chain.slice(0, end).filter((e) => holdsSteps(e, ctx))) {
		const clauses = clausesIn(ctx.textOf(owner.file) ?? '', owner);
		if (!clauses.length) places.push({ key: owner.key, label: `Inside ${owner.label}`, owner });
		for (const { id, condition } of clauses)
			places.push({
				key: `${owner.key}#${id}`,
				label: `${owner.label}, ${condition ? `else if ${condition}` : id}`,
				owner,
				clause: id
			});
	}
	return places;
}

/** The place inside a step, as its menu adds to it; none when it holds no steps. */
export function insidePlace(step: ModelElement, ctx: ModelContext): string | undefined {
	if (!holdsSteps(step, ctx)) return undefined;
	const [first] = clausesIn(ctx.textOf(step.file) ?? '', step);
	return first ? `${step.key}#${first.id}` : step.key;
}
