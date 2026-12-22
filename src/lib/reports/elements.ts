/**
 * A chapter that reads the model as it is organised: a section per package,
 * its documentation as the text, then each element with what it is made of.
 * A general view (`GeneralView`) in a report is drawn so, with its `filter`
 * choosing the kinds of element.
 */
import type { RequirementRow } from '#lib/project/requirements.ts';
import type { ModelElement } from '#lib/project/elements.ts';
import { viewTitle } from '#lib/workbench/views.ts';
import type { Chapter, ReportContext } from './context.ts';
import {
	cleanDoc,
	joined,
	slug,
	t,
	type Block,
	type EditTarget,
	type Section,
	type Text
} from './document.ts';
import { docEdit, editOf } from './editing.ts';
import { definitionOf, inScope, typeName } from './model.ts';
import {
	requirementEntry,
	requirementRef,
	requirementsInScope,
	type RequirementTrace
} from './specification.ts';

/** Kinds that say how the model is shown or annotated, not what the system is. */
const APART = new Set(['view', 'viewpoint', 'rendering', 'metadata', 'import', 'alias']);

/** What computes something: its undirected features are what it is given. */
const COMPUTES = new Set(['calc', 'constraint', 'action', 'analysis']);

/** The order a specification is read in: why, what, how it is built, how it works, how it is checked. */
const ORDER = [
	['stakeholder', 'concern', 'use_case', 'actor'],
	['requirement'],
	['part', 'item', 'attribute', 'enum'],
	['port', 'interface', 'connection'],
	['action', 'state', 'occurrence', 'flow', 'allocation'],
	['calc', 'constraint', 'analysis'],
	['verification']
];

/**
 * Where a package goes in the document: in the order the view exposes them,
 * else by what most of its elements are. Those alike stay in file order.
 */
function placeOf(ctx: ReportContext, root: ModelElement): number {
	const { index } = ctx;
	const exposed = ctx.scope.findIndex((e) => inScope(index, root, [e]) || holds(root, e.path));
	if (exposed >= 0) return exposed;
	const counts = ORDER.map(() => 0);
	const count = (e: ModelElement) => {
		for (const c of index.children.get(e.key) ?? []) {
			if (c.kind === 'package') count(c);
			else {
				const at = ORDER.findIndex((kinds) => kinds.includes(c.kind));
				if (at >= 0) counts[at]!++;
			}
		}
	};
	count(root);
	const most = Math.max(...counts);
	return most ? counts.indexOf(most) : ORDER.length;

	/** Whether an exposed name is that of the package or something in it. */
	function holds(e: ModelElement, path: string[]): boolean {
		return path.length === 1
			? e.label === path[0]
			: e.label === path[0] || (index.children.get(e.key) ?? []).some((c) => holds(c, path));
	}
}

/** The kinds of element a view's filters let through, or null when they say something else. */
export function filteredKinds(filters: readonly string[]): ((e: ModelElement) => boolean) | null {
	const allowed: ((e: ModelElement) => boolean)[] = [];
	for (const filter of filters) {
		const kinds = filter.split(/\bor\b|\|/).map((part) => {
			const name =
				/^\s*\(?\s*(?:istype\s+|hastype\s+|@)\s*(?:\w+::)*(\w+?)(Definition|Usage)\s*\)?\s*$/.exec(
					part
				);
			if (!name) return null;
			const kind = name[1]!.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
			return (e: ModelElement) =>
				e.kind.replace(/_/g, ' ') === kind && e.isDefinition === (name[2] === 'Definition');
		});
		if (kinds.some((k) => !k)) return null;
		allowed.push((e) => kinds.some((k) => k!(e)));
	}
	return (e) => allowed.every((a) => a(e));
}

/** The requirements each element satisfies and verifies, by the element's id. */
function tracedFrom(rows: readonly RequirementRow[]) {
	const satisfies = new Map<string, RequirementRow[]>();
	const verifies = new Map<string, RequirementRow[]>();
	const add = (to: Map<string, RequirementRow[]>, row: RequirementRow, names: string[]) => {
		for (const name of names) {
			const id = row.linkIds[name];
			if (id) to.set(id, [...(to.get(id) ?? []), row]);
		}
	};
	for (const row of rows) {
		add(satisfies, row, row.satisfiedBy);
		add(verifies, row, row.verifiedBy);
	}
	return { satisfies, verifies };
}

/** A value short enough to change in its cell; an expression is edited on the attribute. */
const LITERAL = /^(-?[\d.]+(e-?\d+)?(\s*\[[^\]]+\])?|"[^"]*"|true|false)$/i;

export function elementsChapter(
	ctx: ReportContext,
	chapter: Chapter,
	title: string,
	shown: (e: ModelElement) => boolean
): Section {
	const { index } = ctx;
	const traces = new Map(requirementsInScope(ctx).map((tr) => [tr.row.key, tr]));
	const { satisfies, verifies } = tracedFrom(ctx.requirements);
	const figures = (e: ModelElement) => (chapter.filters.length ? [] : (ctx.figures[e.key] ?? []));
	const childrenOf = (e: ModelElement) =>
		(index.children.get(e.key) ?? []).filter((c) => !APART.has(c.kind));
	const visible = (e: ModelElement) => shown(e) && inScope(index, e, ctx.scope);

	const prose = (e: ModelElement): Pick<Section, 'prose' | 'blocks'> => {
		const edit = docEdit(ctx, e);
		return {
			...(edit ? { prose: edit } : {}),
			blocks: cleanDoc(e.doc).map((p) => ({
				type: 'paragraph',
				text: [t(p)],
				...(edit ? { edit } : {})
			}))
		};
	};

	const typeText = (e: ModelElement): Text => {
		const name = typeName(e.typeRef);
		if (!name) return [];
		const definition = definitionOf(index, e.typeRef, e);
		return [
			t(name, definition && !index.isLibrary(definition.file) ? definition.key : undefined),
			...(e.multiplicity ? [t(` [${e.multiplicity.replace(/^\[|\]$/g, '')}]`)] : [])
		];
	};

	/** What an element is made of: its features, and theirs where they are given in place. */
	function features(owner: ModelElement): Block | null {
		const rows: { cells: Text[]; edits: (EditTarget | null)[] }[] = [];
		const visit = (e: ModelElement, prefix: string, depth: number) => {
			for (const f of childrenOf(e)) {
				if (f.isDefinition || f.kind === 'requirement') continue;
				const value =
					f.kind === 'attribute' && f.value && LITERAL.test(f.value.trim())
						? editOf(
								ctx,
								e,
								{ field: `feature:${f.name}`, kind: 'text' },
								f.value,
								'Value',
								f.label
							)
						: undefined;
				rows.push({
					cells: [
						[t(prefix + f.label, f.key)],
						[t(f.kind === 'ref' && COMPUTES.has(e.kind) ? 'parameter' : f.kind.replace(/_/g, ' '))],
						typeText(f),
						f.value ? [t(f.value)] : [],
						[t(cleanDoc(f.doc).join(' '))]
					],
					edits: [null, null, null, value ?? null, docEdit(ctx, f, 'Description') ?? null]
				});
				if (depth < 2) visit(f, `${prefix}${f.label}.`, depth + 1);
			}
		};
		visit(owner, '', 0);
		if (!rows.length) return null;
		// Columns nothing fills are left out; a description can be written, so it stays.
		const filled = [0, 1, 2, 3, 4].filter((c) => c === 4 || rows.some((r) => r.cells[c]!.length));
		const pick = <T>(list: T[]) => filled.map((c) => list[c]!);
		return {
			type: 'table',
			columns: pick(['Name', 'Kind', 'Type', 'Value', 'Description']),
			rows: rows.map((r) => pick(r.cells)),
			edits: rows.map((r) => pick(r.edits))
		};
	}

	function requirement(trace: RequirementTrace, e: ModelElement): Section {
		const section = requirementEntry(ctx, trace);
		return {
			...section,
			blocks: [...section.blocks, ...figures(e)],
			sections: members(e, (c) => c.kind === 'requirement')
		};
	}

	function entry(e: ModelElement): Section {
		const text = prose(e);
		const facts: { label: string; value: Text }[] = [];
		const type = typeText(e);
		if (type.length) facts.push({ label: e.isDefinition ? 'Specializes' : 'Type', value: type });
		if (e.value) facts.push({ label: 'Value', value: [t(e.value)] });
		const links = (label: string, rows: RequirementRow[] | undefined) => {
			if (rows?.length) facts.push({ label, value: joined(rows.map(requirementRef)) });
		};
		links('Satisfies', e.id ? satisfies.get(e.id) : undefined);
		links('Verifies', e.id ? verifies.get(e.id) : undefined);
		const made = features(e);
		return {
			id: slug(e.label),
			number: '',
			title: e.label,
			...(e.shortName ? { tag: e.shortName } : {}),
			ref: e.key,
			badge: { text: `${e.kind.replace(/_/g, ' ')}${e.isDefinition ? ' def' : ''}`, tone: 'plain' },
			...text,
			blocks: [
				...text.blocks,
				...(facts.length ? [{ type: 'facts' as const, facts }] : []),
				...figures(e),
				...(made ? [made] : [])
			],
			sections: members(e, (c) => c.isDefinition || c.kind === 'requirement')
		};
	}

	function members(owner: ModelElement, which: (e: ModelElement) => boolean = () => true) {
		return childrenOf(owner).filter(which).flatMap(sectionOf);
	}

	function sectionOf(e: ModelElement): Section[] {
		if (index.isLibrary(e.file) || APART.has(e.kind)) return [];
		if (e.kind === 'package') {
			const sections = members(e);
			// A package of views alone, or outside the view's scope, is not part of the text.
			const own =
				inScope(index, e, ctx.scope) && !!e.doc && !(index.children.get(e.key) ?? []).length;
			if (!sections.length && !own) return [];
			const text = prose(e);
			return [
				{
					id: slug(e.label),
					number: '',
					title: viewTitle(e.label),
					ref: e.key,
					addTo: e.key,
					...text,
					blocks: [...text.blocks, ...figures(e)],
					sections
				}
			];
		}
		if (!visible(e)) return members(e, (c) => c.isDefinition);
		const trace = traces.get(e.key);
		return [trace ? requirement(trace, e) : entry(e)];
	}

	const roots = index.elements.filter((e) => !index.owner.has(e.key) && !index.isLibrary(e.file));
	const place = new Map(roots.map((e) => [e.key, placeOf(ctx, e)]));
	const sections = roots
		.toSorted((a, b) => place.get(a.key)! - place.get(b.key)!)
		.flatMap(sectionOf);
	return {
		id: slug(chapter.name),
		number: '',
		title,
		blocks: [
			...cleanDoc(chapter.doc).map((p): Block => ({
				type: 'paragraph',
				text: [t(p)],
				muted: true
			})),
			...(sections.length
				? []
				: [{ type: 'paragraph' as const, text: [t('There is nothing in scope yet.')] }])
		],
		sections
	};
}
