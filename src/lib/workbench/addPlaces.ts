/**
 * Where a new element can go, and where it goes unless someone says
 * otherwise: what they asked for, else what is selected (or holds it), else
 * the package of the open view.
 */
import { enclosingPackage, flatten, pathTo } from '#lib/create/model.ts';
import type { ViewInfo } from '#lib/engine/types.ts';
import type { ModelElement, TreeNode } from '#lib/project/elements.ts';
import { addableIn, type AddKind } from './templates.ts';

export interface AddRequest {
	/** The place asked for (`ModelElement.key`). */
	owner?: string | null;
	kind?: AddKind | null;
	/** The selected element. */
	selected?: string | null;
	/** The package or element the open view shows. */
	context?: ModelElement | null;
}

const isOwn = (e: ModelElement) => !e.file.startsWith('libraries/');
const takes = (e: ModelElement, kind?: AddKind | null) => {
	const kinds = addableIn(e);
	return kind ? kinds.includes(kind) : kinds.length > 0;
};

/** The places to offer, and the one to start with (null when the project has none). */
export function addPlaces(
	elements: readonly ModelElement[],
	tree: readonly TreeNode[],
	{ owner, kind, selected, context }: AddRequest
): { places: ModelElement[]; start: ModelElement | null } {
	const chain = selected
		? pathTo(tree, selected)
				.map((n) => n.element)
				.reverse()
		: [];
	const asked = owner ? elements.find((e) => e.key === owner) : undefined;
	const near = [...chain, ...(context ? [context] : [])].filter(isOwn);
	const places: ModelElement[] = [];
	const add = (e: ModelElement | undefined) => {
		if (e && isOwn(e) && takes(e) && !places.some((p) => p.key === e.key)) places.push(e);
	};
	add(asked);
	near.forEach(add);
	for (const e of elements) if (e.kind === 'package') add(e);
	if (kind && !places.some((p) => takes(p, kind)))
		for (const e of elements) if (takes(e, kind)) add(e);

	let start: ModelElement | undefined;
	if (asked && places.includes(asked)) start = asked;
	else if (kind === 'requirement') start = requirementsPackage(elements, tree, near);
	start ??= places.find((p) => near.includes(p) && takes(p, kind));
	start ??= places.find((p) => takes(p, kind));
	return { places, start: start ?? places[0] ?? null };
}

/**
 * The package new requirements join: the one at hand when it holds some
 * already, else the one that holds the most, else the one at hand.
 */
function requirementsPackage(
	elements: readonly ModelElement[],
	tree: readonly TreeNode[],
	near: readonly ModelElement[]
): ModelElement | undefined {
	const held = new Map<string, { element: ModelElement; count: number }>();
	const walk = (nodes: readonly TreeNode[], pkg: ModelElement | null) => {
		for (const { element, children } of nodes) {
			if (pkg && element.kind === 'requirement' && !element.isDefinition && isOwn(element)) {
				const entry = held.get(pkg.key) ?? { element: pkg, count: 0 };
				entry.count++;
				held.set(pkg.key, entry);
			}
			walk(children, element.kind === 'package' ? element : null);
		}
	};
	walk(tree, null);
	const packages = near.filter((e) => e.kind === 'package');
	return (
		packages.find((p) => held.has(p.key)) ??
		[...held.values()].sort((a, b) => b.count - a.count)[0]?.element ??
		packages[0]
	);
}

/** What `shownElement` and `homeOfRows` read of the workspace. */
interface Model {
	elements: readonly ModelElement[];
	tree: readonly TreeNode[];
	views: readonly ViewInfo[];
}

/** The elements a view exposes, by the names it writes them with (`Design::rover::**`). */
function exposed(model: Model, view: ViewInfo): ModelElement[] {
	const all = flatten(model.tree, isOwn);
	const plain = (name: string) => name.replace(/'/g, '');
	return (view.exposes ?? []).flatMap((written) => {
		const path = plain(written.replace(/::\*\*?$/, ''));
		const found =
			all.find((n) => plain(n.qualifiedName) === path) ??
			all.find((n) => plain(n.qualifiedName).endsWith(`::${path}`));
		return found ? [found.node.element] : [];
	});
}

/**
 * What a diagram shows, to add to when nothing is selected: the element it
 * is of (by name or qualified name), what a saved view exposes, else the
 * project's first package.
 */
export function shownElement(model: Model, scope: string | null): ModelElement | null {
	const own = flatten(model.tree, (e) => isOwn(e) && takes(e));
	if (!scope) return own.find((n) => n.node.element.kind === 'package')?.node.element ?? null;
	const view = model.views.find((v) => !v.builtin && (v.qualifiedName ?? v.name) === scope);
	if (view) {
		const shown = exposed(model, view).filter((e) => takes(e));
		return shown.find((e) => e.kind === 'package') ?? shown[0] ?? null;
	}
	const named = own.filter((n) => n.qualifiedName === scope || n.node.element.name === scope);
	return (named.find((n) => n.node.element.isDefinition) ?? named[0])?.node.element ?? null;
}

/** Where a table's rows are: the package most of them are in, else the one its view exposes. */
export function homeOfRows(
	model: Model,
	rows: readonly (ModelElement | undefined)[],
	view: ViewInfo | undefined
): ModelElement | null {
	const count = new Map<string, { pkg: ModelElement; rows: number }>();
	for (const row of rows) {
		const pkg = row && enclosingPackage(model.tree, row.key);
		if (!pkg || !isOwn(pkg)) continue;
		const entry = count.get(pkg.key) ?? { pkg, rows: 0 };
		entry.rows++;
		count.set(pkg.key, entry);
	}
	return (
		[...count.values()].sort((a, b) => b.rows - a.rows)[0]?.pkg ??
		(view && exposed(model, view).find((e) => e.kind === 'package')) ??
		null
	);
}
