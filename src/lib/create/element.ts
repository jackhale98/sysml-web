/**
 * A new element from the few things a form asks for: the SysML it becomes,
 * where the pieces go (with the import its type needs), and what is wrong
 * with the answers. A requirement's ID is its short name (`<'REQ-001'>`)
 * and its statement its doc comment. Nothing is written that wasn't given:
 * no filler text, no empty bodies for what has none.
 */
import { docComment } from '#lib/dataio/sysml-text.ts';
import type { ModelElement } from '#lib/project/elements.ts';
import { isReservedWord, lastSegment, sysmlName } from '#lib/project/names.ts';
import { newRequirementId, requirementWithId } from '#lib/project/requirementIds.ts';
import { isLibraryFile, type Workspace } from '#lib/project/workspace.svelte.ts';
import { applySteps, undoable, withImported } from '#lib/workbench/actions.ts';
import { ADD_OPTIONS, type AddKind } from '#lib/workbench/templates.ts';
import { stepsOf, type Write } from './apply';
import { elementAt, enclosingPackage, nodeOf, pathTo, qualifiedName, whenRead } from './model';
import { referTo, referToName } from './refer';

/** What a new element is typed by. */
export type NewType =
	/** A definition of the project (`ModelElement.key`). */
	| { element: string }
	/** One of a library, by qualified name. */
	| { library: string }
	/** A definition to write with it. */
	| { create: string }
	/** As typed. */
	| { text: string };

export interface NewElement {
	kind: AddKind;
	name: string;
	/** Requirements: the ID (`REQ-001`). */
	id?: string;
	/** A requirement's statement, or what the element is, in words. */
	doc?: string;
	type?: NewType | null;
	/** How many: `4`, `0..2`, `*`. */
	many?: string;
	/** An attribute's value: `1.2 [kg]`. */
	value?: string;
}

export type Field = 'id' | 'doc' | 'type' | 'many' | 'value';

/** What the form asks for, besides the name, by kind. */
export function fieldsOf(kind: AddKind): Field[] {
	switch (kind) {
		case 'requirement':
			return ['id', 'doc', 'type'];
		case 'part':
		case 'item':
			return ['type', 'many'];
		case 'attribute':
			return ['type', 'value'];
		case 'port':
		case 'action':
		case 'state':
			return ['type'];
		case 'enum':
			return [];
		default:
			return ['doc'];
	}
}

/**
 * Whether a part of `owner` is one it only refers to (`ref part drone`): the
 * parts that take part in an interaction aren't made of it.
 */
export const takesPart = (owner: ModelElement, kind: string) =>
	owner.kind === 'occurrence' && (kind === 'part' || kind === 'item');

/** The new element's SysML, its type spelled as given; `owner` is what it goes in. */
export function newElementText(e: NewElement, type = '', owner?: ModelElement): string {
	const fields = fieldsOf(e.kind);
	const given = (field: Field, text: string | undefined) =>
		fields.includes(field) && text?.trim() ? text.trim() : '';
	const id = given('id', e.id);
	const many = given('many', e.many).replace(/^\[|\]$/g, '');
	const value = given('value', e.value);
	const doc = given('doc', e.doc);
	const header =
		`${owner && takesPart(owner, e.kind) ? 'ref ' : ''}${e.kind} ` +
		(id ? `<${sysmlName(id)}> ` : '') +
		sysmlName(e.name) +
		(given('type', type) ? ` : ${type.trim()}` : '') +
		(many ? `[${many}]` : '') +
		(value ? ` = ${value}` : '');
	if (doc) return `${header} {\n${docComment(doc, '    ')}\n}`;
	return e.kind === 'package' || e.kind.endsWith(' def') ? `${header} {\n}` : `${header};`;
}

/** The type as the preview shows it, before it is spelled for its place. */
export function typeLabel(workspace: Workspace, type: NewType | null | undefined): string {
	if (!type) return '';
	if ('element' in type) return workspace.elements.find((e) => e.key === type.element)?.name ?? '';
	if ('library' in type) return lastSegment(type.library);
	return 'create' in type ? type.create : type.text;
}

/** The next free ID for a requirement in `owner`, in the series used there. */
export function nextIdIn(workspace: Workspace, owner: ModelElement): string {
	return newRequirementId(
		Object.values(workspace.analyses),
		qualifiedName(workspace.tree, owner.key)
	);
}

/**
 * The definition a new requirement starts with: the one most of those
 * beside it use, else most of the project's, else the project's own (the
 * one with the most attributes). None when the project has none.
 */
export function usualRequirementDef(
	workspace: Workspace,
	owner: ModelElement
): ModelElement | null {
	const defs = workspace.elements.filter((e) => e.kind === 'requirement' && e.isDefinition);
	if (!defs.length) return null;
	const most = (used: readonly ModelElement[]) => {
		const count = new Map<ModelElement, number>();
		for (const { typeRef } of used) {
			const def = typeRef && defs.find((d) => d.label === lastSegment(typeRef));
			if (def) count.set(def, (count.get(def) ?? 0) + 1);
		}
		return [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
	};
	const isRequirement = (e: ModelElement) =>
		e.kind === 'requirement' && !e.isDefinition && !isLibraryFile(e.file);
	const beside = nodeOf(workspace.tree, owner.key)?.children.map((n) => n.element) ?? [];
	const attributes = (d: ModelElement) =>
		nodeOf(workspace.tree, d.key)?.children.filter((n) => n.element.kind === 'attribute').length ??
		0;
	return (
		most(beside.filter(isRequirement)) ??
		most(workspace.elements.filter(isRequirement)) ??
		defs.filter((d) => !isLibraryFile(d.file)).sort((a, b) => attributes(b) - attributes(a))[0] ??
		null
	);
}

/** What is wrong with the answers, in words, or null. */
export function newElementProblem(
	workspace: Workspace,
	owner: ModelElement,
	e: NewElement
): string | null {
	const name = e.name.trim();
	if (!name) return e.kind === 'requirement' ? 'Give the requirement a title.' : 'Give it a name.';
	const same = nodeOf(workspace.tree, owner.key)?.children.find(
		(n) => n.element.label.trim() === name
	);
	if (same) return `${owner.label} already has a ${name}. Choose another name.`;
	const id = fieldsOf(e.kind).includes('id') ? e.id?.trim() : '';
	if (id) {
		const holder = requirementWithId(Object.values(workspace.analyses), id);
		if (holder) return `${id} is the ID of ${holder}. ${nextIdIn(workspace, owner)} is free.`;
	}
	const many = e.many?.trim().replace(/^\[|\]$/g, '');
	if (many && !/^(?:\*|[\w]+(?:\.\.(?:\*|[\w]+))?)$/.test(many))
		return 'Write how many as a number or a range, such as 4 or 0..2.';
	if (e.type && 'create' in e.type) {
		const def = e.type.create.trim();
		if (!/^[A-Za-z_]\w*$/.test(def) || isReservedWord(def))
			return `${def} can’t be the name of a definition. Use letters and digits.`;
	}
	return null;
}

/** What to write for a new element inside `owner`. */
export function planElement(
	workspace: Workspace,
	owner: ModelElement,
	e: NewElement
): Write | string {
	const problem = newElementProblem(workspace, owner, e);
	if (problem) return problem;
	const given = fieldsOf(e.kind).includes('type') ? e.type : null;
	const member = (type?: string) => ({
		parent: owner,
		text: newElementText(e, type, owner),
		...(takesPart(owner, e.kind) ? { after: `ref ${e.kind}` } : {})
	});
	if (!given) return { members: [member()] };
	if ('create' in given) {
		const pkg = enclosingPackage(workspace.tree, owner.key);
		if (!pkg) return 'Put it in a package first, so the new definition has a place.';
		return {
			members: [
				{ parent: pkg, text: `${e.kind} def ${given.create.trim()};` },
				member(given.create)
			]
		};
	}
	if ('text' in given) return { members: [member(given.text)] };
	const type =
		'element' in given
			? referTo(workspace, owner, given.element)
			: referToName(workspace, owner, given.library);
	if (!type) return 'That definition is no longer in the model. Choose another type.';
	return {
		imports: type.imports,
		members: [member(type.text)]
	};
}

/**
 * Write a new element as one undoable step (with its type's import, a new
 * definition for it, and the units its value uses). `created` is the element
 * once the model has read it, to select it.
 */
export async function createElement(
	workspace: Workspace,
	owner: ModelElement,
	e: NewElement
): Promise<{ error: string } | { error: null; created: Promise<ModelElement | null> }> {
	const plan = planElement(workspace, owner, e);
	if (typeof plan === 'string') return { error: plan };
	const steps = stepsOf(workspace, plan);
	if (typeof steps === 'string') return { error: steps };
	const path = pathTo(workspace.tree, owner.key).map((n) => n.element.name);
	const what = ADD_OPTIONS.find((o) => o.kind === e.kind)?.label.toLowerCase() ?? e.kind;
	const label = `Added ${what} ${e.name.trim()} to ${owner.label}`;
	const before = workspace.text(owner.file) ?? '';
	let units: string[] = [];
	const error = await undoable(
		workspace,
		() => withImported(label, units),
		async (workspace) => {
			const failed = await applySteps(workspace, label, steps);
			if (!failed && e.value?.includes('['))
				units = await workspace.importUnits(owner.file, before);
			return failed;
		}
	);
	if (error)
		return {
			error:
				e.value?.trim() && error.includes('does not parse')
					? `${e.value.trim()} can’t be read as a value. Write a number with its unit, such as 1.2 [kg], or an expression.`
					: error
		};
	const at = { file: owner.file, path: [...path, sysmlName(e.name)] };
	return { error: null, created: whenRead(workspace).then(() => elementAt(workspace.tree, at)) };
}
