/**
 * Writing what a form made into the project, as one undoable step with a
 * toast ("Created …", with Undo), through the workbench's edit actions
 * (`applySteps`): new files, the imports a package needs (a text patch
 * after its last import), changed declarations and new members (placed by
 * the engine).
 */
import type { Engine } from '#lib/engine/client.ts';
import type { DeclarationSet } from '#lib/engine/types.ts';
import { lastStatement } from '#lib/diagram/relationships.ts';
import { insertLineAfter } from '#lib/diagram/textpatch.ts';
import { byteToUtf16, type ModelElement } from '#lib/project/elements.ts';
import { packageName } from '#lib/project/sources.ts';
import { isLibraryFile, type Workspace } from '#lib/project/workspace.svelte.ts';
import { applySteps, type WriteStep } from '#lib/workbench/actions.ts';
import { enclosingPackage, qualifiedName } from './model';
import {
	References,
	docComment,
	imports as importsAlready,
	uniqueName,
	withImports
} from './sysml';

export interface Write {
	/** New files: the path asked for (made unique) and the text. */
	files?: { path: string; text: string }[];
	/** Imports a package needs (qualified targets). */
	imports?: { pkg: ModelElement; targets: string[] }[];
	/** Declarations to change (an attribute's value). */
	declarations?: { element: ModelElement; set: DeclarationSet }[];
	/**
	 * Members to add to a package or an element: at its end, or right after its last
	 * statement that starts with `after`, when it has one.
	 */
	members?: { parent: ModelElement; text: string; after?: string }[];
}

/** The steps of a write, in the order they can be applied: files, imports, declarations, members. */
export function stepsOf(workspace: Workspace, write: Write): WriteStep[] | string {
	const steps: WriteStep[] = [];
	for (const f of write.files ?? []) steps.push({ kind: 'file', path: f.path, text: f.text });
	// One patch per file, with every package's imports in it.
	const byFile = new Map<string, { pkg: ModelElement; targets: string[] }[]>();
	for (const i of write.imports ?? []) {
		if (!i.targets.length) continue;
		const list = byFile.get(i.pkg.file) ?? [];
		list.push(i);
		byFile.set(i.pkg.file, list);
	}
	const beside = (write.members ?? []).filter((m) => m.after);
	for (const { parent } of beside) if (!byFile.has(parent.file)) byFile.set(parent.file, []);
	const placed = new Set<object>();
	for (const [path, list] of byFile) {
		const before = workspace.analysedText(path);
		if (before === undefined) return `${path} is not in the project.`;
		let after = before;
		// What was put in, so the spans of what is around and after it can follow.
		const put: { at: number; length: number }[] = [];
		const now = (offset: number) =>
			put.reduce((o, { at, length }) => (at < o ? o + length : o), offset);
		for (const m of beside.filter((m) => m.parent.file === path)) {
			const { start_byte, end_byte } = m.parent.span;
			const [from, to] = [now(byteToUtf16(before, start_byte)), now(byteToUtf16(before, end_byte))];
			const last = lastStatement(after, from, to, m.after!);
			if (!last) continue;
			const patched = insertLineAfter(after, last[1] - 1, m.text);
			const length = patched.text.length - after.length;
			put.push({ at: patched.to - length, length });
			after = patched.text;
			placed.add(m);
		}
		// From the last package in the file to the first, so earlier offsets stay right.
		for (const { pkg, targets } of list.toSorted(
			(a, b) => (b.pkg.span.from ?? 0) - (a.pkg.span.from ?? 0)
		)) {
			const from = pkg.span.from;
			const to = pkg.span.to;
			if (from === undefined || to === undefined) continue;
			const at = { qualifiedName: pkg.name, from: now(from), to: now(to) };
			const text = withImports(after, at, targets);
			if (text === after) continue;
			let start = 0;
			while (after[start] === text[start]) start++;
			put.push({ at: start, length: text.length - after.length });
			after = text;
		}
		if (after !== before) steps.push({ kind: 'patch', path, before, after });
	}
	for (const d of write.declarations ?? [])
		steps.push({ kind: 'declaration', path: d.element.file, element: d.element, set: d.set });
	for (const m of (write.members ?? []).filter((m) => !placed.has(m)))
		steps.push({ kind: 'member', path: m.parent.file, parent: m.parent, text: m.text });
	return steps;
}

/** The imports a package still needs of `targets` (those its text doesn't import yet). */
export function importsFor(
	workspace: Workspace,
	pkg: ModelElement,
	targets: readonly string[]
): { pkg: ModelElement; targets: string[] }[] {
	const text = workspace.analysedText(pkg.file) ?? '';
	const own = text.slice(pkg.span.from ?? 0, pkg.span.to ?? text.length);
	const missing = [...new Set(targets)].filter((t) => !importsAlready(own, t));
	return missing.length ? [{ pkg, targets: missing }] : [];
}

/** Apply a write as one undoable change, confirmed by a toast with Undo. */
export async function write(workspace: Workspace, label: string, w: Write): Promise<string | null> {
	// Its elements as they are once the latest typing has been read.
	await workspace.whenSettled();
	const now = (e: ModelElement) => workspace.current(e) ?? e;
	const steps = stepsOf(workspace, {
		...w,
		imports: w.imports?.map((i) => ({ ...i, pkg: now(i.pkg) })),
		declarations: w.declarations?.map((d) => ({ ...d, element: now(d.element) })),
		members: w.members?.map((m) => ({ ...m, parent: now(m.parent) }))
	});
	if (typeof steps === 'string') return steps;
	return applySteps(workspace, label, steps);
}

/** A path not in the project yet: `views/Views.sysml`, else `views/Views2.sysml`, … */
export function freePath(workspace: Workspace, path: string): string {
	if (workspace.text(path) === undefined) return path;
	const dot = path.lastIndexOf('.');
	for (let i = 2; ; i++) {
		const candidate = `${path.slice(0, dot)}${i}${path.slice(dot)}`;
		if (workspace.text(candidate) === undefined) return candidate;
	}
}

/** Every name the project's elements use (to keep new top-level names unique). */
export function takenNames(workspace: Workspace): Set<string> {
	return new Set(workspace.elements.map((e) => e.name));
}

// --- Views -------------------------------------------------------------------

/** The package the project keeps its saved views in, if it has one. */
export function viewsPackage(workspace: Workspace): ModelElement | null {
	const saved = workspace.views.find((v) => v.isUsage && !v.builtin && !isLibraryFile(v.file));
	if (!saved) return null;
	const view = workspace.elements.find(
		(e) => e.file === saved.file && e.kind === 'view' && e.name === saved.name
	);
	if (view) return enclosingPackage(workspace.tree, view.key);
	return (
		workspace.tree.find((n) => n.element.file === saved.file && n.element.kind === 'package')
			?.element ?? null
	);
}

/** The view libraries' files the project lacks (`Reporting`, `ModelViews`), to copy in. */
export async function missingLibraries(
	workspace: Workspace,
	engine: Engine
): Promise<{ path: string; text: string }[]> {
	const has = (name: string) =>
		workspace.elements.some((e) => e.kind === 'package' && e.name === name && !e.isDefinition);
	if (has('ModelViews') && has('Reporting')) return [];
	const bundled = await engine.viewLibraries();
	return bundled.filter(
		(f) =>
			workspace.text(f.path) === undefined &&
			!has(
				f.path
					.split('/')
					.pop()!
					.replace(/\.sysml$/, '')
			)
	);
}

/**
 * Where a new view goes, and how its text refers to the view defs: the
 * project's views package (with the imports the text needs), or a new
 * `views/Views.sysml` with one.
 */
export function viewWrite(
	workspace: Workspace,
	views: (spell: (qualified: string) => string) => string[]
): Write {
	const pkg = viewsPackage(workspace);
	const pkgName = pkg
		? qualifiedName(workspace.tree, pkg.key)
		: `${packageName(workspace.info?.name ?? 'Model').replace(/'/g, '')}Views`;
	const refs = new References(pkgName);
	const spell = (q: string) => {
		const at = q.lastIndexOf('::');
		const owner = q.slice(0, at);
		// The view libraries' defs come in with their package, as the starter project imports them.
		if (owner === 'ModelViews' || owner === 'StandardViewDefinitions') {
			refs.library(`${owner}::*`);
			return q.slice(at + 2);
		}
		return refs.name(q);
	};
	const texts = views(spell);
	if (pkg)
		return {
			imports: importsFor(workspace, pkg, refs.imports),
			members: texts.map((text) => ({ parent: pkg, text: `\n${text}` }))
		};
	const name = uniqueName(
		pkgName,
		workspace.elements.filter((e) => e.kind === 'package').map((e) => e.name)
	);
	const body = [
		`    ${docComment('Saved views: tables and diagrams that are part of the model.')}`,
		'',
		...refs.imports.map((i) => `    private import ${i};`),
		'',
		...texts.flatMap((t) => [t.replace(/^/gm, '    '), ''])
	];
	return {
		files: [
			{
				path: freePath(workspace, 'views/Views.sysml'),
				text: `package ${name} {\n${body.join('\n').replace(/\n+$/, '')}\n}\n`
			}
		]
	};
}

/**
 * Open a new view at once: its tab says it is opening until the analysis
 * has it, then shows it as what it is (a table or a diagram). Opening it
 * later would replace whatever the person had gone on to meanwhile.
 */
export function openView(
	// Kept for the callers; the tab waits for the analysis itself.
	workspace: Workspace,
	ui: { open(tab: { kind: 'view'; name: string; title: string }): void },
	view: { name: string; title: string }
): Promise<void> {
	ui.open({ kind: 'view', name: view.name, title: view.title });
	return Promise.resolve();
}

/** Combine writes into one. */
export function merge(...writes: Write[]): Write {
	return {
		files: writes.flatMap((w) => w.files ?? []),
		imports: writes.flatMap((w) => w.imports ?? []),
		declarations: writes.flatMap((w) => w.declarations ?? []),
		members: writes.flatMap((w) => w.members ?? [])
	};
}
