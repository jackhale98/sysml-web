/**
 * The diagrams of a document: a chapter that is a diagram view, and the
 * project's saved diagrams, each beside the element it shows. They are drawn
 * as their own canvas shows them, places set by hand included.
 */
import type { Engine } from '#lib/engine/client.ts';
import type { ViewInfo } from '#lib/engine/types.ts';
import { gateColors } from '#lib/diagram/export/faultTree.ts';
import { matrixColors } from '#lib/diagram/export/matrix.ts';
import { KEYWORD } from '#lib/diagram/export/sequence.ts';
import { familyColors, mixOklab, TOKENS } from '#lib/diagram/export/palette.ts';
import type { BuiltSvg, SvgOptions } from '#lib/diagram/export/svg.ts';
import { layoutFaultTrees, summaryOf } from '#lib/diagram/faultTreeLayout.ts';
import { diagramKey, parseLayout, parseShown } from '#lib/diagram/positions.ts';
import type { ModelElement } from '#lib/project/elements.ts';
import type { Family } from '#lib/ui/kinds.ts';
import {
	arrange,
	ELEMENT_WORDS,
	KIND_WORDS,
	linkSentence,
	matrixExport,
	matrixSummary
} from '#lib/workbench/dsm.ts';
import { isDrawn, presentationOf, savedViews, viewTitle } from '#lib/workbench/views.ts';
import type { Block } from './document.ts';
import { cleanDoc } from './document.ts';
import { parseExpose, pathInScope, type ModelIndex } from './model.ts';

/** More boxes than this are not readable on a page. */
export const MAX_BOXES = 120;
/** And more rows than this, of marks or of names. */
const MAX_ROWS = { marks: 60, names: 25 };

export type Figure = Extract<Block, { type: 'diagram' }>;

/** The pictures drawn before, by view: one whose graph and arrangement are the same is not drawn again. */
export type DrawnBefore = Map<string, { key: string; figure: Figure }>;

/** A view as a picture; what is wrong, in words, when it can't be one. */
export async function figureOf(
	view: ViewInfo,
	engine: Engine,
	files: { path: string; text: string }[],
	layoutText: string | undefined,
	drawn: DrawnBefore = new Map(),
	/** The view that says what is shown, when this one doesn't: the document's. */
	within?: string
): Promise<Figure | { error: string }> {
	const id = view.qualifiedName ?? view.name;
	const title = viewTitle(view.name);
	const doc = cleanDoc(view.doc).join(' ');
	const once = async (
		from: unknown,
		draw: () => Promise<{ picture: BuiltSvg; alt: string; table?: Figure['table'] }>
	) => {
		const key = JSON.stringify([from, doc]);
		const before = drawn.get(id);
		if (before?.key === key) return before.figure;
		const { picture, alt, table } = await draw();
		const figure: Figure = {
			type: 'diagram',
			...picture,
			caption: title,
			...(doc ? { detail: doc } : {}),
			view: id,
			alt: `${title}, ${alt}`,
			...(table ? { table } : {})
		};
		drawn.set(id, { key, figure });
		return figure;
	};
	try {
		const presentation = presentationOf(view);
		if (presentation.kind === 'faultTree') {
			const trees = await engine.faultTrees(files, within ?? presentation.view);
			if (!trees.length) return { error: 'There is no top event in it to draw yet.' };
			const layout = layoutFaultTrees(trees);
			const count = layout.trees.reduce((n, tree) => n + tree.events.length, 0);
			if (count > MAX_BOXES) return { error: tooMany(count, 'events') };
			return await once(trees, async () => {
				const { faultTreeSvg } = await import('#lib/diagram/export/faultTree.ts');
				const events = trees.flatMap((tree) => tree.events.map((e) => e.name));
				return {
					picture: faultTreeSvg(layout, title, await options()),
					alt: `a fault tree. ${trees.map(summaryOf).join('. ')}. Its events: ${listed(events)}`
				};
			});
		}
		if (presentation.kind === 'matrix') {
			const matrix = await engine.dependencyMatrix(files, id, within);
			const count = matrix.items.length;
			const what = ELEMENT_WORDS[matrix.elements][1];
			if (!count) return { error: `There are no ${what} in it to compare yet.` };
			if (count > MAX_ROWS[matrix.cells]) return { error: tooMany(count, what) };
			return await once(matrix, async () => {
				const { matrixSvg } = await import('#lib/diagram/export/matrix.ts');
				const { kinds } = matrix;
				const { header, rows } = matrixExport(matrix, kinds, arrange(matrix, kinds).order, {
					title,
					project: ''
				});
				const links = matrix.links.filter((l) => kinds.includes(l.kind));
				return {
					picture: matrixSvg(matrix, title, await options()),
					alt: `a dependency matrix. ${matrixSummary(matrix, kinds)}. ${listed(
						links.map((l) => linkSentence(matrix, l, l.from)),
						'. '
					)}`,
					table: {
						columns: header,
						rows,
						key: `From the row to the column.${
							matrix.cells === 'names'
								? ''
								: ` ${kinds
										.filter((k) => links.some((l) => l.kind === k))
										.map((k) => `${KIND_WORDS[k].mark}: ${KIND_WORDS[k].legend}`)
										.join('; ')}.`
						}`
					}
				};
			});
		}
		if (presentation.kind !== 'diagram')
			return { error: 'It exposes nothing that can be drawn. Name what it shows with `expose`.' };
		const graph = await engine.diagram(presentation.view, files, presentation.scope);
		if (!graph.nodes.length) return { error: 'There is nothing in it to draw yet.' };
		if (graph.nodes.length > MAX_BOXES) return { error: tooMany(graph.nodes.length, 'elements') };
		const place = diagramKey(presentation.view, presentation.scope);
		const arranged = {
			pinned: parseLayout(layoutText)[place],
			shown: parseShown(layoutText)[place]
		};
		return await once([graph, arranged], async () => {
			const [{ drawPicture }, { iconShapes }] = await Promise.all([
				import('#lib/diagram/export/picture.ts'),
				import('#lib/diagram/export/icons.ts')
			]);
			return {
				picture: await drawPicture(graph, presentation.view, arranged, {
					...(await options()),
					icon: iconShapes
				}),
				alt: `a diagram of ${listed(graph.nodes.map((n) => n.label).filter(Boolean))}`
			};
		});
	} catch (error) {
		return { error: error instanceof Error ? error.message : String(error) };
	}
}

const tooMany = (count: number, what: string) => `It has ${count} ${what}, too many for a page.`;

const listed = (names: string[], between = ', ') =>
	names.slice(0, 20).join(between) + (names.length > 20 ? ` and ${names.length - 20} more` : '');

/** Drawn on the page, its text measured in the fonts it is shown in. */
async function options(): Promise<SvgOptions> {
	if (typeof document === 'undefined') return { background: false };
	const { measure } = await import('#lib/diagram/export/render.ts');
	await document.fonts?.ready;
	return { background: false, measure };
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
		if (!isDrawn(info) || !info.exposes?.length) return [];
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
			isDrawn(v) &&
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
	const [grid, darkGrid] = [matrixColors(light), matrixColors(dark)];
	const pairs = new Map<string, string>([
		[light.surface, dark.surface],
		[light.border, dark.border],
		[light.borderStrong, dark.borderStrong],
		[light.text, dark.text],
		[light.text2, dark.text2],
		[light.text3, dark.text3],
		[light.ok, dark.ok],
		[light.warn, dark.warn],
		[light.danger, dark.danger],
		[light.dangerWeak, dark.dangerWeak],
		[light.accent, dark.accent],
		[grid.diagonal, darkGrid.diagonal],
		[grid.self, darkGrid.self],
		[grid.untyped, darkGrid.untyped],
		[grid.module, darkGrid.module],
		[grid.band, darkGrid.band],
		...Object.values(grid.marks).flatMap(({ line, fill }, i): [string, string][] => {
			const to = Object.values(darkGrid.marks)[i]!;
			return [
				[line, to.line],
				[fill, to.fill]
			];
		}),
		[gateColors(light).fill, gateColors(dark).fill],
		[gateColors(light).stroke, gateColors(dark).stroke],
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
