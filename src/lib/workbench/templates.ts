/**
 * Idiomatic SysML snippets for the "Add" actions in diagrams, the explorer
 * and the inspector. The engine places and indents them; these only decide
 * what to write.
 */

import { sysmlName } from '#lib/project/names.ts';

export type AddKind =
	| 'requirement'
	| 'part'
	| 'package'
	| 'port'
	| 'attribute'
	| 'item'
	| 'action'
	| 'state'
	| 'enum'
	| 'part def'
	| 'requirement def'
	| 'port def'
	| 'item def'
	| 'attribute def'
	| 'enum def'
	| 'action def'
	| 'state def'
	| 'use case def';

export interface AddOption {
	kind: AddKind;
	label: string;
	/** Whether the element is usually typed (`name : Type`). */
	typed: boolean;
	placeholder: string;
}

export const ADD_OPTIONS: AddOption[] = [
	{ kind: 'requirement', label: 'Requirement', typed: true, placeholder: 'Maximum mass' },
	{ kind: 'part', label: 'Part', typed: true, placeholder: 'battery' },
	{ kind: 'package', label: 'Package', typed: false, placeholder: 'Structure' },
	{ kind: 'port', label: 'Port', typed: true, placeholder: 'powerIn' },
	{ kind: 'attribute', label: 'Attribute', typed: true, placeholder: 'mass' },
	{ kind: 'item', label: 'Item', typed: true, placeholder: 'parcel' },
	{ kind: 'action', label: 'Action', typed: true, placeholder: 'takeOff' },
	{ kind: 'state', label: 'State', typed: true, placeholder: 'flying' },
	{ kind: 'enum', label: 'Value', typed: false, placeholder: 'high' },
	{ kind: 'part def', label: 'Part definition', typed: false, placeholder: 'Battery' },
	{
		kind: 'requirement def',
		label: 'Requirement definition',
		typed: false,
		placeholder: 'SafetyRequirement'
	},
	{ kind: 'port def', label: 'Port definition', typed: false, placeholder: 'PowerPort' },
	{ kind: 'item def', label: 'Item definition', typed: false, placeholder: 'Parcel' },
	{ kind: 'attribute def', label: 'Attribute definition', typed: false, placeholder: 'Colour' },
	{ kind: 'enum def', label: 'Enumeration', typed: false, placeholder: 'Priority' },
	{ kind: 'action def', label: 'Action definition', typed: false, placeholder: 'DeliverParcel' },
	{ kind: 'state def', label: 'State definition', typed: false, placeholder: 'FlightModes' },
	{ kind: 'use case def', label: 'Use case', typed: false, placeholder: 'Deliver a parcel' }
];

const IN_PACKAGE: AddKind[] = [
	'requirement',
	'part',
	'package',
	'part def',
	'requirement def',
	'port def',
	'item def',
	'attribute def',
	'enum def',
	'action def',
	'state def',
	'use case def'
];
const IN_STRUCTURE: AddKind[] = [
	'part',
	'attribute',
	'port',
	'item',
	'action',
	'state',
	'requirement'
];
const IN_STEPS: AddKind[] = ['action', 'attribute'];

/** What each kind of element takes, in the order it is offered; definitions and usages alike. */
const INSIDE: Record<string, AddKind[]> = {
	package: IN_PACKAGE,
	part: IN_STRUCTURE,
	occurrence: IN_STRUCTURE,
	item: ['attribute', 'item', 'part'],
	port: ['attribute', 'port'],
	requirement: ['requirement', 'attribute'],
	concern: ['requirement', 'attribute'],
	action: IN_STEPS,
	state: ['state', 'attribute'],
	use_case: IN_STEPS,
	analysis: IN_STEPS,
	verification: IN_STEPS
};
/** Kinds only a definition of takes members. */
const INSIDE_DEFINITION: Record<string, AddKind[]> = {
	attribute: ['attribute'],
	enum: ['enum'],
	calc: ['attribute'],
	constraint: ['attribute'],
	connection: ['attribute', 'part'],
	interface: ['attribute'],
	metadata: ['attribute']
};

/** What can be added inside an element (nothing: it takes no members here). */
export function addableIn(owner: { kind: string; isDefinition: boolean }): AddKind[] {
	const kind = owner.kind.replace(/ /g, '_');
	return INSIDE[kind] ?? (owner.isDefinition ? (INSIDE_DEFINITION[kind] ?? []) : []);
}

/** Whether something can be added inside an element of this kind. */
export function canOwnMembers(kind: string, isDefinition: boolean): boolean {
	return addableIn({ kind, isDefinition }).length > 0;
}

/** The options for an owner, in the order they are offered. */
export function optionsFor(kinds: readonly AddKind[]): AddOption[] {
	return kinds.flatMap((k) => ADD_OPTIONS.find((o) => o.kind === k) ?? []);
}

/** `requirement`, `part`… as the menus and the search box say it: "New requirement…". */
export function newLabel(kind: AddKind): string {
	const label = ADD_OPTIONS.find((o) => o.kind === kind)?.label ?? kind;
	return `New ${label.toLowerCase()}…`;
}

/** A KerML name: as-is when basic, otherwise quoted (reserved words too). */
export const formatName = sysmlName;

/** Text for a new element; `type` is used only for typed kinds. */
export function elementText(kind: AddKind, name: string, type = ''): string {
	const n = formatName(name);
	const typing = type.trim() ? ` : ${type.trim()}` : '';
	switch (kind) {
		case 'package':
		case 'part def':
		case 'port def':
		case 'item def':
		case 'action def':
		case 'state def':
		case 'attribute def':
		case 'enum def':
		case 'requirement def':
		case 'use case def':
			return `${kind} ${n} {\n}`;
		case 'part':
		case 'port':
		case 'attribute':
		case 'action':
		case 'item':
		case 'state':
		case 'enum':
			return `${kind} ${n}${typing};`;
		case 'requirement':
			return `requirement ${n} {\n    doc /* Describe what shall be true. */\n}`;
	}
}
