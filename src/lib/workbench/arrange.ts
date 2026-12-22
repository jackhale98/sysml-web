/**
 * Where an element can be moved to, and moving it: into a package or another
 * element, to a file, or up and down among its siblings. The engine works
 * out the texts and keeps every reference (`toolkit/move.ts`); each move is
 * one undoable step.
 */
import { elementAt, ownerOf, pathTo, whenRead } from '#lib/create/model.ts';
import type { MoveRequest } from '#lib/engine/types.ts';
import type { ModelElement, TreeNode } from '#lib/project/elements.ts';
import { sysmlName } from '#lib/project/names.ts';
import { isLibraryFile, type Workspace } from '#lib/project/workspace.svelte.ts';
import { toasts } from '#lib/ui/toasts.svelte.ts';
import { undoable } from './actions.ts';
import { addableIn, type AddKind } from './templates.ts';
import type { SelectionSource, WorkbenchUi } from './ui.svelte.ts';

/** Where an element goes: into another, or to the top level of a file (a new one when there is none). */
export type Destination = { owner: ModelElement } | { file: string };

/** Whether an element can be a member of another, going by their kinds. */
export function canHold(owner: ModelElement, element: ModelElement): boolean {
	const kinds = addableIn(owner);
	const kind = `${element.kind.replace(/_/g, ' ')}${element.isDefinition ? ' def' : ''}`;
	if (element.kind === 'package') return owner.kind === 'package';
	if (kinds.includes(kind as AddKind)) return true;
	return owner.kind === 'package' && !(element.kind === 'enum' && !element.isDefinition);
}

/** The elements that can take it: not itself, what is in it, or what has it already. */
export function owners(tree: readonly TreeNode[], element: ModelElement): Set<string> {
	const out = new Set<string>();
	const now = ownerOf(tree, element.key)?.key;
	const walk = (nodes: readonly TreeNode[]) => {
		for (const n of nodes) {
			if (n.element.key === element.key || isLibraryFile(n.element.file)) continue;
			if (n.element.key !== now && canHold(n.element, element)) out.add(n.element.key);
			walk(n.children);
		}
	};
	walk(tree);
	return out;
}

/** The files a package can go to the top of (other elements need a package around them). */
export function filesFor(
	tree: readonly TreeNode[],
	paths: readonly string[],
	element: ModelElement
): string[] {
	if (element.kind !== 'package') return [];
	const top = pathTo(tree, element.key).length === 1;
	return paths.filter(
		(p) => /\.sysml$/i.test(p) && !isLibraryFile(p) && !(top && p === element.file)
	);
}

/** The element beside it in the same file, above (-1) or below (1), or null at the end. */
export function sibling(
	tree: readonly TreeNode[],
	element: ModelElement,
	by: -1 | 1
): ModelElement | null {
	const path = pathTo(tree, element.key);
	const list = path.length > 1 ? path.at(-2)!.children : tree;
	const at = list.findIndex((n) => n.element.key === element.key);
	const beside = list[at + by]?.element;
	return at >= 0 && beside?.file === element.file ? beside : null;
}

/** Ask the engine for a move and apply it; the element where it is then. */
async function carryOut(
	workspace: Workspace,
	label: string,
	request: MoveRequest,
	newFile?: string
): Promise<{ error: string | null; moved?: Promise<ModelElement | null> }> {
	let place: { file: string; path: string[] } | null = null;
	const files = workspace.sourceFiles();
	const sent = newFile ? [...files, { path: newFile, text: '' }] : files;
	const error = await undoable(workspace, label, async (workspace) => {
		let result;
		try {
			result = await workspace.planMove(sent, request);
		} catch (error) {
			return (error instanceof Error ? error.message : String(error)).replace(/^Error: /, '');
		}
		if ('refused' in result) return result.refused;
		const { changes } = result;
		if (files.some((f) => workspace.text(f.path) !== f.text))
			return 'The model changed meanwhile. Try again.';
		if (newFile) {
			const text = changes.find((c) => c.path === newFile)?.insert ?? '';
			const failed = await workspace.createFile(newFile, text);
			if (failed) return failed;
		}
		await workspace.applyFileChanges(
			label,
			changes.filter((c) => c.path !== newFile)
		);
		place = { file: result.file, path: result.path.map(sysmlName) };
		return null;
	});
	if (error || !place) return { error };
	const at = place;
	return {
		error: null,
		moved: whenRead(workspace).then(() => elementAt(workspace.tree, at))
	};
}

/** Move an element, and show it where it is then. */
export async function moveElement(
	workspace: Workspace,
	ui: WorkbenchUi,
	element: ModelElement,
	to: Destination,
	source: SelectionSource = 'explorer'
): Promise<string | null> {
	if (!element.id) return 'The model is still being read. Try again.';
	const into = 'owner' in to ? to.owner : null;
	const file = 'file' in to ? to.file : to.owner.file;
	const known = workspace.sourceFiles().some((f) => f.path === file);
	const { error, moved } = await carryOut(
		workspace,
		`Moved ${element.label} to ${into?.label ?? file}`,
		{ id: element.id, owner: into?.id ?? null, file },
		known ? undefined : file
	);
	void moved?.then((e) => e && ui.reveal(e.key, source));
	return error;
}

/** Move an element past the one above (-1) or below (1) it; says why when it can't. */
export async function moveBy(
	workspace: Workspace,
	ui: WorkbenchUi,
	element: ModelElement,
	by: -1 | 1
): Promise<ModelElement | null> {
	const beside = sibling(workspace.tree, element, by);
	if (!beside?.id || !element.id) return null;
	const { error, moved } = await carryOut(
		workspace,
		`Moved ${element.label} ${by < 0 ? 'up' : 'down'}`,
		{ id: element.id, past: beside.id }
	);
	if (error) toasts.show(error, { tone: 'error' });
	const now = (await moved) ?? null;
	if (now) ui.reveal(now.key, 'explorer');
	return now;
}
