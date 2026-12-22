/**
 * A report view → a document. The report's subviews are its chapters, in
 * order; each is drawn by what its view def says it is (a requirements
 * table becomes the requirements chapter, a general view filtered to port
 * definitions becomes the port definitions chapter …). Any other table
 * view is included as the table the engine renders.
 */
import type { RenderedTable } from '#lib/engine/types.ts';
import { presentationOf, viewTitle } from '#lib/workbench/views.ts';
import type { Chapter, ReportContext } from './context.ts';
import {
	cleanDoc,
	longDate,
	numberSections,
	slug,
	t,
	type Block,
	type EditTarget,
	type ReportDocument,
	type Section,
	type Text
} from './document.ts';
import {
	connectionsChapter,
	icdSummary,
	interconnectionChapter,
	interfacesChapter,
	itemsChapter,
	portDefinitionsChapter,
	portUsageChapter
} from './icd.ts';
import { docEdit } from './editing.ts';
import { elementsChapter, filteredKinds } from './elements.ts';
import type { ReportKind } from './kinds.ts';
import { parseExpose } from './model.ts';
import {
	coverageChapter,
	gapsChapter,
	requirementsChapter,
	specificationSummary,
	traceabilityChapter
} from './specification.ts';

export type ChapterKind =
	| 'requirements'
	| 'traceability'
	| 'coverage'
	| 'gaps'
	| 'interconnection'
	| 'connections'
	| 'interfaces'
	| 'portDefinitions'
	| 'items'
	| 'portUsage'
	| 'elements'
	| 'diagram'
	| 'table'
	| 'unsupported';

/** What a subview shows, from its view def (and `filter`, for general views). */
export function chapterKind(chapter: Chapter): ChapterKind {
	switch (chapter.definition) {
		case 'RequirementsTable':
			return 'requirements';
		case 'TraceMatrix':
		case 'VerificationMatrix':
			return 'traceability';
		case 'RequirementsTraceMatrix':
			return 'coverage';
		case 'RequirementGaps':
			return 'gaps';
		case 'InterconnectionView':
			// With something of its own to show it is that diagram; else the scope's.
			return chapter.info?.exposes?.length ? 'diagram' : 'interconnection';
		case 'ConnectionTable':
			return 'connections';
		case 'InterfaceTable':
		case 'PortTable':
			return 'portUsage';
		case 'GeneralView': {
			if (chapter.info?.renderAs === 'asTreeDiagram') return 'diagram';
			const filter = chapter.filters.join(' ');
			if (/InterfaceDefinition/.test(filter)) return 'interfaces';
			if (/PortDefinition/.test(filter)) return 'portDefinitions';
			if (/ItemDefinition/.test(filter)) return 'items';
			return filteredKinds(chapter.filters) ? 'elements' : 'unsupported';
		}
		default:
			if (chapter.hasTable) return 'table';
			return chapter.info && presentationOf(chapter.info).kind === 'diagram'
				? 'diagram'
				: 'unsupported';
	}
}

/** Whether a chapter reads the whole of its scope, so the saved diagrams of it belong there. */
export const tellsOfModel = (chapter: Chapter) =>
	chapterKind(chapter) === 'elements' && !chapter.filters.length;

/** The chapters of the standard reports, as `ModelViews.sysml` defines them. */
export const STANDARD_CHAPTERS: Record<'model' | 'specification' | 'icd', Chapter[]> = {
	model: [
		chapter('modelChapter', 'GeneralView', 'The model, package by package.'),
		chapter('gapsChapter', 'RequirementGaps', 'Requirements not yet satisfied or not yet verified.')
	],
	specification: [
		chapter(
			'requirementsChapter',
			'RequirementsTable',
			'The requirements, by package, each with its attributes and trace.'
		),
		chapter(
			'traceabilityChapter',
			'TraceMatrix',
			'What satisfies and what verifies each requirement, at a glance.'
		),
		chapter(
			'coverageChapter',
			'RequirementsTraceMatrix',
			'How many requirements are satisfied and verified.'
		),
		chapter('gapsChapter', 'RequirementGaps', 'Requirements not yet satisfied or not yet verified.')
	],
	icd: [
		chapter(
			'interconnectionChapter',
			'InterconnectionView',
			'The parts and the connections between them.'
		),
		chapter(
			'connectionsChapter',
			'ConnectionTable',
			'Every connection: which ports it joins and through which interface.'
		),
		chapter(
			'interfacesChapter',
			'GeneralView',
			'The interface definitions: their ends and what flows between them.',
			['@SysML::InterfaceDefinition']
		),
		chapter(
			'portsChapter',
			'GeneralView',
			'The port definitions: what goes in and what comes out.',
			['@SysML::PortDefinition']
		),
		chapter('itemsChapter', 'GeneralView', 'The items that flow through the ports.', [
			'@SysML::ItemDefinition'
		]),
		chapter(
			'portUsageChapter',
			'InterfaceTable',
			"Each part's ports, and what they are connected to."
		)
	]
};

function chapter(name: string, definition: string, doc: string, filters: string[] = []): Chapter {
	return {
		name,
		qualifiedName: name,
		definition,
		doc,
		filters,
		hasTable: !['InterconnectionView', 'GeneralView'].includes(definition)
	};
}

function tableChapter(ctx: ReportContext, chapter: Chapter): Section {
	const rendered = ctx.tables[chapter.qualifiedName];
	const blocks: Block[] = cleanDoc(chapter.doc).map((p) => ({
		type: 'paragraph',
		text: [t(p)],
		muted: true
	}));
	if (!rendered) {
		blocks.push({ type: 'paragraph', text: [t('This table has not been rendered.')] });
	} else if ('error' in rendered) {
		blocks.push({
			type: 'note',
			label: 'Could not render',
			text: [t(rendered.error)],
			tone: 'bad'
		});
	} else {
		blocks.push(renderedTable(ctx, rendered));
	}
	return { id: slug(chapter.name), number: '', title: chapterTitle(chapter), blocks, sections: [] };
}

/** A chapter that is a diagram view: its text, then the diagram. */
function diagramChapter(ctx: ReportContext, chapter: Chapter): Section {
	const picture = ctx.pictures[chapter.qualifiedName];
	const title = chapterTitle(chapter);
	const blocks: Block[] = cleanDoc(chapter.doc).map((p) => ({ type: 'paragraph', text: [t(p)] }));
	if (picture && !('error' in picture)) {
		// The chapter's text says it already.
		blocks.push({ ...picture, caption: title, detail: undefined });
	} else {
		blocks.push({
			type: 'note',
			label: 'Not drawn',
			text: [t(picture?.error ?? 'This diagram has not been drawn.')],
			tone: 'plain'
		});
	}
	return { id: slug(chapter.name), number: '', title, blocks, sections: [] };
}

/** An engine-rendered table as a document table; the first column links to each row's element. */
export function renderedTable(ctx: ReportContext, table: RenderedTable): Block {
	const keyOf = (i: number) => {
		const source = table.sources[i];
		if (!source) return undefined;
		const name = source.element.split('::').pop()?.replace(/^'|'$/g, '') ?? '';
		return ctx.index.elements.find(
			(e) => e.file === source.file && (e.label === name || e.span.start_row === source.line)
		)?.key;
	};
	if (!table.rows.length) return { type: 'paragraph', text: [t('Nothing in scope.')] };
	return {
		type: 'table',
		columns: table.columns.map(viewTitle),
		numeric: table.columns.map((_, c) =>
			table.rows.every((r) => r[c] === '' || !Number.isNaN(Number(r[c])))
		),
		rows: table.rows.map((cells, i): Text[] =>
			cells.map((cell, c) => [c === 0 ? t(cell, keyOf(i)) : t(cell)])
		),
		...(table.editable?.some(Boolean) ? { edits: cellEdits(ctx, table) } : {})
	};
}

/** The cells of a rendered table that can be changed, as the table itself changes them. */
function cellEdits(ctx: ReportContext, table: RenderedTable): (EditTarget | null)[][] {
	return table.rows.map((cells, i) => {
		const source = table.sources[i];
		return cells.map((value, c) => {
			const edit = table.editable?.[c];
			// The first names the row and shows its element.
			if (c === 0 || !edit || !source || ctx.index.isLibrary(source.file)) return null;
			const { element, file, line, annotation } = source;
			return {
				id: `${file}|${line}|${annotation ?? element}|${edit.field}`,
				source: {
					element,
					file,
					line,
					read: ctx.texts[file],
					...(annotation ? { annotation } : {})
				},
				edit,
				value,
				label: viewTitle(table.columns[c]!),
				of: element.split('::').pop() ?? element
			};
		});
	});
}

/** `requirementsChapter` → `Requirements`; `fmeaWorksheet` → `Fmea worksheet`. */
export function chapterTitle(chapter: Chapter): string {
	return viewTitle(chapter.name.replace(/(Chapter|Section)$/, '') || chapter.name);
}

function unsupported(chapter: Chapter): Section {
	return {
		id: slug(chapter.name),
		number: '',
		title: chapterTitle(chapter),
		blocks: [
			{
				type: 'note',
				label: 'Not shown',
				text: [
					t(
						`${chapter.name} is a ${chapter.definition} view, which reports cannot show yet. Open it from the explorer instead.`
					)
				],
				tone: 'plain'
			}
		],
		sections: []
	};
}

export function chapterSection(report: ReportContext, chapter: Chapter): Section {
	// A chapter's own `expose` is what it shows; without one, what the report covers.
	const own = chapter.info?.exposes ?? [];
	const ctx = own.length ? { ...report, exposes: own, scope: own.map(parseExpose) } : report;
	switch (chapterKind(chapter)) {
		case 'requirements':
			return requirementsChapter(ctx, chapter);
		case 'traceability':
			return traceabilityChapter(ctx, chapter);
		case 'coverage':
			return coverageChapter(ctx, chapter);
		case 'gaps':
			return gapsChapter(ctx, chapter);
		case 'interconnection':
			return interconnectionChapter(ctx, chapter);
		case 'connections':
			return connectionsChapter(ctx, chapter);
		case 'interfaces':
			return interfacesChapter(ctx, chapter);
		case 'portDefinitions':
			return portDefinitionsChapter(ctx, chapter);
		case 'items':
			return itemsChapter(ctx, chapter);
		case 'portUsage':
			return portUsageChapter(ctx, chapter);
		case 'elements':
			return elementsChapter(ctx, chapter, chapterTitle(chapter), filteredKinds(chapter.filters)!);
		case 'diagram':
			return diagramChapter(ctx, chapter);
		case 'table':
			return tableChapter(ctx, chapter);
		default:
			return unsupported(chapter);
	}
}

const HOW_TO_READ: Partial<Record<ReportKind, string>> = {
	model:
		'Each section is a package of the model, and each entry an element: what it is, what it is made of, and the requirements it answers.',
	specification:
		'Each requirement has an ID, a short title and a statement of what shall be true. "Satisfied by" names the part of the design that meets it; "Verified by" names the test, analysis or inspection that checks it. A requirement with neither is a gap.',
	icd: 'Parts connect through ports. A port definition says what goes in and what comes out; an interface definition is a reusable kind of connection between two matching ports, and says what flows across it. Each connection joins two ports of the parts in scope.'
};

/** What the report covers: its `expose` targets, or its chapters' when each has its own; none is the whole model. */
function covers(ctx: ReportContext): string[] {
	if (ctx.exposes.length) return ctx.exposes;
	const own = ctx.chapters.map((c) => c.info?.exposes ?? []);
	return own.every((e) => e.length) ? [...new Set(own.flat())] : [];
}

function introduction(ctx: ReportContext): Section {
	const blocks: Block[] = [];
	const covered = covers(ctx);
	if (covered.length) {
		blocks.push({
			type: 'facts',
			facts: [
				{
					label: 'Covers',
					value: covered.flatMap((e, i): Text => [...(i ? [t(', ')] : []), { text: e, code: true }])
				}
			]
		});
	} else {
		blocks.push({ type: 'facts', facts: [{ label: 'Covers', value: [t('The whole model')] }] });
	}
	const reading = HOW_TO_READ[ctx.kind];
	if (reading) blocks.push({ type: 'paragraph', text: [t(reading)] });
	blocks.push({
		type: 'paragraph',
		text: [
			t(
				`Generated from the SysML model of ${ctx.project.name} on ${longDate(ctx.date)} (${lowerFirst(ctx.revision)}).${baselineSentence(ctx)} The model is the reference: where this document and the model differ, the model is right.`
			)
		],
		muted: true
	});
	return { id: 'introduction', number: '', title: 'Introduction', blocks, sections: [] };
}

/** ` It is baseline CDR.`, ` It has changed since baseline CDR.`, or nothing. */
function baselineSentence(ctx: ReportContext): string {
	if (!ctx.baseline) return '';
	return ctx.baseline.exact
		? ` The model is baseline ${ctx.baseline.name}.`
		: ` The model has changed since baseline ${ctx.baseline.name}.`;
}

/** `Commit 3f2a9c1 …` → `commit 3f2a9c1 …`, `Not committed` → `not committed`. */
const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

const STANDARD_NAMES = new Set(
	Object.values(STANDARD_CHAPTERS).flatMap((l) => l.map((c) => c.name))
);

export function buildReport(ctx: ReportContext): ReportDocument {
	const sections = [
		introduction(ctx),
		...ctx.chapters.map((c) => ({
			...chapterSection(ctx, c),
			// A chapter of the project's own is called what its view is.
			...(STANDARD_NAMES.has(c.name) ? {} : { id: slug(c.name), title: chapterTitle(c) }),
			source: { name: c.name, definition: c.definition, ...(c.file ? { file: c.file } : {}) }
		}))
	];
	const summary =
		ctx.kind === 'specification'
			? specificationSummary(ctx)
			: ctx.kind === 'icd'
				? icdSummary(ctx)
				: ctx.kind === 'model' && ctx.requirements.length
					? specificationSummary(ctx)
					: [];
	const saved = ctx.index.elements.find(
		(e) => e.kind === 'view' && !e.isDefinition && e.label === ctx.view && e.doc === ctx.doc
	);
	const prose = saved && docEdit(ctx, saved, 'Description');
	return {
		kind: ctx.kind,
		view: ctx.view,
		title: ctx.meta.title || ctx.defaultTitle,
		kindLabel: ctx.kindLabel,
		project: ctx.project.name,
		description: cleanDoc(ctx.doc).join(' ') || null,
		...(prose ? { prose } : {}),
		number: ctx.meta.number ?? null,
		version: ctx.meta.version ?? ctx.project.version ?? null,
		status: ctx.meta.status ?? null,
		author: ctx.meta.author ?? null,
		date: longDate(ctx.date),
		revision: ctx.revision,
		baseline: ctx.baseline,
		scope: covers(ctx),
		summary,
		sections: numberSections(sections)
	};
}
