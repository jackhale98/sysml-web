/**
 * The State Transition View (`StateTransitionView`) and the Action Flow
 * View (`ActionFlowView`), from the toolkit's state and action graphs:
 * states with their entry/do/exit actions, transitions labelled
 * `trigger [guard] / effect`; actions, forks, joins, decisions and merges
 * joined by successions and flows, with the parameters of each action.
 *
 * Ids are paths inside the machine or action (`flying`, `flying.cruise`),
 * `__initial__` / `__final__` for its start and end, and `fork#1`,
 * `decide#1`, `if#1`, … for unnamed nodes, numbered in declaration order.
 */
import type { DiagramGraph, DiagramNode, NodeKind } from '../../types';
import { parseAction, type ActionStep } from '#lib/sim/actions.ts';
import { actionText, clean, transitionParts, triggerText } from '../machines';
import type { ElementRecord } from '../model';
import { type DiagramContext, GraphBuilder, includedUseCase, squash } from './context';
import { performersOf } from './performers';
import { labelName, toGraph, TkTree, type TkGraphNode } from './tkgraph';

const STATE_SUBJECT = /^(State|ExhibitState)(Definition|Usage)$/;
const ACTION_SUBJECT = /(Action|UseCase|Calculation|Case)(Definition|Usage)$/;

export function stateView(ctx: DiagramContext, scope: string | null): DiagramGraph {
	const subject = scope
		? ctx.resolve(scope, (r) => (STATE_SUBJECT.test(r.metaclass) ? 2 : 0))
		: ctx.records.find((r) => r.metaclass === 'StateDefinition' && r.name);
	const g = new GraphBuilder(`stv [${subject?.written ?? scope ?? ''}]`);
	if (!subject?.qualifiedName) return g.graph();
	const graph = toGraph(ctx.input.session, 'state', subject.qualifiedName);
	if (graph) new Behavior(ctx, g, new TkTree(graph), subject, 'state').build();
	return g.graph();
}

export function actionView(ctx: DiagramContext, scope: string | null): DiagramGraph {
	const subject = scope
		? ctx.resolve(scope, (r) => (ACTION_SUBJECT.test(r.metaclass) ? 2 : 0))
		: ctx.records.find((r) => r.metaclass === 'ActionDefinition' && r.name);
	const g = new GraphBuilder(`afv [${subject?.written ?? scope ?? ''}]`);
	if (!subject?.qualifiedName) return g.graph();
	const graph = toGraph(ctx.input.session, 'action', subject.qualifiedName);
	if (graph) new Behavior(ctx, g, new TkTree(graph), subject, 'action').build();
	addLanes(ctx, g);
	return g.graph();
}

/** The steps of each part that does some of them, in the order the flow names them. */
function addLanes(ctx: DiagramContext, g: GraphBuilder) {
	const performers = performersOf(ctx);
	if (!performers.size) return;
	const lanes = new Map<string, { by: ElementRecord; steps: string[] }>();
	for (const [step, id] of g.drawn) {
		const performer = performers.get(step);
		if (!performer) continue;
		const { by, allocation } = performer;
		const node = g.nodes.find((n) => n.id === id);
		if (node)
			node.performer = {
				file: by.path,
				start_byte: by.span.start_byte,
				...(allocation
					? {
							allocation: {
								file: allocation.path,
								start_byte: allocation.span.start_byte,
								end_byte: allocation.span.end_byte
							}
						}
					: {})
			};
		const lane = lanes.get(by.id) ?? { by, steps: [] };
		lane.steps.push(id);
		lanes.set(by.id, lane);
	}
	const names = [...lanes.values()].map((l) => l.by.name);
	for (const { by, steps } of lanes.values()) {
		const name = by.written ?? by.name!;
		const owner = by.parentId ? ctx.byId.get(by.parentId) : undefined;
		// Two parts of the same name are told apart by what they are in.
		const label =
			names.filter((n) => n === by.name).length > 1 && owner?.name ? `${owner.name}.${name}` : name;
		g.subgraphs.push({
			id: `lane:${by.path}@${by.span.start_byte}`,
			label,
			node_ids: steps
		});
	}
}

const CONTROL: Record<string, { kind: NodeKind; word: string }> = {
	ForkNode: { kind: 'fork', word: 'fork' },
	JoinNode: { kind: 'join', word: 'join' },
	DecisionNode: { kind: 'decision', word: 'decide' },
	MergeNode: { kind: 'decision', word: 'merge' }
};

/** Steps the diagram draws with what they do: their keyword, as SysML writes it. */
const STEPS: Record<string, string> = {
	IfActionUsage: 'if',
	WhileLoopActionUsage: 'loop',
	ForLoopActionUsage: 'for',
	SendActionUsage: 'send',
	AcceptActionUsage: 'accept',
	AssignmentActionUsage: 'assign'
};
const isLoop = (metaclass: string | undefined) =>
	metaclass === 'WhileLoopActionUsage' || metaclass === 'ForLoopActionUsage';

/** What a step does, a line per compartment: its title there, and the text. */
function doing(step: ActionStep): [title: string, text: string][] {
	switch (step.kind) {
		case 'loop':
			return [
				...(step.condition ? [['while condition', step.condition] as [string, string]] : []),
				...(step.until ? [['until condition', step.until] as [string, string]] : [])
			];
		case 'for':
			return [['for each', `${step.variable} in ${step.collection}`]];
		case 'send': {
			const args = step.args.length ? `(${step.args.join(', ')})` : '';
			const via = step.via ? ` via ${step.via}` : '';
			return [['sends', `${step.signal}${args}${via}${step.to ? ` to ${step.to}` : ''}`]];
		}
		case 'accept': {
			const what = /\baccept\s+([\s\S]+?)(?:\s*\{[\s\S]*)?$/.exec(step.text)?.[1];
			return [['accepts', what ?? step.trigger]];
		}
		case 'assign':
			return [['assigns', `${step.target} := ${step.value}`]];
		default:
			return [];
	}
}

class Behavior {
	private readonly ctx: DiagramContext;
	private readonly g: GraphBuilder;
	private readonly tree: TkTree;
	private readonly subject: ElementRecord;
	private readonly view: 'state' | 'action';
	/** Toolkit node id → the app's node id. */
	private readonly ids = new Map<string, string>();
	private readonly counters = new Map<string, number>();
	/** Toolkit node id → the succession that leads to it (`then if … { … }`). */
	private readonly before = new Map<string, string>();

	constructor(
		ctx: DiagramContext,
		g: GraphBuilder,
		tree: TkTree,
		subject: ElementRecord,
		view: 'state' | 'action'
	) {
		this.ctx = ctx;
		this.g = g;
		this.tree = tree;
		this.subject = subject;
		this.view = view;
	}

	build() {
		const root = this.tree.byId.get(this.subject.id);
		for (const e of this.tree.graph.edges)
			if (e.id && e.kind === 'succession') this.before.set(e.target, e.id);
		for (const n of this.tree.graph.nodes) {
			if (n === root || n.kind === 'note') continue;
			if (n.kind === 'param') continue;
			this.node(n, root);
		}
		// Parameters, as rows of their action.
		for (const n of this.tree.graph.nodes) {
			if (n.kind !== 'param' || !n.parent) continue;
			// What it accepts, or goes over, is drawn as what it does.
			if (STEPS[this.tree.byId.get(n.parent)?.metaclass ?? '']) continue;
			const owner = this.g.nodes.find((x) => x.id === this.ids.get(n.parent!));
			const kind = this.ctx.byId.get(n.id)?.kind ?? 'parameter';
			owner?.attributes.push([`${n.direction ? `${n.direction} ` : ''}${kind}`, n.label]);
		}
		const placed = new Set<string>();
		for (const e of this.tree.graph.edges) {
			if (e.id) placed.add(e.id);
			const source = this.ids.get(e.source);
			const target = this.ids.get(e.target);
			if (!source || !target) continue;
			const record = e.id ? this.ctx.byId.get(e.id) : undefined;
			if (this.view === 'state') {
				const label = this.transitionLabel(record) ?? (e.label?.trim() || this.triggerOf(e.id));
				this.g.edge(source, target, 'transition', label, record);
			} else {
				const payload = e.kind === 'flow' ? (e.label ?? '').replace(/^.*?:\s*/, '') : '';
				this.g.edge(
					source,
					target,
					e.kind !== 'flow'
						? 'succession'
						: record?.metaclass === 'SuccessionFlowUsage'
							? 'succession_flow'
							: 'flow',
					e.kind === 'flow' ? payload || null : e.label || null,
					record
				);
			}
		}
		if (this.view === 'action') {
			this.decisionBranches(placed);
			this.includes();
		} else this.targetTransitions(placed);
		// Where it starts first, so a layout in model order reads from the start down.
		const first = (kind: string) => (kind === 'initial_state' ? 0 : 1);
		this.g.nodes.sort((a, b) => first(a.kind) - first(b.kind));
		const starts = new Set(this.g.nodes.filter((n) => n.kind === 'initial_state').map((n) => n.id));
		this.g.edges.sort((a, b) => +!starts.has(a.source) - +!starts.has(b.source));
	}

	private node(n: TkGraphNode, root: TkGraphNode | undefined) {
		const chain = this.tree.chain(n).filter((x) => x !== root && x.id !== root?.id);
		const parent = chain.length > 1 ? this.ids.get(chain.at(-2)!.id) : undefined;
		const record = this.ctx.byId.get(n.id);
		if (n.kind === 'pseudo') {
			const word = n.stereo === 'final' ? '__final__' : '__initial__';
			const id = this.g.freeId(parent ? `${parent}.${word}` : word);
			this.g.add({ id, label: '', kind: n.stereo === 'final' ? 'final_state' : 'initial_state' });
			this.ids.set(n.id, id);
			return;
		}
		const control = CONTROL[n.metaclass];
		const keyword = STEPS[n.metaclass];
		const unnamed = !record?.written && /^\(/.test(n.label);
		const holder = n.parent ? this.tree.byId.get(n.parent) : undefined;
		// The steps of a loop are drawn right inside it.
		if (unnamed && !keyword && isLoop(holder?.metaclass) && parent) {
			this.ids.set(n.id, parent);
			return;
		}
		const clause = holder?.metaclass === 'IfActionUsage' ? this.clauseOf(n, holder) : null;
		const named = record?.written ?? (unnamed ? null : labelName(n.label));
		let local: string;
		if (named) local = named;
		else {
			const word = control?.word ?? clause ?? keyword ?? 'action';
			// An `if` has one `then` and one `else`; the rest are counted.
			if (clause) local = word;
			else {
				const count = (this.counters.get(word) ?? 0) + 1;
				this.counters.set(word, count);
				local = `${word}#${count}`;
			}
		}
		const id = this.g.freeId(parent ? `${parent}.${local}` : local, record?.qualifiedName);
		if (control) {
			this.g.add({ id, label: named ?? '', kind: control.kind }, record);
		} else if (this.view === 'state') {
			const rows = (n.rows ?? []).map((r): [string, string] => {
				const [keyword, ...rest] = r.label.split(' / ');
				return rest.length ? [keyword!.trim(), rest.join(' / ').trim()] : ['do', r.label];
			});
			this.g.add({ id, label: named ?? n.label, kind: 'state', attributes: rows }, record);
		} else if (keyword) {
			const lines =
				keyword === 'if'
					? [['condition', this.conditionOf(n)] as [string, string | null]]
					: doing(this.stepOf(n) ?? { kind: 'other', text: '' });
			const rows = lines.filter((l): l is [string, string] => !!l[1]);
			// Without a name it is called by what it does.
			const [title, does] = (!named && rows.shift()) || ['', keyword];
			const label = named ?? (/ condition$/.test(title) ? `${title.split(' ')[0]} ${does}` : does);
			this.g.add(
				{
					id,
					label,
					kind: 'action',
					stereotype: `<<${clause ? 'else if' : keyword}>>`,
					attributes: rows,
					...(!record && !clause ? this.whereOf(n) : {})
				},
				record
			);
		} else {
			const plain = n.stereo === 'action' || n.stereo === 'action def';
			this.g.add(
				{
					id,
					label: unnamed ? (clause ?? 'action') : n.label,
					kind: 'action',
					stereotype: plain ? null : `<<${n.stereo}>>`
				},
				record
			);
		}
		this.ids.set(n.id, id);
		if (parent) this.g.edge(parent, id, 'containment');
	}

	/** A step as written: its own statement, else the `then …` that declares it. */
	private stepOf(n: TkGraphNode): ActionStep | undefined {
		const record = this.ctx.byId.get(n.id) ?? this.ctx.byId.get(this.before.get(n.id) ?? '');
		if (!record) return undefined;
		const keyword = STEPS[n.metaclass];
		return parseAction(clean(this.ctx.textOf(record))).find((s) => s.kind === keyword);
	}

	/** Where a step without a record of its own is written, so that it can be shown and named. */
	private whereOf(n: TkGraphNode): Pick<DiagramNode, 'element'> {
		const record = this.ctx.byId.get(this.before.get(n.id) ?? '');
		return record ? { element: { file: record.path, start_byte: record.span.start_byte } } : {};
	}

	/** Which clause of an `if` a node is: its first body `then`, what follows `else`. */
	private clauseOf(n: TkGraphNode, holder: TkGraphNode): 'then' | 'else' {
		return this.tree.children(holder.id).filter((c) => c.kind !== 'param')[0] === n
			? 'then'
			: 'else';
	}

	/** What an `if` tests; an `else if` is one of the branches of the `if` around it. */
	private conditionOf(n: TkGraphNode): string | null {
		let first = n;
		let branch = 0;
		for (;;) {
			const holder = first.parent ? this.tree.byId.get(first.parent) : undefined;
			if (holder?.metaclass !== 'IfActionUsage') break;
			first = holder;
			branch++;
		}
		const step = this.stepOf(first);
		return step?.kind === 'if' ? (step.branches[branch]?.condition ?? null) : null;
	}

	/**
	 * `trigger [guard] / effect` from the transition's text, as the emulator
	 * reads it: the toolkit labels an assigning effect "assignment action".
	 * Null when the text has none of them (the initial `entry; then x;`).
	 */
	private transitionLabel(record: ElementRecord | undefined): string | null {
		if (!record || record.metaclass !== 'TransitionUsage') return null;
		const parts = transitionParts(this.ctx.textOf(record));
		const effect = parts.effect ? actionText(parts.effect) : undefined;
		const label = [
			parts.trigger && triggerText(parts.trigger),
			parts.guard && `[${parts.guard}]`,
			effect && `/ ${effect}`
		]
			.filter(Boolean)
			.join(' ');
		return label || null;
	}

	/**
	 * The use cases a use case includes are steps of it, and the toolkit's
	 * action graph leaves them out: `then include x; then done;` goes straight
	 * to the end. Drawn here, with the successions around them.
	 */
	private includes() {
		// `then action a;` is a succession and the action it leads to: the succession first.
		const members = this.ctx
			.members(this.subject)
			.toSorted(
				(a, b) =>
					a.span.start_byte - b.span.start_byte ||
					+(b.metaclass === 'SuccessionAsUsage') - +(a.metaclass === 'SuccessionAsUsage')
			);
		const isInclude = (r: ElementRecord | undefined) => r?.metaclass === 'IncludeUseCaseUsage';
		if (!members.some(isInclude)) return;
		for (const r of members.filter(isInclude)) {
			const target = includedUseCase(this.ctx, r);
			const name = r.written ?? target.written ?? 'include';
			const id = this.g.freeId(name, r.qualifiedName);
			const label = r.written && target !== r ? `${r.written} : ${target.written}` : name;
			this.g.add({ id, label, kind: 'action', stereotype: '<<include>>' }, r);
			this.ids.set(r.id, id);
		}
		const idOf = (r: ElementRecord | undefined) => (r ? this.ids.get(r.id) : undefined);
		const named = (written: string) =>
			written === 'done'
				? this.g.nodes.find((n) => n.kind === 'final_state')?.id
				: idOf(members.find((m) => m.written === written));
		/** The step before, and the includes since it, which the toolkit's edge jumps over. */
		let step = this.g.nodes.find((n) => n.kind === 'initial_state')?.id;
		let run: { id: string; by: ElementRecord }[] = [];
		const join = (target: string | undefined, by: ElementRecord) => {
			const chain = [...run, ...(target ? [{ id: target, by }] : [])];
			const over = this.g.edges.findIndex((e) => e.source === step && e.target === target);
			if (run.length && over >= 0) this.g.edges.splice(over, 1);
			let from = step;
			for (const link of run.length ? chain : []) {
				if (from) this.g.edge(from, link.id, 'succession', null, link.by);
				from = link.id;
			}
			run = [];
		};
		for (const [i, r] of members.entries()) {
			const between = /\bfirst\s+(.+?)\s+then\s+(.+?)\s*$/.exec(r.header);
			if (r.metaclass === 'SuccessionAsUsage' && between) {
				const [from, to] = [named(between[1]!), named(between[2]!)];
				const touches = members.some((m) => isInclude(m) && [from, to].includes(idOf(m)));
				if (from && to && touches) this.g.edge(from, to, 'succession', null, r);
			} else if (r.metaclass === 'SuccessionAsUsage') {
				const next = members[i + 1];
				if (isInclude(next)) {
					run.push({ id: idOf(next)!, by: r });
					continue;
				}
				const declared = next?.span.start_byte === r.span.start_byte ? idOf(next) : undefined;
				const target = declared ?? named(r.header.replace(/^then\s+/, '').trim());
				join(target, r);
				step = target ?? step;
			} else if (idOf(r) && !run.some((x) => x.id === idOf(r))) {
				join(undefined, r);
				step = idOf(r);
			}
		}
		const last = members.at(-1);
		if (last) join(undefined, last);
	}

	/** A transition's trigger as written, when the toolkit gives no label (`accept when …`). */
	private triggerOf(id: string | undefined): string | null {
		const record = id ? this.ctx.byId.get(id) : undefined;
		const accept = record
			? /\baccept\s+(.+?)(?:\s+if\s+(.+?))?(?:\s+do\s+(.+?))?\s+then\s/.exec(record.header)
			: null;
		if (!accept) return null;
		return [accept[1], accept[2] && `[${accept[2]}]`, accept[3] && `/ ${accept[3]}`]
			.filter(Boolean)
			.join(' ');
	}

	/**
	 * `state b; accept Go then a;`: a transition without `first` leaves the
	 * state declared before it, and the toolkit's state graph leaves it out.
	 */
	private targetTransitions(placed: Set<string>) {
		for (const t of this.ctx.records) {
			if (t.metaclass !== 'TransitionUsage' || placed.has(t.id) || !t.ownerId) continue;
			const owner = t.ownerId === this.subject.id ? null : this.ids.get(t.ownerId);
			if (t.ownerId !== this.subject.id && !owner) continue;
			const parts = transitionParts(this.ctx.textOf(t));
			if (parts.first || parts.head || !parts.target) continue;
			let source: string | undefined;
			for (const r of this.ctx.members(t.ownerId)) {
				if (r.id === t.id) break;
				if (r.metaclass === 'StateUsage' || r.metaclass === 'ExhibitStateUsage')
					source = this.ids.get(r.id) ?? source;
			}
			if (!source) continue;
			const name = squash(parts.target).replace(/::/g, '.');
			const target = owner && this.g.has(`${owner}.${name}`) ? `${owner}.${name}` : name;
			this.g.edge(source, target, 'transition', this.transitionLabel(t), t);
		}
	}

	/**
	 * `then decide; if c then a; else b;`: the branches of a decision are
	 * transitions whose source is the node declared before them, which the
	 * toolkit's action graph leaves out. Guards come from the text.
	 */
	private decisionBranches(placed: Set<string>) {
		const { session } = this.ctx.input;
		const order = new Map<string, string[]>();
		const membersOf = (owner: string): string[] => {
			let ids = order.get(owner);
			if (!ids) {
				const handle = session.elementById(owner);
				const members = handle ? session.members(handle) : [];
				ids = members.map((m) => session.elementId(m));
				for (const m of members) m.free();
				handle?.free();
				order.set(owner, ids);
			}
			return ids;
		};
		for (const t of this.ctx.records) {
			if (t.metaclass !== 'TransitionUsage' || placed.has(t.id) || !t.ownerId) continue;
			const owner = t.ownerId === this.subject.id ? null : this.ids.get(t.ownerId);
			if (t.ownerId !== this.subject.id && !owner) continue;
			const branch = /^(?:if\s+(.+?)\s+then|else)\s+(.+?)\s*$/.exec(t.header);
			if (!branch) continue;
			// The source is the node declared last before the transition (the `decide`).
			const siblings = membersOf(t.ownerId);
			let source: string | undefined;
			for (const id of siblings.slice(0, Math.max(0, siblings.indexOf(t.id)))) {
				source = this.ids.get(id) ?? source;
			}
			if (!source) continue;
			const name = squash(branch[2]!);
			const target = owner && this.g.has(`${owner}.${name}`) ? `${owner}.${name}` : name;
			this.g.edge(source, target, 'succession', `[${branch[1] ?? 'else'}]`, t);
		}
	}
}
