/**
 * Who does a step of a flow: the `allocate step to part;` written, changed
 * or taken out when a step gets another part, by its menu or by dragging it
 * to another lane.
 */
import type { DiagramNode } from '#lib/engine/types.ts';
import { byteToUtf16, type ModelElement } from '#lib/project/elements.ts';
import { qualifiedName, usagePath, type Owners } from './model.ts';
import { planRelation, type ModelContext, type Plan } from './relationships.ts';
import { applySplices, patchPlan } from './splices.ts';
import { removeStatement } from './textpatch.ts';

/** `allocate a to b;`, up to and after what it is allocated to. */
const ALLOCATE =
	/\ballocate\s+[\s\S]+?\s+to\s+((?:'[^']*'|[\w$]+)(?:\s*(?:::|\.)\s*(?:'[^']*'|[\w$]+))*)/;

const keyOf = (at: { file: string; start_byte: number }) => `${at.file}@${at.start_byte}`;

/** The part that does the step a node draws, if the model says. */
export const performerOf = (node: DiagramNode, ctx: ModelContext): ModelElement | undefined =>
	node.performer && ctx.elements.find((e) => e.key === keyOf(node.performer!));

/** The parts a step can be given to, those that do others already first, by their path. */
export function performerChoices(
	nodes: readonly DiagramNode[],
	ctx: ModelContext
): { element: ModelElement; label: string }[] {
	const busy = new Set(nodes.flatMap((n) => (n.performer ? [keyOf(n.performer)] : [])));
	return ctx.elements
		.filter((e) => e.kind === 'part' && !e.isDefinition && !e.file.startsWith('libraries/'))
		.map((element) => ({ element, label: pathOf(element, ctx.owners) }))
		.sort(
			(a, b) =>
				Number(busy.has(b.element.key)) - Number(busy.has(a.element.key)) ||
				a.label.localeCompare(b.label)
		);
}

/** A part as people find it: `drone.battery`, `DeliveryDrone.camera`. */
function pathOf(element: ModelElement, owners: Owners): string {
	const { root, path } = usagePath(element, owners);
	const owner = owners.get(root.key);
	return owner?.isDefinition && owner.kind !== 'package' ? `${owner.name}.${path}` : path;
}

/** Give a step to a part, or to nobody (`null`). `node` draws the step now. */
export function planPerformer(
	step: ModelElement,
	node: DiagramNode,
	to: ModelElement | null,
	ctx: ModelContext
): Plan | string {
	const now = performerOf(node, ctx);
	if (now && now.key === to?.key) return `${to.label} already does ${step.label}.`;
	const allocation = node.performer?.allocation;
	if (!allocation) {
		if (to)
			return planRelation({ kind: 'allocate', label: 'is allocated to', from: step, to }, {}, ctx);
		return now
			? `${now.label} performs ${step.label}: take out its \`perform\` to change that.`
			: `Nobody does ${step.label} yet.`;
	}
	const text = ctx.textOf(allocation.file);
	if (text === undefined) return `${allocation.file} is not in the project.`;
	const from = byteToUtf16(text, allocation.start_byte);
	const end = byteToUtf16(text, allocation.end_byte);
	const written = ALLOCATE.exec(text.slice(from, end));
	if (!written) return 'Change this allocation in the text.';
	if (!to) {
		const statement = text.slice(from, end).trim();
		return patchPlan(
			allocation.file,
			text,
			removeStatement(text, from, end),
			`${step.label} is no longer allocated to ${now?.label ?? 'a part'}`,
			statement
		);
	}
	const place = from + written.index + written[0].length - written[1]!.length;
	// A part beside the one it had is written the same way: `drone.camera` for `drone.gps`.
	const beside = now && ctx.owners.get(now.key)?.key === ctx.owners.get(to.key)?.key;
	const reference = beside
		? written[1]!.replace(/(?:'[^']*'|[\w$]+)$/, () => to.name)
		: usageReference(to, ctx);
	return patchPlan(
		allocation.file,
		text,
		applySplices(text, [{ from: place, to: place + written[1]!.length, insert: reference }]),
		`${step.label} is now allocated to ${to.label}`,
		`${written[0].slice(0, -written[1]!.length)}${reference};`
	);
}

function usageReference(to: ModelElement, ctx: ModelContext): string {
	const { root, path } = usagePath(to, ctx.owners);
	const prefix = qualifiedName(root, ctx.owners);
	return prefix + path.slice(root.name.length);
}
