/**
 * Who does each step of a flow, as the model says it: what the step is
 * allocated to (`allocate flight.takeOff to drone.flightController;`), else
 * the part that performs it (`part pilot { perform flight.takeOff; }`).
 * Action flow views draw them as swimlanes.
 */
import type { ElementRecord } from '../model';
import type { DiagramContext } from './context';
import { Ends, WRITTEN_ENDS, WRITTEN_NAME } from './related';

const PERFORMED = new RegExp(
	String.raw`(?:\breferences\s+|::>\s*|^perform\s+(?!action\b))${WRITTEN_NAME}`
);

/** The part that does a step, and the `allocate` that says so (none when it performs the step). */
export interface Performer {
	by: ElementRecord;
	allocation?: ElementRecord;
}

/** The performer of each step that has one, by the step's element id. */
export function performersOf(ctx: DiagramContext): Map<string, Performer> {
	const ends = new Ends(ctx);
	const allocated = new Map<string, Performer>();
	const performed = new Map<string, Performer>();
	for (const r of ctx.records) {
		const owner = r.ownerId ? ctx.byId.get(r.ownerId) : undefined;
		const header = r.header.replace(/\s+/g, ' ').trim();
		if (r.metaclass === 'AllocationUsage') {
			const written = WRITTEN_ENDS.allocates!.exec(header);
			const step = written && ends.at(owner, written[1]!);
			const by = written && ends.at(owner, written[2]!);
			if (step && by?.name && !allocated.has(step.id))
				allocated.set(step.id, { by, allocation: r });
		} else if (r.metaclass === 'PerformActionUsage' && /^Part/.test(owner?.metaclass ?? '')) {
			const written = PERFORMED.exec(header);
			const step = written && ends.at(owner, written[1]!);
			if (step && owner?.name && !performed.has(step.id)) performed.set(step.id, { by: owner });
		}
	}
	return new Map([...performed, ...allocated]);
}
