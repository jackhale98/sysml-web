<script lang="ts">
	import { ArrowRight } from '@lucide/svelte';
	import type { Engine } from '#lib/engine/client.ts';
	import type { ModelElement } from '#lib/project/elements.ts';
	import { statusLabel, type Tone } from '#lib/project/status.ts';
	import { isLibraryFile, type Workspace } from '#lib/project/workspace.svelte.ts';
	import Meter from '#lib/ui/Meter.svelte';
	import Pill from '#lib/ui/Pill.svelte';
	import Glance from './home/Glance.svelte';
	import Hero from './home/Hero.svelte';
	import NextSteps from './home/NextSteps.svelte';
	import { runGuideAction, type GuideAction } from './guide.ts';
	import type { ProjectSession } from '#lib/project/session.svelte.ts';
	import {
		architecturePackage,
		countFamilies,
		describingPackage,
		docSummary,
		groupProblems
	} from './home/model.ts';
	import type { WorkbenchUi } from './ui.svelte.ts';

	let {
		workspace,
		ui,
		engine,
		session
	}: { workspace: Workspace; ui: WorkbenchUi; engine: Engine; session?: ProjectSession } = $props();
	const ready = $derived(workspace.state.phase === 'ready');

	/** Without a project description, the main package's doc comment stands in. */
	const describing = $derived(
		workspace.info && !workspace.info.description
			? describingPackage(workspace.tree, workspace.info.name)
			: null
	);
	/** The doc, or undefined while it is still being read. */
	let packageDoc = $state<string | null | undefined>(undefined);
	let docRequest = 0;
	const description = $derived.by(() => {
		if (workspace.info?.description) return workspace.info.description;
		const analysing = workspace.state.phase === 'idle' || workspace.state.phase === 'loading';
		if (analysing && !workspace.tree.length) return undefined; // not analysed yet
		return describing ? packageDoc : null;
	});
	$effect(() => {
		const element = describing;
		const request = ++docRequest;
		if (!element || !ready) return;
		void engine
			.elementDetails(workspace.sourceFiles(), element.file, element.span.start_row, element.name)
			.then((details) => {
				if (request === docRequest) packageDoc = details.doc ? docSummary(details.doc) : null;
			})
			.catch(() => {
				if (request === docRequest) packageDoc = null;
			});
	});

	const tourPath = $derived(workspace.paths.find((p) => /(^|\/)tour\.md$/i.test(p)) ?? null);
	const architecture = $derived(architecturePackage(workspace.tree));
	const families = $derived(countFamilies(workspace.elements));

	// ── Requirements ──────────────────────────────────────────────────────────
	const coverage = $derived(workspace.coverage);
	// One coverage rule (#lib/project/coverage.ts): directly, or through the requirements derived from it.
	const traced = $derived(workspace.requirements.filter((r) => r.satisfied && r.verified).length);
	const gaps = $derived(workspace.requirements.filter((r) => !r.satisfied || !r.verified));
	const GAP_LIMIT = 6;

	const TONE_ORDER: Tone[] = ['ok', 'info', 'warn', 'danger', 'muted'];
	const byStatus = $derived.by(() => {
		const counts: Record<string, { label: string; tone: Tone; count: number }> = {};
		for (const r of workspace.requirements) {
			const key = r.status ?? '';
			counts[key] ??= { ...statusLabel(r.status), count: 0 };
			counts[key].count += 1;
		}
		return Object.values(counts).sort(
			(a, b) => TONE_ORDER.indexOf(a.tone) - TONE_ORDER.indexOf(b.tone) || b.count - a.count
		);
	});

	// ── Problems ──────────────────────────────────────────────────────────────
	const errors = $derived(workspace.problems.filter((p) => p.severity === 'error').length);
	const warnings = $derived(workspace.problems.filter((p) => p.severity === 'warning').length);
	const problemGroups = $derived(groupProblems(workspace.problems));

	// ── Files: edited, then recently opened, then the richest ────────────────
	const elementsPerFile = $derived.by(() => {
		const counts: Record<string, number> = {};
		for (const e of workspace.elements) counts[e.file] = (counts[e.file] ?? 0) + 1;
		return counts;
	});
	const opened = $derived(ui.tabs.flatMap((t) => (t.kind === 'file' ? [t.path] : [])).reverse());
	const files = $derived.by(() => {
		const own = workspace.modelPaths.filter((p) => !isLibraryFile(p));
		const richest = [...own].sort(
			(a, b) => (elementsPerFile[b] ?? 0) - (elementsPerFile[a] ?? 0) || a.localeCompare(b)
		);
		const ordered = [...workspace.dirty, ...opened, ...richest];
		return [...new Set(ordered)].filter((p) => workspace.paths.includes(p)).slice(0, 6);
	});

	/** A message without the marks around its names. */
	const plain = (message: string) => message.replace(/`/g, '');
	function fileName(path: string) {
		return path.split('/').pop() ?? path;
	}
	function folderOf(path: string) {
		return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
	}

	// ── Navigation ────────────────────────────────────────────────────────────
	function showRequirement(key: string) {
		ui.select(key, 'table');
		ui.inspectorOpen = true;
		ui.mobilePane = 'inspector';
	}
	function showElement(element: ModelElement) {
		ui.open({ kind: 'file', path: element.file });
		ui.select(element.key, 'explorer');
	}
	function guide(action: GuideAction) {
		void runGuideAction(action, { ui, workspace, engine, session });
	}
	function showProblems() {
		ui.problemsOpen = true;
		ui.mobilePane = 'problems';
	}
</script>

{#snippet skeleton(width: string, height = '0.75rem')}
	<span class="skeleton" style:width style:height></span>
{/snippet}

<div class="home" data-home-scroll>
	<!-- Drawn once the project's files and description are known, so nothing moves when they arrive. -->
	{#if workspace.info}
		<div class="page" aria-busy={!ready}>
			<Hero
				{workspace}
				{ui}
				{description}
				{tourPath}
				{architecture}
				onread={() => guide('document')}
			/>

			{#if session}<NextSteps {workspace} {ui} {engine} {session} />{/if}

			<div class="columns">
				<div class="column">
					<section class="card" aria-labelledby="req-heading">
						<header class="card-head">
							<h3 id="req-heading">Requirements</h3>
							{#if ready}<span class="total">{coverage.total}</span>{/if}
							<button type="button" class="link" onclick={() => ui.open({ kind: 'requirements' })}>
								Open table <ArrowRight size={14} aria-hidden="true" />
							</button>
						</header>
						<div class="requirements">
							{#if ready && coverage.total === 0}
								<p class="empty">No requirements yet</p>
								<span class="empty-actions">
									<button
										type="button"
										class="small primary"
										onclick={() => guide('add-requirement')}
									>
										Add a requirement
									</button>
									<button type="button" class="small" onclick={() => guide('import-requirements')}>
										Import
									</button>
								</span>
							{:else}
								<div class="meters">
									<Meter
										label="Satisfied"
										value={coverage.satisfied}
										total={coverage.total}
										{ready}
									/>
									<Meter
										label="Has a test"
										value={coverage.verified}
										total={coverage.total}
										{ready}
									/>
									<Meter label="Both" value={traced} total={coverage.total} {ready} />
									<Meter
										label="Tests passed"
										value={coverage.passed}
										total={coverage.total}
										{ready}
									/>
								</div>
								<ul class="statuses" aria-label="By status">
									{#if ready}
										{#each byStatus as s (s.label)}
											<li><Pill tone={s.tone}>{s.label}</Pill> {s.count}</li>
										{/each}
									{:else}
										<li>{@render skeleton('14rem', '1.25rem')}</li>
									{/if}
								</ul>
							{/if}
						</div>
					</section>

					{#if !ready || coverage.total > 0}
						<section class="card attention" aria-labelledby="attention-heading">
							<header class="card-head">
								<h3 id="attention-heading">Gaps</h3>
								{#if ready}<span class="total">{gaps.length}</span>{/if}
							</header>
							<div class="gap-list">
								{#if !ready}
									<ul class="rows">
										{#each Array.from({ length: GAP_LIMIT }, (_, i) => i) as i (i)}
											<li class="row-skeleton">
												{@render skeleton('3.5rem')}{@render skeleton(`${50 + ((i * 17) % 35)}%`)}
											</li>
										{/each}
									</ul>
								{:else if gaps.length === 0}
									<p class="empty">Every requirement is satisfied and has a test.</p>
								{:else}
									<ul class="rows">
										{#each gaps.slice(0, GAP_LIMIT) as r (r.key)}
											<li>
												<button
													type="button"
													class="row gap-row"
													onclick={() => showRequirement(r.key)}
												>
													<span class="id mono">{r.id ?? '—'}</span>
													<span class="title">{r.title}</span>
													<span class="missing">
														{r.satisfied ? '' : 'Not satisfied'}{!r.satisfied && !r.verified
															? ', '
															: ''}{r.verified ? '' : r.satisfied ? 'No test' : 'no test'}
													</span>
												</button>
											</li>
										{/each}
									</ul>
									{#if gaps.length > GAP_LIMIT}
										<button
											type="button"
											class="link more"
											onclick={() => ui.open({ kind: 'requirements' })}
										>
											All {gaps.length}
											<ArrowRight size={14} aria-hidden="true" />
										</button>
									{/if}
								{/if}
							</div>
						</section>
					{/if}
				</div>

				<div class="column">
					<section class="card" aria-labelledby="problems-heading">
						<header class="card-head">
							<h3 id="problems-heading">Problems</h3>
							<button type="button" class="link" onclick={showProblems}>
								Review <ArrowRight size={14} aria-hidden="true" />
							</button>
						</header>
						<div class="problems">
							{#if !ready}
								{@render skeleton('9rem')}
							{:else if !problemGroups.length}
								<p class="empty">No problems</p>
							{:else}
								<p class="tally">
									<span class={{ bad: errors > 0 }}>
										{errors}
										{errors === 1 ? 'error' : 'errors'}
									</span>,
									<span class={{ warned: warnings > 0 }}>
										{warnings}
										{warnings === 1 ? 'warning' : 'warnings'}
									</span>
								</p>
								<ul class="rows">
									{#each problemGroups.slice(0, 3) as g (g.severity + g.code)}
										<li>
											<button type="button" class="row group {g.severity}" onclick={showProblems}>
												<span class="group-text">{g.count > 1 ? g.label : plain(g.example)}</span>
												{#if g.count > 1}<span class="group-n">{g.count}</span>{/if}
											</button>
										</li>
									{/each}
								</ul>
							{/if}
						</div>
					</section>

					<section class="card" aria-labelledby="files-heading">
						<header class="card-head">
							<h3 id="files-heading">Files</h3>
							<span class="total">{workspace.modelPaths.length}</span>
						</header>
						<ul class="rows">
							{#each files as path (path)}
								<li>
									<button
										type="button"
										class="row file-row"
										onclick={() => ui.open({ kind: 'file', path })}
									>
										<span class="file-name">{fileName(path)}</span>
										<span class="file-meta">
											{workspace.dirty.has(path) ? 'Edited' : folderOf(path)}
										</span>
									</button>
								</li>
							{/each}
						</ul>
					</section>
				</div>
			</div>

			<Glance {families} {ready} onpick={showElement} />
		</div>
	{/if}
</div>

<style>
	.home {
		height: 100%;
		overflow-y: auto;
		container-type: inline-size;
		background: var(--bg);
	}
	.page {
		display: grid;
		gap: var(--space-5);
		max-width: 72rem;
		margin: 0 auto;
		padding: var(--space-4) var(--space-4) var(--space-7);
	}
	@container (min-width: 40rem) {
		.page {
			gap: var(--space-6);
			padding: var(--space-6) var(--space-6) var(--space-7);
		}
	}

	.columns,
	.column {
		display: grid;
		gap: var(--space-5);
		align-items: start;
		min-width: 0;
	}
	@container (min-width: 52rem) {
		.columns {
			grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
		}
	}
	.card {
		display: grid;
		gap: var(--space-3);
		min-width: 0;
		padding: var(--space-4);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		background: var(--surface);
	}
	.card-head {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-height: 2.25rem;
	}
	h3 {
		font-size: var(--text-lg);
		font-weight: 650;
	}
	.total {
		color: var(--text-3);
		font-variant-numeric: tabular-nums;
	}
	.link {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		flex: none;
		min-height: 2.75rem;
		margin: calc(-1 * var(--space-1)) calc(-1 * var(--space-2)) calc(-1 * var(--space-1)) auto;
		padding: 0 var(--space-2);
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--accent);
		font-weight: 600;
		cursor: pointer;
	}
	.link:hover {
		background: var(--accent-weak);
	}
	.link.more {
		justify-self: start;
		margin: 0 0 0 calc(-1 * var(--space-2));
	}
	.skeleton {
		display: inline-block;
		flex: none;
		border-radius: var(--radius-sm);
		background: var(--surface-2);
	}
	.empty {
		color: var(--text-2);
	}
	.empty-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.small {
		min-height: 2.75rem;
		padding: 0 var(--space-3);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		font: inherit;
		font-size: var(--text-sm);
		font-weight: 600;
		cursor: pointer;
	}
	.small:hover {
		background: var(--surface-hover);
	}
	.small.primary {
		border-color: transparent;
		background: var(--accent);
		color: var(--accent-text);
	}

	.requirements {
		display: grid;
		align-content: start;
		gap: var(--space-4);
		min-height: 9.5rem;
	}
	.meters {
		display: grid;
		gap: var(--space-3);
	}
	.statuses {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-4);
		margin: 0;
		padding: 0;
		list-style: none;
		color: var(--text-2);
		font-variant-numeric: tabular-nums;
	}
	.statuses li {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
	}

	.rows {
		display: grid;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.rows > li + li {
		border-top: 1px solid var(--border);
	}
	.row {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		width: calc(100% + 2 * var(--space-2));
		min-height: 2.75rem;
		margin: 0 calc(-1 * var(--space-2));
		padding: var(--space-1) var(--space-2);
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text);
		text-align: left;
		cursor: pointer;
	}
	.row:hover {
		background: var(--surface-hover);
	}

	.attention {
		container-type: inline-size;
	}
	.gap-list {
		display: grid;
		gap: var(--space-2);
		min-height: 17rem;
		align-content: start;
	}
	.row-skeleton {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		height: 2.75rem;
	}
	.gap-row {
		display: grid;
		grid-template-columns: 5rem minmax(0, 1fr);
		gap: 0 var(--space-3);
	}
	.id {
		color: var(--text-2);
		font-size: var(--text-xs);
		white-space: nowrap;
	}
	.title,
	.file-name,
	.file-meta {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.missing {
		grid-column: 2;
		color: var(--warn);
		font-size: var(--text-sm);
	}
	@container (min-width: 34rem) {
		.gap-row {
			grid-template-columns: 5rem minmax(0, 1fr) auto;
		}
		.missing {
			grid-column: auto;
		}
	}

	.problems {
		display: grid;
		gap: var(--space-2);
	}
	.tally {
		color: var(--text-2);
	}
	.bad {
		color: var(--danger);
		font-weight: 600;
	}
	.warned {
		color: var(--warn);
		font-weight: 600;
	}
	.group {
		box-shadow: inset 3px 0 0 var(--warn);
		border-radius: 0;
		padding-left: var(--space-3);
	}
	.group.error {
		box-shadow: inset 3px 0 0 var(--danger);
	}
	.group-text {
		display: -webkit-box;
		flex: 1;
		min-width: 0;
		overflow: hidden;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow-wrap: anywhere;
	}
	.group-n {
		color: var(--text-2);
		font-variant-numeric: tabular-nums;
	}

	.file-row {
		justify-content: space-between;
	}
	.file-name {
		flex: 0 1 auto;
	}
	.file-meta {
		flex: 0 1 auto;
		color: var(--text-3);
		font-size: var(--text-sm);
	}
</style>
