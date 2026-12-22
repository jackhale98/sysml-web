/**
 * Rules of the language the toolkit doesn't check, that other SysML tools
 * reject a model for:
 *
 * - a connection (interface, allocation) that isn't abstract connects at
 *   least two things (KerML validateConnectorRelatedFeatures): `connection
 *   cable : Cable;` connects none;
 * - `render` names a rendering, not a part (SysML ViewRenderingMembership);
 * - `not @Safety` isn't in the grammar (KerML: `not` takes a primary
 *   expression), and the toolkit accepts it and then ignores the filter:
 *   `not (@Safety)` is what every tool reads.
 *
 * Only what the text says for certain is reported: a connection that
 * specializes or redefines another may get its ends from it.
 */
import type { ElementRecord } from './model';
import type { ViewContext } from './views';

export interface StructureProblem {
	record: ElementRecord;
	code: string;
	message: string;
	explanation: string;
}

const CONNECTORS = new Set(['ConnectionUsage', 'InterfaceUsage', 'AllocationUsage']);

/** Connections that connect nothing. */
export function looseConnections(
	elements: readonly ElementRecord[],
	textOf: (record: ElementRecord) => string
): StructureProblem[] {
	const withEnds = new Set<string>();
	for (const e of elements) if (e.end && e.ownerId) withEnds.add(e.ownerId);
	return elements
		.filter(
			(e) =>
				CONNECTORS.has(e.metaclass) &&
				!e.abstract &&
				!e.end &&
				!e.direction &&
				!e.specializes.length &&
				!e.redefines &&
				!withEnds.has(e.id) &&
				!/\b(abstract|variation|variant|ref|connect|allocate|to)\b|\(|:>|\b(subsets|redefines|references)\b/.test(
					withoutNames(e.header)
				) &&
				// An end without a name (`end ::> x.p;`) is in the text only.
				!/\bend\b/.test(withoutNames(textOf(e).slice(e.header.length)))
		)
		.map((record) => {
			const allocation = record.metaclass === 'AllocationUsage';
			const what = record.name ? `\`${record.name}\`` : `This ${record.kind}`;
			return {
				record,
				code: 'connection-ends',
				message: allocation
					? `${what} allocates nothing: write what goes where, \`allocate a to b\`.`
					: `${what} connects nothing: write its two ends, \`connect a to b\`, or make it abstract.`,
				explanation:
					'A connection in a model joins at least two things. One kept as a pattern for others is written as abstract.'
			};
		});
}

/** Quoted names (`'connect to b'`) hold words that aren't keywords. */
const withoutNames = (header: string) => header.replace(/'(?:[^'\\]|\\.)*'/g, "''");

/** `render x;` lines whose name isn't the standard library's: the ones worth resolving. */
export function namedRenderings(elements: readonly ElementRecord[]): ElementRecord[] {
	return elements.filter((e) => e.membership === 'ViewRenderingMembership' && renderedName(e));
}

const STANDARD =
	/^(Views::)?as(TextualNotation|TreeDiagram|InterconnectionDiagram|ElementTable|TextualNotationTable)$/;

/** The name after `render`, when that is all there is (not `render rendering r : R`). */
function renderedName(e: ElementRecord): string | null {
	const name =
		/^render\s+((?:'(?:[^'\\]|\\.)*'|[\p{L}_][\p{L}\p{N}_]*)(?:(?:::|\.)(?:'(?:[^'\\]|\\.)*'|[\p{L}_][\p{L}\p{N}_]*))*)\s*$/u.exec(
			e.header.trim()
		)?.[1];
	return name && !STANDARD.test(name) ? name : null;
}

/** Renderings of something that is no rendering. */
export function wrongRenderings(
	ctx: ViewContext,
	candidates: readonly ElementRecord[]
): StructureProblem[] {
	return candidates.flatMap((record) => {
		const name = renderedName(record)!;
		const view = record.ownerId ? ctx.byId.get(record.ownerId) : undefined;
		// A rendering of the view's own; the `render` line itself goes by the name it renders.
		if (!view || ctx.ownedBy(view.id).some((o) => o.id !== record.id && o.written === name))
			return [];
		const id = ctx.resolveIn(view.ownerId, name);
		const target = id ? ctx.byId.get(id) : undefined;
		if (!target || /Rendering/.test(target.metaclass)) return [];
		return [
			{
				record,
				code: 'render-rendering',
				message: `\`${name}\` is a ${target.kind}, not a rendering: render as \`asTreeDiagram\`, \`asElementTable\` or another rendering, and \`expose ${name}\` to show it.`,
				explanation: 'In a view, expose says what it shows and render says how.'
			}
		];
	});
}

const NOT_TEST =
	/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\bnot\s+((?:@|istype\s|hastype\s)\s*(?:'(?:[^'\\]|\\.)*'|[\p{L}_][\p{L}\p{N}_]*)(?:::(?:'(?:[^'\\]|\\.)*'|[\p{L}_][\p{L}\p{N}_]*))*)/gu;

/** `not @X` in a file, outside comments and strings: where, and what to write. */
export function bareNots(text: string): { from: number; to: number; message: string }[] {
	return [...text.matchAll(NOT_TEST)].flatMap((m) =>
		m[1]
			? [
					{
						from: m.index,
						to: m.index + m[0].length,
						message: `Write \`not (${m[1].trim()})\`: without the parentheses, other SysML tools can’t read it.`
					}
				]
			: []
	);
}
