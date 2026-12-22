/**
 * SysML v2 graphical notation for engine diagram nodes: which keyword a
 * node shows, whether it is a definition (sharp corners) or a usage
 * (rounded), and how its features split into named compartments.
 */
import type { DiagramNode } from '#lib/engine/types.ts';
import { familyOf, type Family } from '#lib/ui/kinds.ts';

export type Shape =
	| 'box'
	| 'package'
	| 'port'
	| 'initial'
	| 'final'
	| 'decision'
	| 'bar'
	| 'actor'
	| 'note'
	/** A use case with its objective (use case views). */
	| 'usecase';

export interface Compartment {
	/** Compartment name as SysML writes it: "parts", "ports", "attributes"… */
	title: string;
	rows: string[];
}

export interface BorderPort {
	label: string;
	side: 'left' | 'right';
	/** The port's row text, which an edge's `source_port` or `target_port` names. */
	key: string;
	/** Drawn as an arrow in the port's square. */
	direction: PortDirection | null;
}

export type PortDirection = 'in' | 'out' | 'inout';

export interface Notation {
	shape: Shape;
	/** The keyword shown in guillemets, e.g. "part def". */
	keyword: string;
	/** Element kind without "def", e.g. "part", "use case". */
	base: string;
	family: Family;
	isDefinition: boolean;
	isAbstract: boolean;
	/** A referential usage (`ref part`), drawn with a dashed outline. */
	isReference: boolean;
	/** Documentation / requirement text, shown as prose. */
	doc: string | null;
	compartments: Compartment[];
	/** Ports drawn on the boundary (interconnection view). */
	ports: BorderPort[];
}

/** Maximum rows per compartment before "+n more". */
export const MAX_ROWS = 6;

const PLURAL: Record<string, string> = {
	part: 'parts',
	port: 'ports',
	attribute: 'attributes',
	item: 'items',
	action: 'actions',
	state: 'states',
	requirement: 'requirements',
	constraint: 'constraints',
	calc: 'calcs',
	connection: 'connections',
	interface: 'interfaces',
	flow: 'flows',
	enum: 'enums',
	occurrence: 'occurrences',
	perform: 'perform actions',
	exhibit: 'exhibit states',
	satisfy: 'satisfies',
	verify: 'verifies',
	subject: 'subject',
	objective: 'objective',
	'use case': 'use cases',
	entry: 'state actions',
	do: 'state actions',
	exit: 'state actions',
	render: 'rendering',
	condition: 'condition',
	'while condition': 'while condition',
	'until condition': 'until condition',
	'for each': 'for each'
};

const DIRECTIONS = new Set(['in', 'out', 'inout']);
const STATE_ACTIONS = new Set(['entry', 'do', 'exit']);
const HIDDEN = /succession|_node$|^(first|then|accept|send|assign|if|while|for|loop)$/;

/** "in port" → { base: "port", direction: "in" }. */
function splitKeyword(keyword: string): { base: string; direction: string | null } {
	const [first, ...rest] = keyword.trim().split(/\s+/);
	if (first && DIRECTIONS.has(first) && rest.length) {
		return { base: rest.join(' '), direction: first };
	}
	return { base: keyword.trim(), direction: null };
}

function shapeOf(node: DiagramNode, view: string): Shape {
	switch (node.kind) {
		case 'package':
			return 'package';
		case 'port':
			return 'port';
		case 'initial_state':
			return 'initial';
		case 'final_state':
			return 'final';
		case 'decision':
			return 'decision';
		case 'fork':
		case 'join':
			return 'bar';
		// A use case diagram shows a use case's objective, and actors as stick figures.
		case 'use_case':
			return view === 'usecases' ? 'usecase' : 'box';
		case 'actor':
			return view === 'usecases' ? 'actor' : 'box';
		case 'note':
			return 'note';
		default:
			return 'box';
	}
}

export function notationOf(node: DiagramNode, view: 'general' | 'interconnection' | string) {
	const stereotype = node.stereotype?.replace(/^<<|>>$/g, '').trim() || null;
	const fallback =
		node.kind === 'block'
			? 'part'
			: node.kind === 'use_case'
				? 'use case'
				: node.kind === 'initial_state' || node.kind === 'final_state'
					? 'state'
					: node.kind;
	const keywordSource = stereotype ?? (node.is_definition ? `${fallback} def` : fallback);
	const isDefinition = node.is_definition || /\bdef$/.test(keywordSource);
	const base = keywordSource.replace(/\s*def$/, '').trim() || fallback;
	const keyword = isDefinition && base !== 'package' ? `${base} def` : base;
	const shape = base === 'package' ? 'package' : shapeOf(node, view);

	let isAbstract = false;
	let doc: string | null = null;
	const ports: BorderPort[] = [];
	const groups = new Map<string, string[]>();
	for (const [rawKeyword, text] of node.attributes) {
		if (rawKeyword === 'modifier') {
			if (text === 'abstract') isAbstract = true;
			continue;
		}
		if (rawKeyword === 'text' || rawKeyword === 'doc') {
			doc = text;
			continue;
		}
		// Control nodes and successions belong to the flow, not to a compartment.
		if (!text.trim() || HIDDEN.test(rawKeyword)) continue;
		const { base: written, direction } = splitKeyword(rawKeyword);
		// `ref part x` is listed with the parts, its `ref` in front.
		const isRef = /^ref ./.test(written);
		const rowBase = isRef ? written.slice(4) : written;
		let row = [direction, isRef && 'ref', text].filter(Boolean).join(' ');
		// A state's entry, do and exit actions read as `entry / alertOperator`.
		if (STATE_ACTIONS.has(rowBase)) row = `${rowBase} / ${text}`;
		if (rowBase === 'port' && view === 'interconnection') {
			const side =
				direction === 'out'
					? 'right'
					: direction
						? 'left'
						: (node.port_sides?.[text] ?? (text.includes(': ~') ? 'left' : 'right'));
			ports.push({
				label: text,
				side,
				key: text,
				direction: direction as PortDirection | null
			});
			continue;
		}
		const title = PLURAL[rowBase] ?? (rowBase.endsWith('s') ? rowBase : `${rowBase}s`);
		const rows = groups.get(title) ?? [];
		rows.push(row);
		groups.set(title, rows);
	}

	return {
		shape,
		keyword,
		base,
		family: base === 'package' ? 'package' : familyOf(base.replace(/ /g, '_')),
		isDefinition: isDefinition && base !== 'package',
		isAbstract,
		isReference: !isDefinition && /^ref\b/.test(base),
		doc,
		compartments: [...groups].map(([title, rows]) => ({ title, rows })),
		ports
	} satisfies Notation;
}

/** The arrow in a port's 10 × 10 square: into the box for `in`, out of it for `out`. */
export function portArrow({ side, direction }: Pick<BorderPort, 'side' | 'direction'>): string {
	const right = 'M2.2 5 H7.6 M5.6 3 L7.6 5 L5.6 7';
	const left = 'M7.8 5 H2.4 M4.4 3 L2.4 5 L4.4 7';
	if (direction === 'inout') return 'M2 5 H8 M3.6 3.2 L2 5 L3.6 6.8 M6.4 3.2 L8 5 L6.4 6.8';
	return (direction === 'in') === (side === 'left') ? right : left;
}

export type MarkerKind =
	'specialization' | 'typing' | 'composition' | 'membership' | 'open' | 'arrow';

/**
 * How a relationship is drawn (SysML v2, 8.2.3), on the canvas and in exports.
 * Only successions, dependencies and succession flows are dashed; «satisfy»,
 * «verify», «allocate» and «include» are solid. A filled arrow is a flow,
 * every other arrow is open.
 */
export function edgeStyle(kind: string): {
	start?: MarkerKind;
	end?: MarkerKind;
	dashed?: boolean;
} {
	switch (kind) {
		case 'specialization':
			return { end: 'specialization' };
		case 'typing':
			return { end: 'typing' };
		case 'composition':
			return { start: 'composition' };
		case 'containment':
			return { start: 'membership' };
		case 'satisfy':
		case 'verify':
		case 'allocate':
		case 'include':
		case 'transition':
		case 'message':
			return { end: 'open' };
		case 'dependency':
		case 'succession':
			return { end: 'open', dashed: true };
		case 'flow':
			return { end: 'arrow' };
		case 'succession_flow':
			return { end: 'arrow', dashed: true };
		// Connections, bindings (marked `=`) and an actor's line: plain.
		default:
			return {};
	}
}

/** "<<Power>>" edge labels carry an item type; show it plainly. */
export function edgeLabelText(kind: string, label: string | null): string | null {
	if (!label) return null;
	const inner = label.replace(/^<<(.+)>>$/, '$1').trim();
	return inner === kind ? null : inner;
}
