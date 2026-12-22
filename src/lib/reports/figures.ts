/**
 * The diagrams of a document: a chapter that is a diagram view, and the
 * project's saved diagrams, each beside the element it shows. They are drawn
 * as their own canvas shows them, places set by hand included.
 */
import type { Engine } from '#lib/engine/client.ts';
import type { ViewInfo } from '#lib/engine/types.ts';
import { KEYWORD } from '#lib/diagram/export/sequence.ts';
import { familyColors, mixOklab, TOKENS } from '#lib/diagram/export/palette.ts';
import { diagramKey, parseLayout, parseShown } from '#lib/diagram/positions.ts';
import type { ModelElement } from '#lib/project/elements.ts';
import type { Family } from '#lib/ui/kinds.ts';
import { presentationOf, savedViews, viewTitle } from '#lib/workbench/views.ts';
import type { Block } from './document.ts';
import { cleanDoc } from './document.ts';
import { parseExpose, pathInScope, type ModelIndex } from './model.ts';

/** More boxes than this are not readable on a page. */
export const MAX_BOXES = 120;

export type Figure = Extract<Block, { type: 'diagram' }>;

/** The pictures drawn before, by view: one whose graph and arrangement are the same is not drawn again. */
export type DrawnBefore = Map<string, { key: string; figure: Figure }>;

/** A view as a picture; what is wrong, in words, when it can't be one. */
export async function figureOf(
	view: ViewInfo,
	engine: Engine,
	files: { path: string; text: string }[],
	layoutText: string | undefined,
	drawn: DrawnBefore = new Map()
): Promise<Figure | { error: string }> {
	const presentation = presentationOf(view);
	if (presentation.kind !== 'diagram')
		return { error: 'It exposes nothing that can be drawn. Name what it shows with `expose`.' };
	const id = view.qualifiedName ?? view.name;
	try {
		const graph = await engine.diagram(presentation.view, files, presentation.scope);
		if (!graph.nodes.length) return { error: 'There is nothing in it to draw yet.' };
		if (graph.nodes.length > MAX_BOXES)
			return { error: `It has ${graph.nodes.length} elements, too many for a page.` };
		const place = diagramKey(presentation.view, presentation.scope);
		const arranged = {
			pinned: parseLayout(layoutText)[place],
			shown: parseShown(layoutText)[place]
		};
		const doc = cleanDoc(view.doc).join(' ');
		const key = JSON.stringify([graph, arranged, doc]);
		const before = drawn.get(id);
		if (before?.key === key) return before.figure;
		const [{ drawPicture }, { iconShapes }, { measure }] = await Promise.all([
			import('#lib/diagram/export/picture.ts'),
			import('#lib/diagram/export/icons.ts'),
			import('#lib/diagram/export/render.ts')
		]);
		if (typeof document !== 'undefined') await document.fonts?.ready;
		const picture = await drawPicture(graph, presentation.view, arranged, {
			background: false,
			icon: iconShapes,
			...(typeof document === 'undefined' ? {} : { measure })
		});
		const names = graph.nodes.map((n) => n.label).filter(Boolean);
		const title = viewTitle(view.name);
		const figure: Figure = {
			type: 'diagram',
			...picture,
			caption: title,
			...(doc ? { detail: doc } : {}),
			view: id,
			alt: `${title}, a diagram of ${names.slice(0, 20).join(', ')}${names.length > 20 ? ` and ${names.length - 20} more` : ''}`
		};
		drawn.set(id, { key, figure });
		return figure;
	} catch (error) {
		return { error: error instanceof Error ? error.message : String(error) };
	}
}

/**
 * The project's saved diagrams, by the key of the element whose section they
 * go in: what they expose first, or the nearest thing around it that has one.
 */
export function placedDiagrams(
	views: readonly ViewInfo[],
	index: ModelIndex
): { view: ViewInfo; at: string }[] {
	return savedViews(views, index.isLibrary).flatMap(({ info }) => {
		if (presentationOf(info).kind !== 'diagram' || !info.exposes?.length) return [];
		const { path } = parseExpose(info.exposes[0]!);
		const shown = index.elements.find(
			(e) =>
				e.label === path.at(-1) &&
				!index.isLibrary(e.file) &&
				pathInScope(index.path.get(e.key)!, [{ path, mode: 'self' }])
		);
		return shown ? [{ view: info, at: sectionFor(shown, index).key }] : [];
	});
}

/** The saved diagrams beside a document in its package that are not a chapter of it yet. */
export function diagramsToAdd(document: ViewInfo, views: readonly ViewInfo[]): ViewInfo[] {
	const id = document.qualifiedName ?? document.name;
	const owner = id.slice(0, -document.name.length);
	const chapters = new Set(
		views.flatMap((v) => (v.qualifiedName?.startsWith(`${id}::`) ? [v.name] : []))
	);
	return views.filter(
		(v) =>
			v.isUsage &&
			!v.builtin &&
			v.file === document.file &&
			v.qualifiedName === owner + v.name &&
			presentationOf(v).kind === 'diagram' &&
			!chapters.has(chapterName(v))
	);
}

/** What a saved view is called as a chapter: `flightModeStates` → `flightModeStatesChapter`. */
export const chapterName = (view: ViewInfo) =>
	view.name.endsWith("'") ? `${view.name.slice(0, -1)} chapter'` : `${view.name}Chapter`;

/** The element whose section tells of `e`: packages, definitions and what is directly in a package have one. */
function sectionFor(e: ModelElement, index: ModelIndex): ModelElement {
	const owner = index.owner.get(e.key);
	if (!owner || e.kind === 'package' || e.isDefinition || owner.kind === 'package') return e;
	return e.kind === 'requirement' && owner.kind === 'requirement' ? e : sectionFor(owner, index);
}

/**
 * Pictures are drawn in the light theme's colours, as they are printed and
 * downloaded; these rules turn them into the dark ones where the app is dark.
 */
export function darkFigures(): string {
	const { light, dark } = TOKENS;
	const pairs = new Map<string, string>([
		[light.surface, dark.surface],
		[light.border, dark.border],
		[light.borderStrong, dark.borderStrong],
		[light.text, dark.text],
		[light.text2, dark.text2],
		[light.text3, dark.text3],
		[KEYWORD.light, KEYWORD.dark],
		[mixOklab(light.text3, light.surface, 0.14), mixOklab(dark.text3, dark.surface, 0.14)],
		[mixOklab(light.text2, light.surface, 0.85), mixOklab(dark.text2, dark.bg, 0.85)]
	]);
	for (const family of Object.keys(light.kinds) as Family[]) {
		const [from, to] = [familyColors(light, family), familyColors(dark, family)];
		pairs.set(mixOklab(from.ink, light.text3, 0.3), mixOklab(to.ink, dark.text3, 0.3));
		for (const part of ['ink', 'line', 'tint', 'tab'] as const) pairs.set(from[part], to[part]);
	}
	const rules = (root: string) =>
		[...pairs]
			.flatMap(([from, to]) =>
				['fill', 'stroke'].map((p) => `${root} .rd-figure [${p}='${from}'] { ${p}: ${to}; }`)
			)
			.join('\n');
	return `@media screen {\n${rules(":root[data-theme='dark']")}\n}
@media screen and (prefers-color-scheme: dark) {\n${rules(":root:not([data-theme='light'])")}\n}`;
}
