/**
 * Drawing state machines and action flows: a line from one node to another
 * becomes a transition, a branch or the next step, in a form where there is
 * something to say. The forms are in `BehaviorForms.svelte`.
 */
import type { DiagramView } from '#lib/engine/types.ts';
import type { ModelElement } from '#lib/project/elements.ts';
import type { Workspace } from '#lib/project/workspace.svelte.ts';
import { toasts } from '#lib/ui/toasts.svelte.ts';
import {
	branchGuard,
	isFlowNode,
	isState,
	planEditBranch,
	planEditTransition,
	planSetStart,
	planSuccession,
	planTransition,
	readTransition,
	valuesAround,
	type EdgeSource,
	type FlowEnd,
	type TransitionSpec
} from './behaviorEdits.ts';
import { readStep, type StepKind, type StepSpec } from './flowSteps.ts';
import { performerOf, planPerformer } from './performerEdits.ts';
import type { DrawnEdge, DrawnNode } from './drawing.ts';
import type { ModelContext, Plan } from './relationships.ts';
import type { XY } from './positions.ts';

/** What the canvas gives the parts of it that edit: what it draws, and where things are. */
export interface Canvas {
	readonly view: DiagramView;
	/** Whether lines are transitions or successions: a state or action diagram. */
	readonly behavior: boolean;
	readonly workspace: Workspace;
	readonly ctx: ModelContext;
	readonly nodes: readonly DrawnNode[];
	readonly edges: readonly DrawnEdge[];
	/** The model element a node draws. */
	elementOf(id: string): ModelElement | undefined;
	/** Where a form (of about this size) opens, beside a client point. */
	formAt(point: XY, width?: number, height?: number): XY;
	/** A client point just below a node. */
	underNode(id: string): XY;
	focusNode(id: string | undefined): void;
	/** Wait until the model and the diagram are of the text as it is. */
	settle(): Promise<void>;
	/** Make an edit as one undoable step, or say why not. */
	apply(plan: Plan): Promise<string | null>;
}

interface Form {
	/** The names the line joins. */
	from: string;
	to: string;
	/** The names a guard can use. */
	values: string[];
	submit: string;
}
/** A form open on the canvas: a transition, a decision branch, or what a state does. */
export type BehaviorForm = XY & {
	/** The node that gets the focus back. */
	focus?: string;
} & (
		| (Form & {
				kind: 'transition';
				initial: TransitionSpec;
				plan: (spec: TransitionSpec) => Plan | string;
		  })
		| (Form & { kind: 'branch'; initial: string; plan: (guard: string) => Plan | string })
		| { kind: 'state'; state: ModelElement }
		| { kind: 'step'; step: ModelElement; does: StepKind; initial: StepSpec }
		| { kind: 'performer'; step: ModelElement; id: string; by: string | null }
	);

/** A drawn line by what it joins, which an edit elsewhere doesn't change. */
export interface LineRef {
	kind: string;
	source: string;
	target: string;
	label: string | null;
}

export const refOf = (e: DrawnEdge): LineRef => ({
	kind: e.data?.kind ?? '',
	source: e.source,
	target: e.target,
	label: e.data?.label ?? null
});

export class Behavior {
	form = $state.raw<BehaviorForm | null>(null);
	readonly #canvas: Canvas;

	constructor(canvas: Canvas) {
		this.#canvas = canvas;
	}

	/** The element as the model has it now (ids survive edits that move it in the text). */
	fresh = (e: ModelElement): ModelElement => {
		const { workspace } = this.#canvas;
		return workspace.current(e) ?? workspace.elements.find((x) => x.key === e.key) ?? e;
	};

	/** The line as the diagram has it now. */
	lineNow(ref: LineRef): DrawnEdge | undefined {
		const same = this.#canvas.edges.filter(
			(e) => e.data?.kind === ref.kind && e.source === ref.source && e.target === ref.target
		);
		return same.find((e) => (e.data?.label ?? null) === ref.label) ?? same[0];
	}

	/** The lines drawn to and from a node and the nodes inside it, as written. */
	linesAt(id: string): EdgeSource[] {
		const touches = (n: string) => n === id || n.startsWith(`${id}.`);
		return this.#canvas.edges
			.filter((e) => touches(e.source) || touches(e.target))
			.flatMap((e) => (e.data?.element ? [e.data.element] : []));
	}

	/** The named element a drawn line is (a named transition), if any. */
	elementOfLine(source: EdgeSource | undefined): ModelElement | undefined {
		return source
			? this.#canvas.workspace.elements.find((e) => e.key === `${source.file}@${source.start_byte}`)
			: undefined;
	}

	close = () => {
		const back = this.form?.focus;
		this.form = null;
		this.#canvas.focusNode(back);
	};

	/** Apply a form's edit as one undoable step; the form closes when it is made, else says why. */
	submit = async (plan: Plan): Promise<string | null> => {
		const error = await this.#canvas.apply(plan);
		if (!error) this.close();
		return error;
	};

	/** Apply an edit made without a form (a menu item, a drawn line); a toast says why not. */
	async apply(plan: Plan | string): Promise<string | null> {
		const error = typeof plan === 'string' ? plan : await this.#canvas.apply(plan);
		if (error) toasts.show(error);
		return error;
	}

	/** A menu item that plans its edit once the model has settled, on the node's element as it is then. */
	onSettled(id: string, plan: (element: ModelElement) => Plan | string) {
		return () =>
			void this.#canvas.settle().then(() => {
				const element = this.#canvas.elementOf(id);
				if (element) void this.apply(plan(element));
			});
	}

	#labelOf(id: string): string {
		return this.#canvas.nodes.find((n) => n.id === id)?.data.node.label || id;
	}

	/** A line drawn from one node to another. */
	async link(fromId: string, toId: string, point: XY) {
		await this.#canvas.settle();
		if (this.#canvas.view === 'states') this.#linkStates(fromId, toId, point);
		else await this.#linkSteps(fromId, toId, point);
	}

	#linkStates(fromId: string, toId: string, point: XY) {
		const { ctx, nodes, elementOf, formAt } = this.#canvas;
		const kindOf = (id: string) => nodes.find((n) => n.id === id)?.data.node.kind;
		const target = kindOf(toId) === 'final_state' ? 'done' : elementOf(toId);
		if (kindOf(fromId) === 'initial_state') {
			if (target && target !== 'done' && isState(target))
				void this.apply(planSetStart(target, ctx));
			return;
		}
		const source = elementOf(fromId);
		if (!source || !isState(source) || !target || (target !== 'done' && !isState(target))) {
			toasts.show(`A transition goes from one state to another.`);
			return;
		}
		this.form = {
			kind: 'transition',
			from: source.label,
			to: target === 'done' ? 'the end' : target.label,
			initial: { trigger: { kind: 'signal', signal: '' }, guard: '', effect: '' },
			values: valuesAround(source, ctx),
			plan: (spec) =>
				planTransition(this.fresh(source), this.#freshEnd(target), spec, this.#canvas.ctx),
			submit: 'Add transition',
			...formAt(point),
			focus: fromId
		};
	}

	async #linkSteps(fromId: string, toId: string, point: XY) {
		const { ctx, formAt, focusNode } = this.#canvas;
		const from = this.#flowEnd(fromId);
		const to = this.#flowEnd(toId);
		if (!from || !to) {
			toasts.show(`Nothing to draw from ${this.#labelOf(fromId)} to ${this.#labelOf(toId)}.`);
			return;
		}
		if (typeof from !== 'string' && from.kind === 'decision_node') {
			this.form = {
				kind: 'branch',
				from: from.label,
				to: this.#labelOf(toId),
				initial: '',
				values: valuesAround(from, ctx),
				plan: (guard) =>
					planSuccession(this.fresh(from), this.#freshEnd(to), guard, this.#canvas.ctx),
				submit: 'Add branch',
				...formAt(point),
				focus: fromId
			};
			return;
		}
		if (!(await this.apply(planSuccession(from, to, null, ctx)))) focusNode(fromId);
	}

	/** The end of a drawn line as a flow end: an element, or the flow's start or done. */
	#flowEnd(id: string): FlowEnd | undefined {
		const kind = this.#canvas.nodes.find((n) => n.id === id)?.data.node.kind;
		if (kind === 'initial_state') return 'start';
		if (kind === 'final_state') return 'done';
		const e = this.#canvas.elementOf(id);
		return e && !e.file.startsWith('libraries/') && isFlowNode(e) ? e : undefined;
	}

	#freshEnd<T extends string>(end: T | ModelElement): T | ModelElement {
		return typeof end === 'string' ? end : this.fresh(end);
	}

	/** Change a transition or a decision branch, from its label or its menu. */
	async edit(id: string, point?: XY) {
		const canvas = this.#canvas;
		const before = canvas.edges.find((e) => e.id === id);
		if (!before?.data?.editable) return;
		const ref = refOf(before);
		const at = canvas.formAt(point ?? canvas.underNode(before.source));
		await canvas.settle();
		const edge = this.lineNow(ref);
		const element = edge?.data?.element;
		if (!edge || !element) return;
		const source = canvas.elementOf(edge.source);
		if (!source) return;
		/** Planned on the line's text as it is when the form is sent. */
		const onLine = (plan: (now: EdgeSource) => Plan | string) => {
			const now = this.lineNow(ref)?.data?.element;
			return now ? plan(now) : 'This line is no longer in the model.';
		};
		const form = {
			from: source.label,
			to: this.#labelOf(edge.target),
			values: valuesAround(source, canvas.ctx),
			submit: 'Save',
			...at,
			focus: edge.source
		};
		if (canvas.view === 'states') {
			const read = readTransition(element, canvas.ctx);
			if (!read) return;
			const named = this.elementOfLine(element);
			const name = named?.kind === 'transition' ? named.name : null;
			this.form = {
				...form,
				kind: 'transition',
				initial: read.spec,
				plan: (spec) =>
					onLine((now) => planEditTransition(now, this.fresh(source), spec, name, canvas.ctx))
			};
			return;
		}
		const guard = branchGuard(element, canvas.ctx);
		if (guard === null) return;
		this.form = {
			...form,
			kind: 'branch',
			initial: guard,
			plan: (g) => onLine((now) => planEditBranch(now, g, canvas.ctx))
		};
	}

	/** What a state does on entry, while in it and on exit. */
	async openState(id: string, point?: XY) {
		const canvas = this.#canvas;
		const at = canvas.formAt(point ?? canvas.underNode(id));
		await canvas.settle();
		const state = canvas.elementOf(id);
		if (state && isState(state)) this.form = { kind: 'state', state, ...at, focus: id };
	}

	/** Which part does a step of a flow. */
	async openPerformer(id: string, point?: XY) {
		const canvas = this.#canvas;
		const at = canvas.formAt(point ?? canvas.underNode(id));
		await canvas.settle();
		const step = canvas.elementOf(id);
		const node = this.nodeAt(id);
		if (step && node)
			this.form = {
				kind: 'performer',
				step,
				id,
				by: performerOf(node, canvas.ctx)?.key ?? null,
				...at,
				focus: id
			};
	}

	/** Give a step to another part (or to nobody), as dragging it to another lane does. */
	async reallocate(id: string, to: ModelElement | null) {
		await this.#canvas.settle();
		const step = this.#canvas.elementOf(id);
		if (step) await this.apply(this.planPerformer(id, step, to && this.fresh(to)));
	}

	planPerformer(id: string, step: ModelElement, to: ModelElement | null): Plan | string {
		const node = this.nodeAt(id);
		return node
			? planPerformer(this.fresh(step), node, to, this.#canvas.ctx)
			: 'This step is no longer on the diagram.';
	}

	nodeAt = (id: string) => this.#canvas.nodes.find((n) => n.id === id)?.data.node;

	/** What a step of a flow sends, waits for, sets or tests. */
	async openStep(id: string, point?: XY) {
		const canvas = this.#canvas;
		const at = canvas.formAt(point ?? canvas.underNode(id));
		await canvas.settle();
		const step = canvas.elementOf(id);
		const read = step && readStep(step, canvas.ctx);
		if (read)
			this.form = { kind: 'step', step, does: read.kind, initial: read.spec, ...at, focus: id };
	}
}
