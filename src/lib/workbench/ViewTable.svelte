<script lang="ts">
	import { MARK_WORDS, reviewMarks } from '#lib/review/marks.svelte.ts';
	import { latestOnly } from '#lib/engine/latest.ts';
	import { tick, untrack } from 'svelte';
	import {
		ArrowDown,
		ArrowUp,
		ArrowUpDown,
		ChevronDown,
		ChevronRight,
		ChevronUp,
		Check,
		ChevronsUpDown,
		Columns3,
		FileCode,
		FilePlus,
		Gauge,
		Grid3x3,
		BookmarkPlus,
		Info,
		ListChecks,
		ListFilter,
		Minus,
		Plus,
		Search,
		ShieldAlert,
		Table2,
		Trash2,
		TriangleAlert,
		Upload,
		X
	} from '@lucide/svelte';
	import ExportMenu from '#lib/dataio/ExportMenu.svelte';
	import type { ReqifProject } from '#lib/dataio/reqif-write.ts';
	import type { ExportTable } from '#lib/dataio/export.ts';
	import { tradeExport } from '#lib/engine/tradeExport.ts';
	import type { Engine } from '#lib/engine/client.ts';
	import type { CheckStatus, RenderedTable, RowInfo, ViewInfo } from '#lib/engine/types.ts';
	import {
		byteToUtf16,
		elementAt,
		elementOfRow,
		type ModelElement
	} from '#lib/project/elements.ts';
	import { OUTCOME_LABEL, outcomeOf } from '#lib/project/verification.ts';
	import CheckChip from '#lib/ui/CheckChip.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import { runGuideAction, type GuideAction } from './guide.ts';
	import type { Workspace } from '#lib/project/workspace.svelte.ts';
	import { toasts } from '#lib/ui/toasts.svelte.ts';
	import type { WorkbenchUi } from './ui.svelte.ts';
	import { homeOfRows } from './addPlaces.ts';
	import { removeAnnotation, renameElement, setField, setTableColumns } from './actions.ts';
	import ColumnChooser from './ColumnChooser.svelte';
	import ConfigurationPicker from './ConfigurationPicker.svelte';
	import { chosenConfiguration, describeChoices } from './configurations.ts';
	import { withConfiguration } from '#lib/engine/configuration.ts';
	import SheetDialog from '#lib/ui/SheetDialog.svelte';
	import CellEditor from './CellEditor.svelte';
	import TradeMatrix from './TradeMatrix.svelte';
	import TraceGrid from './TraceGrid.svelte';
	import TraceRefs from './TraceRefs.svelte';
	import { matrixExport } from './traceGrid.ts';
	import { flatten } from '#lib/create/model.ts';
	import RiskGrid from './RiskGrid.svelte';
	import {
		ELEMENT_LIST_COLUMNS,
		elementNamed,
		isFmeaTable,
		isHazardLog,
		levelTone,
		matrixOf
	} from './risk.ts';
	import { breakable, viewElementOf, viewTitle } from './views.ts';
	import TableFilters from './TableFilters.svelte';
	import TableOrder from './TableOrder.svelte';
	import { groupRows, sortRows, type RowGroup } from './tableOrder.ts';
	import { dismiss } from '#lib/ui/dismiss.ts';
	import { statusLabel } from '#lib/project/status.ts';
	import {
		describeFilter,
		isActive,
		isPreset,
		levelWord,
		packageExposes,
		riskPresets,
		rowPasses,
		whereOf,
		type ColumnFilter,
		type Preset
	} from './tableFilters.ts';

	/** Do what an empty table suggests (add a requirement, set a limit). */
	function guide(action: GuideAction) {
		void runGuideAction(action, { ui, workspace, engine });
	}

	/**
	 * A SysML view rendered as a table by the engine: the view's
	 * `@TableRendering` decides the rows and columns, so the table is part of
	 * the model and any SysML tool can reproduce it.
	 */
	let {
		name,
		workspace,
		ui,
		engine
	}: { name: string; workspace: Workspace; ui: WorkbenchUi; engine: Engine } = $props();

	let table = $state.raw<RenderedTable | null>(null);
	/** The files' texts the table was read from: its rows' lines are theirs. */
	let read: Record<string, string> = {};
	let error = $state<string | null>(null);
	let query = $state('');
	/** The columns it is sorted and grouped by. */
	let sort = $state<string | null>(null);
	let descending = $state(false);
	let group = $state<string | null>(null);
	/** Requirement cards (on a phone) showing every field, by row. */
	let openCards = $state<number[]>([]);
	/** Groups folded shut, by value. */
	let folded = $state<string[]>([]);
	let timer: ReturnType<typeof setTimeout> | undefined;
	let generation = 0;

	const info: ViewInfo | undefined = $derived(
		workspace.views.find((v) => v.name === name || v.qualifiedName === name)
	);
	const title = $derived(viewTitle(info?.name ?? name));
	const isPivot = $derived(
		!!table && (!!table.matrix || (table.sources.length === 0 && table.rows.length > 0))
	);
	/** Rows are a tree (a budget): indented by depth, in the tree's order (not sortable). */
	const isTree = $derived(!!table?.columnKinds?.includes('tree'));
	/** A table of rows (not a grid, a trade study or a tree) can be filtered by its columns. */
	const filterable = $derived(
		!!table && !table.trade && !table.counts && !isPivot && !isTree && table.rows.length > 0
	);
	/** Rows are requirements (the requirements table and views like it): offer importing more. */
	const listsRequirements = $derived(
		!!table &&
			!isPivot &&
			['text', 'satisfiedBy', 'verifiedBy'].every((f) => table?.availableFields?.includes(f))
	);

	/** Every row is a requirement (a traceability matrix has one per row too). */
	const requirementRows = $derived(
		!!table &&
			!table.opensText &&
			(listsRequirements ||
				!!table.matrix ||
				(!isPivot &&
					table.rows.length > 0 &&
					table.sources.every((s, i) => !s.annotation && elementFor(i)?.kind === 'requirement')))
	);

	/** Add a requirement where this table's are. */
	function addRequirement() {
		const rows = table?.matrix
			? table.matrix.requirements.map((r) => workspace.elements.find((e) => e.id === r.elementId))
			: table?.sources.map((_, i) => elementFor(i));
		const home = homeOfRows(workspace, rows ?? [], info);
		ui.add({ kind: 'requirement', ...(home ? { owner: home.key } : {}) });
	}

	// On a phone the + button over the table does this, so the toolbar keeps its room.
	$effect(() => {
		if (!ui.phone || !requirementRows || !table?.rows.length) return;
		const adder = { label: 'Add requirement', run: addRequirement };
		ui.adder = adder;
		return () => {
			if (ui.adder === adder) ui.adder = null;
		};
	});

	/** An FMEA worksheet of the project: lines can be added, removed and shown as a risk matrix. */
	const fmea = $derived(
		table && info && !info.builtin && !isPivot && isFmeaTable(table)
			? (table.annotations ?? null)
			: null
	);
	const hazardLog = $derived(isHazardLog(info));

	/** Where the project's RPN band "high" starts, for the quick review "RPN ≥ …". */
	let highFrom = $state<number | null>(null);
	$effect(() => {
		if (!fmea) return;
		// While text is typed, wait for the model to be read again.
		if (!workspace.settled) return;
		void engine
			.riskPolicy(untrack(() => workspace.sourceFiles()))
			.then((p) => (highFrom = p.bands.find((b) => b.level === 'high')?.value ?? null))
			.catch(() => (highFrom = null));
	});
	/** The quick reviews of a risk worksheet (high priority, severity ≥ 9, …). */
	const presets = $derived(table && fmea ? riskPresets(table, highFrom) : []);

	function togglePreset(preset: Preset) {
		filters = isPreset(filters, preset) ? [] : preset.filters.map((f) => ({ ...f }));
	}

	function removeFilter(filter: ColumnFilter) {
		filters = filters.filter((f) => f.column !== filter.column);
	}

	/** The view's own `where`, as written (a saved review keeps it). */
	function ownWhere(): string | null {
		if (!info?.isUsage) return null;
		const element = workspace.elements.find(
			(e) => e.file === info.file && e.kind === 'view' && e.name === info.name
		);
		const text = element ? workspace.text(element.file) : undefined;
		if (!element || text === undefined) return null;
		const own = text.slice(element.span.from ?? 0, element.span.to ?? 0);
		const found = /\bwhere\s*=\s*"((?:[^"\\]|\\.)*)"/.exec(own)?.[1];
		return found ? found.replace(/\\(.)/g, '$1') : null;
	}

	/** Save the filtered table as a view: a usage of its view def with the filters as `where`. */
	function saveReview() {
		if (!table || !info) return;
		const t = table;
		const from = info.isUsage ? (info.exposes ?? []) : [];
		// Packages chosen are what the view exposes; the rest is the table's `where`.
		const packages = from.length ? undefined : active.find((f) => packageExposes(t, f));
		const { where, left } = whereOf(
			t,
			active.filter((f) => f !== packages)
		);
		const definition = info.isUsage
			? workspace.views.find(
					(v) =>
						!v.isUsage &&
						!!v.qualifiedName &&
						(v.name === info.definition || v.qualifiedName === info.definition)
				)?.qualifiedName
			: info.qualifiedName;
		if (!definition) {
			toasts.show('This view’s definition is not in the project, so it can’t be saved from here.', {
				tone: 'error'
			});
			return;
		}
		const own = ownWhere();
		const preset = presets.find((p) => isPreset(active, p));
		ui.create = {
			kind: 'savedReview',
			title:
				!active.length && sort
					? `${title} by ${heading(sort).toLowerCase()}`
					: `${preset ? preset.label : 'Filtered'} ${/^[A-Z][a-z]/.test(title) ? title[0]!.toLowerCase() + title.slice(1) : title}`,
			definition,
			exposes: packages ? packageExposes(t, packages)! : from,
			where: own && where ? `(${own}) and (${where})` : (own ?? where),
			sortBy: sort && `${descending ? '-' : ''}${sort}`,
			kept: [
				...active.filter((f) => !left.includes(f)).map((f) => describeFilter(t, f)),
				...(sort ? [`sorted by ${heading(sort).toLowerCase()}`] : [])
			],
			left: left.map((f) => describeFilter(t, f)),
			about: title
		};
	}

	/** The table as shown (searched and sorted), for exporting. */
	function exportData(): ExportTable {
		if (table?.matrix)
			return matrixExport(
				table.matrix,
				rows.map((r) => r.index),
				{ title, project: workspace.info?.name ?? 'Project', doc: info?.doc }
			);
		// A trade study exports as data: its objective, inputs and every digit of its values.
		if (table?.trade)
			return {
				title,
				project: workspace.info?.name ?? 'Project',
				doc: info?.doc,
				...tradeExport(table.trade)
			};
		return {
			title,
			project: workspace.info?.name ?? 'Project',
			doc: info?.doc,
			header: (table?.columns ?? []).map((c, i) => (isPivot && i > 0 ? c : heading(c))),
			rows: rows.map((r) => r.cells)
		};
	}

	/** The project, for exporting its requirements as ReqIF. */
	function reqifProject(): ReqifProject {
		return {
			analyses: Object.values(workspace.analyses),
			files: workspace.files,
			requirements: workspace.requirements,
			title: workspace.info?.name ?? 'Project'
		};
	}
	/**
	 * Whether the table reads the product's values (a bill of materials, a
	 * budget, the checks), so it can show a configuration; learnt from its
	 * last rendering.
	 */
	let configurable = $state(false);
	/** The configuration the table shows, if one is chosen and the table can show it. */
	const configuration = $derived(
		configurable ? chosenConfiguration(workspace.variability, ui.configuration) : null
	);

	/** While text is typed, only the newest is worked out. */
	const newest = latestOnly();
	async function refresh() {
		const current = ++generation;
		try {
			const files = workspace.sourceFiles();
			const chosen = untrack(() => chosenConfiguration(workspace.variability, ui.configuration));
			const known = untrack(() => configurable);
			const render = (shown: string | null) =>
				engine.renderView(withConfiguration(files, shown), name);
			let result = await render(known && chosen ? chosen.qualifiedName : null);
			// Learnt now that the table can show the chosen configuration: show it.
			if (result.configurable && chosen && !known) result = await render(chosen.qualifiedName);
			if (current !== generation) return;
			configurable = !!result.configurable;
			read = Object.fromEntries(files.map((f) => [f.path, f.text]));
			// A configuration is the model worked out with its choices, not the text: nothing to edit.
			table =
				result.configurable && chosen
					? { ...result, editable: result.editable?.map(() => null) }
					: result;
			error = null;
		} catch (e) {
			if (current !== generation) return;
			error = e instanceof Error ? e.message : String(e);
		}
	}

	$effect(() => {
		void workspace.files;
		void name;
		void ui.configuration;
		const delay = untrack(() => table) ? 300 : 0;
		clearTimeout(timer);
		timer = setTimeout(() => void newest(() => refresh()), delay);
		return () => clearTimeout(timer);
	});

	/** Filters on columns (a viewing aid, until saved as a view). */
	let filters = $state<ColumnFilter[]>([]);
	let filtersOpen = $state(false);
	let orderOpen = $state(false);
	const active = $derived(filters.filter(isActive));
	// Another view, or this one again, opens as it was left.
	$effect.pre(() => {
		const left = untrack(() => ui.tableStates).get(name);
		untrack(() => {
			query = left?.query ?? '';
			sort = left?.sort ?? null;
			descending = left?.descending ?? false;
			group = left?.group ?? null;
			filters = left?.filters ?? [];
			folded = [];
			filtersOpen = false;
			orderOpen = false;
			configurable = false;
		});
	});
	$effect(() => {
		const state = { query, sort, descending, group, filters: $state.snapshot(filters) };
		ui.tableStates.set(
			untrack(() => name),
			state
		);
	});

	/** Rows with their original index (for sources), searched, filtered and sorted. */
	const rows = $derived.by(() => {
		if (!table) return [];
		const t = table;
		const needle = query.trim().toLowerCase();
		const indexed = t.rows
			.map((cells, index) => ({ cells, index }))
			.filter(({ cells }) => !needle || cells.some((c) => c.toLowerCase().includes(needle)))
			.filter(({ cells }) => !active.length || rowPasses(t, active, cells));
		const by = isTree || sort === null ? -1 : t.columns.indexOf(sort);
		return by < 0 ? indexed : sortRows(t, indexed, by, descending);
	});
	const groupAt = $derived(
		table && filterable && group !== null ? table.columns.indexOf(group) : -1
	);
	const groups: RowGroup[] = $derived(
		table && groupAt >= 0 ? groupRows(table, rows, groupAt) : [{ value: null, rows }]
	);

	/**
	 * Rows on the page: a large table (thousands of requirements) shows a page
	 * at a time, with a button for more; search, sort and export see them all.
	 */
	const ROW_PAGE = 300;
	let rowLimit = $state(ROW_PAGE);
	/** The groups with the rows on the page, and how many rows there would be without the page's limit. */
	const page = $derived.by(() => {
		let left = rowLimit;
		let total = 0;
		const sections = groups.map(({ value, rows: members }) => {
			const open = value === null || !folded.includes(value);
			const on = open ? members.slice(0, left) : [];
			left -= on.length;
			total += open ? members.length : 0;
			return { value, open, count: members.length, rows: on };
		});
		return {
			sections: sections.filter((s) => s.rows.length || !s.open),
			total,
			on: rowLimit - left
		};
	});

	function sortBy(column: string) {
		if (sort === column) {
			if (descending) sort = null;
			descending = !descending;
		} else {
			sort = column;
			descending = false;
		}
	}

	function fold(value: string) {
		folded = folded.includes(value) ? folded.filter((v) => v !== value) : [...folded, value];
	}

	/** A group's value as its heading reads. */
	function groupLabel(value: string): string {
		if (!value) return `No ${heading(group ?? '').toLowerCase()}`;
		const kind = cellKind(group ?? '', value, groupAt);
		if (kind === 'status') return statusLabel(value).label;
		if (kind === 'flag') return value === '1' ? 'Yes' : 'No';
		return table?.columnLevels?.[groupAt] ? viewTitle(value) : value;
	}

	/** The model's elements by file (rows look theirs up; a scan per row was quadratic). */
	const elementsByFile = $derived.by(() => {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- rebuilt whole, never mutated
		const byFile = new Map<string, ModelElement[]>();
		for (const e of workspace.elements) {
			const list = byFile.get(e.file);
			if (list) list.push(e);
			else byFile.set(e.file, [e]);
		}
		return byFile;
	});

	/** The model's elements by qualified name, as the tree writes it. */
	const elementsByName = $derived(
		new Map(flatten(workspace.tree).map((n) => [n.qualifiedName, n.node.element]))
	);

	/**
	 * The model element behind a row, matched by file and name or line; for a
	 * row written elsewhere (an FMEA line about a part), the element it is about.
	 */
	function elementFor(index: number): ModelElement | undefined {
		const source = table?.sources[index];
		if (!source) return undefined;
		if (source.annotation) return elementsByName.get(source.element);
		return elementOfRow(source, elementsByFile.get(source.file) ?? []);
	}

	/** In review mode: whether the row's element is new or changed. */
	function markOf(index: number) {
		return reviewMarks.shown ? reviewMarks.markOf(elementFor(index)?.id) : null;
	}
	const marked = $derived(
		reviewMarks.shown && !!table && table.sources.some((_, i) => !!markOf(i))
	);

	// While it is on screen, search can find this table's rows and take you to one.
	$effect(() => {
		const t = table;
		if (!t) return;
		ui.table = { view: name, title, columns: t.columns, rows: t.rows };
		return () => {
			if (untrack(() => ui.table)?.view === name) ui.table = null;
		};
	});

	/** The row just jumped to, briefly highlighted. */
	let flash = $state<number | null>(null);
	let flashTimer: ReturnType<typeof setTimeout> | undefined;

	/** The nearest ancestor that scrolls vertically. */
	function scrollParent(node: HTMLElement): HTMLElement | null {
		for (let el = node.parentElement; el; el = el.parentElement) {
			const { overflowY } = getComputedStyle(el);
			if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight)
				return el;
		}
		return null;
	}

	/** Scroll a row into view and highlight it, clearing a search that hides it. */
	async function reveal(index: number) {
		if (!rows.some((r) => r.index === index)) query = '';
		const at = groups.flatMap((g) => g.rows).findIndex((r) => r.index === index);
		folded = [];
		if (at >= rowLimit) rowLimit = at + ROW_PAGE;
		await tick();
		const target = document.querySelector<HTMLElement>(
			`[data-table="${CSS.escape(name)}"] [data-row="${index}"]`
		);
		const scroller = target && scrollParent(target);
		if (target && scroller) {
			// Scroll only the view's own container (the rows' on a desktop, the whole
			// view on a phone): moving the page around it would leave it short of the bottom.
			const offset =
				target.getBoundingClientRect().top -
				scroller.getBoundingClientRect().top +
				scroller.scrollTop;
			// On a phone the search and buttons stay pinned at the top: keep the row below them.
			const pinned = ui.phone
				? (scroller.querySelector('.tools')?.getBoundingClientRect().height ?? 0)
				: 0;
			const top = ui.phone
				? offset - pinned - 12
				: offset - Math.max(0, (scroller.clientHeight - target.offsetHeight) / 2);
			const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
			scroller.scrollTo({ top: Math.max(0, top), behavior: reduce ? 'auto' : 'smooth' });
		}
		flash = index;
		clearTimeout(flashTimer);
		flashTimer = setTimeout(() => (flash = null), 2600);
	}

	$effect(() => {
		const request = ui.tableRequest;
		if (!request || request.view !== name) return;
		untrack(() => {
			if ('query' in request) {
				query = request.query;
				return;
			}
			void reveal(request.index);
			const element = elementFor(request.index);
			if (element && !ui.phone) ui.select(element.key, 'table');
		});
	});

	// Choosing an element elsewhere (search, explorer, a diagram) finds its row here.
	$effect(() => {
		const selection = ui.selection;
		if (!selection || selection.source === 'table') return;
		untrack(() => {
			const index = table?.sources.findIndex((_, i) => elementFor(i)?.key === selection.key);
			if (index !== undefined && index >= 0) void reveal(index);
		});
	});

	function openRow(index: number) {
		if (table?.opensText) {
			showInText(index);
			return;
		}
		const element = elementFor(index);
		if (element) ui.select(element.key, 'table');
	}

	/** A row about a statement (a check's claim): show that line in the text. */
	function showInText(index: number) {
		const source = table?.sources[index];
		const text = source ? workspace.text(source.file) : undefined;
		if (!source || source.byte === undefined || text === undefined) return;
		const from = byteToUtf16(text, source.byte);
		const end = text.indexOf('\n', from);
		const element = elementAt(workspace.elements, source.file, source.byte);
		// The element around it, for the inspector; the editor shows the line itself.
		if (element) ui.select(element.key, 'text');
		ui.revealText(source.file, from, end < 0 ? text.length : end);
	}

	function infoOf(index: number): RowInfo {
		return table?.rowInfo?.[index] ?? {};
	}

	/** The last segment of a tree path (`drone.rotors.esc` → `esc`) and what comes before it (the button's name has the whole path). */
	function splitTreePath(path: string): [string, string] {
		const at = path.lastIndexOf('.');
		return at < 0 ? ['', path] : [path.slice(0, at + 1), path.slice(at + 1)];
	}

	const isVerdict = (value: string): value is CheckStatus =>
		value === 'satisfied' || value === 'violated' || value === 'undecided';

	/** `23 %` → 0.23, for the share bar. */
	// `40 %`, or a share of sampled cases: `over 99.9 %`.
	const shareOf = (value: string) =>
		Math.max(0, Math.min(1, (parseFloat(value.replace(/^[a-z ]+/, '')) || 0) / 100));

	/** Copy the bundled view libraries into the project so they can be edited. */
	async function addToModel() {
		const libraries = await engine.viewLibraries();
		const added = libraries.filter((f) => workspace.text(f.path) === undefined);
		for (const file of added) workspace.setText(file.path, file.text);
		const path = added.find((f) => f.path.endsWith('ModelViews.sysml'))?.path;
		toasts.show(
			added.length
				? `Added ${added.map((f) => f.path).join(' and ')} to the project; edit them like any SysML.`
				: 'The standard views are already in the project.',
			{ tone: 'success' }
		);
		if (path) ui.open({ kind: 'file', path });
	}

	function showSource() {
		if (!info || info.builtin) return;
		const element = viewElementOf(workspace.elements, info);
		if (element) ui.showInText(element, 'table');
		else ui.open({ kind: 'file', path: info.file });
	}

	let columnsOpen = $state(false);
	let columnChoice = $state<{ field: string; shown: boolean }[]>([]);

	function openColumns() {
		if (!table) return;
		const current = table.columns;
		const rest = (table.availableFields ?? []).filter((f) => !current.includes(f));
		columnChoice = [
			...current.map((field) => ({ field, shown: true })),
			...rest.map((field) => ({ field, shown: false }))
		];
		columnsOpen = true;
	}

	async function applyColumns() {
		if (!info) return;
		// A column written `rpn = Rpn(…)` keeps its expression.
		const specOf = (field: string) => {
			const at = table?.columns.indexOf(field) ?? -1;
			return (at >= 0 ? table?.columnSpecs?.[at] : undefined) ?? field;
		};
		const columns = columnChoice.filter((c) => c.shown).map((c) => specOf(c.field));
		columnsOpen = false;
		const error = await setTableColumns(workspace, info.file, info.name, columns);
		if (error) toasts.show(error, { tone: 'error' });
	}

	/** The cell being edited, if any. */
	let editing = $state<{ row: number; column: number } | null>(null);

	function rowLabel(cells: string[]): string {
		return cells[1] ? `${cells[0]} ${cells[1]}` : (cells[0] ?? 'row');
	}

	async function saveCell(index: number, column: number, value: string, cells: string[]) {
		editing = null;
		const edit = table?.editable?.[column];
		const row = table?.sources[index];
		if (!edit || !row) return;
		const source = { ...row, read: read[row.file] };
		const what = `${heading(table?.columns[column] ?? '')} of ${rowLabel(cells)}`;
		let error: string | null;
		if (edit.field === 'name') {
			const element = elementFor(index);
			error = element ? await renameElement(workspace, element, value) : 'Element not found.';
		} else {
			error = await setField(
				workspace,
				source,
				edit.field,
				value,
				value ? `Set ${what} to ${value}` : `Cleared ${what}`
			);
		}
		if (error) toasts.show(error, { tone: 'error' });
	}

	/** Open the risk policy form (the matrix's zones, the RPN bands, what worksheets lead with). */
	function openPolicy() {
		ui.create = { kind: 'riskPolicy' };
	}

	function addLine() {
		ui.create = { kind: 'fmeaLine', view: info?.name ?? name };
	}

	/** Open the worksheet's risk matrix, making it first when the project has none. */
	async function openMatrix() {
		const pkg = fmea?.package;
		if (!pkg) return;
		const saved = matrixOf(workspace, pkg);
		if (saved) {
			ui.open({ kind: 'view', name: saved.name, title: viewTitle(saved.name) });
			return;
		}
		const [{ planRiskMatrix }, { openView, write }] = await Promise.all([
			import('#lib/create/plans.ts'),
			import('#lib/create/apply.ts')
		]);
		const plan = planRiskMatrix(workspace, { packageName: pkg, title });
		const error = await write(workspace, plan.label, plan.write);
		if (error) toasts.show(error, { tone: 'error' });
		else void openView(workspace, ui, plan.open!);
	}

	/** Remove an FMEA line: its `@Fmea` annotation, as one undoable step. */
	async function removeLine(index: number, cells: string[]) {
		const source = table?.sources[index];
		if (!source?.annotation) return;
		const error = await removeAnnotation(
			workspace,
			{ ...source, read: read[source.file] },
			`Removed the line ${lineLabel(cells)}`
		);
		if (error) toasts.show(error, { tone: 'error' });
	}

	/**
	 * A hazard's control that nothing satisfies or verifies yet: its details,
	 * with "Add what satisfies it" open (verifying is under it).
	 */
	function linkControl(cells: string[], column: string) {
		const controls = cells[table?.columns.indexOf('controls') ?? -1] ?? '';
		const first = controls.split(/,\s*/)[0];
		const control = first ? elementNamed(workspace, first) : undefined;
		if (!control) {
			toasts.show('Add a risk control to the hazard first, then say what implements it.');
			return;
		}
		ui.select(control.key, 'table');
		if (column === 'satisfiedBy') ui.satisfyRequest = control.key;
		if (ui.phone) ui.showDetails('full');
		else ui.inspectorOpen = true;
	}

	/** “Thermal runaway” of drone::battery. */
	function lineLabel(cells: string[]): string {
		return cells[1] ? `“${cells[1]}” of ${cells[0]}` : (cells[0] ?? '');
	}

	type CellKind =
		| 'id'
		| 'flag'
		| 'status'
		| 'list'
		| 'number'
		| 'mark'
		| 'text'
		| 'long'
		| 'quantity'
		| 'percent'
		| 'verdict'
		| 'verdictIcon'
		| 'tree'
		| 'trace'
		| 'level'
		| 'elements'
		| 'controls'
		| 'result';
	function cellKind(column: string, value: string, index?: number): CellKind {
		const c = column.toLowerCase();
		if (isPivot) return 'mark';
		if (fmea && column === 'riskControls') return 'controls';
		if (levelTone(column, value)) return 'level';
		if (hazardLog && ELEMENT_LIST_COLUMNS.has(column)) return 'elements';
		// What the row provider says the column holds.
		switch (index === undefined ? null : table?.columnKinds?.[index]) {
			case 'quantity':
				return 'quantity';
			case 'percent':
				return 'percent';
			case 'number':
				return 'number';
			case 'tree':
				return 'tree';
			case 'check':
				// A `check` column beside others says it with an icon; a checks list in words
				// (empty cells too, so the column stays as narrow as its icons).
				return c === 'check' ? 'verdictIcon' : 'verdict';
		}
		if (c === 'id' || c === 'shortname') return 'id';
		if (c === 'result' && value) return 'result';
		if ((c === 'satisfied' || c === 'verified') && (value === '0' || value === '1')) return 'flag';
		if (c === 'status' || c === 'state') return 'status';
		if (c === 'satisfiedby' || c === 'verifiedby') return 'trace';
		if (/by$|^connectedto$|^via$/.test(c)) return 'list';
		if (value !== '' && !Number.isNaN(Number(value))) return 'number';
		if (c === 'text' || c === 'description' || c === 'doc' || value.length > 80) return 'long';
		return 'text';
	}

	function heading(column: string): string {
		return viewTitle(column);
	}

	/**
	 * A requirement's verification as the table says it (`passed`), and as it
	 * stands for the project's version: a pass the model has changed since is
	 * out of date.
	 */
	function resultOf(index: number, value: string): { label: string; tone: string } {
		const key = elementFor(index)?.key;
		const requirement = key ? workspace.requirements.find((r) => r.key === key) : undefined;
		const outcome = requirement
			? outcomeOf(requirement.results, workspace.revision)
			: (Object.keys(OUTCOME_LABEL) as (keyof typeof OUTCOME_LABEL)[]).find((o) => o === value);
		if (!outcome) return { label: value, tone: 'plain' };
		const tone =
			outcome === 'passed'
				? 'ok'
				: outcome === 'failed'
					? 'bad'
					: outcome === 'not run'
						? 'plain'
						: 'warn';
		return { label: OUTCOME_LABEL[outcome], tone };
	}
</script>

{#snippet display(kind: CellKind, value: string)}
	{#if kind === 'flag'}
		{#if value === '1'}<Check size={15} class="yes" /><span class="visually-hidden">
				yes
			</span>{:else}<Minus size={15} class="no" /><span class="visually-hidden">no</span>{/if}
	{:else if kind === 'mark'}
		{#if value === '' || value === '0'}<span class="visually-hidden">
				none
			</span>{:else if value === '1' || value.toLowerCase() === 'x'}<span class="dot" title={value}
			></span>{:else}{value}{/if}
	{:else if kind === 'status' && value}
		{const state = $derived(statusLabel(value))}
		<span class="chip {state.tone === 'danger' ? 'bad' : state.tone}">{state.label}</span>
	{:else if kind === 'level'}
		<span class="chip {levelTone('actionPriority', value)}">{levelWord(value)}</span>
	{:else if kind === 'elements'}
		<TraceRefs {value} {workspace} {ui} gap="None yet" find={(n) => elementNamed(workspace, n)} />
	{:else if (kind === 'verdict' || kind === 'verdictIcon') && isVerdict(value)}
		<CheckChip status={value} compact={kind === 'verdictIcon'} />
	{:else if kind === 'percent' && value}
		<span class="share">
			<span class="bar" aria-hidden="true">
				<span style:width="{Math.round(shareOf(value) * 100)}%"></span>
			</span>{value}
		</span>
	{:else if kind === 'quantity' && (/ \(.+\)$/.test(value) || value.includes(' – '))}
		<!-- `0.23 kg (5.8 %)`: the part in brackets moves under the value when the table is narrow;
		     so does a range's upper end (`3.752 – 3.808 kg (100 % within limit)`). -->
		{const at = $derived(/ \(.+\)$/.test(value) ? value.lastIndexOf(' (') : value.length)}
		{const main = $derived(value.slice(0, at))}
		{const dash = $derived(main.indexOf(' – '))}
		{#if dash >= 0}{main.slice(0, dash)} –&#32;<span class="upto">
				{main.slice(dash + 3)}
			</span>{:else}{main}{/if}{#if at < value.length}<span
				class={['aside', { within: value.endsWith(' within limit)') }]}
			>
				{value.slice(at)}
			</span>{/if}
	{:else if kind === 'trace'}
		<TraceRefs {value} {workspace} {ui} />
	{:else if kind === 'list' && value}
		{#each value.split(/,\s*/) as item, i (i)}<span class="ref">{item}</span>{/each}
	{:else if (kind === 'long' || kind === 'text') && value.includes('`')}
		<!-- An explanation names SysML as `code`. -->
		{#each value.split(/`([^`]+)`/) as part, i (i)}{#if i % 2}<code class="inline">
					{part}
				</code>{:else}{part}{/if}{/each}
	{:else}
		{value}
	{/if}
{/snippet}

<!-- A cell's value with what the provider says about it (why it is empty, that it adds up its parts). -->
{#snippet cell(kind: CellKind, value: string, note: string | undefined, rollup: boolean)}
	{#if value === '' && note}
		<span class="none" title={note}>
			—<Info size={12} aria-hidden="true" /><span class="visually-hidden">{note}</span>
		</span>
	{:else if note && rollup && kind === 'quantity'}
		<span class="sum" title={note}>
			<span aria-hidden="true">Σ</span>{@render display(kind, value)}<span class="visually-hidden">
				({note})
			</span>
		</span>
	{:else}
		{@render display(kind, value)}
	{/if}
{/snippet}

<!-- The first cell's text: a tree path's last segment (the rest for screen readers), a verdict chip. -->
{#snippet first(kind: CellKind, value: string)}
	{#if kind === 'tree'}
		{splitTreePath(value)[1] || '—'}
	{:else if kind === 'verdict'}
		{@render display(kind, value)}
	{:else if value}
		<!-- A path (`drone::rotors::motor`) or a name (`burnInjury`) breaks between its words in a narrow column. -->
		{#each breakable(value) as part, i (i)}{#if i}<wbr />{/if}{part}{/each}
	{:else}
		—
	{/if}
{/snippet}

<!-- An FMEA line's risk controls: each a link to the control, with whether it is implemented and verified. -->
{#snippet controlList(index: number)}
	{const controls = $derived(infoOf(index).controls ?? [])}
	{#if controls.length}
		<ul class="line-controls">
			{#each controls as control (control.element)}
				{const element = $derived(elementNamed(workspace, control.label))}
				{const state = $derived(
					control.verifiedBy.length
						? 'verified'
						: control.satisfiedBy.length
							? 'implemented'
							: 'open'
				)}
				<li>
					{#if element}
						<button
							type="button"
							class="control-link"
							title="Select {control.label}"
							onclick={(e) => {
								e.stopPropagation();
								ui.select(element.key, 'table');
							}}
						>
							{#each breakable(control.label) as part, i (i)}{#if i}<wbr />{/if}{part}{/each}
						</button>
					{:else}
						<span>{control.label}</span>
					{/if}
					<span class="control-state chip {levelTone('controlStatus', state)}">
						{#if state === 'verified'}<Check size={12} aria-hidden="true" /> Verified{:else if state === 'implemented'}Not
							verified{:else}Not implemented{/if}
					</span>
				</li>
			{/each}
		</ul>
	{:else}
		<span class="no-controls">None</span>
	{/if}
{/snippet}

<!-- In the hazard log, an empty "satisfied by" or "verified by" links its control from here. -->
{#snippet controlGap(cells: string[], column: string)}
	<button
		type="button"
		class="gap-link"
		aria-label="Not yet: say what {column === 'satisfiedBy'
			? 'implements'
			: 'tests'} {cells[0]}’s control"
		onclick={(e) => {
			e.stopPropagation();
			linkControl(cells, column);
		}}
	>
		Not yet
	</button>
{/snippet}

<!-- What is wrong with a cell's value (a rating outside its scale), after the value. -->
{#snippet flag(problem: string | undefined)}
	{#if problem}
		<span class="flag" title={problem}>
			<TriangleAlert size={13} aria-hidden="true" /><span class="visually-hidden">{problem}</span>
		</span>
	{/if}
{/snippet}

<section class="view-table" aria-label="{title} view">
	<header class="head">
		<div class="title">
			<h2>{title}</h2>
			{#if table && !table.trade && !table.counts}
				<span class="count" aria-live="polite">
					{rows.length === table.rows.length
						? `${table.rows.length} row${table.rows.length === 1 ? '' : 's'}`
						: `${rows.length} of ${table.rows.length} rows`}
				</span>
			{/if}
			{#if info && !info.builtin}
				<button type="button" class="source" onclick={showSource}>
					<FileCode size={14} /> <span class="button-label">Show SysML</span>
				</button>
			{:else if info?.builtin}
				<button type="button" class="source" onclick={addToModel}>
					<FilePlus size={14} /> <span class="button-label">Make an editable copy</span>
				</button>
			{/if}
		</div>
		{#if info?.doc}<p class="doc">{info.doc}</p>{/if}
		{#if configuration}
			<p class="configured" role="status">
				<strong>{configuration.name}</strong>: {describeChoices(configuration)}. Read-only.
			</p>
		{/if}
		<div class="tools">
			{#if configurable}
				<ConfigurationPicker
					variability={workspace.variability}
					bind:value={ui.configuration}
					compact={ui.phone}
				/>
			{/if}
			{#if !table?.trade && !table?.counts}
				<label class="search">
					<Search size={14} />
					<span class="visually-hidden">Search {title}</span>
					<input type="search" placeholder="Search" bind:value={query} />
				</label>
			{/if}
			{#if fmea && !ui.phone}
				<button type="button" class="apply add-line" onclick={addLine}>
					<Plus size={14} aria-hidden="true" /> Add a line
				</button>
				<button type="button" class="source" onclick={openMatrix}>
					<Grid3x3 size={14} aria-hidden="true" /> <span class="button-label">Risk matrix</span>
				</button>
			{:else if hazardLog && table && !ui.phone}
				<button
					type="button"
					class="apply add-line"
					onclick={() => (ui.create = { kind: 'hazard' })}
				>
					<Plus size={14} aria-hidden="true" /> New hazard
				</button>
			{/if}
			{#if requirementRows && table?.rows.length && !ui.phone}
				<button
					type="button"
					class="apply add-line"
					aria-haspopup="dialog"
					onclick={addRequirement}
				>
					<Plus size={14} aria-hidden="true" /> <span class="button-label">Add requirement</span>
				</button>
			{/if}
			{#if table && filterable}
				<div
					class="filter-menu"
					{@attach dismiss(
						() => filtersOpen && !ui.phone,
						() => (filtersOpen = false)
					)}
				>
					<button
						type="button"
						class={['source', { on: active.length > 0 || (ui.phone && (!!sort || !!group)) }]}
						aria-expanded={filtersOpen}
						aria-haspopup="dialog"
						onclick={() => (filtersOpen = !filtersOpen)}
					>
						<ListFilter size={14} aria-hidden="true" />
						<span class="button-label">
							{ui.phone ? 'Sort and filter' : 'Filter'}
						</span>{#if active.length}<span class="on-count">
								{active.length}<span class="visually-hidden">
									filter{active.length === 1 ? '' : 's'} on
								</span>
							</span>{/if}
					</button>
					{#if filtersOpen && !ui.phone}
						<div class="columns-panel filters-panel" role="dialog" aria-label="Filter rows">
							<TableFilters {table} bind:filters {heading} />
							<div class="panel-buttons">
								<button
									type="button"
									class="source"
									disabled={!filters.length}
									onclick={() => (filters = [])}
								>
									Clear
								</button>
								<button type="button" class="apply" onclick={() => (filtersOpen = false)}>
									Done
								</button>
							</div>
						</div>
					{/if}
				</div>
			{/if}
			{#if table && filterable && !ui.phone}
				<div
					class="filter-menu"
					{@attach dismiss(
						() => orderOpen,
						() => (orderOpen = false)
					)}
				>
					<button
						type="button"
						class={['source', { on: !!sort || !!group }]}
						aria-expanded={orderOpen}
						aria-haspopup="dialog"
						onclick={() => (orderOpen = !orderOpen)}
					>
						<ArrowUpDown size={14} aria-hidden="true" />
						<span class="button-label">Sort</span>
					</button>
					{#if orderOpen}
						<div class="columns-panel filters-panel" role="dialog" aria-label="Sort and group">
							<TableOrder {table} bind:sort bind:descending bind:group {heading} />
							{#if sort && info && !info.builtin}
								<div class="panel-buttons">
									<button type="button" class="source" onclick={saveReview}>Save as a view</button>
								</div>
							{/if}
						</div>
					{/if}
				</div>
			{/if}
			{#if table?.availableFields?.length && info && !info.builtin && !isPivot && !table.trade}
				<div
					class="columns-menu"
					{@attach dismiss(
						() => columnsOpen && !ui.phone,
						() => (columnsOpen = false)
					)}
				>
					<button
						type="button"
						class="source"
						aria-expanded={columnsOpen}
						onclick={() => (columnsOpen ? (columnsOpen = false) : openColumns())}
					>
						<Columns3 size={14} /> <span class="button-label">Columns</span>
					</button>
					{#if columnsOpen && !ui.phone}
						<div class="columns-panel" role="dialog" aria-label="Choose columns">
							<ColumnChooser bind:choice={columnChoice} {heading} />
							<div class="panel-buttons">
								<button type="button" class="source" onclick={() => (columnsOpen = false)}>
									Cancel
								</button>
								<button type="button" class="apply" onclick={applyColumns}>Apply</button>
							</div>
						</div>
					{/if}
				</div>
			{/if}
			{#if table}
				<div class="io">
					<ExportMenu
						table={exportData}
						filtered={rows.length !== table.rows.length}
						share={ui.phone}
						reqif={listsRequirements ? reqifProject : undefined}
					/>
					{#if listsRequirements}
						<button
							type="button"
							class="source"
							aria-haspopup="dialog"
							title="Add requirements from an Excel or CSV file, or cells pasted from a spreadsheet"
							onclick={() => (ui.importOpen = true)}
						>
							<Upload size={14} /> <span class="button-label">Import</span>
						</button>
					{/if}
				</div>
			{/if}
		</div>
		{#if table && filterable && (presets.length || active.length)}
			<!-- Quick reviews of a risk worksheet, and the filters on, each removable. -->
			<div class="review-row">
				{#if presets.length}
					<div class="presets" role="group" aria-label="Review">
						<span class="review-label" aria-hidden="true">Review</span>
						{#each presets as preset (preset.id)}
							<button
								type="button"
								class="preset"
								aria-pressed={isPreset(active, preset)}
								onclick={() => togglePreset(preset)}
							>
								{preset.label}
							</button>
						{/each}
					</div>
				{/if}
				{#if active.length}
					<ul class="filters-on" aria-label="Filters on">
						{#each active as filter (filter.column)}
							<li>
								<button
									type="button"
									class="filter-chip"
									aria-label="Remove the filter {describeFilter(table, filter)}"
									onclick={() => removeFilter(filter)}
								>
									{describeFilter(table, filter)}<X size={13} aria-hidden="true" />
								</button>
							</li>
						{/each}
					</ul>
					<div class="filter-actions">
						<button type="button" class="link-button" onclick={() => (filters = [])}>
							Clear filters
						</button>
						{#if info && !info.builtin && active.some((f) => f.kind !== 'text')}
							<button type="button" class="source save-view" onclick={saveReview}>
								<BookmarkPlus size={14} aria-hidden="true" /> Save as a view
							</button>
						{/if}
					</div>
				{/if}
			</div>
		{/if}
		{#if table?.warnings.length}
			<p class="warnings"><TriangleAlert size={14} /> {table.warnings.join(' · ')}</p>
		{/if}
		{#if marked}
			<p class="review-legend">
				<span class="review-badge added">{MARK_WORDS.added.badge}</span>
				<span class="review-badge changed">{MARK_WORDS.changed.badge}</span>
				since {reviewMarks.against}.
				<button type="button" onclick={() => (reviewMarks.visible = false)}>Hide marks</button>
			</p>
		{/if}
	</header>

	{#if error}
		<p class="state" role="alert">This view could not be rendered: {error}</p>
	{:else if !table}
		<div class="skeleton" aria-hidden="true">
			{#each [0, 1, 2, 3, 4, 5, 6, 7] as i (i)}<div></div>{/each}
		</div>
	{:else if table.trade}
		<TradeMatrix trade={table.trade} {workspace} {ui} {name} />
	{:else if table.counts}
		<RiskGrid
			{table}
			{title}
			onpolicy={table.counts.levels && info && !info.builtin ? openPolicy : undefined}
		/>
	{:else if table.matrix}
		<TraceGrid
			matrix={table.matrix}
			visible={rows.map((r) => r.index)}
			{workspace}
			{ui}
			{name}
			{flash}
		/>
	{:else if table.rows.length === 0}
		{const definition = $derived((info?.definition ?? name).split('::').pop())}
		{#if fmea}
			<EmptyState
				icon={ShieldAlert}
				title="No lines yet"
				actions={[{ label: 'Add a line', primary: true, run: addLine }]}
			/>
		{:else if hazardLog}
			<EmptyState
				icon={ShieldAlert}
				title="No hazards yet"
				actions={[
					{ label: 'New hazard', primary: true, run: () => (ui.create = { kind: 'hazard' }) }
				]}
			/>
		{:else if listsRequirements}
			<EmptyState
				icon={ListChecks}
				title="No requirements yet"
				actions={[
					{ label: 'Add a requirement', primary: true, run: addRequirement },
					{ label: 'Import from a spreadsheet', run: () => guide('import-requirements') }
				]}
			/>
		{:else if definition === 'ConstraintChecks'}
			<EmptyState
				icon={Gauge}
				title="No limits to check yet"
				actions={[{ label: 'Set a limit', primary: true, run: () => guide('limit') }]}
			>
				For example, mass at most 150 g.
			</EmptyState>
		{:else}
			<EmptyState
				icon={Table2}
				title="Nothing to show yet"
				actions={[
					...(info && !info.builtin
						? [
								{
									label: 'Show what it covers',
									run: () => ui.open({ kind: 'file', path: info.file })
								}
							]
						: []),
					{ label: 'About views', run: () => ui.showHelp('concept-view') }
				]}
			>
				Nothing in the model matches this view.
			</EmptyState>
		{/if}
	{:else if ui.phone}
		<!-- Phones: one card per row, full width, scrolling down rather than sideways. -->
		{const subtitled = $derived(!isPivot && table.columns.length > 2 && !table.editable?.[1])}
		<div class="scroll cards-scroll" data-table={name}>
			{#if fmea}
				<div class="card-actions">
					<button type="button" class="apply" onclick={addLine}>
						<Plus size={16} aria-hidden="true" /> Add a line
					</button>
					<button type="button" class="source" onclick={openMatrix}>
						<Grid3x3 size={16} aria-hidden="true" /> Risk matrix
					</button>
				</div>
			{:else if hazardLog}
				<div class="card-actions">
					<button type="button" class="apply" onclick={() => (ui.create = { kind: 'hazard' })}>
						<Plus size={16} aria-hidden="true" /> New hazard
					</button>
				</div>
			{/if}
			{#each page.sections as section (section.value)}
				{#if section.value !== null}
					<h3 class="group-title">
						{@render groupHead(section.value, section.count, section.open)}
					</h3>
				{/if}
				<ul
					class="cards"
					aria-label={section.value === null ? `${title} rows` : groupLabel(section.value)}
				>
					{#each section.rows as row (row.index)}
						{const selectable = $derived(!isPivot && !!table.sources[row.index])}
						{const kind0 = $derived(cellKind(table.columns[0] ?? '', row.cells[0] ?? '', 0))}
						{const compact = $derived(listsRequirements && !openCards.includes(row.index))}
						{const mark = $derived(selectable ? markOf(row.index) : null)}
						<li
							class={[
								'card',
								{
									'review-added': mark === 'added',
									'review-changed': mark === 'changed',
									flash: flash === row.index,
									selected:
										selectable && !!ui.selection && elementFor(row.index)?.key === ui.selection.key
								}
							]}
							data-row={row.index}
						>
							<div class={['card-title', { 'verdict-title': kind0 === 'verdict' }]}>
								{#if selectable}
									<button
										type="button"
										class="open"
										aria-label={table.opensText
											? `${row.cells[0]}: ${row.cells.slice(1, 3).filter(Boolean).join(' ')}, show in the text`
											: undefined}
										onclick={() => openRow(row.index)}
									>
										{#if kind0 === 'verdict'}{@render display(
												kind0,
												row.cells[0] ?? ''
											)}{:else}{@render first(kind0, row.cells[0] ?? '')}{/if}
									</button>
								{:else}
									<strong>{row.cells[0] || '—'}</strong>
								{/if}
								{#if (subtitled || compact) && row.cells[1]}<span class="subtitle">
										{row.cells[1]}
									</span>{/if}
								{#if mark}<span class="review-badge {mark}">
										{MARK_WORDS[mark].badge}<span class="visually-hidden">
											— {MARK_WORDS[mark].said}
										</span>
									</span>{/if}
								{#if listsRequirements}
									<button
										type="button"
										class="unfold"
										aria-expanded={!compact}
										aria-label="All fields of {rowLabel(row.cells)}"
										onclick={() =>
											(openCards = compact
												? [...openCards, row.index]
												: openCards.filter((i) => i !== row.index))}
									>
										{#if compact}<ChevronDown size={18} />{:else}<ChevronUp size={18} />{/if}
									</button>
								{/if}
							</div>
							{#if isTree}
								{const columns = $derived(table.columns)}
								{const at = $derived((field: string) => columns.indexOf(field))}
								{const [q, each, total, share] = $derived(
									['quantity', 'each', 'total', 'share'].map((f) =>
										at(f) >= 0 ? (row.cells[at(f)] ?? '') : ''
									)
								)}
								{const note = $derived(
									infoOf(row.index).notes?.[at('each')] ?? infoOf(row.index).notes?.[at('total')]
								)}
								{#if total || each || note}
									<p class="budget-line">
										{#if total}
											{#if q && q !== '1' && each}<span class="times">{q} × {each} =</span>{/if}
											<strong>{total}</strong>
											{#if share}<span class="of">{share}</span>{/if}
										{:else}
											<span class="none">—</span>
										{/if}
										{#if note}<span class="card-note">{note}</span>{/if}
									</p>
								{/if}
							{/if}
							{#if compact}{@render summary(row.cells, row.index)}{:else}
								<dl>
									{#each row.cells as value, c (c)}
										{const column = $derived(table.columns[c] ?? '')}
										{const kind = $derived(cellKind(column, value, c))}
										{const edit = $derived(table.editable?.[c] ?? null)}
										{const canEdit = $derived(selectable && !!edit)}
										{const note = $derived(infoOf(row.index).notes?.[c])}
										{const inLine = $derived(
											isTree && ['quantity', 'each', 'total', 'share', 'extended'].includes(column)
										)}
										{#if c > 0 && !inLine && !(subtitled && c === 1) && (canEdit || note || kind === 'trace' || kind === 'controls' || (value !== '' && !(isPivot && value === '0')))}
											<div class="pair {kind}">
												<dt>{isPivot ? column : heading(column)}</dt>
												<dd>
													{#if editing?.row === row.index && editing.column === c && edit}
														<CellEditor
															{edit}
															{value}
															label="{heading(column)} of {rowLabel(row.cells)}"
															onsave={(next) => saveCell(row.index, c, next, row.cells)}
															oncancel={() => (editing = null)}
														/>
													{:else if canEdit}
														<button
															type="button"
															class={['cell', { problem: !!infoOf(row.index).problems?.[c] }]}
															onclick={() => (editing = { row: row.index, column: c })}
														>
															<span class="visually-hidden">
																Edit {heading(column)}:
															</span>{@render display(kind, value)}{#if !value}<span class="empty">
																	Add
																</span>{/if}{@render flag(infoOf(row.index).problems?.[c])}
														</button>
													{:else if note && (value === '' || infoOf(row.index).role === 'rollup')}
														{value || '—'}<span class="card-note">{note}</span>
													{:else if hazardLog && kind === 'trace' && !value}
														{@render controlGap(row.cells, column)}
													{:else if kind === 'controls'}
														{@render controlList(row.index)}{@render flag(
															infoOf(row.index).problems?.[c]
														)}
													{:else}
														{@render display(kind, value)}{@render flag(
															infoOf(row.index).problems?.[c]
														)}
													{/if}
												</dd>
											</div>
										{/if}
									{/each}
								</dl>
							{/if}
							{#if fmea && table.sources[row.index]?.annotation}
								<button
									type="button"
									class="source remove-line"
									onclick={() => removeLine(row.index, row.cells)}
								>
									<Trash2 size={15} aria-hidden="true" /> Remove line
								</button>
							{/if}
						</li>
					{/each}
				</ul>
			{/each}
			{@render more()}
		</div>
	{:else}
		<div class={['scroll', { statements: listsRequirements }]} data-table={name}>
			<table class={{ pivot: isPivot }}>
				<thead>
					<tr>
						{#each table.columns as column, c (c)}
							{const declared = $derived(table.columnKinds?.[c])}
							<th
								scope="col"
								class={{
									end: declared === 'quantity' || declared === 'percent' || declared === 'number'
								}}
								aria-sort={!isTree && sort === column
									? descending
										? 'descending'
										: 'ascending'
									: undefined}
							>
								{#if isTree}
									<span class="th">{heading(column)}</span>
								{:else}
									<button type="button" onclick={() => sortBy(column)}>
										{isPivot && c > 0 ? column : heading(column)}
										{#if sort === column}
											{#if descending}<ArrowDown size={12} />{:else}<ArrowUp size={12} />{/if}
										{:else}
											<ChevronsUpDown size={12} class="idle" />
										{/if}
									</button>
								{/if}
							</th>
						{/each}
						{#if fmea}<th scope="col" class="row-actions">
								<span class="visually-hidden">Remove</span>
							</th>{/if}
					</tr>
				</thead>
				{#each page.sections as section (section.value)}
					<tbody>
						{#if section.value !== null}
							<tr class="group-head">
								<th scope="rowgroup" colspan={table.columns.length + (fmea ? 1 : 0)}>
									{@render groupHead(section.value, section.count, section.open)}
								</th>
							</tr>
						{/if}
						{#each section.rows as row, r (row.index)}
							{const selectable = $derived(!isPivot && !!table.sources[row.index])}
							{const info = $derived(infoOf(row.index))}
							{const mark = $derived(selectable ? markOf(row.index) : null)}
							<!-- The first cell's button is the keyboard way to open a row. -->
							<tr
								data-row={row.index}
								class={{
									flash: flash === row.index,
									rollup: info.role === 'rollup',
									own: info.role === 'attribute',
									'first-own':
										info.role === 'attribute' &&
										infoOf(section.rows[r - 1]?.index ?? -1).role !== 'attribute',
									checks: table.opensText,
									'review-added': mark === 'added',
									'review-changed': mark === 'changed',
									selected:
										!!ui.selection && selectable && elementFor(row.index)?.key === ui.selection.key
								}}
								onclick={() => selectable && openRow(row.index)}
							>
								{#each row.cells as value, c (c)}
									{const kind = $derived(cellKind(table.columns[c] ?? '', value, c))}
									{const edit = $derived(table.editable?.[c] ?? null)}
									{const canEdit = $derived(selectable && !!edit)}
									{const problem = $derived(info.problems?.[c])}
									<td
										class={[kind, { problem: !!problem }]}
										style:--depth={kind === 'tree' ? (info.depth ?? 0) : undefined}
									>
										{#if c === 0 && selectable}
											<button
												type="button"
												class="open"
												aria-label={table.opensText
													? `${value}: ${row.cells.slice(1, 3).filter(Boolean).join(' ')}, show in the text`
													: kind === 'tree'
														? value
														: undefined}
												onclick={(e) => {
													e.stopPropagation();
													openRow(row.index);
												}}
											>
												{@render first(kind, value)}
											</button>{#if mark}<span class="review-badge {mark}">
													{MARK_WORDS[mark].badge}<span class="visually-hidden">
														— {MARK_WORDS[mark].said}
													</span>
												</span>{/if}
										{:else if editing?.row === row.index && editing.column === c && edit}
											<CellEditor
												{edit}
												{value}
												label="{heading(table.columns[c] ?? '')} of {rowLabel(row.cells)}"
												onsave={(next) => saveCell(row.index, c, next, row.cells)}
												oncancel={() => (editing = null)}
											/>
										{:else if canEdit}
											<button
												type="button"
												class="cell"
												onclick={(e) => {
													e.stopPropagation();
													openRow(row.index);
													editing = { row: row.index, column: c };
												}}
											>
												<span class="visually-hidden">
													Edit {heading(table.columns[c] ?? '')}:
												</span>{@render display(kind, value)}{#if !value}<span class="empty">
														Add
													</span>{/if}{@render flag(problem)}
											</button>
										{:else if hazardLog && kind === 'trace' && !value}
											{@render controlGap(row.cells, table.columns[c] ?? '')}
										{:else if kind === 'controls'}
											{@render controlList(row.index)}{@render flag(problem)}
										{:else if kind === 'result'}
											{const result = $derived(resultOf(row.index, value))}
											<span class="chip {result.tone}">{result.label}</span>
										{:else}
											{@render cell(
												kind,
												value,
												info.notes?.[c],
												info.role === 'rollup'
											)}{@render flag(problem)}
										{/if}
									</td>
								{/each}
								{#if fmea}
									<td class="row-actions">
										{#if table.sources[row.index]?.annotation}
											<button
												type="button"
												class="icon-button"
												aria-label="Remove the line {lineLabel(row.cells)}"
												title="Remove this line"
												onclick={(e) => {
													e.stopPropagation();
													void removeLine(row.index, row.cells);
												}}
											>
												<Trash2 size={14} aria-hidden="true" />
											</button>
										{/if}
									</td>
								{/if}
							</tr>
						{/each}
					</tbody>
				{/each}
			</table>
			{@render more()}
		</div>
	{/if}
</section>

{#if ui.phone && table && filterable}
	<!-- On a phone the filters are a sheet over everything, within thumb reach. -->
	<SheetDialog bind:open={filtersOpen} title="Sort and filter">
		<div class="sheet-order">
			<TableOrder {table} bind:sort bind:descending bind:group {heading} />
		</div>
		<TableFilters {table} bind:filters {heading} />
		{#snippet footer()}
			<button
				type="button"
				class="source sheet-button"
				disabled={!filters.length}
				onclick={() => (filters = [])}
			>
				Clear
			</button>
			<button type="button" class="apply" onclick={() => (filtersOpen = false)}>Done</button>
		{/snippet}
	</SheetDialog>
{/if}

{#if ui.phone}
	<!-- On a phone the column choice is a sheet over everything, within thumb reach. -->
	<SheetDialog bind:open={columnsOpen} title="Choose columns">
		<ColumnChooser bind:choice={columnChoice} {heading} />
		{#snippet footer()}
			<button type="button" class="source sheet-button" onclick={() => (columnsOpen = false)}>
				Cancel
			</button>
			<button type="button" class="apply" onclick={applyColumns}>Apply</button>
		{/snippet}
	</SheetDialog>
{/if}

<!-- A requirement's card at a glance: its statement, status and what it still lacks. -->
{#snippet summary(cells: string[], index: number)}
	{const at = $derived((column: string) => cells[table?.columns.indexOf(column) ?? -1] ?? '')}
	{const key = $derived(elementFor(index)?.key)}
	{const requirement = $derived(workspace.requirements.find((r) => r.key === key))}
	{const missing = $derived(
		requirement
			? [
					...(requirement.satisfied ? [] : ['not satisfied']),
					...(requirement.verified ? [] : ['no test'])
				].join(', ')
			: ''
	)}
	{#if at('text')}<p class="statement">{at('text')}</p>{/if}
	<p class="gist">
		{#if at('status')}{@render display('status', at('status'))}{/if}
		{#if at('priority')}<span>{viewTitle(at('priority'))}</span>{/if}
		{#if missing}<span class="missing">
				{missing.charAt(0).toUpperCase() + missing.slice(1)}
			</span>{/if}
	</p>
{/snippet}

{#snippet groupHead(value: string, count: number, open: boolean)}
	<button type="button" class="group-toggle" aria-expanded={open} onclick={() => fold(value)}>
		{#if open}<ChevronDown size={15} aria-hidden="true" />{:else}<ChevronRight
				size={15}
				aria-hidden="true"
			/>{/if}
		{groupLabel(value)} <span class="count">{count}</span>
	</button>
{/snippet}

{#snippet more()}
	{#if table && !rows.length && table.rows.length}
		<p class="no-match">
			No rows match{active.length ? ' the filters' : ''}{query.trim() ? ' the search' : ''}.
			<button
				type="button"
				onclick={() => {
					filters = [];
					query = '';
				}}
			>
				Show all rows
			</button>
		</p>
	{/if}
	{#if page.total > page.on}
		<p class="more">
			<button type="button" onclick={() => (rowLimit += ROW_PAGE * 10)}>
				Show {Math.min(page.total - page.on, ROW_PAGE * 10)} more rows
			</button>
			<span>{page.on} of {page.total} shown</span>
		</p>
	{/if}
{/snippet}

<style>
	/* A row search jumped to: a brief glow that fades. */
	.flash,
	.flash > :global(td) {
		animation: found 2.6s var(--ease);
	}
	/* No end frame: the row fades back to its own background. */
	@keyframes found {
		0%,
		55% {
			background: color-mix(in oklab, var(--accent) 22%, var(--surface));
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.flash,
		.flash > :global(td) {
			animation: none;
			background: color-mix(in oklab, var(--accent) 14%, var(--surface));
		}
	}

	.view-table {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
		background: var(--bg);
	}
	.head {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-4) var(--space-5) var(--space-3);
	}
	.title {
		display: flex;
		align-items: baseline;
		gap: var(--space-3);
	}
	.title .source {
		align-self: center;
		margin-left: auto;
	}
	.group-head th {
		position: static;
		padding: 0;
		background: var(--surface-2);
		box-shadow: none;
	}
	.group-toggle {
		position: sticky;
		left: 0;
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		width: auto;
		min-height: 2.25rem;
		padding: 0 var(--space-3);
		border: 0;
		background: transparent;
		color: var(--text);
		font-size: var(--text-sm);
		font-weight: 650;
		letter-spacing: 0;
		cursor: pointer;
	}
	.group-title {
		margin: var(--space-3) 0 var(--space-1);
	}
	h2 {
		font-size: var(--text-xl);
		letter-spacing: -0.01em;
	}
	.source {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 2rem;
		padding: 0 var(--space-3);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		font-size: var(--text-sm);
		cursor: pointer;
	}
	.source:hover {
		border-color: var(--border-strong);
	}
	.doc {
		max-width: 70ch;
		color: var(--text-2);
	}
	.configured {
		max-width: 70ch;
		margin: var(--space-2) 0 0;
		padding: var(--space-2) var(--space-3);
		border-left: 3px solid var(--accent);
		background: var(--surface);
		color: var(--text-2);
		font-size: var(--text-sm);
	}
	.tools {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-3);
	}
	.tools button {
		white-space: nowrap;
	}
	.search {
		display: flex;
		flex: 0 1 20rem;
		align-items: center;
		gap: var(--space-2);
		min-width: 9rem;
		height: 2.125rem;
		padding: 0 var(--space-3);
		border: 1px solid var(--border);
		border-radius: 999px;
		background: var(--surface);
		color: var(--text-3);
	}
	.search:focus-within {
		border-color: var(--accent);
		box-shadow: 0 0 0 3px var(--accent-weak);
	}
	.search input {
		flex: 1;
		min-width: 0;
		border: 0;
		background: transparent;
		color: var(--text);
		outline: none;
	}
	.count {
		color: var(--text-2);
		white-space: nowrap;
		font-size: var(--text-sm);
		font-variant-numeric: tabular-nums;
	}
	.columns-menu {
		position: relative;
		margin-left: auto;
	}
	.filter-menu {
		position: relative;
	}
	.filter-menu > .source.on {
		border-color: color-mix(in oklab, var(--accent) 55%, var(--border));
		background: var(--accent-weak);
	}
	.on-count {
		display: inline-grid;
		place-items: center;
		min-width: 1.15rem;
		height: 1.15rem;
		padding: 0 4px;
		border-radius: var(--radius-pill);
		background: var(--accent);
		color: var(--accent-text);
		font-size: 11px;
		font-weight: 700;
	}
	.filters-panel {
		left: 0;
		right: auto;
		width: min(22rem, 86vw);
		max-height: min(32rem, 70vh);
		overflow-y: auto;
	}
	/* Quick reviews and the filters on, under the tools. */
	.review-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-3);
	}
	.presets,
	.filters-on,
	.filter-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.review-label {
		color: var(--text-2);
		font-size: var(--text-sm);
	}
	.preset,
	.filter-chip {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 1.875rem;
		padding: 0 var(--space-3);
		border: 1px solid var(--border);
		border-radius: var(--radius-pill);
		background: var(--surface);
		color: var(--text);
		font: inherit;
		font-size: var(--text-sm);
		white-space: nowrap;
		cursor: pointer;
	}
	.preset:hover,
	.filter-chip:hover {
		border-color: var(--border-strong);
	}
	.preset[aria-pressed='true'] {
		border-color: var(--accent);
		background: var(--accent-weak);
		font-weight: 600;
	}
	.filter-chip {
		border-color: color-mix(in oklab, var(--accent) 45%, var(--border));
		background: var(--accent-weak);
	}
	.link-button {
		min-height: 1.875rem;
		padding: 0 4px;
		border: 0;
		background: transparent;
		color: var(--text-2);
		font: inherit;
		font-size: var(--text-sm);
		font-weight: 600;
		text-decoration: underline;
		text-underline-offset: 2px;
		cursor: pointer;
	}
	.save-view {
		height: 1.875rem;
	}
	.no-match {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		padding: var(--space-4) var(--space-3);
		color: var(--text-2);
	}
	.no-match button {
		min-height: 2rem;
		padding: 0 var(--space-3);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		cursor: pointer;
	}
	/* Export and import sit at the end of the row, after Columns when it shows. */
	.io {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		margin-left: auto;
	}
	.columns-menu + .io {
		margin-left: 0;
	}
	.columns-panel {
		position: absolute;
		top: calc(100% + 6px);
		right: 0;
		z-index: 5;
		display: grid;
		gap: var(--space-2);
		width: min(18rem, 80vw);
		padding: var(--space-3);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		background: var(--surface);
		box-shadow: var(--shadow-lg);
	}
	.sheet-order {
		margin-bottom: var(--space-4);
	}
	.sheet-button {
		justify-content: center;
	}
	.panel-buttons {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
	}
	.apply {
		height: 2rem;
		padding: 0 var(--space-3);
		border: 0;
		border-radius: var(--radius-sm);
		background: var(--accent);
		color: var(--accent-text);
		font-weight: 600;
		cursor: pointer;
	}
	.warnings {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		color: var(--warn);
		font-size: var(--text-sm);
	}
	.state {
		padding: var(--space-5);
		color: var(--text-2);
	}
	.more {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		padding: var(--space-3) var(--space-5);
		color: var(--text-2);
		font-size: var(--text-sm);
	}
	.more button {
		min-height: 2rem;
		padding: 0 var(--space-3);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		cursor: pointer;
	}
	.skeleton {
		display: grid;
		gap: 6px;
		padding: 0 var(--space-5);
	}
	.skeleton div {
		height: 2.25rem;
		border-radius: var(--radius-sm);
		background: var(--surface-2);
	}

	.scroll {
		flex: 1;
		min-height: 0;
		overflow: auto;
		container-type: inline-size;
		margin: 0 var(--space-5) var(--space-5);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		background: var(--surface);
		box-shadow: var(--shadow-sm);
	}
	table {
		width: 100%;
		border-collapse: separate;
		border-spacing: 0;
		font-size: var(--text-sm);
	}
	th {
		position: sticky;
		top: 0;
		z-index: 1;
		padding: 0;
		border-bottom: 1px solid var(--border);
		background: var(--surface-2);
		text-align: left;
		white-space: nowrap;
	}
	th button {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		width: 100%;
		height: 2.25rem;
		padding: 0 var(--space-3);
		border: 0;
		background: transparent;
		color: var(--text-2);
		font-size: var(--text-xs);
		font-weight: 650;
		letter-spacing: 0.02em;
		cursor: pointer;
	}
	th button:hover {
		color: var(--text);
	}
	th :global(.idle) {
		opacity: 0;
	}
	th button:is(:hover, :focus-visible) :global(.idle) {
		opacity: 0.6;
	}
	td {
		padding: var(--space-2) var(--space-3);
		border-bottom: 1px solid var(--border);
		vertical-align: top;
	}
	tbody tr {
		cursor: default;
		transition: background var(--duration) var(--ease);
	}
	tbody tr:hover {
		background: var(--surface-hover);
	}
	tbody tr.selected {
		background: var(--accent-weak);
	}
	/* The first column (usually the ID) stays put while the table scrolls sideways. */
	th:first-child,
	td:first-child {
		position: sticky;
		left: 0;
		z-index: 1;
		background: var(--surface);
		box-shadow: inset -1px 0 0 var(--border);
	}
	th:first-child {
		z-index: 2;
		background: var(--surface-2);
	}
	tbody tr:hover td:first-child {
		background: var(--surface-hover);
	}
	tbody tr.selected td:first-child {
		background: var(--accent-weak);
	}
	tbody tr:last-child td {
		border-bottom: 0;
	}
	.open {
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--accent);
		font: inherit;
		font-weight: 600;
		text-align: left;
		cursor: pointer;
	}
	.cell {
		display: block;
		width: 100%;
		min-height: 1.5rem;
		margin: -2px -6px;
		padding: 2px 6px;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: inherit;
		cursor: text;
	}
	.cell:hover,
	.cell:focus-visible {
		border-color: var(--border-strong);
		background: var(--surface);
	}
	.cell .empty {
		color: var(--text-3);
		opacity: 0;
	}
	.cell:hover .empty,
	.cell:focus-visible .empty {
		opacity: 1;
	}
	.open:hover {
		text-decoration: underline;
	}
	td.id,
	td.id .open {
		font-family: var(--font-mono);
		white-space: nowrap;
	}
	td.text {
		min-width: 9rem;
	}
	td.list {
		min-width: 6rem;
	}
	/* Names break between their words only, so these columns are wide enough for most. */
	td.trace,
	td.elements {
		min-width: 10rem;
	}
	td.controls {
		min-width: 11rem;
	}
	.line-controls {
		display: grid;
		gap: 4px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.line-controls li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 2px 6px;
	}
	.control-link {
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--accent);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.control-link:hover {
		text-decoration: underline;
	}
	.chip.control-state {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		white-space: nowrap;
		text-transform: none;
	}
	.no-controls {
		color: var(--text-2);
	}
	td.number {
		font-variant-numeric: tabular-nums;
		text-align: right;
	}
	td.long {
		min-width: 16rem;
		max-width: 36rem;
		color: var(--text-2);
	}
	td.flag,
	td.verdictIcon {
		text-align: center;
	}
	/* Quantities and shares: right-aligned, figures of one width, never wrapped. */
	td.quantity,
	td.percent {
		font-variant-numeric: tabular-nums;
		text-align: right;
		white-space: nowrap;
	}
	th.end button,
	th.end .th {
		justify-content: flex-end;
		text-align: right;
	}
	.th {
		display: flex;
		align-items: center;
		height: 2.25rem;
		padding: 0 var(--space-3);
		color: var(--text-2);
		font-size: var(--text-xs);
		font-weight: 650;
		letter-spacing: 0.02em;
	}
	/* A tree's path column: the last segment, indented by depth. */
	td.tree {
		padding-left: calc(var(--space-3) + var(--depth, 0) * 1.25rem);
		white-space: nowrap;
	}
	td.tree .open {
		font-family: var(--font-mono);
		font-size: var(--text-sm);
		font-weight: 500;
		color: var(--text);
	}
	td.tree .open:hover {
		color: var(--accent);
	}
	tr.rollup td.tree .open,
	tr.rollup td.quantity {
		font-weight: 650;
	}
	/* The root's own values after its parts (empty mass, payload, take-off mass). */
	tr.own td {
		background: color-mix(in oklab, var(--surface-2) 55%, var(--surface));
	}
	tr.own td.tree .open {
		color: var(--text-2);
		font-style: italic;
	}
	tr.first-own td {
		border-top: 1px solid var(--border-strong);
	}
	tr.checks {
		cursor: pointer;
	}
	.none {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		color: var(--text-3);
		cursor: help;
	}
	.sum {
		display: inline-flex;
		align-items: baseline;
		gap: 0.3em;
		cursor: help;
	}
	.sum > [aria-hidden='true'] {
		color: var(--text-3);
		font-weight: 500;
	}
	.share {
		display: inline-flex;
		align-items: center;
		justify-content: flex-end;
		gap: var(--space-2);
	}
	.share .bar {
		width: 2.5rem;
		height: 0.3rem;
		border-radius: var(--radius-pill);
		background: var(--surface-2);
		overflow: hidden;
	}
	/* A narrow pane (the inspector open beside it): tighter cells, the share as a figure only,
	   and a margin's percentage under it, so wide tables fit without scrolling sideways. Text
	   wraps in narrower columns and headings may take two lines, so a worksheet's figures
	   (severity to action priority) stay on screen. */
	@container (max-width: 64rem) {
		td,
		th button,
		.th {
			padding-inline: 6px;
		}
		td.text {
			min-width: 6rem;
		}
		/* An FMEA's texts share the width; one statement column gets room to read. */
		td.long {
			min-width: 9rem;
		}
		.statements td.long {
			min-width: 18rem;
		}
		td.trace,
		td.elements {
			min-width: 8.5rem;
		}
		td.controls {
			min-width: 7.5rem;
		}
		th button {
			height: auto;
			min-height: 2.25rem;
			padding-block: var(--space-1);
			text-align: left;
			white-space: normal;
		}
		/* The sort arrow takes no room until a column is sorted. */
		th :global(.idle) {
			display: none;
		}
		.share .bar {
			display: none;
		}
		.aside {
			display: block;
			color: var(--text-2);
			font-size: var(--text-xs);
		}
		.upto {
			display: block;
		}
		/* A range's share within its limit, and the headings of a tree's columns, wrap. */
		.aside.within,
		.th {
			white-space: normal;
		}
	}
	.share .bar span {
		display: block;
		height: 100%;
		border-radius: inherit;
		background: color-mix(in oklab, var(--accent) 70%, var(--surface));
	}
	td :global(.yes) {
		color: var(--ok);
	}
	td :global(.no) {
		color: var(--text-3);
	}
	.chip {
		display: inline-block;
		padding: 1px 8px;
		border-radius: 999px;
		background: var(--surface-2);
		color: var(--text-2);
		font-size: var(--text-xs);
		font-weight: 600;
		white-space: nowrap;
	}
	.chip::first-letter {
		text-transform: uppercase;
	}
	.chip.ok {
		background: color-mix(in oklab, var(--ok) 16%, var(--surface));
		color: var(--text);
	}
	.chip.warn {
		background: color-mix(in oklab, var(--warn) 20%, var(--surface));
		color: var(--text);
	}
	.chip.info {
		background: var(--accent-weak);
		color: var(--text);
	}
	.chip.bad {
		background: color-mix(in oklab, var(--danger) 16%, var(--surface));
		color: var(--text);
	}
	td.level {
		white-space: nowrap;
	}
	/* A value its type rejects, or that disagrees with the model: flagged where it is. */
	td.problem,
	.cell.problem {
		background: color-mix(in oklab, var(--warn) 16%, var(--surface));
	}
	.flag {
		display: inline-flex;
		margin-left: 4px;
		color: var(--warn);
		vertical-align: -2px;
		cursor: help;
	}
	.gap-link {
		min-height: 1.75rem;
		padding: 0 8px;
		border: 1px dashed color-mix(in oklab, var(--warn) 60%, var(--border));
		border-radius: var(--radius-pill);
		background: color-mix(in oklab, var(--warn) 12%, var(--surface));
		color: var(--text);
		font: inherit;
		font-size: var(--text-xs);
		font-weight: 600;
		cursor: pointer;
	}
	.gap-link:hover {
		border-style: solid;
	}
	.add-line {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	th.row-actions,
	td.row-actions {
		width: 2.5rem;
		padding-inline: var(--space-1);
		text-align: center;
	}
	.icon-button {
		display: inline-grid;
		place-items: center;
		width: 2rem;
		height: 2rem;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text-3);
		cursor: pointer;
	}
	.icon-button:hover,
	.icon-button:focus-visible {
		background: color-mix(in oklab, var(--danger) 12%, var(--surface));
		color: var(--danger);
	}
	.card-actions {
		display: flex;
		gap: var(--space-2);
		margin-bottom: var(--space-2);
	}
	.card-actions button,
	.remove-line {
		display: inline-flex;
		flex: 1;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 2.75rem;
	}
	.remove-line {
		width: 100%;
		margin-top: var(--space-2);
		color: var(--text-2);
	}
	code.inline {
		padding: 0 3px;
		border-radius: 4px;
		background: var(--surface-2);
		font-family: var(--font-mono);
		font-size: 0.92em;
	}
	.ref {
		display: inline-block;
		margin: 1px 4px 1px 0;
		padding: 0 6px;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		font-family: var(--font-mono);
		font-size: var(--text-xs);
	}
	.pivot td.mark {
		text-align: center;
	}
	.pivot td:first-child {
		white-space: nowrap;
	}
	.dot {
		display: inline-block;
		width: 0.625rem;
		height: 0.625rem;
		border-radius: 50%;
		background: var(--kind-requirement);
	}

	@media (max-width: 760px) {
		/*
		 * The whole view scrolls, so the title and description move out of the
		 * way and the rows get the screen; the search and buttons stay at the top.
		 */
		.view-table {
			display: block;
			overflow-y: auto;
			overscroll-behavior: contain;
		}
		.head {
			display: contents;
		}
		.title,
		.doc,
		.warnings {
			margin-inline: var(--space-3);
		}
		.title {
			margin-top: var(--space-3);
		}
		.doc {
			margin-top: var(--space-1);
		}
		.tools {
			position: sticky;
			top: 0;
			z-index: 4;
			padding: var(--space-2) var(--space-3);
			background: var(--bg);
		}
		/* Icon buttons, with their words for screen readers. */
		.button-label {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
		}
		.title .source,
		.columns-menu > .source,
		.io > .source {
			justify-content: center;
			width: 2.75rem;
			padding: 0;
		}

		h2 {
			font-size: var(--text-lg);
		}
		.title {
			flex-wrap: wrap;
		}
		.doc {
			display: -webkit-box;
			overflow: hidden;
			-webkit-box-orient: vertical;
			-webkit-line-clamp: 3;
			line-clamp: 3;
		}
		.tools {
			flex-wrap: nowrap;
			gap: var(--space-2);
		}
		.search {
			flex: 1 1 auto;
			min-width: 0;
			width: auto;
			height: 2.75rem;
		}
		.source {
			height: 2.75rem;
		}
		.scroll {
			margin: 0 var(--space-3) var(--space-3);
		}
		.skeleton {
			padding: 0 var(--space-3);
		}
		/* Cards: the list scrolls down; nothing scrolls sideways or shrinks to fit. */
		.cards-scroll {
			margin: 0;
			padding: var(--space-1) var(--space-3) calc(6rem + var(--sheet-cover, 0px));
			overflow: visible;
			border: 0;
			border-radius: 0;
			background: transparent;
			box-shadow: none;
		}
		.cards {
			display: grid;
			gap: var(--space-2);
			margin: 0;
			padding: 0;
			list-style: none;
		}
		.card {
			min-width: 0;
			padding: var(--space-3);
			border: 1px solid var(--border);
			border-radius: var(--radius-lg);
			background: var(--surface);
			box-shadow: var(--shadow-sm);
			transition:
				border-color var(--duration) var(--ease),
				background var(--duration) var(--ease);
		}
		.card.selected {
			border-color: color-mix(in oklab, var(--accent) 55%, var(--border));
			background: color-mix(in oklab, var(--accent-weak) 60%, var(--surface));
		}
		.card-title {
			display: flex;
			align-items: baseline;
			flex-wrap: wrap;
			gap: 2px var(--space-2);
			margin-bottom: var(--space-2);
		}
		.card-title .open,
		.card-title strong {
			min-height: 2rem;
			font-family: var(--font-mono);
			font-size: var(--text-md);
		}
		.unfold {
			display: grid;
			place-items: center;
			align-self: start;
			width: 2.75rem;
			height: 2.75rem;
			margin: calc(-1 * var(--space-2)) calc(-1 * var(--space-2)) calc(-1 * var(--space-2)) auto;
			border: 0;
			border-radius: var(--radius-sm);
			background: transparent;
			color: var(--text-2);
		}
		.statement {
			display: -webkit-box;
			overflow: hidden;
			color: var(--text-2);
			-webkit-box-orient: vertical;
			-webkit-line-clamp: 3;
			line-clamp: 3;
		}
		.gist {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: var(--space-1) var(--space-3);
			margin-top: var(--space-2);
			color: var(--text-2);
			font-size: var(--text-sm);
		}
		.gist:empty {
			display: none;
		}
		.missing {
			color: var(--warn);
		}
		.group-toggle {
			min-height: 2.75rem;
			padding: 0;
		}
		.subtitle {
			flex: 1 1 10rem;
			min-width: 0;
			font-size: var(--text-md);
			font-weight: 600;
			overflow-wrap: break-word;
		}
		dl {
			display: grid;
			gap: 2px;
			margin: 0;
		}
		.pair {
			display: grid;
			grid-template-columns: minmax(5.5rem, 34%) minmax(0, 1fr);
			align-items: start;
			gap: var(--space-2);
			min-height: 2.25rem;
			padding: var(--space-1) 0;
			border-top: 1px solid var(--border);
		}
		dt {
			padding-top: 0.3rem;
			color: var(--text-2);
			font-size: var(--text-xs);
			font-weight: 600;
			letter-spacing: 0.02em;
		}
		dd {
			min-width: 0;
			margin: 0;
			padding-top: 0.25rem;
			/* Words stay whole; names break between their words (`burn|Injury`). */
			overflow-wrap: break-word;
		}
		.pair.long dd {
			color: var(--text-2);
		}
		.pair.number dd,
		.pair.quantity dd,
		.pair.percent dd {
			font-variant-numeric: tabular-nums;
		}
		.budget-line {
			display: flex;
			flex-wrap: wrap;
			align-items: baseline;
			gap: 2px var(--space-2);
			margin: 0 0 var(--space-1);
			font-variant-numeric: tabular-nums;
		}
		.budget-line strong {
			font-size: var(--text-lg);
			font-weight: 650;
		}
		.budget-line .times,
		.budget-line .of {
			color: var(--text-2);
		}
		.budget-line .card-note {
			flex-basis: 100%;
		}
		.card-note {
			display: block;
			margin-top: 2px;
			color: var(--text-3);
			font-size: var(--text-xs);
		}
		.verdict-title {
			align-items: center;
		}
		.verdict-title .open {
			font-family: inherit;
		}
		.pair .cell {
			min-height: 2.25rem;
			margin: -0.25rem -6px;
			padding: 0.25rem 6px;
			border-color: var(--border);
			border-style: dashed;
		}
		.pair .cell .empty {
			opacity: 1;
		}
		.gap-link {
			min-height: 2.75rem;
		}
		.preset,
		.filter-chip,
		.link-button,
		.save-view,
		.control-link,
		.no-match button {
			min-height: 2.75rem;
		}
		.save-view {
			height: 2.75rem;
		}
		.review-row {
			margin: 0 var(--space-3) var(--space-2);
		}
		.review-label {
			flex-basis: 100%;
		}
		.filter-menu > .source {
			justify-content: center;
			min-width: 2.75rem;
			padding: 0 var(--space-2);
		}
	}
	/* Review mode: new and changed rows, with a badge saying so. */
	.review-added {
		--review: var(--ok);
	}
	.review-changed {
		--review: var(--warn);
	}
	tr.review-added > :global(td:first-child),
	tr.review-changed > :global(td:first-child) {
		box-shadow: inset 3px 0 0 var(--review);
	}
	.card.review-added,
	.card.review-changed {
		box-shadow: inset 3px 0 0 var(--review);
	}
	.review-badge {
		display: inline-block;
		margin-left: 6px;
		padding: 0 6px;
		border: 1.5px solid var(--review);
		border-radius: var(--radius-pill);
		color: var(--review);
		font-size: 10px;
		font-weight: 700;
		letter-spacing: 0.02em;
		line-height: 15px;
		text-transform: uppercase;
		vertical-align: 1px;
		white-space: nowrap;
	}
	.review-badge.added {
		--review: var(--ok);
	}
	.review-badge.changed {
		--review: var(--warn);
	}
	.review-legend {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px;
		color: var(--text-3);
		font-size: var(--text-xs);
	}
	.review-legend .review-badge {
		margin-left: 0;
	}
	.review-legend button {
		padding: 0 4px;
		border: 0;
		background: transparent;
		color: var(--text-2);
		font: inherit;
		font-weight: 600;
		text-decoration: underline;
		text-underline-offset: 2px;
		cursor: pointer;
	}
</style>
