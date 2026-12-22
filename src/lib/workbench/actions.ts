/**
 * Model-editing intents shared by diagrams, explorer and inspector. Each one
 * asks the engine for a minimal text edit and applies it to the workspace.
 * Results are `null` on success or a message to show.
 */
import type { DeclarationSet } from '#lib/engine/types.ts';
import type { ModelElement } from '#lib/project/elements.ts';
import { inLineBreaksOf } from '#lib/project/lineBreaks.ts';
import { applyChanges, minimalChange, type Workspace } from '#lib/project/workspace.svelte.ts';
import { toasts } from '#lib/ui/toasts.svelte.ts';
import { planDuplicate } from '#lib/diagram/duplicate.ts';
import { modelContext } from '#lib/diagram/modelContext.ts';
import { formatName } from './templates';
import type { SelectionSource, WorkbenchUi } from './ui.svelte.ts';

/**
 * Run an edit as one undoable step and confirm it with a toast that offers
 * Undo, so every gesture is safe to try. `run` makes the edit with the
 * workspace it is given (`Workspace.transact`).
 */
export async function undoable(
	workspace: Workspace,
	given: string | (() => string),
	run: (workspace: Workspace) => Promise<string | null>
): Promise<string | null> {
	const { error, edit, warnings } = await workspace.transaction(given, run);
	if (!error && edit !== undefined) {
		const label = typeof given === 'function' ? given() : given;
		// A deletion that leaves references unresolved says so (they show in Problems).
		const warning = warnings.join(' ');
		toasts.show(warning ? `${label}. ${warning}` : label, {
			tone: warning ? 'info' : 'success',
			// Long enough to read what no longer resolves.
			...(warning ? { duration: 12_000 } : {}),
			action: undoAction(workspace, edit)
		});
	}
	return error;
}

/**
 * A toast's Undo: it undoes the edit the toast is about (`edit`, its id),
 * not whichever came last, keeping what was typed or edited since; it says
 * what it undid, or why it couldn't.
 */
export function undoAction(workspace: Workspace, edit: number): { label: string; run: () => void } {
	return {
		label: 'Undo',
		run: () => {
			const outcome = workspace.undoEdit(edit);
			if (!outcome) toasts.show('That change can’t be undone any more.', { tone: 'error' });
			else if ('refused' in outcome)
				toasts.show(outcome.refused, { tone: 'error', duration: 12_000 });
			else toasts.show(`Undid: ${outcome.undone}`);
		}
	};
}

/** Rename an element and its references, in every file that mentions it. */
export async function renameElement(
	workspace: Workspace,
	element: ModelElement,
	newName: string
): Promise<string | null> {
	const to = formatName(newName);
	if (!newName.trim()) return 'A name cannot be empty.';
	if (to === element.name) return null;
	const source = workspace.text(element.file);
	if (source === undefined) return `${element.file} is not open.`;
	return undoable(workspace, `Renamed ${element.label} to ${to}`, (workspace) =>
		workspace.edit(element.file, {
			op: 'rename',
			path: element.file,
			source,
			from: element.name,
			line: element.span.start_row,
			...(element.id ? { id: element.id } : {}),
			to
		})
	);
}

/** How an edit names an element: its id, and its name and line for when the id is unknown. */
export function parentOf(owner: ModelElement): {
	parent: string;
	parentLine: number;
	parentId?: string;
} {
	return {
		parent: owner.name,
		parentLine: owner.span.start_row,
		...(owner.id ? { parentId: owner.id } : {})
	};
}

export async function deleteElement(
	workspace: Workspace,
	element: ModelElement
): Promise<string | null> {
	const source = workspace.text(element.file);
	if (source === undefined) return `${element.file} is not open.`;
	return undoable(workspace, `Deleted ${element.label}`, (workspace) =>
		workspace.edit(element.file, {
			op: 'remove',
			path: element.file,
			source,
			name: element.name,
			line: element.span.start_row,
			...(element.id ? { id: element.id } : {})
		})
	);
}

/**
 * Copy an element under a free name, right after it (one undoable step), and
 * give back the copy once the model has read it, to select it.
 */
export async function duplicateElement(
	workspace: Workspace,
	element: ModelElement,
	check?: (path: string, before: string, after: string) => Promise<string | null>
): Promise<{ error: string | null; copy?: ModelElement }> {
	if (element.file.startsWith('libraries/'))
		return { error: 'Library elements can’t be changed here.' };
	await workspace.whenSettled();
	element = workspace.current(element) ?? element;
	const ctx = modelContext(workspace);
	const owner = ctx.owners.get(element.key);
	const plan = planDuplicate(element, ctx);
	if (typeof plan === 'string') return { error: plan };
	const error = await applySteps(workspace, plan.label, plan.steps, check);
	if (error) return { error };
	await workspace.whenSettled();
	const now = modelContext(workspace);
	const copy = workspace.elements.find(
		(e) =>
			e.label === plan.name && e.file === element.file && now.owners.get(e.key)?.key === owner?.key
	);
	return { error: null, ...(copy ? { copy } : {}) };
}

/**
 * Duplicate an element and select the copy, or say why it can't be: the
 * shortcut, the search box and the explorer's menu do it so.
 */
export async function duplicateAndSelect(
	workspace: Workspace,
	ui: WorkbenchUi,
	element: ModelElement,
	source: SelectionSource
): Promise<void> {
	const { error, copy } = await duplicateElement(workspace, element);
	if (error) toasts.show(error, { tone: 'error' });
	else if (copy) ui.reveal(copy.key, source);
}

/** What else a delete affects, in a line for its confirmation. */
export async function deleteImpact(workspace: Workspace, element: ModelElement): Promise<string> {
	const broken = await workspace.whatBreaksWithoutElement(element);
	if (broken === '') return 'Nothing else uses it.';
	if (broken === null) return 'Anything that uses it will show as a problem.';
	const users = /\(([^()]+)\)\.?$/.exec(broken)?.[1];
	return users ? `Used by: ${users}. These will show as problems.` : broken;
}

/**
 * Which line of `now` is the 1-based `line` of `before`: moved by what was
 * typed above it, or null when it is among what changed.
 */
export function lineNow(before: string, now: string, line: number): number | null {
	if (before === now) return line;
	const a = before.split('\n');
	const b = now.split('\n');
	const least = Math.min(a.length, b.length);
	let same = 0;
	while (same < least && a[same] === b[same]) same++;
	if (line <= same) return line;
	let end = 0;
	while (end < least - same && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
	return line > a.length - end ? line + b.length - a.length : null;
}

/** Where a table's row is written, and the file's text when the table read it. */
export interface RowSource {
	element: string;
	file: string;
	line: number;
	/** The element's own id: it stays the same wherever the element moves. */
	id?: string;
	/** The id of the row's annotation: its place among others, so only right in the text `read`. */
	annotation?: string;
	read?: string | undefined;
}

/** The row's source in the text as it is now, or why there is none. */
export function sourceNow(workspace: Workspace, source: RowSource): RowSource | string {
	const now = workspace.text(source.file);
	if (now === undefined) return `${source.file} is not in the project.`;
	const read = source.read ?? workspace.analysedText(source.file) ?? now;
	if (read === now) return source;
	const line = lineNow(read, now, source.line);
	if (line === null && !source.id) return CHANGED_MEANWHILE;
	const { element, file, id } = source;
	return { element, file, line: line ?? source.line, ...(id ? { id } : {}), read: now };
}

/** Change one table cell: the model value behind it, as a minimal SysML edit. */
export async function setField(
	workspace: Workspace,
	row: RowSource,
	field: string,
	value: string,
	label: string
): Promise<string | null> {
	const source = sourceNow(workspace, row);
	if (typeof source === 'string') return source;
	const text = workspace.text(source.file)!;
	let imported: string[] = [];
	return undoable(
		workspace,
		() => withImported(label, imported),
		async (workspace) => {
			const error = await workspace.edit(source.file, {
				op: 'setField',
				path: source.file,
				source: text,
				element: source.element,
				line: source.line,
				...(source.id ? { id: source.id } : {}),
				...(source.annotation ? { annotation: source.annotation } : {}),
				field,
				value
			});
			if (error) return error;
			if (value.includes('[')) imported = await workspace.importUnits(source.file, text);
			return null;
		}
	);
}

/** How libraries of units read in a toast. */
const UNIT_LIBRARIES: Record<string, string> = { SI: 'SI', USCustomaryUnits: 'US customary' };

/** "Set mass to 3 [kg], and imported the SI units it uses". */
export function withImported(label: string, libraries: string[]): string {
	if (!libraries.length) return label;
	const names = libraries.map((l) => UNIT_LIBRARIES[l] ?? l).join(' and ');
	return `${label}, and imported the ${names} units it uses`;
}

/**
 * Remove a table row's metadata annotation (an FMEA line, `@Fmea about x
 * { … }`), as one undoable step.
 */
export async function removeAnnotation(
	workspace: Workspace,
	row: Omit<RowSource, 'element'>,
	label: string
): Promise<string | null> {
	const source = sourceNow(workspace, { ...row, element: '' });
	if (typeof source === 'string') return source;
	const text = workspace.text(source.file)!;
	return undoable(workspace, label, (workspace) =>
		workspace.edit(source.file, {
			op: 'removeAnnotation',
			path: source.file,
			source: text,
			line: source.line,
			...(source.annotation ? { annotation: source.annotation } : {})
		})
	);
}

/** Choose and order a table view's columns (its @TableRendering). */
export async function setTableColumns(
	workspace: Workspace,
	file: string,
	view: string,
	columns: string[]
): Promise<string | null> {
	const text = workspace.text(file);
	if (text === undefined) return `${file} is not in the project.`;
	return undoable(workspace, `Changed the columns of ${view}`, (workspace) =>
		workspace.edit(file, { op: 'setTableColumns', path: file, source: text, view, columns })
	);
}

/**
 * Save one setting of a view in its own rendering metadata (`@MatrixRendering
 * { order = "clustered"; }`), as one undoable step.
 */
export async function setViewSetting(
	workspace: Workspace,
	view: { file: string; name: string; id?: string | undefined },
	metadata: string,
	field: string,
	value: string,
	label: string
): Promise<string | null> {
	const text = workspace.text(view.file);
	if (text === undefined) return `${view.file} is not in the project.`;
	return undoable(workspace, label, (workspace) =>
		workspace.edit(view.file, {
			op: 'setViewMetadata',
			path: view.file,
			source: text,
			view: view.name,
			...(view.id ? { id: view.id } : {}),
			metadata,
			field,
			value
		})
	);
}

/**
 * One change of a model edit made on a diagram: a member the engine places
 * in a definition or package, or a text patch computed against the file as
 * it is now (`before`), for what the engine cannot edit yet.
 */
export type EditStep =
	| { kind: 'member'; path: string; parent: ModelElement; text: string }
	| { kind: 'declaration'; path: string; element: ModelElement; set: DeclarationSet }
	| { kind: 'remove'; path: string; element: ModelElement }
	| { kind: 'patch'; path: string; before: string; after: string };

/** An edit step, or a new file of the project (undo removes it again). */
export type WriteStep = EditStep | { kind: 'file'; path: string; text: string };

const CHANGED_MEANWHILE = 'The file changed meanwhile; try again.';

/**
 * Whether a step was planned on a text its file no longer has. The engine
 * finds an element by its id wherever it is now; without one it is found by
 * its line, and what a declaration is set to was read from the old text.
 */
function outOfDate(workspace: Workspace, step: WriteStep): boolean {
	const now = workspace.text(step.path);
	if (step.kind === 'file' || now === undefined) return false;
	if (step.kind === 'patch') return now !== step.before;
	const element = step.kind === 'member' ? step.parent : step.element;
	return (step.kind === 'declaration' || !element.id) && now !== workspace.analysedText(step.path);
}

/**
 * Apply edit steps as one undoable change, confirmed by a toast with Undo
 * ("Battery is now part of DeliveryDrone"). Refused, with nothing changed,
 * when a file is no longer as the plan read it. A patched text that would not
 * parse is refused too, unless `check` decides otherwise.
 */
export async function applySteps(
	workspace: Workspace,
	label: string,
	steps: WriteStep[],
	check: (path: string, before: string, after: string) => Promise<string | null> = (...text) =>
		workspace.syntaxRefusal(...text)
): Promise<string | null> {
	if (!steps.length) return 'Nothing to change.';
	const changed = steps.find((s) => outOfDate(workspace, s));
	if (changed) return CHANGED_MEANWHILE;
	return undoable(workspace, label, async (workspace) => {
		for (const step of steps) {
			if (step.kind === 'file') {
				if (workspace.text(step.path) !== undefined) return `${step.path} exists already.`;
				workspace.setText(step.path, step.text);
				continue;
			}
			const source = workspace.text(step.path);
			if (source === undefined) return `${step.path} is not in the project.`;
			if (step.kind === 'member') {
				const error = await workspace.edit(step.path, {
					op: 'insertMember',
					path: step.path,
					source,
					...parentOf(step.parent),
					text: step.text
				});
				if (error) return error;
				continue;
			}
			if (step.kind === 'remove') {
				const error = await workspace.edit(step.path, {
					op: 'remove',
					path: step.path,
					source,
					name: step.element.name,
					line: step.element.span.start_row,
					...(step.element.id ? { id: step.element.id } : {})
				});
				if (error) return error;
				continue;
			}
			if (step.kind === 'declaration') {
				const error = await workspace.edit(step.path, {
					op: 'setDeclaration',
					path: step.path,
					source,
					element: step.element.name,
					line: step.element.span.start_row,
					...(step.element.id ? { id: step.element.id } : {}),
					set: step.set
				});
				if (error) return error;
				continue;
			}
			if (source !== step.before) return CHANGED_MEANWHILE;
			const refused = await check(step.path, step.before, step.after);
			if (refused) return refused;
			if (workspace.text(step.path) !== step.before) return CHANGED_MEANWHILE;
			// Lines it adds end as the file's other lines do.
			const change = minimalChange(step.before, step.after);
			workspace.setText(
				step.path,
				change ? applyChanges(step.before, inLineBreaksOf(step.before, [change])) : step.after
			);
		}
		return null;
	});
}
