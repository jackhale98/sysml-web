/**
 * Writing a reference to a definition from anywhere in the project: by its
 * name where that finds it, else by its name with a `private import` in the
 * package it is written in, else (another element has the name there, or
 * there is no package to import into) by its qualified name.
 */
import type { ModelElement, TreeNode } from '#lib/project/elements.ts';
import type { Workspace } from '#lib/project/workspace.svelte.ts';
import { importsFor, type Write } from './apply';
import { pathTo } from './model';
import { imports, type TypeSuggestion } from '#lib/workbench/typeSuggestions.ts';

export interface Reference {
	/** What to write (`Battery`, or `Power::Battery`). */
	text: string;
	/** The import the name needs. */
	imports: NonNullable<Write['imports']>;
}

/** `Power::Battery` → `Battery`, a quoted name whole. */
const lastName = (qualified: string) => qualified.slice(qualified.lastIndexOf('::') + 2);

/**
 * How text written inside `at` refers to a definition picked from the type
 * suggestions, so that it is found there.
 */
export function referToSuggestion(
	workspace: Workspace,
	at: ModelElement,
	suggestion: TypeSuggestion
): Reference {
	const [source, ...rest] = suggestion.id.split(':');
	const id = rest.join(':');
	return (
		(source === 'project' ? referTo(workspace, at, id) : referToName(workspace, at, id)) ?? {
			text: suggestion.insert,
			imports: []
		}
	);
}

/** How text written inside `at` refers to the element with this key. */
export function referTo(workspace: Workspace, at: ModelElement, key: string): Reference | null {
	const target = pathTo(workspace.tree, key).map((n) => n.element.name);
	return target.length ? referToName(workspace, at, target.join('::')) : null;
}

/** How text written inside `at` refers to a definition by its qualified name (`SI::kg`). */
export function referToName(workspace: Workspace, at: ModelElement, qualified: string): Reference {
	const plain = { text: qualified, imports: [] };
	const cut = qualified.lastIndexOf('::');
	if (cut < 0) return plain;
	const simple = lastName(qualified);
	const owner = qualified.slice(0, cut);
	const path = pathTo(workspace.tree, at.key);
	let pkg: ModelElement | null = null;
	// From the inside out, as names are looked up.
	for (let i = path.length - 1; i >= 0; i--) {
		const node = path[i]!;
		const name = path
			.slice(0, i + 1)
			.map((n) => n.element.name)
			.join('::');
		if (name === owner) return { text: simple, imports: [] };
		if (name === qualified) return { text: simple, imports: [] };
		if (holds(node, simple)) return plain;
		if (node.element.kind !== 'package') continue;
		pkg ??= node.element;
		const text = ownText(workspace, node);
		if (imports(text, qualified)) return { text: simple, imports: [] };
		// Another element of the same name is imported here.
		if (
			new RegExp(`\\bimport\\s+(?:all\\s+)?[^;]*::${escape(simple)}\\s*;`).test(text) ||
			importedNames(workspace, text).has(simple)
		)
			return plain;
	}
	if (!pkg) return plain;
	return { text: simple, imports: importsFor(workspace, pkg, [qualified]) };
}

const holds = (node: TreeNode, name: string) => node.children.some((c) => c.element.name === name);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A package's text without the packages inside it. */
function ownText(workspace: Workspace, node: TreeNode): string {
	const text = workspace.text(node.element.file) ?? '';
	const { from = 0, to = text.length } = node.element.span;
	let out = '';
	let at = from;
	for (const child of node.children) {
		if (child.element.kind !== 'package' || child.element.span.from === undefined) continue;
		out += text.slice(at, child.element.span.from);
		at = child.element.span.to ?? at;
	}
	return out + text.slice(at, to);
}

/** The names a package's wildcard imports of the project's packages bring in. */
function importedNames(workspace: Workspace, text: string): Set<string> {
	const names = new Set<string>();
	for (const m of text.matchAll(/\bimport\s+(?:all\s+)?([^;]+?)::\*\*?\s*;/g)) {
		const path = m[1]!.trim();
		const walk = (nodes: readonly TreeNode[], prefix: string) => {
			for (const n of nodes) {
				const q = prefix ? `${prefix}::${n.element.name}` : n.element.name;
				if (q === path) for (const c of n.children) names.add(c.element.name);
				else if (path.startsWith(`${q}::`)) walk(n.children, q);
			}
		};
		walk(workspace.tree, '');
	}
	return names;
}
