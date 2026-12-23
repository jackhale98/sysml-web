<script lang="ts">
	import { tick, untrack } from 'svelte';
	import {
		ArrowDown,
		ArrowUp,
		BookLock,
		ChevronRight,
		CopyPlus,
		Ellipsis,
		FileCode,
		FilePlus,
		FileText,
		FolderInput,
		Grid3x3,
		LayoutDashboard,
		ListChecks,
		Network,
		Play,
		PackagePlus,
		Plus,
		Scale,
		PenLine,
		Search,
		ShieldAlert,
		Table2,
		Trash2,
		TriangleAlert
	} from '@lucide/svelte';
	import { isUsable } from '#lib/create/reuse.ts';
	import NodeMenu, { type MenuItem } from '#lib/diagram/NodeMenu.svelte';
	import { longPress } from '#lib/mobile/press.ts';
	import type { ModelElement, TreeNode } from '#lib/project/elements.ts';
	import { isLibraryFile, type Workspace } from '#lib/project/workspace.svelte.ts';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import { ownersOf } from '#lib/diagram/model.ts';
	import KindGlyph from '#lib/ui/KindGlyph.svelte';
	import type { LibraryEntry, LibraryHit } from '#lib/engine/types.ts';
	import { libraryIndex, librarySearch } from '#lib/library/library.ts';
	import type { WorkbenchUi } from './ui.svelte.ts';
	import { elementItems, modelViewItems, rank, type PaletteItem } from './palette.ts';
	import { groupViews, presentationOf, savedViews, viewTitle } from './views.ts';
	import { reportEntries, reportKindOf } from '#lib/reports/kinds.ts';
	import FilesPanel from './files/FilesPanel.svelte';
	import { pathTo } from '#lib/create/model.ts';
	import { moveBy, sibling } from './arrange.ts';
	import { duplicateAndSelect } from './actions.ts';
	import { addableIn, optionsFor, type AddKind } from './templates.ts';

	let { workspace, ui }: { workspace: Workspace; ui: WorkbenchUi } = $props();

	const uid = $props.id();

	/** The OMG standard library, listed once it is opened (read in the library worker). */
	let standardOpen = $state(false);
	let standardIndex = $state.raw<LibraryEntry[]>([]);
	$effect(() => {
		if (standardOpen && !standardIndex.length) {
			void libraryIndex().then((index) => (standardIndex = index));
		}
	});
	const standardGroups = $derived.by(() => {
		const groups: Record<string, LibraryEntry[]> = {};
		for (const entry of standardIndex) {
			const folder = entry.path.includes('/')
				? entry.path.slice(0, entry.path.lastIndexOf('/'))
				: '';
			(groups[folder] ??= []).push(entry);
		}
		return Object.entries(groups).sort(([a], [b]) => a.localeCompare(b));
	});

	/** While filtering, matching definitions from the standard library too. */
	let libraryHits = $state.raw<LibraryHit[]>([]);
	$effect(() => {
		const q = query.trim();
		if (q.length < 2) {
			libraryHits = [];
			return;
		}
		const timer = setTimeout(() => {
			void librarySearch(q, 12).then((hits) => {
				if (query.trim() === q) libraryHits = hits;
			});
		}, 150);
		return () => clearTimeout(timer);
	});

	let mode = $state<'model' | 'files'>('model');
	let query = $state('');
	/** What is open, by its place (file and names): keys change with the text before them. */
	let expanded = $state<Record<string, boolean>>({});
	let pane = $state<HTMLElement>();
	let librariesOpen = $state(false);
	const ready = $derived(workspace.state.phase === 'ready');

	const userRoots = $derived(workspace.tree.filter((n) => !isLibraryFile(n.element.file)));
	const libraryRoots = $derived(workspace.tree.filter((n) => isLibraryFile(n.element.file)));
	const packages = $derived(userRoots.filter((n) => n.element.kind === 'package'));
	/** Views saved in the project's model (diagrams, tables and documents), by family. */
	const VIEWS_SHUT = 'tessera:explorer-views-shut';
	let viewsOpen = $state(!remembered());
	function remembered(): boolean {
		try {
			return localStorage.getItem(VIEWS_SHUT) === '1';
		} catch {
			return false; // storage is off
		}
	}
	function rememberViewsOpen(open: boolean) {
		viewsOpen = open;
		try {
			if (open) localStorage.removeItem(VIEWS_SHUT);
			else localStorage.setItem(VIEWS_SHUT, '1');
		} catch {
			// Not remembered, then.
		}
	}

	const saved = $derived(
		savedViews(workspace.views, isLibraryFile)
			.map((v) => ({ ...v, presentation: presentationOf(v.info), report: !!reportKindOf(v.info) }))
			.filter((v) => v.presentation.kind !== 'none' || v.report)
	);
	const viewGroups = $derived(groupViews(saved, (v) => v.info));
	const runnableFlows = $derived(workspace.flows.filter((f) => f.runnable));
	/** The kinds "New" lists itself; "Other element" has the rest. */
	const NEW_KINDS: AddKind[] = ['requirement', 'part', 'package', 'part def'];
	function add(kind?: AddKind) {
		newOpen = false;
		ui.add(kind ? { kind } : {});
	}
	/** The "New" menu (an element, a view, a trade study). */
	let newOpen = $state(false);
	/** A menu opened low in the explorer is scrolled up, so all of it can be read. */
	function showWhole(list: HTMLElement) {
		const pane = list.closest('.explorer');
		if (!pane) return;
		const below = list.getBoundingClientRect().bottom - pane.getBoundingClientRect().bottom + 8;
		if (below > 0) pane.scrollTop += below;
	}
	function create(request: NonNullable<WorkbenchUi['create']>) {
		newOpen = false;
		ui.create = request;
	}
	function newFile() {
		newOpen = false;
		ui.fileRequest = { kind: 'new' };
	}
	/** The standard reports the project hasn't saved (saved ones are under Documents). */
	const reports = $derived(reportEntries(workspace.views, isLibraryFile).filter((r) => !r.saved));
	let packagesOpen = $state(false);

	const needle = $derived(query.trim().toLowerCase());

	/** While filtering: matching elements and views, best first, at the top. */
	const RESULT_LIMIT = 60;
	const searchResults = $derived.by(() => {
		if (!needle) return [];
		const own = workspace.elements.filter((e) => !isLibraryFile(e.file));
		let hits = rank(elementItems(own, isLibraryFile), needle);
		if (!hits.length) {
			const library = workspace.elements.filter((e) => isLibraryFile(e.file));
			hits = rank(elementItems(library, isLibraryFile), needle);
		}
		return [...rank(modelViewItems(workspace.views), needle), ...hits]
			.sort((a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0))
			.slice(0, RESULT_LIMIT);
	});

	/** What each result is part of, so two of one name can be told apart. */
	const owners = $derived(needle ? ownersOf(workspace.tree) : null);
	const whereOf = ({ action, keyword }: PaletteItem) =>
		(action.type === 'element' && owners?.get(action.key)?.label) || keyword;

	function openResult(item: PaletteItem) {
		const action = item.action;
		if (action.type === 'element') {
			// Phones show the element's details over the tree rather than leaving it.
			if (!ui.phone) ui.open({ kind: 'file', path: action.file });
			ui.select(action.key, 'explorer');
		} else if (action.type === 'open') {
			ui.open(action.tab);
		}
	}
	function matches(node: TreeNode): boolean {
		if (!needle) return true;
		const e = node.element;
		return (
			e.label.toLowerCase().includes(needle) ||
			(e.shortName?.toLowerCase().includes(needle) ?? false) ||
			node.children.some(matches)
		);
	}

	function isOpen(place: string, depth: number): boolean {
		return needle ? true : (expanded[place] ?? (depth < 1 && openRoots));
	}
	const placeIn = (owner: string, e: ModelElement) => `${owner || e.file}::${e.name}`;

	/**
	 * Large models: top-level packages start closed when there are many, and a
	 * long list shows its first entries with a button for the rest, so the
	 * tree never puts tens of thousands of rows on the page at once.
	 */
	const OPEN_ROOTS = 30;
	const PAGE = 200;
	const openRoots = $derived(userRoots.length <= OPEN_ROOTS);
	/** How many entries each list shows, by its owner's place ('' for the top level). */
	let shownCount = $state<Record<string, number>>({});

	// An element just added or moved: open what holds it, and scroll to its row.
	$effect(() => {
		const key = ui.revealRequest;
		if (!key || !ready) return;
		const path = pathTo(workspace.tree, key);
		if (!path.length) return;
		untrack(() => {
			mode = 'model';
			query = '';
			const library = isLibraryFile(path[0]!.element.file);
			if (library) librariesOpen = true;
			let siblings = library ? libraryRoots : userRoots;
			let list = library ? 'libraries/' : '';
			let place = list;
			for (const node of path) {
				const index = siblings.indexOf(node);
				if (index >= (shownCount[list] ?? PAGE)) shownCount[list] = index + PAGE;
				place = list = placeIn(place, node.element);
				if (node !== path.at(-1)) expanded[place] = true;
				siblings = node.children;
			}
			ui.revealRequest = null;
			void tick().then(() => scrollTo(key));
		});
	});

	/** Bring an element's row into view, in the upper part of a phone, clear of its details. */
	function scrollTo(key: string) {
		const row = document.getElementById(labelId(key))?.closest('.row');
		if (!row || !pane) return;
		const box = pane.getBoundingClientRect();
		const at = row.getBoundingClientRect();
		const bottom = box.top + box.height * (ui.phone ? 0.6 : 1);
		if (at.top < box.top + 60 || at.bottom > bottom)
			pane.scrollTop += at.top - box.top - box.height * 0.35;
	}

	// ── An element's menu: ⋯, a right click, a long press, or Shift+F10 ──────────
	/** The element whose menu is open, and how far below its row's top the menu goes. */
	let menu = $state.raw<{ element: ModelElement; y: number } | null>(null);
	/** The menu closed by the press that is now clicking its ⋯: that click doesn't reopen it. */
	let closed: { key: string; at: number } | null = null;
	const press = longPress();
	const triggerId = (key: string) => `${uid}-more-${encodeURIComponent(key)}`;
	const labelId = (key: string) => `${uid}-label-${encodeURIComponent(key)}`;

	function openMenu(element: ModelElement, from: Element) {
		press.cancel();
		const row = from.closest('.row') as HTMLElement | null;
		menu = { element, y: (row?.offsetHeight ?? 30) + 2 };
	}

	function closeMenu(restoreFocus: boolean) {
		// Closed by a press elsewhere: maybe on its ⋯, whose click comes next.
		if (menu && !restoreFocus) closed = { key: menu.element.key, at: performance.now() };
		const key = menu?.element.key;
		menu = null;
		if (restoreFocus && key)
			document.getElementById(triggerId(key))?.focus({ preventScroll: true });
	}

	function toggleMenu(element: ModelElement, button: HTMLElement) {
		const justClosed = closed?.key === element.key && performance.now() - closed.at < 400;
		if (menu?.element.key === element.key) closeMenu(false);
		else if (!justClosed) openMenu(element, button);
	}

	/** Duplicate, rename, move, show in text and delete: the actions the inspector and diagrams have. */
	function menuItems(element: ModelElement): MenuItem[] {
		const editable = !isLibraryFile(element.file);
		// Back to the ⋯ button first, so focus returns there after a dialog.
		const then = (run: () => void) => () => {
			if (!ui.phone) document.getElementById(triggerId(element.key))?.focus();
			run();
		};
		const items: MenuItem[] = [];
		if (editable && addableIn(element).length)
			items.push({
				label: 'Add inside…',
				icon: Plus,
				run: then(() => ui.add({ owner: element.key }))
			});
		if (editable && isUsable(element))
			items.push({
				label: 'Use in…',
				icon: PackagePlus,
				run: then(() => ui.add({ use: element.key }))
			});
		if (editable)
			items.push(
				{
					label: 'Duplicate',
					icon: CopyPlus,
					run: then(() => void duplicateAndSelect(workspace, ui, element, 'explorer'))
				},
				{
					label: 'Rename…',
					icon: PenLine,
					shortcut: 'F2',
					run: then(() => (ui.elementRequest = { kind: 'rename', key: element.key }))
				},
				{
					label: 'Move to…',
					icon: FolderInput,
					run: then(() => (ui.elementRequest = { kind: 'move', key: element.key }))
				},
				...([-1, 1] as const).flatMap((by) =>
					sibling(workspace.tree, element, by)
						? {
								label: by < 0 ? 'Move up' : 'Move down',
								icon: by < 0 ? ArrowUp : ArrowDown,
								shortcut: by < 0 ? 'Alt+↑' : 'Alt+↓',
								run: then(() => void moveAndFocus(element, by))
							}
						: []
				)
			);
		items.push({
			label: 'Show in text',
			icon: FileCode,
			run: then(() => ui.showInText(element, 'explorer'))
		});
		if (editable)
			items.push({
				label: 'Delete from model…',
				icon: Trash2,
				danger: true,
				run: then(() => (ui.elementRequest = { kind: 'delete', key: element.key }))
			});
		return items;
	}

	/** Move an element among its siblings; the keyboard stays on it. */
	async function moveAndFocus(element: ModelElement, by: -1 | 1) {
		const moved = await moveBy(workspace, ui, element, by);
		if (!moved || ui.phone) return;
		await tick();
		document.getElementById(labelId(moved.key))?.closest('button')?.focus({ preventScroll: true });
	}

	function itemKeys(event: KeyboardEvent, element: ModelElement) {
		if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
			event.preventDefault();
			if (!isLibraryFile(element.file))
				void moveAndFocus(element, event.key === 'ArrowUp' ? -1 : 1);
			return;
		}
		if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
			event.preventDefault();
			openMenu(element, event.currentTarget as HTMLElement);
		} else if (event.key === 'F2' && !isLibraryFile(element.file)) {
			event.preventDefault();
			ui.elementRequest = { kind: 'rename', key: element.key };
		}
	}
</script>

{#snippet tree(nodes: TreeNode[], depth: number, owner: string)}
	{const listed = $derived(nodes.filter(matches))}
	{const limit = $derived(shownCount[owner] ?? PAGE)}
	<ul role={depth === 0 ? 'tree' : 'group'} aria-label={depth === 0 ? 'Model' : undefined}>
		{#each listed.length > limit ? listed.slice(0, limit) : listed as node (node.element.key)}
			{const place = $derived(placeIn(owner, node.element))}
			{const open = $derived(isOpen(place, depth))}
			{const hasChildren = $derived(node.children.length > 0)}
			<li
				role="treeitem"
				aria-expanded={hasChildren ? open : undefined}
				aria-selected={ui.selection?.key === node.element.key}
			>
				<div class="row" style:padding-left="{0.375 + depth * 0.875}rem">
					{#if hasChildren}
						<button
							type="button"
							class={['twisty', { open }]}
							aria-label="{open ? 'Collapse' : 'Expand'} {node.element.label}"
							onclick={() => (expanded[place] = !open)}
						>
							<ChevronRight size={14} />
						</button>
					{:else}
						<span class="twisty" aria-hidden="true"></span>
					{/if}
					<button
						type="button"
						class={['item', { selected: ui.selection?.key === node.element.key }]}
						onclick={(e) => {
							if (press.fired()) e.preventDefault();
							else ui.select(node.element.key, 'explorer');
						}}
						ondblclick={() => ui.open({ kind: 'file', path: node.element.file })}
						oncontextmenu={(e) => {
							e.preventDefault();
							openMenu(node.element, e.currentTarget);
						}}
						onpointerdown={(e) => {
							const from = e.currentTarget;
							press.start(e, () => openMenu(node.element, from));
						}}
						onpointermove={press.move}
						onpointerup={press.cancel}
						onpointercancel={press.cancel}
						onpointerleave={press.cancel}
						onkeydown={(e) => itemKeys(e, node.element)}
						title="{node.element.isDefinition
							? `${node.element.kind} def`
							: node.element.kind} {node.element.label}"
					>
						<KindGlyph kind={node.element.kind} isDefinition={node.element.isDefinition} />
						{#if node.element.shortName}<span class="id">{node.element.shortName}</span>{/if}
						<span class="label" id={labelId(node.element.key)}>{node.element.label}</span>
					</button>
					<!-- "More actions", described by the element's name: the name alone finds the row. -->
					<button
						type="button"
						class="more"
						id={triggerId(node.element.key)}
						aria-label="More actions"
						aria-describedby={labelId(node.element.key)}
						aria-haspopup="menu"
						aria-expanded={menu?.element.key === node.element.key}
						onclick={(e) => toggleMenu(node.element, e.currentTarget)}
					>
						<Ellipsis size={15} aria-hidden="true" />
					</button>
					{#if menu?.element.key === node.element.key && !ui.phone}
						<NodeMenu
							title={node.element.label}
							items={menuItems(node.element)}
							x={0}
							y={menu.y}
							alignRight
							onclose={closeMenu}
						/>
					{/if}
				</div>
				{#if hasChildren && open}
					{@render tree(node.children, depth + 1, place)}
				{/if}
			</li>
		{/each}
		{#if listed.length > limit}
			{const rest = $derived(listed.length - limit)}
			<li role="treeitem" aria-selected="false">
				<div class="row" style:padding-left="{0.375 + depth * 0.875}rem">
					<span class="twisty" aria-hidden="true"></span>
					<button
						type="button"
						class="item more"
						onclick={() => (shownCount[owner] = limit + PAGE * 5)}
					>
						{rest <= PAGE * 5 ? `Show ${rest} more` : `Show ${PAGE * 5} more of ${rest}`}
					</button>
				</div>
			</li>
		{/if}
	</ul>
{/snippet}

<nav bind:this={pane} class={['explorer', { phone: ui.phone }]} aria-label="Explorer">
	<div class="head">
		<div class="tabs" role="tablist" aria-label="Explorer mode">
			<button role="tab" aria-selected={mode === 'model'} onclick={() => (mode = 'model')}>
				Model
			</button>
			<button role="tab" aria-selected={mode === 'files'} onclick={() => (mode = 'files')}>
				Files
			</button>
		</div>
		{#if mode === 'model'}
			<label class="search">
				<Search size={14} />
				<span class="visually-hidden">Filter the model</span>
				<input
					type="search"
					placeholder="Filter elements"
					enterkeyhint="search"
					bind:value={query}
					onkeydown={(e) => {
						// On a phone, the keyboard's search key puts the keyboard away.
						if (e.key === 'Enter' && ui.phone) e.currentTarget.blur();
					}}
				/>
			</label>
		{/if}
	</div>

	{#if mode === 'model'}
		{#if workspace.state.phase === 'error' && !workspace.elements.length}
			<p class="empty">The model could not be read. See Problems.</p>
		{:else if !ready}
			<p class="empty">Reading the model…</p>
		{:else if needle}
			<section aria-labelledby="results-heading" class="results">
				<h2 id="results-heading">
					{searchResults.length
						? `${searchResults.length}${searchResults.length === RESULT_LIMIT ? '+' : ''} results`
						: 'No matches'}
				</h2>
				<ul class="flat">
					{#each searchResults as { item } (item.id)}
						<li>
							<button
								type="button"
								class={[
									'item result',
									{
										selected:
											item.action.type === 'element' && ui.selection?.key === item.action.key
									}
								]}
								onclick={() => openResult(item)}
							>
								<KindGlyph kind={item.kind ?? 'part'} isDefinition={!!item.isDefinition} />
								{#if item.shortId}<span class="id">{item.shortId}</span>{/if}
								<span class="label">{item.label}</span>
								<span class="where" title={item.keyword}>{whereOf(item)}</span>
							</button>
						</li>
					{/each}
				</ul>
				{#if libraryHits.length}
					<h3>In the standard library</h3>
					<ul class="flat">
						{#each libraryHits as hit (hit.qualifiedName + hit.line)}
							<li>
								<button
									type="button"
									class="item result"
									title={hit.doc}
									onclick={() => ui.open({ kind: 'library', path: hit.path, line: hit.line })}
								>
									<KindGlyph
										kind={hit.kind.replace(/ def$/, '').replace(/ /g, '_')}
										isDefinition={hit.isDefinition}
									/>
									<span class="label">{hit.qualifiedName}</span>
									<span class="where">{hit.kind}</span>
								</button>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		{:else}
			<!-- Phones list views in their own section (Views), so the tree comes first here. -->
			{#if !ui.phone}
				<section class="views" aria-labelledby="views-heading">
					<div class="section-head">
						<h2 id="views-heading">
							<button
								type="button"
								class="fold"
								aria-expanded={viewsOpen}
								aria-controls="explorer-views"
								onclick={() => rememberViewsOpen(!viewsOpen)}
							>
								<span class={['twisty', { open: viewsOpen }]} aria-hidden="true">
									<ChevronRight size={14} />
								</span>Views
							</button>
						</h2>
						<button type="button" class="mini" onclick={() => create({ kind: 'view' })}>
							<Plus size={13} aria-hidden="true" /> New view
						</button>
					</div>
					<div id="explorer-views" hidden={!viewsOpen}>
						<ul class="flat">
							<li>
								<button type="button" class="item" onclick={() => ui.open({ kind: 'home' })}>
									<LayoutDashboard size={14} /> <span class="label">Overview</span>
								</button>
							</li>
							<li>
								<button
									type="button"
									class="item"
									onclick={() => ui.open({ kind: 'requirements' })}
								>
									<ListChecks size={14} /> <span class="label">All requirements</span>
									<span class="count">{workspace.requirements.length}</span>
								</button>
							</li>
						</ul>
						{#each viewGroups as g (g.id)}
							<h3>{g.title}</h3>
							<ul class="flat">
								{#each g.views as v (v.name)}
									<li>
										<button
											type="button"
											class="item"
											title={v.info.doc}
											onclick={() =>
												ui.open({ kind: 'view', name: v.name, title: viewTitle(v.info.name) })}
										>
											{#if v.report}<FileText
													size={14}
												/>{:else if v.presentation.kind === 'table'}<Table2
													size={14}
												/>{:else if v.presentation.kind === 'matrix'}<Grid3x3
													size={14}
												/>{:else}<Network size={14} />{/if}
											<span class="label">{viewTitle(v.info.name)}</span>
										</button>
									</li>
								{/each}
							</ul>
						{:else}
							<EmptyState
								compact
								title="No saved views yet"
								actions={[
									{ label: 'New view', primary: true, run: () => create({ kind: 'view' }) }
								]}
							>
								A view is a table, diagram, budget or report, saved in the model so it is always up
								to date.
							</EmptyState>
						{/each}
						{#if workspace.machines.length || runnableFlows.length}
							<h3>Simulations</h3>
							<ul class="flat">
								{#each workspace.systems as s (s.qualifiedName)}
									<li>
										<button
											type="button"
											class="item"
											title={s.doc ?? `Run the machines of ${s.name} together`}
											onclick={() =>
												ui.open({ kind: 'emulator', machine: s.qualifiedName, title: s.name })}
										>
											<Play size={14} />
											<span class="label">
												Run {viewTitle(s.name)} ({s.parts.length} machines together)
											</span>
										</button>
									</li>
								{/each}
								{#each workspace.machines as m (m.qualifiedName ?? m.name)}
									<li>
										<button
											type="button"
											class="item"
											title={m.doc ?? `Run ${m.name} step by step`}
											onclick={() =>
												ui.open({
													kind: 'emulator',
													machine: m.qualifiedName ?? m.name,
													title: m.name
												})}
										>
											<Play size={14} /> <span class="label">Run {viewTitle(m.name)}</span>
										</button>
									</li>
								{/each}
								{#each runnableFlows as f (f.qualifiedName ?? f.name)}
									<li>
										<button
											type="button"
											class="item"
											title={f.doc ?? `Run ${f.name} step by step`}
											onclick={() =>
												ui.open({
													kind: 'flow',
													action: f.qualifiedName ?? f.name,
													title: f.name
												})}
										>
											<Play size={14} /> <span class="label">Run {viewTitle(f.name)}</span>
										</button>
									</li>
								{/each}
							</ul>
						{/if}
						{#if reports.length}
							<h3>Reports</h3>
							<ul class="flat">
								{#each reports as r (r.name)}
									<li>
										<button
											type="button"
											class="item"
											title={r.doc}
											onclick={() => ui.open({ kind: 'view', name: r.name, title: r.title })}
										>
											<FileText size={14} /> <span class="label">{r.title}</span>
										</button>
									</li>
								{/each}
							</ul>
						{/if}
						<details class="group" bind:open={packagesOpen}>
							<summary>Package diagrams</summary>
							{#if packagesOpen}
								<ul class="flat">
									{#each packages as p (p.element.key)}
										<li>
											<button
												type="button"
												class="item"
												onclick={() =>
													ui.open({
														kind: 'diagram',
														view: 'general',
														scope: p.element.name,
														title: p.element.label
													})}
											>
												<Network size={14} /> <span class="label">{p.element.label}</span>
											</button>
										</li>
									{/each}
								</ul>
							{/if}
						</details>
					</div>
				</section>
			{/if}
			<div class="model">
				<section aria-labelledby="model-heading">
					<div class="section-head">
						<h2 id="model-heading">Model</h2>
						<!-- Escape or leaving the menu closes it. -->
						<div
							class="new-menu"
							role="presentation"
							onkeydown={(e) => {
								if (e.key === 'Escape' && newOpen) {
									newOpen = false;
									e.currentTarget.querySelector('button')?.focus();
								}
							}}
							onfocusout={(e) => {
								if (!e.currentTarget.contains(e.relatedTarget as Node | null)) newOpen = false;
							}}
						>
							<button
								type="button"
								class="mini"
								aria-expanded={newOpen}
								aria-controls="explorer-new"
								onclick={() => (newOpen = !newOpen)}
							>
								<Plus size={13} aria-hidden="true" /> New
							</button>
							{#if newOpen}
								<ul id="explorer-new" class="new-list" aria-label="New" {@attach showWhole}>
									{#each optionsFor(NEW_KINDS) as o (o.kind)}
										<li>
											<button type="button" class="item" onclick={() => add(o.kind)}>
												<KindGlyph
													kind={o.kind.replace(/ def$/, '')}
													isDefinition={o.kind.endsWith(' def') || o.kind === 'package'}
												/>
												<span class="label">{o.label}…</span>
											</button>
										</li>
									{/each}
									<li class="last">
										<button type="button" class="item" onclick={() => add()}>
											<Plus size={14} /> <span class="label">Other element…</span>
										</button>
									</li>
									<li>
										<button type="button" class="item" onclick={() => create({ kind: 'view' })}>
											<Table2 size={14} /> <span class="label">View…</span>
										</button>
									</li>
									<li>
										<button type="button" class="item" onclick={() => create({ kind: 'trade' })}>
											<Scale size={14} /> <span class="label">Trade study…</span>
										</button>
									</li>
									<li>
										<button type="button" class="item" onclick={() => create({ kind: 'fmea' })}>
											<ShieldAlert size={14} /> <span class="label">FMEA…</span>
										</button>
									</li>
									<li>
										<button type="button" class="item" onclick={() => create({ kind: 'hazard' })}>
											<TriangleAlert size={14} /> <span class="label">Hazard…</span>
										</button>
									</li>
									<li>
										<button type="button" class="item" onclick={() => create({ kind: 'dsm' })}>
											<Grid3x3 size={14} /> <span class="label">Dependency matrix…</span>
										</button>
									</li>
									<li>
										<button type="button" class="item" onclick={newFile}>
											<FilePlus size={14} /> <span class="label">File…</span>
										</button>
									</li>
								</ul>
							{/if}
						</div>
					</div>
					{#if userRoots.length}
						{@render tree(userRoots, 0, '')}
					{:else}
						<EmptyState
							compact
							title="Nothing in the model yet"
							actions={[{ label: 'How to start', run: () => ui.showHelp('text-diagrams-tables') }]}
						>
							Write <code>package Name {'{ }'}</code> in a <code>.sysml</code> file under Files, and add
							parts and requirements inside it.
						</EmptyState>
					{/if}
				</section>
				{#if libraryRoots.length}
					<details class="libraries" bind:open={librariesOpen}>
						<summary>Project libraries</summary>
						{#if librariesOpen}{@render tree(libraryRoots, 0, 'libraries/')}{/if}
					</details>
				{/if}
				<details class="libraries" bind:open={standardOpen}>
					<summary>SysML standard library</summary>
					{#if standardOpen}
						{#if !standardIndex.length}
							<p class="empty">Reading the library…</p>
						{/if}
						{#each standardGroups as [folder, entries] (folder)}
							<details class="group">
								<summary>{folder || 'Library'}</summary>
								<ul class="flat">
									{#each entries as entry (entry.path)}
										<li>
											<button
												type="button"
												class="item"
												onclick={() => ui.open({ kind: 'library', path: entry.path })}
											>
												<BookLock size={14} />
												<span class="label">{entry.package}</span>
											</button>
										</li>
									{/each}
								</ul>
							</details>
						{/each}
					{/if}
				</details>
			</div>
		{/if}
	{:else}
		<FilesPanel {workspace} {ui} />
	{/if}
</nav>

{#if menu && ui.phone}
	<NodeMenu
		title={menu.element.label}
		items={menuItems(menu.element)}
		x={0}
		y={0}
		sheet
		onclose={closeMenu}
	/>
{/if}

<style>
	.explorer {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		height: 100%;
		overflow-y: auto;
		padding: var(--space-2);
		font-size: var(--text-sm);
	}
	/* Views and the model each scroll on their own, so a long list of views never hides the model. */
	@media (min-height: 34rem) {
		.explorer:not(.phone):has(> .views) {
			overflow: hidden;
		}
		.views {
			flex: none;
			max-height: 45%;
			overflow-y: auto;
			border-bottom: 1px solid var(--border);
		}
		.views .section-head {
			position: sticky;
			top: 0;
			z-index: 1;
			background: var(--surface);
		}
		.views + .model {
			flex: 1;
			min-height: 0;
			overflow-y: auto;
		}
	}
	.fold {
		display: flex;
		align-items: center;
		margin-left: calc(-1 * var(--space-2));
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		letter-spacing: inherit;
		text-transform: inherit;
		cursor: pointer;
	}
	.fold:hover {
		color: var(--text);
	}
	.tabs {
		display: flex;
		gap: 2px;
		padding: 2px;
		border-radius: var(--radius-sm);
		background: var(--surface-2);
	}
	.tabs button {
		flex: 1;
		height: 1.875rem;
		border: 0;
		border-radius: 4px;
		background: transparent;
		color: var(--text-2);
		font-weight: 550;
		cursor: pointer;
	}
	.tabs button[aria-selected='true'] {
		background: var(--surface);
		color: var(--text);
		box-shadow: var(--shadow-sm);
	}
	/* The field itself carries the border, so its focus ring is the global one. */
	.search {
		position: relative;
		display: flex;
		align-items: center;
		color: var(--text-3);
	}
	.search :global(svg) {
		position: absolute;
		left: var(--space-2);
		pointer-events: none;
	}
	.search input {
		flex: 1;
		min-width: 0;
		height: 2rem;
		padding: 0 var(--space-2) 0 calc(14px + 2 * var(--space-2));
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text);
	}
	h2 {
		margin: var(--space-2) var(--space-2) var(--space-1);
		font-size: var(--text-xs);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--text-3);
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.row {
		position: relative;
		display: flex;
		align-items: center;
	}
	/* An element's ⋯: on show when its row is pointed at, focused or selected (always on touch). */
	.more {
		display: grid;
		flex: none;
		place-items: center;
		width: 1.75rem;
		height: 1.75rem;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text-2);
		cursor: pointer;
		opacity: 0;
	}
	.row:hover .more,
	.row:focus-within .more,
	.item.selected + .more,
	.more[aria-expanded='true'] {
		opacity: 1;
	}
	.more:hover,
	.more[aria-expanded='true'] {
		background: var(--surface-2);
		color: var(--text);
	}
	.twisty {
		display: grid;
		place-items: center;
		flex: none;
		width: 1.5rem;
		height: 1.75rem;
		border: 0;
		background: transparent;
		color: var(--text-3);
		cursor: pointer;
		transition: transform var(--duration) var(--ease);
	}
	.twisty.open {
		transform: rotate(90deg);
	}
	.item {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex: 1;
		min-width: 0;
		/* Never wider than the explorer: a long name ends in "…" (rows in a plain list are not flex items). */
		max-width: 100%;
		min-height: 1.875rem;
		padding: 0 var(--space-2);
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text-2);
		text-align: left;
		cursor: pointer;
		-webkit-touch-callout: none;
		user-select: none;
	}
	.item:hover {
		background: var(--surface-hover);
		color: var(--text);
	}
	.item.selected {
		background: var(--accent-weak);
		color: var(--accent);
	}
	@media (forced-colors: active) {
		.item.selected {
			forced-color-adjust: none;
			background: SelectedItem;
			color: SelectedItemText;
		}
	}
	.label {
		flex: 1;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.id {
		flex: none;
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--text-3);
	}
	.count {
		min-width: 1.5rem;
		text-align: right;
		color: var(--text-3);
		font-variant-numeric: tabular-nums;
	}
	.empty {
		padding: var(--space-2);
		color: var(--text-3);
	}
	.result {
		width: 100%;
	}
	/* The name first: what it is part of has what is left. */
	.result .label {
		flex: 0 1 auto;
		min-width: 0;
	}
	.result .where {
		flex: 1 1000 3rem;
		min-width: 0;
		overflow: hidden;
		color: var(--text-3);
		font-size: var(--text-xs);
		text-align: right;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	h3 {
		margin: var(--space-3) var(--space-2) var(--space-1);
		color: var(--text-3);
		font-size: var(--text-xs);
		font-weight: 500;
	}
	.group summary {
		margin: var(--space-3) var(--space-2) var(--space-1);
		color: var(--text-3);
		font-size: var(--text-xs);
		cursor: pointer;
	}
	.libraries summary {
		margin: var(--space-2);
		color: var(--text-3);
		font-size: var(--text-xs);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		cursor: pointer;
	}
	.section-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}
	.mini {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 1.75rem;
		margin-right: var(--space-1);
		padding: 0 var(--space-2);
		border: 1px solid var(--border);
		border-radius: var(--radius-pill);
		background: var(--surface);
		color: var(--text-2);
		font-size: var(--text-xs);
		font-weight: 600;
		cursor: pointer;
	}
	.mini:hover,
	.mini[aria-expanded='true'] {
		border-color: var(--border-strong);
		color: var(--text);
	}
	.new-menu {
		position: relative;
	}
	.new-list {
		position: absolute;
		top: calc(100% + 4px);
		right: 0;
		z-index: 5;
		width: 12rem;
		padding: var(--space-1);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		background: var(--surface);
		box-shadow: var(--shadow-lg);
	}
	/* The icons and the kinds' chips take the same width, so the names line up. */
	.new-list :global(.item > svg) {
		box-sizing: content-box;
		padding: 0 2px;
	}
	.new-list .last {
		margin-bottom: var(--space-1);
		padding-bottom: var(--space-1);
		border-bottom: 1px solid var(--border);
	}
	@media (pointer: coarse) {
		.item,
		.twisty,
		.mini {
			min-height: 2.75rem;
		}
		.more {
			width: 2.75rem;
			height: 2.75rem;
			opacity: 1;
		}
	}
	.head {
		display: contents;
	}
	/* Phones: a full-screen browser of the model, sized for thumbs. */
	.phone .head {
		position: sticky;
		top: 0;
		z-index: 2;
		display: grid;
		gap: var(--space-2);
		margin: calc(-1 * var(--space-3)) calc(-1 * var(--space-3)) 0;
		padding: var(--space-3);
		background: color-mix(in oklab, var(--surface) 94%, transparent);
		backdrop-filter: blur(10px);
	}
	.phone {
		gap: var(--space-3);
		padding: var(--space-3) max(var(--space-3), env(safe-area-inset-right))
			calc(6rem + var(--sheet-cover, 0px)) max(var(--space-3), env(safe-area-inset-left));
		overscroll-behavior: contain;
		font-size: var(--text-md);
	}
	.phone .tabs {
		flex: none;
		padding: 3px;
		border-radius: 999px;
	}
	.phone .tabs button {
		height: 2.375rem;
		border-radius: 999px;
	}
	.phone .search {
		flex: none;
	}
	.phone .search :global(svg) {
		left: var(--space-3);
	}
	.phone .search input {
		height: 2.75rem;
		padding: 0 var(--space-3) 0 calc(14px + var(--space-3) + var(--space-2));
		border-radius: 999px;
		background: var(--surface-2);
	}
	.phone .search input:focus {
		border-color: var(--accent);
	}
	.phone .item {
		min-height: 2.75rem;
		border-radius: var(--radius-md);
	}
	.phone .twisty {
		width: 2rem;
		min-height: 2.75rem;
	}
	.phone .more {
		width: 2.75rem;
		height: 2.75rem;
		opacity: 1;
	}
</style>
