/**
 * Using what the project already has inside another element, as SysML writes
 * it: a definition types a new usage (`part battery : Battery;`), a part or
 * a value elsewhere is referred to (`ref part battery :> drone.battery;`), an
 * action is performed, a state machine exhibited, a requirement satisfied.
 */
import { modelContext } from '#lib/diagram/modelContext.ts';
import { resolveWritten, usagePath } from '#lib/diagram/model.ts';
import { memberNames, partName, type ModelContext } from '#lib/diagram/relationships.ts';
import type { ModelElement } from '#lib/project/elements.ts';
import { sysmlName } from '#lib/project/names.ts';
import { isLibraryFile, type Workspace } from '#lib/project/workspace.svelte.ts';
import { fuzzyMatch } from '#lib/workbench/palette.ts';
import { addableIn, type AddKind } from '#lib/workbench/templates.ts';
import { write } from './apply';
import { createElement, takesPart } from './element';
import { elementAt, pathTo, whenRead } from './model';
import { referTo, type Reference } from './refer';

export interface Way {
	id: 'typed' | 'refer' | 'perform' | 'exhibit' | 'satisfy' | 'require';
	/** In a few words, as a choice: "New part of this type". */
	label: string;
	/** The definition a new usage gets, and its kind. */
	type?: ModelElement;
	kind?: AddKind;
	/** Whether what is written has a name of its own. */
	named: boolean;
}

/** What a usage typed by a definition of this kind is. */
const TYPED: Record<string, AddKind> = { enum: 'attribute' };
/** The kinds of usage another element can refer to by `ref … :>`. */
const REFERRED: readonly string[] = ['part', 'item', 'attribute'];

/** The ways `element` can be used inside `owner`, the usual one first; none when it can't be. */
export function waysToUse(owner: ModelElement, element: ModelElement, ctx: ModelContext): Way[] {
	if (element.key === owner.key || element.kind === 'package') return [];
	const takes = addableIn(owner);
	const typed = (type: ModelElement, label: (kind: string) => string): Way[] => {
		const kind = TYPED[type.kind] ?? (type.kind as AddKind);
		// A part made of itself has no end.
		if (!takes.includes(kind) || type.key === owner.key) return [];
		return [{ id: 'typed', label: label(kind), type, kind, named: true }];
	};
	if (element.isDefinition) return typed(element, (kind) => `New ${kind} of this type`);

	const ways: Way[] = [];
	if (canRefer(owner, element, ctx)) {
		const { kind } = element;
		const inStructure = owner.kind === 'part' || owner.kind === 'occurrence';
		if (REFERRED.includes(kind) && takes.includes(kind as AddKind) && owner.kind !== 'package')
			ways.push({ id: 'refer', label: 'Refer to it', named: true });
		else if (kind === 'action' && (inStructure || owner.kind === 'action'))
			ways.push({ id: 'perform', label: 'Perform it', named: false });
		else if (kind === 'state' && inStructure)
			ways.push({ id: 'exhibit', label: 'Exhibit it', named: false });
		else if (kind === 'requirement' && inStructure && !owner.isDefinition)
			ways.push({ id: 'satisfy', label: 'Satisfy it', named: false });
		else if (kind === 'requirement' && owner.kind === 'requirement')
			ways.push({ id: 'require', label: 'Require it', named: false });
	}
	const type =
		element.typeRef &&
		resolveWritten(
			element.typeRef,
			ctx.owners.get(element.key),
			ctx.elements,
			ctx.owners,
			ctx.textOf
		);
	if (type && type.isDefinition && element.kind !== 'requirement')
		ways.push(...typed(type, () => `Another ${type.label}`));
	return ways;
}

/**
 * Whether a usage can be named from `owner`: not one it holds or is held by,
 * nor one of a definition elsewhere (only a usage of that has it).
 */
function canRefer(owner: ModelElement, element: ModelElement, ctx: ModelContext): boolean {
	const around = (e: ModelElement) => {
		const out: ModelElement[] = [];
		for (let o = ctx.owners.get(e.key); o; o = ctx.owners.get(o.key)) out.push(o);
		return out;
	};
	if (around(element).some((o) => o.key === owner.key)) return false;
	const outer = around(owner);
	if (outer.some((o) => o.key === element.key)) return false;
	const holder = around(element).find((o) => o.isDefinition && o.kind !== 'package');
	return !holder || holder.key === owner.key || outer.some((o) => o.key === holder.key);
}

export interface Reusable {
	element: ModelElement;
	/** Where it is: `Drone › battery`. */
	where: string;
}

/**
 * The project's elements that can be used in `owner` (or that `also` takes),
 * the best matches for `query` first; without one, those of `kind`, then
 * parts, definitions before usages, in the model's order. A library's come up only when searched.
 */
export function reusable(
	owner: ModelElement,
	query: string,
	ctx: ModelContext,
	{ kind, also }: { kind?: AddKind | undefined; also?: (e: ModelElement) => boolean } = {}
): Reusable[] {
	const q = query.trim();
	const wanted = kind?.replace(/ def$/, '');
	const found: { element: ModelElement; score: number }[] = [];
	for (const element of ctx.elements) {
		if (!q && isLibraryFile(element.file)) continue;
		const score = q
			? Math.max(
					fuzzyMatch(q, element.label)?.score ?? 0,
					(element.shortName && fuzzyMatch(q, element.shortName)?.score) || 0
				)
			: (element.kind === wanted ? 4 : 0) +
				(element.kind === 'part' ? 2 : 0) +
				(element.isDefinition ? 1 : 0);
		if (q && !score) continue;
		if (!also?.(element) && !waysToUse(owner, element, ctx).length) continue;
		found.push({ element, score });
	}
	return found
		.sort((a, b) => b.score - a.score)
		.map(({ element }) => ({ element, where: whereIs(element, ctx) }));
}

/** The names it is under: `DroneArchitecture › drone`. */
export function whereIs(element: ModelElement, ctx: ModelContext): string {
	const names: string[] = [];
	for (let o = ctx.owners.get(element.key); o; o = ctx.owners.get(o.key)) names.unshift(o.label);
	return names.join(' › ');
}

const USABLE_DEFINITIONS = new Set([
	'part',
	'item',
	'port',
	'attribute',
	'enum',
	'action',
	'state',
	'requirement'
]);
const USABLE_USAGES = new Set(['part', 'item', 'action', 'state', 'requirement']);

/** Whether an element is of a kind that is used elsewhere: "Use in…" is offered for it. */
export const isUsable = ({ kind, isDefinition }: ModelElement) =>
	(isDefinition ? USABLE_DEFINITIONS : USABLE_USAGES).has(kind);

/**
 * Where an element can be used: the project's own elements it has a way into
 * (`waysToUse`), the best matches for `query` first; without one, the parts
 * that hold parts already, then the other parts, then the rest.
 */
export function placesFor(element: ModelElement, query: string, ctx: ModelContext): Reusable[] {
	const q = query.trim();
	const assemblies = new Set(
		ctx.elements.flatMap((e) => {
			const owner = e.kind === 'part' && !e.isDefinition ? ctx.owners.get(e.key) : undefined;
			return owner?.kind === 'part' ? [owner.key] : [];
		})
	);
	const rank = (e: ModelElement) =>
		e.kind === 'package'
			? 0
			: (assemblies.has(e.key) ? 4 : 0) + (e.kind === 'part' ? 2 : 0) + (e.isDefinition ? 1 : 0.5);
	return ctx.elements
		.filter((e) => !isLibraryFile(e.file))
		.map((e) => ({ e, score: q ? (fuzzyMatch(q, e.label)?.score ?? 0) : 1 }))
		.filter(({ e, score }) => score > 0 && waysToUse(e, element, ctx).length > 0)
		.sort((a, b) => b.score - a.score || rank(b.e) - rank(a.e))
		.map(({ e }) => ({ element: e, where: whereIs(e, ctx) }));
}

/** The project's definition a usage is typed by, which can be added to instead of it. */
export function definitionOf(usage: ModelElement, ctx: ModelContext): ModelElement | null {
	if (usage.isDefinition || !usage.typeRef) return null;
	const { owners, elements, textOf } = ctx;
	const type = resolveWritten(usage.typeRef, owners.get(usage.key), elements, owners, textOf);
	return type?.isDefinition && !isLibraryFile(type.file) && addableIn(type).length ? type : null;
}

/** A free name in `owner` for what is written: `battery`, else `battery2`. */
export function nameFor(owner: ModelElement, element: ModelElement, ctx: ModelContext): string {
	const taken = memberNames(owner, ctx);
	if (element.isDefinition || taken.includes(element.name)) return partName(element.label, taken);
	return element.label;
}

export interface Use {
	element: ModelElement;
	way: Way;
	name: string;
	/** How many, for a new usage. */
	many?: string;
}

/** How text inside `owner` names a usage, from its outermost owner: `drone.battery`. */
function referencePath(workspace: Workspace, owner: ModelElement, use: Use): Reference | null {
	const ctx = modelContext(workspace);
	const { root, path } = usagePath(use.element, ctx.owners);
	const ref = referTo(workspace, owner, root.key);
	if (!ref) return null;
	// `ref part battery :> battery` would name itself.
	const itself = use.way.named && ref.text === sysmlName(use.name);
	const head = itself
		? pathTo(workspace.tree, root.key)
				.map((n) => n.element.name)
				.join('::')
		: ref.text;
	return { text: head + path.slice(root.name.length), imports: itself ? [] : ref.imports };
}

/** The SysML it becomes, and the imports that needs. */
export function useText(workspace: Workspace, owner: ModelElement, use: Use): Reference | null {
	const { way, element } = use;
	if (way.type) {
		const type = referTo(workspace, owner, way.type.key);
		const many = use.many?.trim().replace(/^\[|\]$/g, '');
		return (
			type && {
				text: `${takesPart(owner, way.kind ?? '') ? 'ref ' : ''}${way.kind} ${sysmlName(use.name)} : ${type.text}${many ? `[${many}]` : ''};`,
				imports: type.imports
			}
		);
	}
	const to = referencePath(workspace, owner, use);
	if (!to) return null;
	const text =
		way.id === 'refer'
			? `ref ${element.kind} ${sysmlName(use.name)} :> ${to.text};`
			: `${way.id} ${to.text};`;
	return { text, imports: to.imports };
}

/**
 * Write it as one undoable step. `created` is the new element once the model
 * has read it, for what has a name.
 */
export async function useElement(
	workspace: Workspace,
	owner: ModelElement,
	use: Use
): Promise<{ error: string } | { error: null; created: Promise<ModelElement | null> }> {
	const { way, element } = use;
	if (way.type && way.kind)
		return createElement(workspace, owner, {
			kind: way.kind,
			name: use.name,
			type: { element: way.type.key },
			...(use.many ? { many: use.many } : {})
		});
	const name = use.name.trim();
	if (way.named && !name) return { error: 'Give it a name.' };
	if (way.named && memberNames(owner, modelContext(workspace)).includes(sysmlName(name)))
		return { error: `${owner.label} already has a ${name}. Choose another name.` };
	const text = useText(workspace, owner, use);
	if (!text) return { error: 'That element is no longer in the model.' };
	const path = pathTo(workspace.tree, owner.key).map((n) => n.element.name);
	const done: Record<Way['id'], string> = {
		typed: 'has',
		refer: 'refers to',
		perform: 'performs',
		exhibit: 'exhibits',
		satisfy: 'satisfies',
		require: 'requires'
	};
	const error = await write(workspace, `${owner.label} ${done[way.id]} ${element.label}`, {
		imports: text.imports,
		members: [
			{
				parent: owner,
				text: text.text,
				...(takesPart(owner, element.kind) ? { after: `ref ${element.kind}` } : {})
			}
		]
	});
	if (error) return { error };
	const at = { file: owner.file, path: [...path, sysmlName(name)] };
	return {
		error: null,
		created: way.named
			? whenRead(workspace).then(() => elementAt(workspace.tree, at))
			: Promise.resolve(null)
	};
}
