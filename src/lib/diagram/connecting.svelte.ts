/**
 * Drawing a relationship from one element to another: what the start can be
 * connected to, and the relationships SysML allows between the two. On a
 * state or action diagram the line is a transition or a next step instead
 * (`behavior.svelte.ts`).
 */
import type { ModelElement } from '#lib/project/elements.ts';
import { toasts } from '#lib/ui/toasts.svelte.ts';
import type { Behavior, Canvas } from './behavior.svelte.ts';
import { isFlowNode, isState } from './behaviorEdits.ts';
import type { ConnectTarget } from './ConnectPicker.svelte';
import type { DiagramEditing } from './editing.svelte.ts';
import type { XY } from './positions.ts';
import { relationsFor, type Plan, type RelationOption } from './relationships.ts';

/** The two ends of a line someone drew, and what it can be. */
export interface Relation extends XY {
	source: string;
	target: string;
	/** The node that gets the focus back. */
	sourceId: string;
	options: RelationOption[];
}

const isLibrary = (e: ModelElement) => e.file.startsWith('libraries/');
const GROUPS = ['Requirements', 'Definitions', 'Parts and other usages'] as const;
const groupOf = (e: ModelElement): (typeof GROUPS)[number] =>
	e.kind === 'requirement'
		? 'Requirements'
		: e.isDefinition
			? 'Definitions'
			: 'Parts and other usages';

export class Connecting {
	/** The choice of relationship that is open. */
	relation = $state.raw<Relation | null>(null);
	readonly #canvas: Canvas;
	readonly #editing: DiagramEditing;
	readonly #behavior: Behavior;

	constructor(canvas: Canvas, editing: DiagramEditing, behavior: Behavior) {
		this.#canvas = canvas;
		this.#editing = editing;
		this.#behavior = behavior;
	}

	/** Choose what to connect a node to, by picking it here or in a list. */
	start(id: string) {
		const element = this.#canvas.elementOf(id);
		if (!element || isLibrary(element)) return;
		this.relation = null;
		this.#editing.connectingFrom = id;
	}

	cancel = () => {
		const from = this.#editing.connectingFrom;
		this.#editing.connectingFrom = null;
		this.#canvas.focusNode(from ?? undefined);
	};

	/** What a node can be connected to: first what this diagram shows, then the rest of the model. */
	targets(from: string): ConnectTarget[] {
		const source = this.#canvas.elementOf(from);
		if (!source) return [];
		const drawn = this.#drawnTargets();
		return this.#canvas.behavior
			? this.#behaviorTargets(from, source, drawn)
			: this.#modelTargets(source, drawn);
	}

	#drawnTargets(): { id: string; element: ModelElement }[] {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- local, not state
		const byKey = new Map(this.#canvas.workspace.elements.map((e) => [e.key, e]));
		return this.#canvas.nodes.flatMap(({ id, data }) => {
			const element = data.elementKey ? byKey.get(data.elementKey) : undefined;
			return element ? [{ id, element }] : [];
		});
	}

	/** The states (or steps) on this diagram: a transition or a next step to each. */
	#behaviorTargets(
		from: string,
		source: ModelElement,
		drawn: { id: string; element: ModelElement }[]
	): ConnectTarget[] {
		const states = this.#canvas.view === 'states';
		const fits = states ? isState : isFlowNode;
		const detail = states ? 'transition' : source.kind === 'decision_node' ? 'branch' : 'next step';
		return drawn
			.filter(({ id, element }) => id !== from && fits(element) && !isLibrary(element))
			.map(({ id, element }) => ({ id, element, group: 'On this diagram', detail }));
	}

	#modelTargets(
		source: ModelElement,
		drawn: { id: string; element: ModelElement }[]
	): ConnectTarget[] {
		const { ctx, workspace } = this.#canvas;
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- local, not state
		const seen = new Set<string>([source.key]);
		const target = (element: ModelElement, group: string, id?: string): ConnectTarget[] => {
			const options = relationsFor(source, element, ctx);
			if (!options.length) return [];
			const labels = options.map((o) => o.label);
			const detail = labels.filter((l, i) => labels.indexOf(l) === i).join(', ');
			return [{ ...(id === undefined ? {} : { id }), element, group, detail }];
		};
		const here = drawn.flatMap(({ id, element }) => {
			if (seen.has(element.key)) return [];
			seen.add(element.key);
			return target(element, 'On this diagram', id);
		});
		const elsewhere = workspace.elements
			.filter((e) => !seen.has(e.key) && !isLibrary(e))
			.flatMap((e) => target(e, groupOf(e)));
		const order: readonly string[] = GROUPS;
		elsewhere.sort(
			(a, b) =>
				order.indexOf(a.group) - order.indexOf(b.group) ||
				a.element.label.localeCompare(b.element.label)
		);
		return [...here, ...elsewhere];
	}

	/** Connect the node chosen first to this one. */
	pick = (target: ConnectTarget) => {
		const from = this.#editing.connectingFrom;
		if (!from) return;
		this.#editing.connectingFrom = null;
		const at = this.#canvas.underNode(target.id ?? from);
		if (this.#canvas.behavior && target.id) void this.#behavior.link(from, target.id, at);
		else this.#ask(from, target.element, at);
	};

	/** A line dragged from one node to another, dropped at `point`. */
	drop(from: string, to: string, point: XY) {
		if (this.#canvas.behavior) return void this.#behavior.link(from, to, point);
		if (from === to) return;
		const target = this.#canvas.elementOf(to);
		if (target) this.#ask(from, target, point);
		else toasts.show('That node is not an element of the model.');
	}

	#ask(sourceId: string, target: ModelElement, point: XY) {
		const source = this.#canvas.elementOf(sourceId);
		if (!source) {
			toasts.show('That node is not an element of the model.');
			return;
		}
		const options = relationsFor(source, target, this.#canvas.ctx);
		if (!options.length) {
			toasts.show(`Nothing to draw from ${source.label} to ${target.label}.`);
			this.#canvas.focusNode(sourceId);
			return;
		}
		const at = this.#canvas.formAt(point, 336, 340);
		this.relation = { source: source.label, target: target.label, sourceId, options, ...at };
	}

	close = () => {
		const back = this.relation?.sourceId;
		this.relation = null;
		this.#canvas.focusNode(back);
	};

	submit = async (plan: Plan): Promise<string | null> => {
		const error = await this.#canvas.apply(plan);
		if (!error) this.close();
		return error;
	};
}
