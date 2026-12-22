/**
 * Row providers: what a `@TableRendering`'s `rows` names, read from the
 * toolkit's model. Each row is an ordered set of fields plus the elements it
 * belongs to (for `expose`), the element behind it and where it is written.
 *
 * Rows come from the project's files only; the bundled libraries and
 * everything else in the session are resolution context.
 */
import { coverageRule } from '#lib/project/coverage.ts';
import { outcomeOf, readResult, type RecordedResult } from '#lib/project/verification.ts';
import type { Quantity } from '../../quantity';
import type { ElementRecord } from '../model';
import { connectionEnds, isReference, multiplicityOf } from '../model';
import type { LineControl, LineMitigation, RequirementDerivation, TradeStudy } from '../../types';
import { valueProblems } from './assertions';
import { budgetRows, checkRows } from './budget';
import { basicEventRows, cutSetRows, faultTreeRows } from './faultTrees';
import { reliabilityRows } from './reliability';
import { declaredFeature, metadataDefinition } from './domains';
import { hazardRows, severityProblem } from './hazards';
import { isFmeaLine, lineRisk, riskFields, riskProblems } from './riskLines';
import type { Annotation, Link, ViewContext } from './context';
import { tradeRows } from './trade';
import { isVariation } from '../variability';
import { variabilityRows } from './variants';
import {
	collapseWhitespace,
	displayValue,
	simpleName,
	splitPath,
	unquote,
	unquoteName
} from './text';

export interface Row {
	fields: Map<string, string>;
	/** Elements the row belongs to: it is exposed when one of them is. */
	anchors: string[];
	/** For a composition row: the elements walked from the root to it (it is exposed by path). */
	chain?: string[];
	/** Qualified name of the element behind the row ('' when it has none). */
	element: string;
	/** The type of the row's element, for finding which features a column edits. */
	typeId?: string | null;
	/** What the provider says about the row: tree depth, role, why cells are empty (by field). */
	info?: {
		depth?: number;
		role?: 'rollup' | 'total' | 'attribute';
		notes?: Record<string, string>;
		/** What is wrong with a value, by field (a rating outside its scale). */
		problems?: Record<string, string>;
		/** For an FMEA line: its risk controls and mitigations. */
		controls?: LineControl[];
		mitigations?: LineMitigation[];
	};
	/** For an `@Metadata` row: the annotation. */
	annotation?: Annotation;
	/** Where the row's subject is written, when it is a statement (a `satisfy`, a constraint). */
	byte?: number;
	/** Fields a column stands for several of (`alternatives`: one per alternative), by column name. */
	groups?: Record<string, string[]>;
	/** For a `trade` row: the trade study it belongs to. */
	trade?: TradeStudy;
	/** For a `relation:satisfy` or `relation:verify` row: the link. */
	link?: Link;
	/** For a budget row: its total as a number with its unit (the cells are rounded for reading). */
	total?: Quantity | null;
}

const row = (fields: [string, string][], anchors: string[], element = ''): Row => ({
	fields: new Map(fields),
	anchors,
	element
});

/** The type a usage is declared with (`: T`; for `~T`, T). */
const typeOf = (r: ElementRecord) => r.typeIds[0] ?? null;
const line = (r: ElementRecord) => String(r.span.start_row);
const nameOf = (r: ElementRecord | undefined) => r?.name ?? '';
const writtenOf = (r: ElementRecord | undefined) => r?.written ?? r?.name ?? '';
const docOf = (r: ElementRecord | undefined) =>
	r?.docs.length ? collapseWhitespace(r.docs.join(' ')) : '';

export function provideRows(ctx: ViewContext, spec: string, warnings: string[]): Row[] {
	if (spec.startsWith('@')) return metadataRows(ctx, spec.slice(1).trim());
	if (spec.startsWith('type:')) return typedRows(ctx, spec.slice(5).trim());
	if (spec.startsWith('kind:')) return kindRows(ctx, spec.slice(5).trim());
	if (spec.startsWith('relation:')) return relationRows(ctx, spec.slice(9).trim());
	if (spec.startsWith('composition:')) return compositionRows(ctx, spec.slice(12).trim());
	if (spec.startsWith('budget:')) return budgetRows(ctx, spec.slice(7).trim());
	if (spec.startsWith('reliability:')) return reliabilityRows(ctx, spec.slice(12).trim());
	switch (spec) {
		case 'composition':
			return compositionRows(ctx, null);
		case 'requirements':
			return requirementRows(ctx);
		case 'elements':
			return elementRows(ctx);
		case 'trace':
			return traceRows(ctx);
		case 'kindcounts':
			return kindCountRows(ctx);
		case 'checks':
			return checkRows(ctx);
		case 'trade':
			return tradeRows(ctx);
		case 'hazards':
			return hazardRows(ctx);
		case 'variability':
			return variabilityRows(ctx);
		case 'faultTrees':
			return faultTreeRows(ctx);
		case 'cutSets':
			return cutSetRows(ctx);
		case 'basicEvents':
			return basicEventRows(ctx);
		case 'uncertainty':
			warnings.push(
				'uncertainty analyses are not worked out yet (planned: worst-case and RSS ranges over tolerances), so the table is empty'
			);
			return [];
		default:
			throw new Error(
				`unknown row provider \`${spec}\` (expected @Metadata, type:, kind:, relation:, composition, budget:, reliability:, elements, requirements, trace, checks, trade, hazards, faultTrees, cutSets, basicEvents, variability, kindcounts, or uncertainty)`
			);
	}
}

/** The project's elements, in file and declaration order. */
function contentRecords(ctx: ViewContext): ElementRecord[] {
	return ctx.records.filter((r) => ctx.isContent(r));
}

// --- elements --------------------------------------------------------------------

/** One row per named definition and usage: what `render asElementTable` lists. */
function elementRows(ctx: ViewContext): Row[] {
	return contentRecords(ctx)
		.filter(
			(r) =>
				r.name &&
				r.metaclass !== 'MetadataUsage' &&
				// The values set in an annotation aren't features of the model.
				ctx.byId.get(r.ownerId ?? '')?.metaclass !== 'MetadataUsage'
		)
		.map((r) => {
			const typeId = r.isDefinition ? null : ctx.effectiveType(r);
			const type = typeId ? ctx.nameOf(typeId) : null;
			const owner = r.parentId ? ctx.nameOf(r.parentId) : null;
			return row(
				[
					['element', r.name!],
					['qualifiedName', r.qualifiedName ?? ''],
					['id', r.shortName ?? ''],
					['name', r.name!],
					['kind', /Definition$/.test(r.metaclass) ? `${r.kind} def` : r.kind],
					['type', type ?? unquoteName(simpleName(r.type ?? r.specializes[0] ?? ''))],
					['value', r.value ? displayValue(r.value) : ''],
					['text', docOf(r)],
					['owner', owner ?? ''],
					['package', packageOf(ctx, r)],
					['file', r.path],
					['line', line(r)]
				],
				[r.id],
				r.qualifiedName ?? ''
			);
		});
}

// --- @Metadata -------------------------------------------------------------------

/**
 * One row per annotation of a metadata type, belonging to the annotated
 * element. Values read as people read them (an enum literal by its name);
 * a field the annotation leaves out has its default from the metadata def.
 * A value its type's constraints reject, or a severity that disagrees with
 * its hazard's harms, is a problem of its cell.
 */
function metadataRows(ctx: ViewContext, meta: string): Row[] {
	const wanted = unquoteName(simpleName(meta));
	const rows: Row[] = [];
	const defaults = metadataDefaults(ctx, meta);
	for (const a of ctx.annotations) {
		if (!ctx.content.has(a.path) || unquoteName(simpleName(a.metadata_type)) !== wanted) continue;
		const target = a.target_id ? ctx.byId.get(a.target_id) : undefined;
		const r = row(
			[
				['element', aboutAsWritten(a) ?? a.target],
				['file', a.path],
				['line', String(a.span.start_row)]
			],
			[a.target_id, a.record?.id, a.record?.ownerId].filter((x): x is string => !!x),
			target?.qualifiedName ?? ''
		);
		for (const [k, v] of a.values) r.fields.set(k, displayValue(v));
		for (const [k, v] of defaults) if (!r.fields.has(k)) r.fields.set(k, v);
		r.annotation = a;
		const fmea = isFmeaLine(a);
		// An FMEA line's controls and mitigations, by name, with their traceability.
		if (fmea) for (const [k, v] of riskFields(ctx, a)) r.fields.set(k, v);
		const problems: Record<string, string> = {};
		for (const p of [...valueProblems(ctx, a), severityProblem(ctx, a), ...riskProblems(ctx, a)])
			if (p && !problems[p.field]) problems[p.field] = p.message;
		const info: NonNullable<Row['info']> = {};
		if (Object.keys(problems).length) info.problems = problems;
		if (fmea) {
			const { controls, mitigations } = lineRisk(ctx, a);
			if (controls.length) info.controls = controls;
			if (mitigations.length) info.mitigations = mitigations;
		}
		if (Object.keys(info).length) r.info = info;
		rows.push(r);
	}
	return rows;
}

/** The default values a metadata def gives its fields (`category … default RiskCategory::design`). */
function metadataDefaults(ctx: ViewContext, meta: string): [string, string][] {
	const def = metadataDefinition(ctx, meta);
	if (!def) return [];
	const out: [string, string][] = [];
	for (const t of [def, ...ctx.supers(def)])
		for (const f of ctx.ownedBy(t))
			if (f.name && f.value !== null && f.valueIsDefault && !out.some(([k]) => k === f.name))
				out.push([f.name, displayValue(f.value)]);
	return out.filter(([k]) => declaredFeature(ctx, def, k));
}

/** `@Fmea about drone::battery { … }` → `drone::battery`, as written. */
function aboutAsWritten(a: Annotation): string | null {
	const header = a.record?.header ?? '';
	const about = /\babout\s+([\s\S]+)$/.exec(header);
	return about ? about[1]!.trim() : null;
}

// --- type:T ----------------------------------------------------------------------

/** Usages typed by a definition or any of its specializations. */
function typedRows(ctx: ViewContext, type: string): Row[] {
	const target = ctx.definitionNamed(type);
	const simple = unquoteName(simpleName(type));
	const rows: Row[] = [];
	for (const u of contentRecords(ctx)) {
		const typeId = typeOf(u);
		// A reference (`ref :>> hazard = batteryFire`) points at one; it isn't one.
		if (u.isDefinition || !u.name || !typeId || isReference(u)) continue;
		const typed = target
			? ctx.conforms(typeId, target)
			: unquoteName(simpleName(u.type ?? '')) === simple;
		if (!typed) continue;
		const r = row(
			[
				['element', writtenOf(u)],
				['type', ctx.nameOf(typeId) ?? unquoteName(simpleName(u.type ?? ''))],
				['kind', u.kind],
				['parent', u.parentId ? writtenOf(ctx.byId.get(u.parentId)) : ''],
				['file', u.path],
				['line', line(u)]
			],
			[u.id],
			u.qualifiedName ?? ''
		);
		r.typeId = typeId;
		for (const c of ctx.ownedBy(u.id))
			if (c.name && c.value !== null && !c.isDefinition)
				r.fields.set(c.name, displayValue(c.value));
		rows.push(r);
	}
	return rows;
}

// --- kind:K ----------------------------------------------------------------------

/**
 * Usages of one kind (`kind:port`): owner, type and direction, and what each
 * is connected to. The ends of an interface definition are its ends, not
 * ports of a part, and are left out.
 */
function kindRows(ctx: ViewContext, kind: string): Row[] {
	const rows: Row[] = [];
	const connected = kind === 'port' ? connectionsByPort(ctx) : new Map<string, Reach>();
	for (const u of contentRecords(ctx)) {
		if (u.isDefinition || u.kind !== kind || !u.name || u.end) continue;
		const owner = u.parentId ? ctx.byId.get(u.parentId) : undefined;
		const type = u.type ? (u.conjugated ? `~${u.type}` : u.type) : '';
		const reach = connected.get(u.id);
		const r = row(
			[
				['element', u.name],
				['owner', nameOf(owner)],
				['parent', writtenOf(owner)],
				['type', type],
				['direction', directionOf(ctx, u)],
				['conjugated', u.conjugated ? '1' : '0'],
				['connectedTo', reach?.ends.join(', ') ?? ''],
				['via', reach?.vias.join(', ') ?? ''],
				['doc', docOf(u)],
				['file', u.path],
				['line', line(u)]
			],
			[u.id],
			u.qualifiedName ?? ''
		);
		r.typeId = typeOf(u);
		rows.push(r);
	}
	return rows;
}

/** Declared direction, else the one the usage's type implies (flipped when conjugated). */
function directionOf(ctx: ViewContext, u: ElementRecord): string {
	if (u.direction) return u.direction;
	const typeId = typeOf(u);
	if (!typeId) return '';
	let hasIn = false;
	let hasOut = false;
	for (const type of [typeId, ...ctx.supers(typeId)]) {
		for (const f of ctx.ownedBy(type)) {
			if (f.isDefinition) continue;
			if (f.direction === 'in') hasIn = true;
			else if (f.direction === 'out') hasOut = true;
			else if (f.direction === 'inout') hasIn = hasOut = true;
		}
	}
	if (u.conjugated) [hasIn, hasOut] = [hasOut, hasIn];
	return hasIn && hasOut ? 'inout' : hasIn ? 'in' : hasOut ? 'out' : '';
}

interface Reach {
	ends: string[];
	vias: string[];
}

/**
 * The far ends (as written) and the names of the connections ending on each
 * port, from the toolkit's resolution of the connection ends: `battery.powerOut`
 * reaches `Battery::powerOut` because `battery` is a `Battery`.
 */
function connectionsByPort(ctx: ViewContext): Map<string, Reach> {
	const out = new Map<string, Reach>();
	const add = (port: string, end: string, via: string) => {
		let reach = out.get(port);
		if (!reach) out.set(port, (reach = { ends: [], vias: [] }));
		if (end && !reach.ends.includes(end)) reach.ends.push(end);
		if (via && !reach.vias.includes(via)) reach.vias.push(via);
	};
	for (const edge of ctx.interconnections()) {
		const connection = ctx.byId.get(edge.id);
		const ends = connection ? connectionEnds(connection.header) : null;
		if (!connection || !ends) continue;
		const via =
			connection.name ?? (connection.type ? unquoteName(simpleName(connection.type)) : '');
		add(edge.source, ends[1], via);
		add(edge.target, ends[0], via);
	}
	return out;
}

// --- relation:… -----------------------------------------------------------------

function relationRows(ctx: ViewContext, relation: string): Row[] {
	const colon = relation.indexOf(':');
	const base = (colon < 0 ? relation : relation.slice(0, colon)).trim();
	const typeFilter = colon < 0 ? null : relation.slice(colon + 1).trim();
	if (typeFilter !== null && base !== 'connection' && base !== 'succession')
		throw new Error(
			`relation \`${base}\` takes no type filter (only \`connection:<Type>\` and \`succession:<Type>\` do)`
		);
	const typed = typeFilter === null ? null : typeMatcher(ctx, typeFilter);
	switch (base) {
		case 'allocation':
			return allocationRows(ctx);
		case 'satisfy':
			return traceLinkRows(ctx, ctx.satisfactions);
		case 'verify':
			return traceLinkRows(ctx, ctx.verifications);
		case 'connection':
			return connectionRows(ctx, typed);
		case 'succession':
			return successionRows(ctx, typed);
		default:
			throw new Error(
				`unknown relation \`${base}\` (allocation, satisfy, verify, connection, succession)`
			);
	}
}

function typeMatcher(ctx: ViewContext, type: string): (r: ElementRecord) => boolean {
	const target = ctx.definitionNamed(type);
	const simple = unquoteName(simpleName(type));
	return (r) => {
		const typeId = typeOf(r);
		return (
			!!typeId &&
			(target ? ctx.conforms(typeId, target) : unquoteName(simpleName(r.type ?? '')) === simple)
		);
	};
}

function allocationRows(ctx: ViewContext): Row[] {
	const rows: Row[] = [];
	for (const a of contentRecords(ctx)) {
		if (a.metaclass !== 'AllocationUsage') continue;
		const ends = /\ballocate\s+([\s\S]+?)\s+to\s+([\s\S]+)$/.exec(a.header);
		if (!ends) continue;
		const squash = (s: string) => s.replace(/\s+/g, '');
		rows.push(
			row(
				[
					['source', squash(ends[1]!)],
					['target', squash(ends[2]!)],
					['file', a.path],
					['line', line(a)]
				],
				[a.id],
				a.name ? (a.qualifiedName ?? '') : ''
			)
		);
	}
	return rows;
}

/** Satisfy or verify links: the requirement ("ID title") and what satisfies or verifies it. */
function traceLinkRows(ctx: ViewContext, links: Link[]): Row[] {
	return links
		.filter((link) => ctx.content.has(link.path))
		.map((link) => {
			const requirement = link.requirement_id ? ctx.byId.get(link.requirement_id) : undefined;
			const title = requirement?.name ?? splitPath(link.requirement).pop() ?? '';
			const id = requirement?.shortName ?? '';
			const out = row(
				[
					['requirement', id ? `${id} ${title}` : title],
					['id', id],
					['title', title],
					['target', link.requirement],
					['by', link.by],
					['file', link.path],
					['line', String(link.span.start_row)]
				],
				[link.record?.id, link.requirement_id].filter((x): x is string => !!x),
				requirement?.qualifiedName ?? ''
			);
			out.link = link;
			return out;
		});
}

const isConnection = (r: ElementRecord) =>
	r.metaclass === 'ConnectionUsage' || r.metaclass === 'InterfaceUsage';

function connectionRows(ctx: ViewContext, typed: ((r: ElementRecord) => boolean) | null): Row[] {
	const rows: Row[] = [];
	for (const c of contentRecords(ctx)) {
		if (!isConnection(c) || (typed && !typed(c))) continue;
		const ends = connectionEnds(c.header);
		if (!ends) continue;
		rows.push(
			row(
				[
					['connection', c.name ?? ''],
					['type', c.type ? unquoteName(simpleName(c.type)) : ''],
					['source', ends[0]],
					['target', ends[1]],
					['file', c.path],
					['line', line(c)]
				],
				[c.id],
				c.name ? (c.qualifiedName ?? '') : ''
			)
		);
	}
	return rows;
}

/** Successions (`first a then b`, `succession s first a then b`) with their ends as written. */
function successionRows(ctx: ViewContext, typed: ((r: ElementRecord) => boolean) | null): Row[] {
	const rows: Row[] = [];
	for (const s of contentRecords(ctx)) {
		if (s.kind !== 'succession' || (typed && !typed(s))) continue;
		const ends = /\bfirst\s+([\s\S]+?)\s+then\s+([\s\S]+)$/.exec(s.header);
		if (!ends) continue;
		const squash = (t: string) => t.replace(/\s+/g, '');
		rows.push(
			row(
				[
					['succession', s.name ?? ''],
					['type', s.type ? unquoteName(simpleName(s.type)) : ''],
					['source', squash(ends[1]!)],
					['target', squash(ends[2]!)],
					['parent', s.parentId ? writtenOf(ctx.byId.get(s.parentId)) : ''],
					['file', s.path],
					['line', line(s)]
				],
				[s.id],
				s.name ? (s.qualifiedName ?? '') : ''
			)
		);
	}
	return rows;
}

// --- requirements and trace ---------------------------------------------------------

const isRequirementUsage = (r: ElementRecord) =>
	!r.isDefinition && r.kind === 'requirement' && !!r.name;
const isRequirementDef = (r: ElementRecord) => r.metaclass === 'RequirementDefinition' && !!r.name;

export const isDerivation = (r: ElementRecord) =>
	/#\s*derivation\b/.test(r.header) && /Connection/.test(r.metaclass);

/**
 * `#derivation connection { end #original ::> a; end #derive ::> b; }`: each
 * whose original resolves, with where it is written. The one reading of
 * derivations between requirements, for the tables and (in the analysis) for
 * the home view, the reports and the problems.
 */
export function derivationsOf(
	ctx: ViewContext
): (RequirementDerivation & { record: ElementRecord })[] {
	return (ctx.derivations ??= ctx.records.filter(isDerivation).flatMap((r) => {
		const at = (e: ElementRecord) =>
			ctx.resolvePath(r.ownerId, e.specializes[0]!) ?? ctx.resolvePath(r.id, e.specializes[0]!);
		const ends = ctx.ownedBy(r.id).filter((e) => e.end && e.specializes[0]);
		const original = ends.find((e) => !/#\s*derive\b/.test(e.header));
		const from = original ? at(original) : null;
		if (!original || !from) return [];
		const derived = ends.filter((e) => e !== original && /#\s*derive\b/.test(e.header));
		return [
			{
				original: original.specializes[0]!,
				derived: derived.map((e) => e.specializes[0]!),
				original_id: from,
				derived_ids: derived.map(at),
				span: r.span,
				record: r
			}
		];
	}));
}

/** The requirements derived from each, by element id ('' for an end that doesn't resolve: it covers nothing). */
export function derivedInto(ctx: ViewContext): Map<string, string[]> {
	const out = new Map<string, string[]>();
	for (const { original_id: from, derived_ids } of derivationsOf(ctx))
		for (const id of derived_ids) {
			const to = id ?? '';
			if (to === from) continue;
			const list = out.get(from) ?? [];
			if (!list.includes(to)) list.push(to);
			out.set(from, list);
		}
	return out;
}

/** A verification case's recorded result (`@VerificationResult`), its latest by date. */
export function caseResult(ctx: ViewContext, caseId: string): RecordedResult | null {
	let found: RecordedResult | null = null;
	for (const a of ctx.metadataOf(caseId)) {
		if (unquoteName(simpleName(a.metadata_type)) !== 'VerificationResult') continue;
		const record = ctx.byId.get(caseId);
		const result: RecordedResult = {
			...readResult(a.values),
			caseId,
			caseName: record?.name ?? '',
			file: a.path,
			span: a.span
		};
		if (!found || (result.date ?? '') >= (found.date ?? '')) found = result;
	}
	return found;
}

/**
 * One row per requirement: every named requirement usage, and every
 * requirement def that is not merely the type (or a supertype of the type)
 * of requirement usages. Trace links match by the toolkit's resolved
 * requirement, and satisfying a usage counts for its definition and that
 * definition's supertypes. `satisfied` and `verified` follow the coverage
 * rule (`#lib/project/coverage.ts`): directly, or through every requirement
 * derived from it. `result` is how its verification went: the worst of its
 * verification cases' recorded results.
 */
export function requirementRows(ctx: ViewContext): Row[] {
	const byOf = (links: Link[]) => {
		const map = new Map<string, string[]>();
		for (const link of links) {
			if (!link.requirement_id || !link.by) continue;
			const list = map.get(link.requirement_id) ?? [];
			if (!list.includes(link.by)) list.push(link.by);
			map.set(link.requirement_id, list);
		}
		return map;
	};
	const satisfiedBy = byOf(ctx.satisfactions);
	const verifiedBy = byOf(ctx.verifications);
	const closure = (map: Map<string, string[]>) => {
		const set = new Set<string>();
		for (const id of map.keys()) {
			set.add(id);
			for (const s of ctx.supers(id)) set.add(s);
		}
		return set;
	};
	const satisfiedOwn = closure(satisfiedBy);
	const verifiedOwn = closure(verifiedBy);
	const into = derivedInto(ctx);
	const records = (id: string) => (into.get(id) ?? []).map((d) => ctx.byId.get(d) ?? null);
	const requirementRecords = ctx.records.filter(
		(r) => isRequirementUsage(r) || isRequirementDef(r)
	);
	const satisfiedRule = coverageRule(
		requirementRecords,
		(r) => satisfiedOwn.has(r.id),
		(r) => records(r.id)
	);
	const verifiedRule = coverageRule(
		requirementRecords,
		(r) => verifiedOwn.has(r.id),
		(r) => records(r.id)
	);
	const casesOf = new Map<string, string[]>();
	for (const link of ctx.verifications) {
		if (!link.requirement_id || !link.by_id) continue;
		const list = casesOf.get(link.requirement_id) ?? [];
		if (!list.includes(link.by_id)) list.push(link.by_id);
		casesOf.set(link.requirement_id, list);
	}
	const classifiers = new Set<string>();
	for (const u of ctx.records) {
		const typeId = typeOf(u);
		if (!isRequirementUsage(u) || !typeId) continue;
		classifiers.add(typeId);
		for (const s of ctx.supers(typeId)) classifiers.add(s);
	}

	// The verdict of the claims that satisfy each requirement (the worst of them).
	const verdicts = new Map<string, string>();
	const rank = ['satisfied', 'undecided', 'violated'];
	for (const check of ctx.evaluation?.checks().checks ?? []) {
		const id = check.requirement?.elementId;
		if (!id || !check.checkable) continue;
		const current = verdicts.get(id);
		if (!current || rank.indexOf(check.status) > rank.indexOf(current))
			verdicts.set(id, check.status);
	}

	const rows: Row[] = [];
	for (const r of contentRecords(ctx)) {
		const usage = isRequirementUsage(r);
		if (!usage && !(isRequirementDef(r) && !classifiers.has(r.id))) continue;
		const sat = satisfiedBy.get(r.id) ?? [];
		const ver = verifiedBy.get(r.id) ?? [];
		const typeId = usage ? typeOf(r) : (r.generalIds[0] ?? null);
		const type = typeId
			? (ctx.nameOf(typeId) ?? '')
			: unquoteName(simpleName((usage ? r.type : r.specializes[0]) ?? ''));
		const meta = (type: string, key: string) => {
			for (const a of ctx.metadataOf(r.id)) {
				if (unquoteName(simpleName(a.metadata_type)) !== type) continue;
				const value = a.values.find(([k]) => k === key);
				if (value) return displayValue(value[1]);
			}
			return '';
		};
		const issues = ctx
			.metadataOf(r.id)
			.filter((a) => unquoteName(simpleName(a.metadata_type)) === 'Issue')
			.flatMap((a) => a.values.filter(([k]) => k === 'text').map(([, v]) => displayValue(v)));
		const out = row(
			[
				['element', r.name!],
				['qualifiedName', r.qualifiedName ?? ''],
				['id', r.shortName ?? ''],
				['title', r.name!],
				['text', docOf(r)],
				['type', type],
				['package', packageOf(ctx, r)],
				['subject', subjectOf(ctx, r)],
				['status', meta('StatusInfo', 'status')],
				['owner', meta('StatusInfo', 'owner')],
				['rationale', meta('Rationale', 'text')],
				['issues', issues.join('; ')],
				['satisfiedBy', sat.join(', ')],
				['verifiedBy', ver.join(', ')],
				['check', verdicts.get(r.id) ?? ''],
				['satisfied', satisfiedRule.get(r) ? '1' : '0'],
				['verified', verifiedRule.get(r) ? '1' : '0'],
				[
					'result',
					outcomeOf(
						(casesOf.get(r.id) ?? []).map((c) => caseResult(ctx, c)),
						null
					) ?? ''
				],
				['file', r.path],
				['line', line(r)]
			],
			[r.id],
			r.qualifiedName ?? ''
		);
		out.typeId = typeId;
		// Body values fill fields the metadata left empty (a `rationale` attribute
		// when there is no @Rationale) and add the rest (kind, priority, …).
		for (const c of ctx.ownedBy(r.id)) {
			if (!c.name || c.value === null || c.isDefinition) continue;
			const current = out.fields.get(c.name);
			if (usage ? !current : current === undefined) out.fields.set(c.name, displayValue(c.value));
		}
		if (!out.fields.get('kind')) out.fields.set('kind', libraryKind(ctx, r));
		rows.push(out);
	}
	// Columns the standard views ask for exist on every row.
	for (const r of rows)
		for (const key of ['kind', 'priority', 'verificationMethod'])
			if (!r.fields.has(key)) r.fields.set(key, '');
	return rows;
}

/** The package an element is in, however deep: how a project splits its requirements by subsystem. */
function packageOf(ctx: ViewContext, r: ElementRecord): string {
	for (let at = r.ownerId ? ctx.byId.get(r.ownerId) : undefined; at;) {
		if (/Package$/.test(at.metaclass)) return at.name ?? '';
		at = at.ownerId ? ctx.byId.get(at.ownerId) : undefined;
	}
	return '';
}

/** What a requirement is about: the type of its subject (else its name), its own or its definition's. */
function subjectOf(ctx: ViewContext, r: ElementRecord): string {
	let named = '';
	for (const id of [r.id, ...ctx.supers(r.id)]) {
		const subject = ctx.ownedBy(id).find((f) => f.kind === 'subject');
		if (!subject) continue;
		// `subject d = drone;` has the type the definition's subject gives it.
		const type = ctx.effectiveType(subject);
		if (type) return ctx.nameOf(type) ?? '';
		named ||= subject.name ?? '';
	}
	return named;
}

/** The kinds of requirement SysML's own library defines (`Requirements::FunctionalRequirementCheck`, …). */
const LIBRARY_KINDS: Record<string, string> = {
	FunctionalRequirementCheck: 'functional',
	InterfaceRequirementCheck: 'interface',
	PerformanceRequirementCheck: 'performance',
	PhysicalRequirementCheck: 'physical',
	DesignConstraintCheck: 'designConstraint'
};

/** A requirement's kind by the library definition it specializes, for one without a `kind` of its own. */
function libraryKind(ctx: ViewContext, r: ElementRecord): string {
	for (const id of [r.id, ...ctx.supers(r.id)]) {
		const record = ctx.byId.get(id);
		// The library's own definitions; for the project's, what they say they specialize.
		const names = record ? record.specializes.map(simpleName) : [ctx.nameOf(id) ?? ''];
		const kind = names.map((n) => LIBRARY_KINDS[n]).find((k) => k);
		if (kind) return kind;
	}
	return '';
}

/**
 * Requirement coverage: requirement rows with the title as `requirement` and
 * yes/no flags (yes also when covered through derived requirements).
 */
function traceRows(ctx: ViewContext): Row[] {
	return requirementRows(ctx).map((r) => {
		const fields = new Map<string, string>([['requirement', r.fields.get('title') ?? '']]);
		for (const [k, v] of r.fields)
			fields.set(k, k === 'satisfied' || k === 'verified' ? (v === '1' ? 'yes' : 'no') : v);
		return { ...r, fields };
	});
}

// --- kindcounts ------------------------------------------------------------------

/**
 * Definitions and named usages counted by kind: definition kinds sorted, then
 * usage kinds sorted. The values set in a metadata annotation are not usages
 * of the model.
 */
function kindCountRows(ctx: ViewContext): Row[] {
	const definitions = new Map<string, number>();
	const usages = new Map<string, number>();
	for (const r of contentRecords(ctx)) {
		if (r.ownerId && ctx.byId.get(r.ownerId)?.metaclass === 'MetadataUsage') continue;
		if (r.isDefinition) {
			const label = r.kind === 'package' ? 'package' : `${r.kind.replace(/_/g, ' ')} def`;
			definitions.set(label, (definitions.get(label) ?? 0) + 1);
		} else if (r.name) usages.set(r.kind, (usages.get(r.kind) ?? 0) + 1);
	}
	const sorted = (m: Map<string, number>) => [...m.keys()].sort();
	const kinds = sorted(definitions);
	for (const k of sorted(usages)) if (!kinds.includes(k)) kinds.push(k);
	return kinds.map((k) =>
		row(
			[
				['kind', k],
				['definitions', String(definitions.get(k) ?? 0)],
				['usages', String(usages.get(k) ?? 0)]
			],
			[]
		)
	);
}

// --- composition (bill of materials) ------------------------------------------------

export const isContentUsage = (r: ElementRecord) =>
	!r.isDefinition && (r.kind === 'part' || r.kind === 'item') && !!r.name;

/**
 * The part and item tree under `root` (a definition or a usage), or under
 * every package, part def and item def nothing uses as a type: one row per
 * part or item usage. A usage's children are its own, then its type's (or
 * those of the usage it subsets) and the type's supertypes', less the ones
 * it redefines. Quantity comes from the multiplicity and `extended`
 * multiplies it down the tree; attribute values of the usage, then of its
 * type, become fields (mass, cost, …).
 */
export function compositionRows(ctx: ViewContext, root: string | null): Row[] {
	const rows: Row[] = [];
	const walk = (
		node: ElementRecord,
		chain: string[],
		dotted: string,
		depth: number,
		mult: number
	) => {
		if (chain.length > 64) return;
		for (const child of compositionChildren(ctx, node)) {
			if (chain.includes(child.id)) continue;
			const name = child.name!;
			const quantity = quantityOf(child);
			const extended = mult * quantity;
			const path = dotted ? `${dotted}.${name}` : name;
			const typeId = ctx.effectiveType(child);
			const type = typeId ? ctx.byId.get(typeId) : undefined;
			const subsetted = ctx.subsettedUsage(child);
			const r = row(
				[
					['element', name],
					['type', typeId ? (ctx.nameOf(typeId) ?? '') : ''],
					['parent', node.name ?? ''],
					['path', path],
					['depth', String(depth)],
					['quantity', String(quantity)],
					['extended', String(extended)],
					['doc', docOf(child) || docOf(subsetted) || docOf(type)],
					['file', child.path],
					['line', line(child)]
				],
				[child.id],
				child.qualifiedName ?? ''
			);
			r.chain = [...chain, child.id];
			r.typeId = typeId;
			for (const [k, v] of attributeValues(ctx, child, typeId))
				if (!r.fields.has(k)) r.fields.set(k, v);
			rows.push(r);
			walk(child, r.chain, path, depth + 1, extended);
		}
	};
	const start = (node: ElementRecord) => walk(node, [...ctx.ownerChain(node), node.id], '', 0, 1);
	if (root !== null) {
		const simple = splitPath(root).pop() ?? root;
		const found =
			ctx.records.find((r) => r.isDefinition && r.name === simple) ??
			ctx.records.find((r) => isContentUsage(r) && r.name === simple);
		if (found) start(found);
		return rows;
	}
	const used = new Set(ctx.records.flatMap((r) => r.typeIds));
	for (const r of contentRecords(ctx)) {
		const top =
			r.kind === 'package' || r.metaclass === 'PartDefinition' || r.metaclass === 'ItemDefinition';
		if (r.isDefinition && top && r.name && !used.has(r.id)) start(r);
	}
	return rows;
}

/**
 * Part and item usages a definition or usage is made of: its own, then
 * inherited ones it doesn't redefine. References (`ref part`) are left
 * out: what they refer to is counted where it is owned. So are variations
 * (`variation part`): they list choices (a trade study's alternatives), not
 * parts anything is made of.
 */
function compositionChildren(ctx: ViewContext, node: ElementRecord): ElementRecord[] {
	const out = ctx
		.membersOf(node.id)
		.filter((r) => isContentUsage(r) && !isReference(r) && !isVariation(r));
	const names = new Set(out.map((c) => c.name));
	const replaced = new Set(out.flatMap((c) => (c.rootId ? [c.rootId] : [])));
	const from = node.isDefinition
		? node.generalIds
		: [ctx.subsettedUsage(node)?.id ?? ctx.effectiveType(node)].filter((x): x is string => !!x);
	for (const id of from) {
		const source = ctx.byId.get(id);
		if (!source) continue;
		for (const inherited of compositionChildren(ctx, source)) {
			if (names.has(inherited.name) || replaced.has(inherited.rootId ?? inherited.id)) continue;
			names.add(inherited.name);
			out.push(inherited);
		}
	}
	return out;
}

/**
 * `[4]` → 4; a range → its lower bound, the least the part can number
 * (`[2..4]` → 2, `[0..*]` and `[*]` alike → 0); none → 1.
 */
function quantityOf(usage: ElementRecord): number {
	const text = multiplicityOf(usage.header);
	if (!text) return 1;
	const [lower, upper] = text.split('..').map((s) => s.trim());
	if (upper === undefined && lower === '*') return 0;
	return /^\d+$/.test(lower!) ? Number(lower) : 1;
}

/** Attribute values of the usage, then of its type and the type's supertypes (nearest first). */
function attributeValues(
	ctx: ViewContext,
	usage: ElementRecord,
	typeId: string | null
): [string, string][] {
	const out: [string, string][] = [];
	const seen = new Set<string>();
	const take = (owner: string) => {
		for (const a of ctx.ownedBy(owner)) {
			if (a.kind !== 'attribute' || !a.name || a.value === null || seen.has(a.name)) continue;
			seen.add(a.name);
			out.push([a.name, unquote(a.value.trim())]);
		}
	};
	take(usage.id);
	if (typeId) for (const t of [typeId, ...ctx.supers(typeId)]) take(t);
	return out;
}
