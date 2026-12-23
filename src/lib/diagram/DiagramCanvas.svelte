<script lang="ts">
	import {
		Background,
		ConnectionMode,
		Controls,
		Panel,
		SvelteFlow,
		ViewportPortal,
		type Edge,
		type Node,
		type NodeTypes,
		type EdgeTypes,
		type Viewport
	} from '@xyflow/svelte';
	import '@xyflow/svelte/dist/style.css';
	import { untrack, type Snippet } from 'svelte';
	import {
		ArrowRight,
		Cable,
		CircleDot,
		CircleStop,
		Columns3,
		CopyPlus,
		EyeOff,
		FileCode,
		FolderInput,
		LayoutGrid,
		ListTodo,
		Network,
		PackagePlus,
		Pencil,
		Play,
		Plus,
		Shapes,
		Spline,
		Trash2,
		Unlink,
		UserRound,
		Waypoints
	} from '@lucide/svelte';
	import type { Engine } from '#lib/engine/client.ts';
	import { latestOnly } from '#lib/engine/latest.ts';
	import type { DiagramGraph, DiagramView } from '#lib/engine/types.ts';
	import { byteToUtf16, type ModelElement } from '#lib/project/elements.ts';
	import { lineEnd } from './splices.ts';
	import { isLibraryFile, type Workspace } from '#lib/project/workspace.svelte.ts';
	import { theme } from '#lib/ui/theme.svelte.ts';
	import { toasts } from '#lib/ui/toasts.svelte.ts';
	import {
		applySteps,
		deleteElement,
		deleteImpact,
		duplicateElement,
		renameElement,
		undoable
	} from '#lib/workbench/actions.ts';
	import AddForm from '#lib/workbench/AddForm.svelte';
	import AddTabs from '#lib/workbench/AddTabs.svelte';
	import { isUsable } from '#lib/create/reuse.ts';
	import ReuseForm from '#lib/create/ReuseForm.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import { createElement } from '#lib/create/element.ts';
	import { shownElement } from '#lib/workbench/addPlaces.ts';
	import { addableIn, canOwnMembers, formatName } from '#lib/workbench/templates.ts';
	import type { WorkbenchUi } from '#lib/workbench/ui.svelte.ts';
	import {
		addedTo,
		allPlaces,
		ariaOf,
		directionOf,
		drawingBounds,
		drawnEdges,
		drawnNodes,
		FIT,
		keptPlaces,
		layouts,
		sameShape,
		shapeOf,
		viewportFor,
		type Focus,
		type Shape
	} from './drawing.ts';
	import { Arrangement } from './arrangement.svelte.ts';
	import { Connecting } from './connecting.svelte.ts';
	import ConnectPicker from './ConnectPicker.svelte';
	import ConfirmBox, { type Ask } from './ConfirmBox.svelte';
	import ConnectedForm from './ConnectedForm.svelte';
	import { planDuplicate } from './duplicate.ts';
	import DiagramExport from './DiagramExport.svelte';
	import DiagramToolbar, { type Tool } from './DiagramToolbar.svelte';
	import EdgeMarkers from './EdgeMarkers.svelte';
	import { DiagramEditing, provideEditing } from './editing.svelte.ts';
	import FlowBridge, { type FlowApi } from './FlowBridge.svelte';
	import { provideLabels } from './labels.svelte.ts';
	import { firstBox, MAX_NODES, nodeSize } from './layout.ts';
	import { ownersOf, qualifiedName, resolveNode } from './model.ts';
	import BehaviorAddForm, { type AddPlace, type BehaviorAddChoice } from './BehaviorAddForm.svelte';
	import { Behavior, refOf, type Canvas } from './behavior.svelte.ts';
	import BehaviorForms from './BehaviorForms.svelte';
	import { hasLanes, laneLayout, NOBODY } from './laneLayout.ts';
	import {
		insidePlace,
		isStepKind,
		planAddStep,
		planNameStep,
		readStep,
		stepHelp,
		stepPlaces
	} from './flowSteps.ts';
	import FormPanel from './FormPanel.svelte';
	import HiddenPanel from './HiddenPanel.svelte';
	import ConfigurationPicker from '#lib/workbench/ConfigurationPicker.svelte';
	import {
		changesDrawing,
		chosenConfiguration,
		describeChoices
	} from '#lib/workbench/configurations.ts';
	import { withConfiguration } from '#lib/engine/configuration.ts';
	import {
		CONTROL_WORDS,
		flowStarts,
		isBehavior,
		isFlowNode,
		isState,
		planAddFlowNode,
		planAddState,
		planAddValue,
		planRemoveEdge,
		planRemoveNode,
		planSetStart,
		planSuccession,
		startOf,
		suggestName
	} from './behaviorEdits.ts';
	import { modelContext, syntaxCheck } from './modelContext.ts';
	import NodeMenu, { type MenuItem } from './NodeMenu.svelte';
	import { diagramKey, renamedNode, type XY } from './positions.ts';
	import RelationPopover from './RelationPopover.svelte';
	import RenameForm from './RenameForm.svelte';
	import ReviewLegend from './ReviewLegend.svelte';
	import { planEdgeRemoval, type ModelContext, type Plan } from './relationships.ts';
	import SysmlEdge from './SysmlEdge.svelte';
	import {
		chooseNeighbours,
		neighbours,
		wiredNeighbours,
		planExpose,
		planUnexpose,
		planViewAs,
		viewAsChoices,
		withoutHidden,
		type NeighbourElement,
		type StandardView
	} from './viewEdits.ts';
	import { exposedName, presentationOf } from '#lib/workbench/views.ts';
	import SysmlNode from './SysmlNode.svelte';
	import type { SysmlEdgeData, SysmlNodeData } from './types.ts';
	import UseCaseAddForm, { type UseCaseAddKind } from './UseCaseAddForm.svelte';
	import { isUseCase, planAddActor, planAddUseCase, useCaseHost } from './useCaseEdits.ts';
	import { boundaries, type Boundary } from './useCaseLayout.ts';
	import { reviewMarks } from '#lib/review/marks.svelte.ts';

	let {
		view,
		scope,
		viewName,
		workspace,
		ui,
		engine,
		label
	}: {
		view: DiagramView;
		scope: string | null;
		/** The saved view drawn, when it is one: it can be shown as another kind of view. */
		viewName?: string;
		workspace: Workspace;
		ui: WorkbenchUi;
		engine: Engine;
		label: string;
	} = $props();

	const nodeTypes: NodeTypes = { sysml: SysmlNode };
	const edgeTypes: EdgeTypes = { sysml: SysmlEdge };
	const reducedMotion =
		typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
	const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
	let nodes = $state.raw<Node<SysmlNodeData>[]>([]);
	let edges = $state.raw<Edge<SysmlEdgeData>[]>([]);
	let status = $state<'loading' | 'ready' | 'error' | 'too-large'>('loading');
	let message = $state('');
	let popover = $state<'add' | 'rename' | null>(null);
	/** The nodes this diagram hides (that its scope would draw), with their names. */
	let hiddenHere = $state.raw<{ id: string; label: string; key: string | null }[]>([]);
	/** The diagram frame's name, as SysML writes it: "gv [Scope]". */
	let frameTitle = $state('');
	/** Use case diagrams: the subjects' boundaries, by the use cases inside each. */
	let frames = $state.raw<DiagramGraph['subgraphs']>([]);
	/** The swimlanes drawn, on an action flow shown in lanes. */
	let lanes = $state.raw<Boundary[]>([]);
	/** Whether the model says who does any of the steps drawn. */
	let canLane = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;
	let generation = 0;
	let flow: FlowApi | null = null;
	let host: HTMLDivElement;
	let hostWidth = $state(800);
	let toolbarWidth = $state(0);
	let toolbarHeight = $state(0);
	/** Room beside the toolbar for the diagram frame's name; when too little, it goes below. */
	const frameRoom = $derived(hostWidth - toolbarWidth - 44);
	const frameBelow = $derived(frameRoom < 112);

	/** Where the person last clicked on the empty canvas (flow coordinates). */
	let lastClick = $state<XY | null>(null);
	/** A new element "Add" should place at a point, matched by name when it appears. */
	let pendingPlace: { name: string; at: XY; until: number } | null = null;
	/** A new element to select once the model has it. */
	let pendingSelect = $state<{ name: string; owner: string } | null>(null);

	let menu = $state<{
		title: string;
		items: MenuItem[];
		x: number;
		y: number;
		focus?: string;
	} | null>(null);
	let confirm = $state<Ask | null>(null);

	const labels = provideLabels();
	// Labels keep clear of nodes, wherever they are dragged.
	$effect(() => {
		labels.setObstacles(
			nodes.map((n) => ({
				x: n.position.x,
				y: n.position.y,
				width: n.width ?? 0,
				height: n.height ?? 0
			}))
		);
	});

	const autoLayout = layouts();

	const editing = provideEditing(
		new DiagramEditing({
			rename: (id, name) => {
				const element = elementOf(id);
				if (element) return renameElement(workspace, element, name);
				const at = unnamedStep(id);
				const plan = at ? planNameStep(at, name, ctx) : 'This node is not an element of the model.';
				return typeof plan === 'string'
					? Promise.resolve(plan)
					: applySteps(workspace, plan.label, plan.steps, checkSyntax);
			},
			menu: (id, point) => openNodeMenu(id, point),
			editEdge: (id, point) => void behaviors.edit(id, point)
		})
	);

	const owners = $derived(ownersOf(workspace.tree));
	const ctx: ModelContext = $derived(modelContext(workspace));

	const selected: ModelElement | undefined = $derived(
		workspace.elements.find((e) => e.key === ui.selection?.key)
	);
	/** Where "Add" puts new elements: the selection if it can own them, else what is shown. */
	const owner = $derived(
		selected && !isLibraryFile(selected.file) && canOwnMembers(selected.kind, selected.isDefinition)
			? selected
			: (shownElement(workspace, scope) ?? undefined)
	);
	const ownerKinds = $derived(owner ? addableIn(owner) : []);
	/** The node that draws the selected element, if this diagram shows it. */
	const selectedNode = $derived(nodes.find((n) => n.data.selected));

	/** The selection a click on the canvas dismissed the highlight for (it stays selected). */
	let dismissed = $state<string | null>(null);
	// The selected node's connections are highlighted, and the nodes they reach ringed.
	$effect(() => {
		const fromSelection = selectedNode && selected?.key !== dismissed ? selectedNode.id : null;
		const focus = nodes.find((n) => n.selected)?.id ?? fromSelection;
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- replaced whole, never mutated
		const linked = new Set<string>();
		if (focus)
			for (const e of edges) {
				if (e.source === focus) linked.add(e.target);
				else if (e.target === focus) linked.add(e.source);
			}
		linked.delete(focus ?? '');
		editing.focus = focus;
		editing.linked = linked;
	});

	/** Node ids are names, or dotted paths (`drone.battery`) for nested usages. */
	const nameOf = (id: string) => id.slice(id.lastIndexOf('.') + 1);
	const layoutKey = $derived(diagramKey(view, scope));

	/** On a state diagram, the machine it draws, so it can be run. */
	const runnable = $derived(
		view === 'states'
			? workspace.machines.find((m) => m.name === scope || m.qualifiedName === scope)
			: undefined
	);
	/** On an action flow diagram, the action it draws, so it can be run. */
	const runnableFlow = $derived(
		view === 'actions' && scope
			? workspace.flows.find(
					(f) =>
						f.runnable &&
						(f.name === scope ||
							f.qualifiedName === scope ||
							f.qualifiedName?.endsWith(`::${scope}`))
				)
			: undefined
	);

	// ---- Behaviour: state machines and action flows are drawn, not only shown ----

	/** State and action diagrams: states, transitions, steps and successions are drawn here. */
	const behavior = $derived(view === 'states' || view === 'actions');
	/** The machine or action the diagram draws. */
	const subject = $derived.by(() => {
		if (!behavior || !scope) return undefined;
		const fits = workspace.elements.filter(
			(e) =>
				isBehavior(e) &&
				!isLibrary(e) &&
				(e.name === scope || e.label === scope || qualifiedName(e, owners) === scope)
		);
		return fits.find((e) => e.isDefinition) ?? fits[0];
	});
	/** Whether `e` is `root` or inside it. */
	function within(e: ModelElement, root: ModelElement | undefined): boolean {
		for (let at: ModelElement | undefined = e; at; at = owners.get(at.key)) {
			if (at.key === root?.key) return true;
		}
		return false;
	}
	/** Where Add puts a new state or step: the machine, or (a nested state) the selected state. */
	const addPlaces = $derived.by((): AddPlace[] => {
		if (!subject) return [];
		if (view === 'actions') return stepPlaces(subject, selected, ctx);
		const inside = selected && isState(selected) && within(selected, subject) ? [selected] : [];
		return [subject, ...inside].map((o, i) => ({
			key: o.key,
			label: i ? `Inside ${o.label}` : o.label,
			owner: o
		}));
	});
	/** Add, opened from a state's or a step's menu, puts the new one inside it (the key of the place). */
	let addInside = $state<string | null>(null);
	// ---- Use case diagrams: boundaries drawn around their use cases, wherever they are ----

	const useCaseView = $derived(view === 'usecases');
	const drawnBoundaries = $derived(
		useCaseView
			? boundaries(
					frames,
					nodes.map((n) => ({
						id: n.id,
						x: n.position.x,
						y: n.position.y,
						width: n.width ?? 0,
						height: n.height ?? 0
					}))
				)
			: lanes
	);
	/** The elements drawn on a use case diagram: its use cases, and the part defs of its actors. */
	const drawnElements = (kind: 'use_case' | 'actor') =>
		nodes.flatMap((n) => {
			const e =
				n.data.node.kind === kind && n.data.elementKey
					? workspace.elements.find((x) => x.key === n.data.elementKey)
					: undefined;
			return e ? [e] : [];
		});
	/** Where Add writes a new use case: beside the selected one, or the last one drawn. */
	const useCasePlace = $derived.by(() => {
		if (!useCaseView) return null;
		const near = selected && isUseCase(selected) ? selected : undefined;
		const fallback = owner?.kind === 'package' && !isLibrary(owner) ? owner : undefined;
		return useCaseHost(drawnElements('use_case'), near, fallback, ctx);
	});

	function planUseCaseAdd(
		kind: UseCaseAddKind,
		name: string,
		useCase: ModelElement | undefined
	): Plan | string {
		if (kind === 'actor') {
			if (!useCase) return 'Choose the use case the actor takes part in.';
			return planAddActor(name, fresh(useCase), drawnElements('actor'), ctx);
		}
		return useCasePlace ? planAddUseCase(name, useCasePlace, ctx) : 'Select a package first.';
	}

	async function addToUseCases(plan: Plan, kind: UseCaseAddKind, name: string) {
		const error = await applySteps(workspace, plan.label, plan.steps, checkSyntax);
		if (error) return error;
		popover = null;
		// Where it was clicked, else where the layout puts it (in the boundary, or beside it).
		if (lastClick)
			pendingPlace = { name: formatName(name), at: lastClick, until: Date.now() + 8000 };
		if (kind === 'use case' && useCasePlace)
			pendingSelect = { name: formatName(name), owner: useCasePlace.host.name };
		lastClick = null;
		return null;
	}

	/** Where the toolbar's Add puts things. */
	const addOwner = $derived(behavior ? subject : useCaseView ? useCasePlace?.host : owner);

	function elementOf(id: string): ModelElement | undefined {
		const node = nodes.find((n) => n.id === id);
		if (node?.data.elementKey) {
			const known = workspace.elements.find((e) => e.key === node.data.elementKey);
			// Until the diagram is drawn again after an edit, a key may name what is now
			// at that place in the text: only trust it while the names agree.
			const named = (e: ModelElement) =>
				id === e.name || id.endsWith(`.${e.name}`) || id.endsWith(`::${e.name}`);
			if (known && named(known)) return known;
		}
		return resolveNode(id, node?.data.node.is_definition, scope, workspace.elements, owners);
	}

	/** Where a step without a name is written, on an action flow. */
	function unnamedStep(id: string) {
		const node = nodes.find((n) => n.id === id)?.data;
		const at = node?.elementKey ? undefined : node?.node.element;
		return view === 'actions' && !configuration && at && !at.file.startsWith('libraries/')
			? at
			: undefined;
	}

	/** The branch of an `if` a `then` or `else` box is, as a place to add to. */
	function branchAt(id: string): { of: ModelElement; place: string } | undefined {
		const node = nodes.find((n) => n.id === id)?.data.node;
		if (view !== 'actions' || configuration || !node || node.stereotype || node.element) return;
		const box = /^(.+?)((?:\.else)*)\.(then|else)$/.exec(id);
		const of = box ? elementOf(box[1]!) : undefined;
		if (!box || !of || isLibrary(of)) return;
		const depth = box[2]!.length / '.else'.length;
		const clause = box[3] === 'then' && depth ? `else if${depth > 1 ? ` ${depth}` : ''}` : box[3];
		return { of, place: `${of.key}#${clause}` };
	}

	const isLibrary = (e: ModelElement) => e.file.startsWith('libraries/');

	// ---- Positions, remembered per diagram in layout/diagrams.json ----

	const arrangement = new Arrangement(
		() => workspace,
		() => layoutKey
	);
	const shown = $derived(arrangement.shown);

	/**
	 * The saved view this diagram draws, when it is one (a general view of a
	 * `view` usage): what it shows is written in its `expose` lines.
	 */
	const savedView = $derived.by(() => {
		if (view !== 'general' || !scope) return undefined;
		const info = workspace.views.find(
			(v) => v.isUsage && !v.builtin && (v.qualifiedName ?? v.name) === scope
		);
		if (!info) return undefined;
		return workspace.elements.find(
			(e) =>
				e.kind === 'view' &&
				!e.isDefinition &&
				e.file === info.file &&
				(qualifiedName(e, owners) === scope || e.name === info.name)
		);
	});

	/**
	 * Once the person arranges a diagram, keep all of it as they see it:
	 * every node is pinned, so a reload shows exactly the same picture.
	 */
	function pinAll() {
		arrangement.pin(Object.fromEntries(nodes.map((n) => [n.id, n.position])));
	}

	const boundsOf = (focus?: Focus, labelsOnly = false) =>
		drawingBounds(nodes, edges, drawnBoundaries, focus, labelsOnly);

	/**
	 * Whether the drawing has been placed once. Until then it is hidden: the
	 * first place is set at once, rather than sliding there from where Svelte
	 * Flow's own fit put it.
	 */
	let placed = $state(false);

	/** Where the last fit put the drawing (null while it slides there). */
	let fittedAt: Viewport | null = null;
	let fitting: Viewport | null = null;
	/** Whether someone has zoomed or panned since. */
	function movedSinceFit(): boolean {
		const at = flow?.getViewport();
		return (
			!!at &&
			!!fittedAt &&
			(Math.abs(at.zoom - fittedAt.zoom) > 0.001 ||
				Math.abs(at.x - fittedAt.x) > 1 ||
				Math.abs(at.y - fittedAt.y) > 1)
		);
	}

	function fit(focus?: Focus) {
		requestAnimationFrame(() =>
			requestAnimationFrame(() => {
				const bounds = boundsOf();
				const duration = reducedMotion || !placed ? 0 : 280;
				placed = true;
				if (!flow || !bounds || !host) return void flow?.fitView({ ...FIT, duration });
				// The toolbar (and the frame's title, when it is below it) cover the canvas's
				// top: fit the diagram into the room beneath them.
				const top = toolbarHeight + (frameTitle && frameBelow ? 44 : 12);
				const viewport = viewportFor(
					bounds,
					{ width: host.clientWidth, height: host.clientHeight, top },
					focus ? boundsOf(focus) : null,
					focus ? boundsOf(focus, true) : null,
					firstBox(
						nodes.map((n) => ({ ...n.position, width: n.width ?? 0, height: n.height ?? 0 }))
					)
				);
				fittedAt = null;
				const target = (fitting = viewport);
				void flow.setViewport(viewport, { duration }).then(() => {
					if (fitting === target) fittedAt = target;
				});
			})
		);
	}

	/** The nodes and lines last drawn, to tell a new state or line from a changed label. */
	let lastShape: Shape | null = null;

	/** The texts the diagram was last drawn from. */
	let drawnTexts: string[] = [];

	/** The files the drawn elements are written in (null before the first drawing). */
	let drawnFiles = $state.raw<string[] | null>(null);
	/**
	 * A structure diagram of a product with configurations can show one of them
	 * (`docs/variants.md`): its chosen variants instead of the model as written.
	 */
	const offersConfiguration = $derived(
		(view === 'general' || view === 'interconnection') &&
			changesDrawing(workspace.variability, drawnFiles)
	);
	const configuration = $derived(
		offersConfiguration ? chosenConfiguration(workspace.variability, ui.configuration) : null
	);

	/** Nodes that stand for no element: a machine's start and end, a flow's control nodes. */
	const PSEUDO = new Set(['initial_state', 'final_state', 'fork', 'join', 'decision']);

	/** While text is typed, only the newest is worked out. */
	const newest = latestOnly();
	async function refresh(tidy = false) {
		let relayout = tidy;
		const current = ++generation;
		try {
			// A configuration shown is the model worked out with its choices: nothing on it is edited.
			const configured = untrack(() => configuration);
			const files = withConfiguration(workspace.sourceFiles(), configured?.qualifiedName ?? null);
			const hidden = untrack(() => shown.hidden);
			const added = untrack(() => shown.added);
			const full = await engine.diagram(view, files, scope, added.length ? added : undefined);
			if (current !== generation) return;
			drawnFiles = [...new Set(full.nodes.flatMap((n) => (n.element ? [n.element.file] : [])))];
			const graph = withoutHidden(full, hidden);
			hiddenHere = full.nodes
				.filter((n) => hidden.includes(n.id))
				.map((n) => ({
					id: n.id,
					label: n.label || n.id,
					key: n.element ? `${n.element.file}@${n.element.start_byte}` : null
				}));
			// Laying out thousands of boxes takes the page minutes and draws nothing readable.
			if (graph.nodes.length > MAX_NODES) {
				nodes = [];
				edges = [];
				frameTitle = graph.title;
				message = `This view has ${graph.nodes.length} elements, too many to draw at once (at most ${MAX_NODES}). Narrow it: expose less in the view, or open the diagram of a package or a part inside it.`;
				status = 'too-large';
				return;
			}
			canLane = view === 'actions' && hasLanes(graph);
			const inLanes = canLane && untrack(() => !!shown.lanes);
			// Turned on or off: another drawing, shown whole.
			if (inLanes !== lanes.length > 0) relayout = true;
			const direction = inLanes ? 'DOWN' : directionOf(graph, view);
			const hadNodes = nodes.length > 0;
			const previous = new Map(nodes.map((n) => [n.id, n]));
			// Lanes lay every step out; the places set by hand are for the plain drawing.
			const stored = tidy || inLanes ? {} : { ...arrangement.pinned() };
			// A state machine or flow nobody has arranged by hand is laid out afresh as it
			// grows, so each new state or line lands where the layout reads best.
			// Only when what is drawn changed: a new label alone moves nothing.
			const shape = shapeOf(graph);
			const settle =
				(behavior || useCaseView) && !Object.keys(stored).length && !sameShape(lastShape, shape);
			const focus = addedTo(lastShape, shape);
			lastShape = shape;
			const sizes = new Map(graph.nodes.map((n) => [n.id, nodeSize(n, view)]));

			// A renamed element keeps its place.
			const renamed = relayout
				? null
				: renamedNode(
						[...previous.keys()],
						graph.nodes.map((n) => n.id)
					);
			// eslint-disable-next-line svelte/prefer-svelte-reactivity -- local, not state
			const before = new Map<string, XY>(
				relayout || settle || inLanes ? [] : [...previous].map(([id, n]) => [id, n.position])
			);
			if (renamed) {
				const [from, to] = renamed;
				const was = previous.get(from)?.position;
				if (was && !settle) before.set(to, was);
				if (stored[from]) {
					stored[to] = stored[from];
					arrangement.pin({ [to]: { x: stored[from][0], y: stored[from][1] } }, [from]);
				}
			}

			if (pendingPlace && pendingPlace.until < Date.now()) pendingPlace = null;
			if (inLanes) pendingPlace = null;
			const { name: adding, at } = pendingPlace ?? {};
			const { fixed, dropped } = keptPlaces(
				graph,
				sizes,
				stored,
				before,
				at && hadNodes ? { is: (id) => nameOf(id) === adding, at } : null
			);
			// Laid out every time, also when every node has its place: edges between
			// nodes that are still where ELK put them follow its routes.
			const plain = await autoLayout(graph, direction, view);
			if (current !== generation) return;
			const laned = inLanes ? laneLayout(graph, plain) : null;
			const auto = laned ?? plain;
			const places = allPlaces(graph, auto, fixed);
			const byKey = new Map(workspace.elements.map((e) => [e.key, e]));
			nodes = drawnNodes({
				graph,
				view,
				direction,
				sizes,
				places,
				elementOf: (node) => {
					// The engine says where the element is declared; ids are only names.
					const declared = node.element
						? byKey.get(`${node.element.file}@${node.element.start_byte}`)
						: undefined;
					return (
						declared ??
						(node.element || !PSEUDO.has(node.kind)
							? resolveNode(node.id, node.is_definition, scope, workspace.elements, owners)
							: undefined)
					);
				},
				editable: (element) => !configured && !isLibrary(element),
				selectedKey: untrack(() => selected?.key),
				selected: new Set([...previous.values()].flatMap((n) => (n.selected ? [n.id] : []))),
				markOf: (id) => untrack(() => reviewMarks.markOf(id))
			});
			edges = drawnEdges(graph, view, auto, !configured);
			frameTitle = graph.title;
			frames = useCaseView ? graph.subgraphs : [];
			lanes = laned?.lanes ?? [];
			status = 'ready';
			drawnTexts = files.map((f) => f.text);

			if (dropped) {
				pendingPlace = null;
				const p = places.get(dropped)!;
				if (Object.keys(stored).length) arrangement.pin({ [dropped]: p });
				else pinAll();
			}
			if (!hadNodes || relayout) fit();
			else if (settle) fit(focus);
			if (addedCheck && current > addedCheck.after) {
				const drawnKeys = new Set(
					graph.nodes.flatMap((n) =>
						n.element ? [`${n.element.file}@${n.element.start_byte}`] : []
					)
				);
				const missing = addedCheck.keys.filter((k) => !drawnKeys.has(k)).length;
				addedCheck = null;
				if (missing)
					toasts.show(
						missing === 1
							? 'One of them is not drawn: this view’s filter leaves it out.'
							: `${missing} of them are not drawn: this view’s filter leaves them out.`
					);
			}
		} catch (error) {
			if (current !== generation) return;
			status = 'error';
			message = error instanceof Error ? error.message : String(error);
		}
	}

	// Fit the drawing again when the pane changes size a lot (layout switch,
	// window resize), so it never sits tiny in a corner. A zoom someone chose stays.
	$effect(() => {
		let width = 0;
		let resizeTimer: ReturnType<typeof setTimeout> | undefined;
		const observer = new ResizeObserver(([entry]) => {
			const next = entry?.contentRect.width ?? 0;
			hostWidth = next;
			if (width && Math.abs(next - width) / width > 0.2) {
				clearTimeout(resizeTimer);
				resizeTimer = setTimeout(() => movedSinceFit() || fit(), 120);
			}
			width = next;
		});
		observer.observe(host);
		return () => {
			observer.disconnect();
			clearTimeout(resizeTimer);
		};
	});

	// Redraw shortly after the model text changes (not after layout-only writes).
	let lastTexts: string[] | null = null;
	$effect(() => {
		const texts = workspace.modelPaths.map((p) => workspace.files[p] ?? '');
		void view;
		void scope;
		const same =
			lastTexts !== null &&
			lastTexts.length === texts.length &&
			lastTexts.every((t, i) => t === texts[i]);
		if (same) return;
		lastTexts = texts;
		const delay = untrack(() => nodes.length) ? 300 : 0;
		clearTimeout(timer);
		timer = setTimeout(() => void newest(() => refresh()), delay);
	});
	// Not on every run above: a write to another file (the layout) in the meantime
	// would cancel the redraw the model text asked for.
	$effect(() => () => clearTimeout(timer));

	// Redraw when another configuration is chosen.
	let lastConfiguration: string | null | undefined;
	$effect(() => {
		const name = configuration?.qualifiedName ?? null;
		if (lastConfiguration !== undefined && lastConfiguration !== name) {
			clearTimeout(timer);
			timer = setTimeout(() => void newest(() => refresh()), 0);
		}
		lastConfiguration = name;
	});

	// Redraw when what the diagram hides or adds changes (also by undo).
	let lastShown: string | null = null;
	$effect(() => {
		const key = JSON.stringify([layoutKey, shown]);
		if (lastShown === null || lastShown === key) {
			lastShown = key;
			return;
		}
		lastShown = key;
		clearTimeout(timer);
		timer = setTimeout(() => void newest(() => refresh()), 0);
	});

	// Reflect the selection without relaying out.
	$effect(() => {
		const key = selected?.key;
		const current = untrack(() => nodes);
		const isSelected = (n: Node<SysmlNodeData>) => !!key && n.data.elementKey === key;
		if (current.every((n) => n.data.selected === isSelected(n))) return;
		nodes = current.map((n) =>
			n.data.selected === isSelected(n) ? n : { ...n, data: { ...n.data, selected: isSelected(n) } }
		);
	});

	// Review mode: mark what is new or changed, without relaying out.
	$effect(() => {
		const markOf = (n: Node<SysmlNodeData>) => reviewMarks.markOf(n.data.elementId);
		void reviewMarks.shown;
		void reviewMarks.byId;
		const current = untrack(() => nodes);
		if (current.every((n) => (n.data.review ?? null) === markOf(n))) return;
		nodes = current.map((n) => {
			const mark = markOf(n);
			return (n.data.review ?? null) === mark
				? n
				: { ...n, data: { ...n.data, review: mark }, ariaLabel: ariaOf(n.data.node, mark) };
		});
	});
	/** Removed elements this diagram would have shown: listed, since they can't be drawn. */
	const removedHere = $derived.by(() => {
		if (!reviewMarks.shown) return [];
		const drawn = new Set(nodes.map((n) => n.data.name).filter(Boolean));
		return reviewMarks.removed.filter(
			(r) =>
				(r.owner && drawn.has(r.owner)) || (!!scope && r.qualifiedName.startsWith(`${scope}::`))
		);
	});
	const markedHere = $derived(nodes.some((n) => n.data.review));

	// Select an element "Add" just created, once the model has read it.
	$effect(() => {
		const want = pendingSelect;
		if (!want) return;
		const found = workspace.elements.find(
			(e) => e.name === want.name && owners.get(e.key)?.name === want.owner
		);
		if (found) {
			pendingSelect = null;
			ui.select(found.key, 'diagram');
		}
	});

	// ---- Geometry helpers ----

	/** A client point as a position inside the canvas, kept clear of its edges. */
	function inCanvas(point: XY, width = 0, height = 0): XY {
		const rect = host.getBoundingClientRect();
		return {
			x: Math.max(8, Math.min(point.x - rect.left, rect.width - width - 8)),
			y: Math.max(8, Math.min(point.y - rect.top, rect.height - height - 8))
		};
	}

	function nodeElement(id: string): HTMLElement | null {
		return host.querySelector<HTMLElement>(`.svelte-flow__node[data-id="${CSS.escape(id)}"]`);
	}

	/** A point just below a node's bottom-left corner, in client coordinates. */
	function underNode(id: string): XY {
		const rect = nodeElement(id)?.getBoundingClientRect();
		if (!rect) {
			const h = host.getBoundingClientRect();
			return { x: h.left + h.width / 2, y: h.top + h.height / 3 };
		}
		return { x: rect.left, y: rect.bottom + 6 };
	}

	function nodeIdAt(point: XY): string | null {
		for (const el of document.elementsFromPoint(point.x, point.y)) {
			const node = el.closest<HTMLElement>('.svelte-flow__node');
			if (node && host.contains(node)) return node.dataset.id ?? null;
		}
		return null;
	}

	function pointOf(event: MouseEvent | TouchEvent): XY {
		if ('changedTouches' in event && event.changedTouches.length) {
			const t = event.changedTouches[0]!;
			return { x: t.clientX, y: t.clientY };
		}
		const m = event as MouseEvent;
		return { x: m.clientX, y: m.clientY };
	}

	function focusNode(id: string | undefined) {
		if (id) requestAnimationFrame(() => nodeElement(id)?.focus({ preventScroll: true }));
	}

	// ---- Editing: relationships, transitions and successions ----

	const checkSyntax = $derived(syntaxCheck(engine));

	/** Phones: forms are bottom sheets. */
	const narrow = $derived(hostWidth < 560);
	const formMode = $derived(narrow ? 'sheet' : 'popover');

	/** Where a form opens: beside the point, inside the canvas (a sheet ignores it). */
	function formAt(point: XY, width = 352, height = 440) {
		return narrow ? { x: 0, y: 0 } : inCanvas({ x: point.x + 12, y: point.y + 12 }, width, height);
	}

	/**
	 * Wait until the model describes the text as it is now, and the diagram
	 * draws it: right after an edit, the analysis (where each element is in
	 * the text) takes a moment, and a gesture planned on the old one would
	 * write in the wrong place.
	 */
	async function settle(): Promise<void> {
		await workspace.whenSettled();
		const now = workspace.sourceFiles().map((f) => f.text);
		if (drawnTexts.length !== now.length || drawnTexts.some((t, i) => t !== now[i])) {
			clearTimeout(timer);
			await refresh();
		}
	}

	const canvas: Canvas = {
		get view() {
			return view;
		},
		get behavior() {
			return behavior;
		},
		get workspace() {
			return workspace;
		},
		get ctx() {
			return ctx;
		},
		get nodes() {
			return nodes;
		},
		get edges() {
			return edges;
		},
		elementOf,
		formAt,
		underNode,
		focusNode,
		settle,
		apply: (plan) => applySteps(workspace, plan.label, plan.steps, checkSyntax)
	};
	const behaviors = new Behavior(canvas);
	const { fresh } = behaviors;
	const connecting = new Connecting(canvas, editing, behaviors);
	const connectTargets = $derived(
		editing.connectingFrom ? connecting.targets(editing.connectingFrom) : []
	);

	/** A step dropped in another lane is given to that part; anything else goes back to its place. */
	async function droppedInLane(moved: Node<SysmlNodeData>[]) {
		const [node] = moved;
		const middle = node && moved.length === 1 ? node.position.x + (node.width ?? 0) / 2 : null;
		const lane = lanes.find((l) => middle !== null && middle >= l.x && middle < l.x + l.width);
		const step = node && elementOf(node.id);
		if (lane && step && !isLibrary(step) && isStepOf(step)) {
			const by = node.data.node.performer;
			const from = by ? `${NOBODY}${by.file}@${by.start_byte}` : NOBODY;
			const to = workspace.elements.find((e) => `${NOBODY}${e.key}` === lane.id);
			if (lane.id !== from && (to || lane.id === NOBODY))
				await behaviors.reallocate(node.id, to ?? null);
		}
		await refresh();
	}
	/** A step a part can do: not a control node. */
	const isStepOf = (e: ModelElement) => isFlowNode(e) && !(e.kind in CONTROL_WORDS);

	function startConnect(id: string) {
		menu = null;
		connecting.start(id);
	}

	/** The Add form's plan for a state, a value, an action or a control node. */
	function planAdd({ owner, clause }: AddPlace, choice: BehaviorAddChoice): Plan | string {
		const o = fresh(owner);
		if (isStepKind(choice.kind))
			return planAddStep(o, choice.kind, choice.name, choice.step, choice.start, ctx, clause);
		switch (choice.kind) {
			case 'state':
				return planAddState(o, choice.name, choice.start, ctx);
			case 'value':
				return planAddValue(o, choice.name, choice.type, choice.value, ctx);
			default:
				return planAddFlowNode(o, choice.kind, choice.name, choice.start, ctx, { clause });
		}
	}

	/** Add a state or a step, placed where the person last clicked, else beside the selection. */
	async function addBehavior(
		plan: Plan,
		choice: BehaviorAddChoice,
		{ owner: o }: AddPlace
	): Promise<string | null> {
		const error = await applySteps(workspace, plan.label, plan.steps, checkSyntax);
		if (error) return error;
		popover = null;
		addInside = null;
		const arranged = arrangement.byHand;
		if (choice.kind !== 'value' && (lastClick || arranged)) {
			const name = formatName(choice.name);
			const near = selectedNode ? nodeElement(selectedNode.id)?.getBoundingClientRect() : null;
			const rect = host.getBoundingClientRect();
			const at =
				lastClick ??
				flow?.screenToFlowPosition(
					near
						? { x: near.right + 120, y: near.top + near.height / 2 }
						: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
				);
			if (at) pendingPlace = { name, at, until: Date.now() + 8000 };
		}
		if (choice.kind !== 'value') pendingSelect = { name: formatName(choice.name), owner: o.name };
		lastClick = null;
		return null;
	}

	/** The Add form, for something that goes inside a state or a step (`place`: see `addPlaces`). */
	function openAddInside(element: ModelElement, place: string) {
		menu = null;
		ui.select(element.key, 'diagram');
		addInside = place;
		lastClick = null;
		popover = 'add';
	}

	// ---- Menus, rename, delete ----

	function openNodeMenu(id: string, point?: XY) {
		const element = elementOf(id);
		const node = nodes.find((n) => n.id === id);
		if (!node) return;
		const items: MenuItem[] = [];
		const own = element && !isLibrary(element);
		const unnamed = unnamedStep(id);
		const branch = element ? undefined : branchAt(id);
		if (own && behavior && view === 'states' && isState(element)) {
			const region = owners.get(element.key);
			items.push({
				label: 'Add transition from here',
				icon: Spline,
				shortcut: 'C',
				run: () => startConnect(id)
			});
			if (region && startOf(region, ctx) !== element.name)
				items.push({
					label: 'Starts here',
					icon: CircleDot,
					run: behaviors.onSettled(id, (e) => planSetStart(e, ctx))
				});
			items.push(
				{ label: 'What it does…', icon: ListTodo, run: () => void behaviors.openState(id, point) },
				{
					label: 'Add a state inside',
					icon: Plus,
					run: () => openAddInside(element, element.key)
				},
				{ label: 'Rename', icon: Pencil, shortcut: 'F2', run: () => editing.startRename(id) }
			);
		} else if (own && behavior && view === 'actions' && isFlowNode(element)) {
			if (readStep(element, ctx))
				items.push({
					label: 'What it does…',
					icon: ListTodo,
					run: () => void behaviors.openStep(id, point)
				});
			items.push({
				label: element.kind === 'decision_node' ? 'Add a branch from here' : 'Add what comes next',
				icon: ArrowRight,
				shortcut: 'C',
				run: () => startConnect(id)
			});
			// A flow can start at an action or a fork, and end after an action, a merge or a join.
			const control = element.kind in CONTROL_WORDS;
			if (!control || element.kind === 'fork_node')
				items.push({
					label: 'Starts here',
					icon: CircleDot,
					run: behaviors.onSettled(id, (e) => planSuccession('start', e, null, ctx))
				});
			if (!control || element.kind === 'merge_node' || element.kind === 'join_node')
				items.push({
					label: 'Ends here',
					icon: CircleStop,
					run: behaviors.onSettled(id, (e) => planSuccession(e, 'done', null, ctx))
				});
			if (isStepOf(element))
				items.push({
					label: 'Who does it…',
					icon: UserRound,
					run: () => void behaviors.openPerformer(id, point)
				});
			const inside = insidePlace(element, ctx);
			if (inside)
				items.push({
					label: 'Add a step inside',
					icon: Plus,
					run: () => openAddInside(element, inside)
				});
			items.push({
				label: 'Rename',
				icon: Pencil,
				shortcut: 'F2',
				run: () => editing.startRename(id)
			});
		} else if (branch) {
			items.push({
				label: 'Add a step here',
				icon: Plus,
				run: () => openAddInside(branch.of, branch.place)
			});
		} else if (unnamed) {
			items.push(
				{
					label: 'Give it a name',
					detail: 'So lines can be drawn to it',
					icon: Pencil,
					shortcut: 'F2',
					run: () => editing.startRename(id)
				},
				{ label: 'Show in text', icon: FileCode, run: () => showAt(unnamed) }
			);
		} else if (own) {
			if (canOwnMembers(element.kind, element.isDefinition) && !configuration)
				items.push({
					label: 'Add inside…',
					icon: Plus,
					run: () => ui.add({ owner: element.key })
				});
			if (isUsable(element))
				items.push({
					label: 'Use in…',
					icon: PackagePlus,
					run: () => ui.add({ use: element.key })
				});
			items.push(
				{ label: 'Rename', icon: Pencil, shortcut: 'F2', run: () => editing.startRename(id) },
				{ label: 'Connect…', icon: Cable, shortcut: 'C', run: () => startConnect(id) }
			);
		}
		// A state machine or action drawn here opens as its own diagram, where it is built.
		const machineOrFlow =
			element &&
			(element.kind === 'exhibit' ||
				(element.isDefinition && ['state', 'action', 'occurrence'].includes(element.kind)));
		if (element && !behavior && machineOrFlow) {
			const [diagramView, label] =
				element.kind === 'action'
					? (['actions', 'Open its action flow'] as const)
					: element.kind === 'occurrence'
						? (['sequence', 'Open its sequence diagram'] as const)
						: (['states', 'Open its state diagram'] as const);
			items.push({
				label,
				icon: Network,
				run: () =>
					ui.open({
						kind: 'diagram',
						view: diagramView,
						scope: qualifiedName(element, owners),
						title: element.label
					})
			});
		}
		if (element) {
			items.push({ label: 'Show in text', icon: FileCode, run: () => showInText(element) });
		}
		if ((view === 'general' || view === 'interconnection') && element?.id) {
			items.push({
				label: 'Add connected elements…',
				detail:
					view === 'general'
						? 'What it refers to, or what refers to it'
						: 'The parts beside it that it connects to',
				icon: Waypoints,
				run: () => void askAddConnected(id, point)
			});
		}
		if (element && !isLibrary(element)) {
			items.push({
				label: 'Duplicate',
				icon: CopyPlus,
				shortcut: isMac ? '⌘D' : 'Ctrl+D',
				run: () => void duplicateNode(id)
			});
			items.push({
				label: 'Move to…',
				icon: FolderInput,
				run: () => (ui.elementRequest = { kind: 'move', key: element.key })
			});
		}
		items.push({
			label: 'Remove from diagram',
			detail: 'It stays in the model',
			icon: EyeOff,
			shortcut: 'H',
			run: () => void removeFromDiagram(id)
		});
		if (element && !isLibrary(element)) {
			items.push({
				label: 'Delete from model…',
				detail: 'Takes it out of the text',
				icon: Trash2,
				shortcut: 'Del',
				danger: true,
				run: () => askDeleteNode(id)
			});
		}
		const at = inCanvas(point ?? underNode(id), 236, 48 + items.length * 48);
		menu = { title: node.data.node.label, items, ...at, focus: id };
	}

	function openEdgeMenu(edge: Edge<SysmlEdgeData>, point: XY) {
		const at = inCanvas(point, 220, 130);
		const items: MenuItem[] = [];
		if (edge.data?.editable)
			items.push({
				label: view === 'states' ? 'Change when, only if, then do…' : 'Change the condition…',
				icon: Pencil,
				run: () => void behaviors.edit(edge.id, point)
			});
		items.push({
			label: behavior ? 'Delete' : 'Delete relationship',
			icon: Unlink,
			danger: true,
			run: () => askDeleteEdge(edge)
		});
		menu = { title: edge.ariaLabel ?? 'Relationship', items, ...at };
	}

	function showInText(element: ModelElement) {
		ui.open({ kind: 'file', path: element.file });
		ui.select(element.key, 'diagram');
	}

	/** Show where a step without a name of its own is written: its line. */
	function showAt(at: { file: string; start_byte: number }) {
		const text = ctx.textOf(at.file) ?? '';
		const from = byteToUtf16(text, at.start_byte);
		ui.revealText(at.file, from, lineEnd(text, from));
	}

	function startRenameSelected() {
		if (selectedNode?.data.editable) {
			editing.startRename(selectedNode.id);
			return;
		}
		popover = popover === 'rename' ? null : 'rename';
	}

	function askDeleteNode(id: string) {
		const element = elementOf(id);
		if (!element || isLibrary(element)) return;
		if (behavior && (isState(element) || isFlowNode(element))) {
			// The transitions or successions to and from it go too, so nothing points at nothing.
			const plan = planRemoveNode(element, behaviors.linesAt(id), ctx);
			if (typeof plan === 'string') {
				toasts.show(plan);
				return;
			}
			menu = null;
			confirm = {
				title: `Delete ${element.label}?`,
				detail: `${plan.label}.`,
				statement: plan.statement,
				action: 'Delete',
				run: async () => {
					await settle();
					const now = elementOf(id);
					const again = now
						? planRemoveNode(now, behaviors.linesAt(id), ctx)
						: `${element.label} is gone.`;
					return typeof again === 'string'
						? again
						: applySteps(workspace, again.label, again.steps, checkSyntax);
				},
				focus: id
			};
			return;
		}
		askDeleteElement(element, id);
	}

	function askDeleteElement(element: ModelElement, focus?: string) {
		menu = null;
		confirm = {
			title: `Delete ${element.label} from the model?`,
			detail: `Its text is removed from ${element.file}, so it leaves every diagram and table.`,
			impact: 'Checking what uses it…',
			action: 'Delete',
			run: () => deleteElement(workspace, element),
			focus
		};
		void deleteImpact(workspace, element).then((impact) => {
			if (confirm?.title === `Delete ${element.label} from the model?`) confirm.impact = impact;
		});
	}

	/**
	 * Take a node off this diagram, never out of the model: a saved view loses
	 * the `expose` line that names it (when another still shows it, or it has
	 * none of its own, it is hidden); any other diagram hides it. One undoable step.
	 */
	async function removeFromDiagram(id: string) {
		menu = null;
		const node = nodes.find((n) => n.id === id);
		if (!node) return;
		const element = elementOf(id);
		const name = node.data.node.label || id;
		const unexposed =
			savedView && element && !isLibrary(savedView)
				? planUnexpose(savedView, element, ctx)
				: { steps: [], removed: [], stillShown: true };
		// An element added to this diagram goes off its list rather than being hidden.
		const plain = (q: string) => q.replace(/'/g, '');
		const wasAdded =
			!savedView && element
				? shown.added.filter((q) => plain(q) === plain(qualifiedName(element, owners)))
				: [];
		const label =
			unexposed.steps.length || wasAdded.length
				? `Removed ${name} from this ${savedView ? 'view' : 'diagram'} (it stays in the model)`
				: `Hid ${name} on this diagram (it stays in the model)`;
		const error = await undoable(workspace, label, async (workspace) => {
			if (unexposed.steps.length) {
				const refused = await applySteps(workspace, label, unexposed.steps, checkSyntax);
				if (refused) return refused;
			}
			if (wasAdded.length)
				return arrangement.show(workspace, {
					added: shown.added.filter((q) => !wasAdded.includes(q))
				});
			if (unexposed.stillShown)
				return arrangement.show(workspace, { hidden: [...shown.hidden, id] });
			return null;
		});
		if (error) toasts.show(error, { tone: 'error' });
		else host.focus({ preventScroll: true });
	}

	// ---- Adding what an element is connected to ----

	/** The "Add connected elements" choice open for a node. */
	let connected = $state<{
		id: string;
		name: string;
		list: NeighbourElement[];
		x: number;
		y: number;
	} | null>(null);
	/** Elements just added, to say which the diagram does not draw (a saved view's filter). */
	let addedCheck: { keys: string[]; after: number } | null = null;

	async function askAddConnected(id: string, point?: XY) {
		menu = null;
		const element = elementOf(id);
		if (!element?.id) return;
		const at = formAt(point ?? underNode(id));
		const related = await engine.related(workspace.sourceFiles(), element.id);
		const drawn = new Set(nodes.flatMap((n) => (n.data.elementKey ? [n.data.elementKey] : [])));
		const list =
			view === 'interconnection'
				? wiredNeighbours(related, workspace.elements, drawn, hiddenHere)
				: neighbours(related, workspace.elements, drawn);
		if (!list.length) {
			toasts.show(`Everything connected to ${element.label} is on this diagram already.`);
			return;
		}
		connected = { id, name: element.label, list, ...at };
	}

	function closeConnected() {
		const back = connected?.id;
		connected = null;
		focusNode(back);
	}

	async function addConnected(direction: 'out' | 'in' | 'both'): Promise<string | null> {
		if (!connected) return null;
		const error = await showHere(chooseNeighbours(connected.list, direction));
		if (!error) closeConnected();
		return error;
	}

	/** What Add wrote goes where the canvas was clicked, else in the middle, and is selected. */
	function placeAdded(name: string, target: ModelElement) {
		popover = null;
		const rect = host.getBoundingClientRect();
		const at =
			lastClick ??
			flow?.screenToFlowPosition({
				x: rect.left + rect.width / 2,
				y: rect.top + rect.height / 2
			});
		if (at) pendingPlace = { name: formatName(name), at, until: Date.now() + 8000 };
		pendingSelect = { name: formatName(name), owner: target.name };
		lastClick = null;
	}

	/** The usages drawn as boxes of their own when added to a diagram. */
	const BOXES: ReadonlySet<string> = new Set([
		'part',
		'item',
		'occurrence',
		'requirement',
		'concern',
		'action',
		'state',
		'use case',
		'verification',
		'analysis',
		'constraint'
	]);

	/** Whether an element of the project that is not on this diagram can be put on it. */
	function canShowHere(element: ModelElement): boolean {
		if (isLibrary(element) || element.kind === 'package') return false;
		// What a box lists in itself has none of its own.
		if (!element.isDefinition && !BOXES.has(element.kind)) return false;
		if (nodes.some((n) => n.data.elementKey === element.key)) return false;
		// An interconnection view draws one element's parts: only a hidden one can come back.
		return view === 'general' || hiddenHere.some((h) => h.key === element.key);
	}

	/**
	 * Put elements on the diagram, as one undoable step: a saved view gets an
	 * `expose` line for each; another diagram adds them in the layout file.
	 * Hidden ones are shown again. ELK places them.
	 */
	async function showHere(
		chosen: { element: ModelElement; qualified: string }[]
	): Promise<string | null> {
		const keys = new Set(chosen.map((n) => n.element.key));
		const unhide = hiddenHere.filter((h) => h.key && keys.has(h.key));
		const rest = chosen.filter((n) => !unhide.some((h) => h.key === n.element.key));
		const exposed = savedView
			? planExpose(
					savedView,
					rest.map((n) => n.element),
					ctx
				)
			: null;
		const label =
			chosen.length === 1
				? `Added ${chosen[0]!.element.label} to this diagram`
				: `Added ${chosen.length} connected elements to this diagram`;
		const after = generation;
		const error = await undoable(workspace, label, async (workspace) => {
			if (exposed) {
				const refused = await applySteps(workspace, label, exposed.steps, checkSyntax);
				if (refused) return refused;
			}
			if (savedView && !unhide.length) return null;
			return arrangement.show(workspace, {
				hidden: shown.hidden.filter((h) => !unhide.some((u) => u.id === h)),
				added: savedView ? shown.added : [...shown.added, ...rest.map((n) => n.qualified)]
			});
		});
		if (error) return error;
		if (savedView) addedCheck = { keys: [...keys], after };
		return null;
	}

	/** Copy a node's element under a free name, placed beside it and selected. */
	async function duplicateNode(id: string) {
		menu = null;
		const element = elementOf(id);
		const node = nodes.find((n) => n.id === id);
		if (!element || !node || isLibrary(element)) return;
		const planned = planDuplicate(element, ctx);
		if (typeof planned !== 'string') {
			const { x, y } = node.position;
			pendingPlace = {
				name: formatName(planned.name),
				at: { x: x + (node.width ?? 0) / 2 + 48, y: y + (node.height ?? 0) / 2 + 48 },
				until: Date.now() + 8000
			};
		}
		const { error, copy } = await duplicateElement(workspace, element, checkSyntax);
		if (error) {
			pendingPlace = null;
			toasts.show(error, { tone: 'error' });
		} else if (copy) ui.select(copy.key, 'diagram');
	}

	// ---- View as: a saved view shown as another kind of view ----

	const viewInfo = $derived(
		viewName
			? workspace.views.find((v) => v.name === viewName && v.isUsage && !v.builtin)
			: undefined
	);
	/** The saved view's own element, whose type "View as" changes. */
	const viewUsage = $derived(
		viewInfo
			? workspace.elements.find(
					(e) =>
						e.kind === 'view' &&
						!e.isDefinition &&
						e.file === viewInfo.file &&
						e.name === viewInfo.name
				)
			: undefined
	);
	const viewAs = $derived.by(() => {
		if (!viewInfo || !viewUsage) return [];
		const exposes = viewInfo.exposes ?? [];
		// The element it exposes: by the name it is written with, qualified as far as it is.
		const target = `::${(exposes[0] ?? '').replace(/::\*\*?$/, '').replace(/'/g, '')}`;
		const name = exposes[0] ? exposedName(exposes[0]) : null;
		const exposed = name
			? workspace.elements.find(
					(e) =>
						e.label === name &&
						!isLibrary(e) &&
						`::${qualifiedName(e, owners).replace(/'/g, '')}`.endsWith(target)
				)
			: undefined;
		const current = (viewInfo.standard ?? viewInfo.definition)?.split('::').pop();
		return viewAsChoices(current, exposes, exposed);
	});

	function openViewAs(point: XY) {
		const items: MenuItem[] = viewAs.map((choice) => ({
			label: choice.label,
			detail: choice.detail,
			icon: Shapes,
			run: () => void showViewAs(choice.name)
		}));
		const at = inCanvas({ x: point.x - 236, y: point.y }, 236, 48 + items.length * 52);
		menu = { title: `Show ${viewInfo?.name ?? 'this view'} as`, items, ...at };
	}

	/**
	 * Change the saved view's type in place, as one undoable step; its
	 * positions and hidden elements go with it to the new kind of diagram.
	 */
	async function showViewAs(to: StandardView) {
		if (!viewInfo || !viewUsage) return;
		const plan = planViewAs(viewUsage, to, ctx);
		if (typeof plan === 'string') {
			toasts.show(plan, { tone: 'error' });
			return;
		}
		const next = presentationOf({ ...viewInfo, definition: to, standard: undefined });
		const nextKey = next.kind === 'diagram' ? diagramKey(next.view, next.scope) : null;
		const error = await undoable(workspace, plan.label, async (workspace) => {
			const refused = await applySteps(workspace, plan.label, plan.steps, checkSyntax);
			if (refused) return refused;
			return nextKey ? arrangement.copyTo(workspace, nextKey) : null;
		});
		if (error) toasts.show(error, { tone: 'error' });
	}

	/** Put hidden nodes back on this diagram (one undoable step). */
	async function showAgain(ids: string[] | 'all') {
		const names = hiddenHere.filter((h) => ids === 'all' || ids.includes(h.id)).map((h) => h.label);
		const label =
			names.length === 1
				? `Showed ${names[0]} again on this diagram`
				: `Showed ${names.length} hidden elements again on this diagram`;
		const error = await undoable(workspace, label, async (workspace) =>
			arrangement.show(workspace, {
				hidden: ids === 'all' ? [] : shown.hidden.filter((h) => !ids.includes(h))
			})
		);
		if (error) toasts.show(error, { tone: 'error' });
	}

	function askDeleteEdge(edge: Edge<SysmlEdgeData>) {
		menu = null;
		const written = edge.data?.element;
		if (behavior && written) {
			const label = (id: string) => nodes.find((n) => n.id === id)?.data.node.label || id;
			const fromKind = nodes.find((n) => n.id === edge.source)?.data.node.kind;
			const what =
				fromKind === 'initial_state'
					? `${label(edge.target)} is no longer where it starts`
					: view === 'states'
						? `Removed the transition from ${label(edge.source)} to ${label(edge.target)}`
						: `${label(edge.source)} no longer goes to ${label(edge.target) || 'done'}`;
			const plan = planRemoveEdge(written, what, ctx);
			if (typeof plan === 'string') {
				toasts.show(plan);
				return;
			}
			confirm = {
				title: view === 'states' ? 'Delete this transition?' : 'Delete this line?',
				detail: plan.label + '.',
				statement: plan.statement,
				action: 'Delete',
				run: async () => {
					const ref = refOf(edge);
					await settle();
					const now = behaviors.lineNow(ref)?.data?.element;
					const again = now
						? planRemoveEdge(now, what, ctx)
						: 'This line is no longer in the model.';
					return typeof again === 'string'
						? again
						: applySteps(workspace, again.label, again.steps, checkSyntax);
				}
			};
			return;
		}
		const planFor = (line: Edge<SysmlEdgeData>) => {
			const [from, to] = line.data?.reversed
				? [line.target, line.source]
				: [line.source, line.target];
			const source = elementOf(from);
			const target = elementOf(to);
			if (!source || !target || !line.data) return null;
			const { kind, label, element } = line.data;
			return planEdgeRemoval(kind, label, source, target, ctx, element);
		};
		const plan = planFor(edge);
		if (!plan) return;
		if (typeof plan === 'string') {
			toasts.show(plan);
			return;
		}
		confirm = {
			title: 'Remove this relationship?',
			detail: plan.label + '.',
			statement: plan.statement,
			action: 'Remove',
			run: async () => {
				const ref = refOf(edge);
				await settle();
				const now = behaviors.lineNow(ref);
				const again = (now && planFor(now)) ?? 'This line is no longer in the model.';
				if (typeof again === 'string') return again;
				// Only what was shown when asked: another line may join the same two by now.
				if (again.statement !== plan.statement) return 'This line has changed; try again.';
				return applySteps(workspace, again.label, again.steps, checkSyntax);
			}
		};
	}

	// ---- Export ----

	/** The whole drawing, for an SVG or PNG (the export code loads on first use). */
	async function exportDiagram() {
		const { collectDiagram } = await import('./export/collect.ts');
		return collectDiagram(host, frameTitle, view, nodes, edges, labels.positions, drawnBoundaries);
	}

	// ---- Toolbar ----

	const runTool: Tool[] = $derived.by(() => {
		if (runnable) {
			const { name, qualifiedName: machine } = runnable;
			const run = () => ui.open({ kind: 'emulator', machine: machine ?? name, title: name });
			const title = 'Run this state machine step by step';
			return [{ label: 'Run', icon: Play, title, run, strong: true }];
		}
		if (runnableFlow) {
			const { name, qualifiedName: action } = runnableFlow;
			const run = () => ui.open({ kind: 'flow', action: action ?? name, title: name });
			const title = 'Run this action flow step by step';
			return [{ label: 'Run', icon: Play, title, run, strong: true }];
		}
		return [];
	});
	/** What drawing a line is called here. */
	const lineTool = $derived(
		view === 'states'
			? {
					label: 'Transition',
					icon: Spline,
					title:
						'Draw a transition from the selected state (C). You can also drag from the dots around a state.'
				}
			: view === 'actions'
				? {
						label: 'Next step',
						icon: ArrowRight,
						title:
							'Draw what comes next after the selected step (C). You can also drag from the dots around a step.'
					}
				: {
						label: 'Connect',
						icon: Cable,
						title:
							'Draw a relationship from the selected element (C). You can also drag from the dots around a node.'
					}
	);
	const tools: (Tool | Snippet)[] = $derived([
		...runTool,
		{
			label: 'Add',
			icon: Plus,
			title: addOwner
				? `Add to ${addOwner.label}${lastClick ? ', where you last clicked' : ''}`
				: 'Select a package or definition first',
			run: () => (popover = popover === 'add' ? null : 'add'),
			disabled: !addOwner || !!configuration,
			expanded: popover === 'add'
		},
		{
			...lineTool,
			run: () => selectedNode && startConnect(selectedNode.id),
			disabled: !selectedNode?.data.editable,
			pressed: !!editing.connectingFrom
		},
		{
			label: 'Rename',
			icon: Pencil,
			familiar: true,
			title: 'Rename (F2, or double-click the name)',
			run: startRenameSelected,
			disabled: !selected || isLibrary(selected) || !!configuration,
			expanded: popover === 'rename'
		},
		{
			label: 'Delete',
			icon: Trash2,
			familiar: true,
			title: 'Delete (Delete key)',
			run: () => {
				if (!selected) return;
				if (behavior && selectedNode) askDeleteNode(selectedNode.id);
				else askDeleteElement(selected, selectedNode?.id);
			},
			disabled: !selected || isLibrary(selected) || !!configuration
		},
		...(offersConfiguration ? [configurationTool] : []),
		...(canLane
			? [
					{
						label: 'Lanes',
						icon: Columns3,
						title: 'A lane for each part, with the steps it does',
						run: () => {
							const refused = arrangement.show(workspace, { lanes: !shown.lanes });
							if (refused) toasts.show(refused, { tone: 'error' });
						},
						pressed: !!shown.lanes
					} satisfies Tool
				]
			: []),
		{
			label: 'Tidy up',
			icon: LayoutGrid,
			familiar: true,
			title: 'Lay the diagram out again and forget the positions you set',
			run: () => {
				if (!lanes.length) arrangement.pin(null);
				void refresh(true);
			}
		},
		...(viewAs.length
			? [
					{
						label: 'View as',
						icon: Shapes,
						title: 'Show this view as another kind of diagram',
						run: (e) => {
							const r = e.currentTarget.getBoundingClientRect();
							openViewAs({ x: r.right, y: r.bottom + 6 });
						},
						menu: true
					} satisfies Tool
				]
			: []),
		exportTool
	]);

	// ---- Input ----

	const isTyping = (event: Event) =>
		event.target instanceof HTMLElement &&
		!!event.target.closest('input, textarea, select, [contenteditable="true"]');

	function nodeIdIn(target: EventTarget | null): string | null {
		return (
			(target as HTMLElement | null)?.closest?.<HTMLElement>('.svelte-flow__node')?.dataset.id ??
			null
		);
	}

	function edgeIn(target: EventTarget | null): Edge<SysmlEdgeData> | undefined {
		const id = (target as Element | null)?.closest?.('.svelte-flow__edge')?.getAttribute('data-id');
		return id ? edges.find((e) => e.id === id) : undefined;
	}

	/** Before Svelte Flow sees the key: Enter renames a selected node, or picks a target. */
	function onkeydowncapture(event: KeyboardEvent) {
		if (isTyping(event)) return;
		const id = nodeIdIn(event.target);
		if (!id) return;
		const node = nodes.find((n) => n.id === id);
		const from = editing.connectingFrom;
		if (from && (event.key === 'Enter' || event.key === ' ') && id !== from) {
			event.preventDefault();
			event.stopPropagation();
			const target = connectTargets.find((t) => t.id === id);
			if (target) connecting.pick(target);
			else toasts.show(`Nothing to draw to ${node?.data.node.label ?? id}.`);
			return;
		}
		if (
			(event.key === 'F2' || (event.key === 'Enter' && node?.data.selected)) &&
			(node?.data.editable || (event.key === 'F2' && unnamedStep(id)))
		) {
			event.preventDefault();
			event.stopPropagation();
			editing.startRename(id);
			return;
		}
		if (event.key === 'Enter' || event.key === ' ') {
			const element = elementOf(id);
			if (element) ui.select(element.key, 'diagram');
		}
	}

	function onkeydown(event: KeyboardEvent) {
		if (isTyping(event) || event.defaultPrevented) return;
		const id = nodeIdIn(event.target) ?? selectedNode?.id ?? null;
		const plain = !event.metaKey && !event.ctrlKey && !event.altKey;
		if (event.key === 'Escape' && editing.connectingFrom) {
			event.preventDefault();
			connecting.cancel();
		} else if (event.key === 'Enter' && plain && edgeIn(event.target)?.data?.editable) {
			// A transition or a branch: Enter opens the form that changes it.
			event.preventDefault();
			const edge = edgeIn(event.target)!;
			void behaviors.edit(edge.id, underNode(edge.source));
		} else if ((event.key === 'Delete' || event.key === 'Backspace') && plain) {
			const edge = edgeIn(event.target) ?? edges.find((e) => e.selected);
			if (nodeIdIn(event.target) || (!edge && id)) {
				event.preventDefault();
				if (id) askDeleteNode(id);
			} else if (edge) {
				event.preventDefault();
				askDeleteEdge(edge);
			}
		} else if (event.key.toLowerCase() === 'c' && plain && !event.shiftKey && id) {
			event.preventDefault();
			startConnect(id);
		} else if (
			event.key.toLowerCase() === 'd' &&
			(isMac ? event.metaKey : event.ctrlKey) &&
			!event.altKey &&
			!event.shiftKey &&
			id
		) {
			// Before the browser's bookmark shortcut, and the workbench's own (for other panes).
			event.preventDefault();
			void duplicateNode(id);
		} else if (event.key.toLowerCase() === 'h' && plain && !event.shiftKey && id) {
			event.preventDefault();
			void removeFromDiagram(id);
		} else if ((event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) && id) {
			event.preventDefault();
			openNodeMenu(id);
		}
	}

	function onkeyup(event: KeyboardEvent) {
		// Nodes moved with the arrow keys keep their place too.
		if (!event.key.startsWith('Arrow') || !nodeIdIn(event.target)) return;
		const moved = nodes.filter((n) => n.selected);
		if (lanes.length) void refresh();
		else if (moved.length) pinAll();
	}

	// Long-press on touch: the node's actions, as a right-click would show.
	let press: { id: string; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null =
		null;
	function onpointerdowncapture(event: PointerEvent) {
		if (event.pointerType === 'mouse') return;
		const id = nodeIdIn(event.target);
		if (!id || isTyping(event)) return;
		const at = { x: event.clientX, y: event.clientY };
		press = {
			id,
			...at,
			timer: setTimeout(() => {
				press = null;
				navigator.vibrate?.(8);
				openNodeMenu(id, at);
			}, 520)
		};
	}
	function endPress(event: PointerEvent) {
		if (!press) return;
		if (
			event.type === 'pointermove' &&
			Math.hypot(event.clientX - press.x, event.clientY - press.y) < 10
		) {
			return;
		}
		clearTimeout(press.timer);
		press = null;
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
	class={['canvas', { unplaced: !placed }]}
	aria-label={label}
	role="region"
	tabindex="-1"
	bind:this={host}
	{onkeydowncapture}
	{onkeydown}
	{onkeyup}
	{onpointerdowncapture}
	onpointermove={endPress}
	onpointerup={endPress}
	onpointercancel={endPress}
>
	<EdgeMarkers />

	{#if status === 'error'}
		<p class="state" role="alert">This view could not be drawn: {message}</p>
	{:else if status === 'too-large'}
		<p class="state" role="status">{message}</p>
	{:else if status === 'ready' && nodes.length === 0 && hiddenHere.length}
		<div class="empty-diagram">
			<EmptyState
				title="Everything on this diagram is hidden."
				actions={[{ label: 'Show all', primary: true, run: () => void showAgain('all') }]}
			>
				The elements are still in the model; this diagram only leaves them out.
			</EmptyState>
		</div>
	{:else if status === 'ready' && nodes.length === 0 && popover !== 'add'}
		<div class="empty-diagram">
			<EmptyState
				title="Nothing to show in this view yet."
				actions={addOwner
					? [
							{
								label:
									view === 'states' ? 'Add a state' : view === 'actions' ? 'Add a step' : 'Add',
								primary: true,
								run: () => {
									popover = 'add';
								}
							},
							{ label: 'How diagrams work', run: () => ui.showHelp('text-diagrams-tables') }
						]
					: [{ label: 'How diagrams work', run: () => ui.showHelp('text-diagrams-tables') }]}
			>
				{#if view === 'states'}
					Add the states it can be in, then draw a transition from one to the next.
				{:else if view === 'actions'}
					Add the steps, then draw what comes next from each one.
				{:else if useCaseView}
					Add a use case, then the actors who take part in it: the diagram follows.
				{:else}
					Add a part, a requirement or a package here, or write it in the text: the diagram follows.
				{/if}
			</EmptyState>
		</div>
	{/if}

	<SvelteFlow
		bind:nodes
		bind:edges
		{nodeTypes}
		{edgeTypes}
		fitView
		fitViewOptions={FIT}
		minZoom={0.15}
		colorMode={theme.choice}
		class={editing.dragging || editing.connectingFrom ? 'connecting' : undefined}
		nodesConnectable
		connectionMode={ConnectionMode.Loose}
		connectionRadius={28}
		clickConnect={false}
		deleteKey={null}
		connectionLineStyle="stroke: var(--accent); stroke-width: 2; stroke-dasharray: 6 4;"
		ariaLabelConfig={{
			'node.a11yDescription.default':
				'Press Enter to select. Then Enter or F2 renames, C connects it to another element, H removes it from this diagram, Delete deletes it from the model, and Shift+F10 lists all actions.',
			'node.a11yDescription.keyboardDisabled':
				'Press Enter to select. Then Enter or F2 renames, C connects, H removes it from this diagram, Delete deletes it from the model, arrow keys move it.',
			'edge.a11yDescription.default':
				'Press Enter to select a relationship, then Delete to remove its statement.'
		}}
		onbeforeconnect={() => null}
		onconnectstart={() => {
			menu = null;
			editing.dragging = true;
		}}
		onconnectend={(event, state) => {
			editing.dragging = false;
			const from = state.fromNode?.id;
			const point = pointOf(event);
			const to = state.toNode?.id ?? nodeIdAt(point);
			if (from && to) connecting.drop(from, to, point);
		}}
		onnodeclick={({ node }) => {
			if (editing.connectingFrom) {
				if (node.id === editing.connectingFrom) return;
				const target = connectTargets.find((t) => t.id === node.id);
				if (target) connecting.pick(target);
				else toasts.show(`Nothing to draw to ${node.data.node.label}.`);
				return;
			}
			const element = elementOf(node.id);
			if (element) ui.select(element.key, 'diagram');
		}}
		onnodecontextmenu={({ node, event }) => {
			event.preventDefault();
			if (press) {
				clearTimeout(press.timer);
				press = null;
			}
			openNodeMenu(node.id, { x: event.clientX, y: event.clientY });
		}}
		onedgeclick={({ edge }) => {
			// A named transition shows in the inspector, where it can be changed too.
			const named = behaviors.elementOfLine((edge as Edge<SysmlEdgeData>).data?.element);
			if (behavior && named) ui.select(named.key, 'diagram');
		}}
		onedgecontextmenu={({ edge, event }) => {
			event.preventDefault();
			openEdgeMenu(edge as Edge<SysmlEdgeData>, { x: event.clientX, y: event.clientY });
		}}
		onnodedragstop={({ nodes: moved }) => {
			if (lanes.length) void droppedInLane(moved);
			else if (moved.length) pinAll();
		}}
		onpaneclick={({ event }) => {
			popover = null;
			menu = null;
			dismissed = selected?.key ?? null;
			if (flow) lastClick = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
		}}
	>
		<FlowBridge onready={(api) => (flow = api)} />
		<Background gap={20} />
		<Controls
			showLock={false}
			fitViewOptions={{
				maxZoom: FIT.maxZoom,
				padding: { top: `${toolbarHeight + 20}px`, x: 0.08, bottom: 0.08 }
			}}
		/>
		{#if reviewMarks.shown && (markedHere || removedHere.length)}
			<Panel position="bottom-right">
				<ReviewLegend removed={removedHere.map((r) => r.label)} />
			</Panel>
		{/if}
		{#if configuration}
			<Panel position="bottom-left" style="left: 3.25rem">
				<p class="configured" role="status">
					Showing <strong>{configuration.name}</strong>: {describeChoices(configuration)}. Read
					only: the model as written is unchanged.
				</p>
			</Panel>
		{/if}
		{#if hiddenHere.length}
			<Panel position="bottom-center">
				<HiddenPanel hidden={hiddenHere} onshow={(ids) => void showAgain(ids)} />
			</Panel>
		{/if}
		{#if drawnBoundaries.length}
			<!-- Each subject's boundary, behind its use cases (the actors stand outside). -->
			<ViewportPortal target="back">
				{#each drawnBoundaries as b (b.id)}
					<div
						class="boundary"
						style:transform="translate({b.x}px, {b.y}px)"
						style:width="{b.width}px"
						style:height="{b.height}px"
					>
						<span class="boundary-name">{b.label}</span>
					</div>
				{/each}
			</ViewportPortal>
		{/if}
		{#if lastClick && popover === 'add'}
			<ViewportPortal target="front">
				<div
					class="drop-point"
					style:transform="translate({lastClick.x}px, {lastClick.y}px)"
					aria-hidden="true"
				></div>
			</ViewportPortal>
		{/if}
		{#if frameTitle}
			<Panel position="top-left" style={frameBelow ? `top: ${toolbarHeight + 10}px` : undefined}>
				<p
					class="frame"
					title="Diagram frame: {frameTitle}"
					style:max-width="{frameBelow ? hostWidth - 32 : frameRoom}px"
				>
					{frameTitle}
				</p>
			</Panel>
		{/if}
		<Panel position="top-right">
			<DiagramToolbar {tools} bind:width={toolbarWidth} bind:height={toolbarHeight} />
			{#if popover === 'add' && behavior && subject && !narrow}
				<div class="popover">
					{@render behaviorAdd()}
				</div>
			{:else if popover === 'add' && useCaseView && useCasePlace}
				<div class="popover">
					<UseCaseAddForm
						hostLabel={useCasePlace.host.label}
						useCases={drawnElements('use_case').filter((u) => !isLibrary(u))}
						initialUseCase={selected && isUseCase(selected) ? selected.key : undefined}
						plan={planUseCaseAdd}
						onapply={addToUseCases}
						oncancel={() => (popover = null)}
					/>
				</div>
			{:else if popover === 'add' && owner && !behavior && !useCaseView}
				<div class="popover">
					<div class="adding">
						<AddTabs>
							{#snippet fresh()}
								<AddForm
									{workspace}
									{owner}
									kinds={ownerKinds}
									onadd={async (element) => {
										const target = owner;
										const { name } = element;
										const { error } = await createElement(workspace, target, element);
										if (!error) placeAdded(name, target);
										return error;
									}}
									oncancel={() => (popover = null)}
								/>
							{/snippet}
							{#snippet existing()}
								<ReuseForm
									{workspace}
									{owner}
									show={{
										can: canShowHere,
										run: async (element) => {
											const error = await showHere([
												{ element, qualified: qualifiedName(element, owners) }
											]);
											if (!error) popover = null;
											return error;
										}
									}}
									onadded={(created, name) => {
										if (name) placeAdded(name, owner);
										else popover = null;
									}}
									oncancel={() => (popover = null)}
								/>
							{/snippet}
						</AddTabs>
					</div>
				</div>
			{:else if popover === 'rename' && selected}
				<RenameForm
					name={selected.label}
					rename={(to) => renameElement(workspace, selected, to)}
					ondone={() => (popover = null)}
				/>
			{/if}
		</Panel>
	</SvelteFlow>

	{#if editing.connectingFrom}
		{const source = $derived(nodes.find((n) => n.id === editing.connectingFrom))}
		<ConnectPicker
			source={source?.data.node.label ?? editing.connectingFrom}
			targets={connectTargets}
			touch={coarse}
			onpick={connecting.pick}
			oncancel={connecting.cancel}
		/>
	{/if}

	{#if connecting.relation}
		{const { source, target, options, x, y } = $derived(connecting.relation)}
		<RelationPopover
			{source}
			{target}
			{options}
			{ctx}
			{x}
			{y}
			sheet={narrow}
			onapply={connecting.submit}
			onclose={connecting.close}
		/>
	{/if}

	{#if popover === 'add' && behavior && subject && narrow}
		<FormPanel label="Add to {subject.label}" mode="sheet" onclose={() => (popover = null)}>
			{@render behaviorAdd()}
		</FormPanel>
	{/if}

	<BehaviorForms behavior={behaviors} {canvas} mode={formMode} />

	{#if connected}
		<ConnectedForm
			name={connected.name}
			wired={view === 'interconnection'}
			neighbours={connected.list.map((n) => ({ label: n.element.label, direction: n.direction }))}
			mode={formMode}
			x={connected.x}
			y={connected.y}
			onapply={addConnected}
			onclose={closeConnected}
		/>
	{/if}

	{#if menu}
		<NodeMenu
			title={menu.title}
			items={menu.items}
			x={menu.x}
			y={menu.y}
			sheet={narrow}
			onclose={(restore) => {
				const back = menu?.focus;
				menu = null;
				if (restore) focusNode(back);
			}}
		/>
	{/if}

	{#if confirm}
		<ConfirmBox
			ask={confirm}
			oncancel={() => {
				const back = confirm?.focus;
				confirm = null;
				focusNode(back);
			}}
			ondone={() => {
				if (confirm?.focus) host.focus({ preventScroll: true });
				confirm = null;
			}}
		/>
	{/if}
</div>

{#snippet configurationTool()}
	<ConfigurationPicker variability={workspace.variability} bind:value={ui.configuration} compact />
{/snippet}

{#snippet exportTool()}
	<DiagramExport
		title={label.replace(/ diagram$/, '')}
		diagram={exportDiagram}
		share={ui.phone}
		disabled={status !== 'ready' || nodes.length === 0}
	/>
{/snippet}

{#snippet behaviorAdd()}
	<BehaviorAddForm
		view={view as 'states' | 'actions'}
		places={addPlaces}
		flat={narrow}
		initialPlace={addInside}
		help={(o) => stepHelp(o, ctx)}
		plan={planAdd}
		suggest={(o, kind) => suggestName(o, kind === 'decide' ? 'decision' : kind, ctx)}
		starts={(p) =>
			view === 'states' ? !!startOf(p.owner, ctx) : flowStarts(p.owner, ctx, p.clause)}
		prepare={settle}
		onapply={addBehavior}
		oncancel={() => {
			popover = null;
			addInside = null;
		}}
	/>
{/snippet}

<style>
	.canvas {
		container-type: size;
		position: relative;
		height: 100%;
		min-height: 18rem;
		background: var(--bg);
	}
	.empty-diagram {
		position: absolute;
		inset: 28% var(--space-4) auto;
		z-index: 4;
		pointer-events: none;
	}
	.empty-diagram :global(.empty-state) {
		pointer-events: auto;
		border-radius: var(--radius-lg);
		background: color-mix(in oklab, var(--surface) 85%, transparent);
	}
	.state {
		position: absolute;
		inset: 40% 0 auto;
		z-index: 4;
		text-align: center;
		color: var(--text-2);
		pointer-events: none;
	}
	/* A use case diagram's subject: a rectangle around its use cases, its name on top. */
	.boundary {
		position: absolute;
		top: 0;
		left: 0;
		border: 1.5px solid color-mix(in oklab, var(--text-2) 70%, transparent);
		border-radius: 2px;
		background: color-mix(in oklab, var(--surface) 55%, transparent);
		pointer-events: none;
	}
	.boundary-name {
		display: block;
		padding: 6px 12px 0;
		overflow: hidden;
		color: var(--text);
		font-size: 13px;
		font-weight: 650;
		line-height: 18px;
		text-align: center;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.configured {
		max-width: 28rem;
		margin: 0;
		padding: var(--space-1) var(--space-3);
		border: 1px solid var(--border);
		border-left: 3px solid var(--accent);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text-2);
		font-size: var(--text-sm);
	}
	.popover {
		display: flex;
		justify-content: flex-end;
		margin-top: var(--space-2);
	}
	.adding {
		width: min(22rem, 100%);
		max-height: min(38rem, 70dvh);
		padding: var(--space-3);
		overflow-y: auto;
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		background: var(--surface);
		box-shadow: var(--shadow-lg);
	}
	/* The card is around the tabs, not the form in them. */
	.adding :global(form.add-form) {
		width: 100%;
		padding: 0;
		border: 0;
		box-shadow: none;
	}
	/* The SysML diagram frame label: name in a box with a cut corner. */
	.frame {
		margin: 0;
		padding: 3px 18px 4px 10px;
		background: var(--surface);
		border: 1px solid var(--border-strong);
		clip-path: polygon(0 0, 100% 0, 100% 55%, calc(100% - 10px) 100%, 0 100%);
		color: var(--text-2);
		font-family: var(--font-mono);
		font-size: 12px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.canvas :global(.svelte-flow) {
		--xy-background-color: var(--bg);
		--xy-background-pattern-color: var(--border);
		--xy-controls-button-background-color: var(--surface);
		--xy-controls-button-color: var(--text-2);
		--xy-controls-button-border-color: var(--border);
		--xy-node-border-radius: 0;
	}
	.unplaced :global(.svelte-flow__viewport) {
		visibility: hidden;
	}
	.canvas :global(.svelte-flow__attribution) {
		background: transparent;
	}
	.canvas :global(.svelte-flow__attribution a) {
		color: var(--text-3);
	}
	.canvas :global(.svelte-flow__node-sysml) {
		padding: 0;
		border: 0;
		background: transparent;
	}
	.canvas:focus {
		outline: none;
	}
	/* Where "Add" will place a new element. */
	.drop-point {
		position: absolute;
		width: 18px;
		height: 18px;
		margin: -9px 0 0 -9px;
		border: 2px solid var(--accent);
		border-radius: 50%;
		background: color-mix(in oklab, var(--accent) 18%, transparent);
		pointer-events: none;
		animation: ping 1.6s var(--ease) infinite;
	}
	@keyframes ping {
		50% {
			box-shadow: 0 0 0 8px color-mix(in oklab, var(--accent) 12%, transparent);
		}
	}
</style>
