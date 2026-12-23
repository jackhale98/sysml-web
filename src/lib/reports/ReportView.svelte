<script lang="ts">
	import '@fontsource-variable/source-serif-4';
	import '@fontsource-variable/source-serif-4/wght-italic.css';
	import { tick, untrack } from 'svelte';
	import {
		BookmarkPlus,
		Code,
		FileDown,
		FileText,
		LoaderCircle,
		Pencil,
		Plus,
		Printer
	} from '@lucide/svelte';
	import type { Engine } from '#lib/engine/client.ts';
	import { latestOnly } from '#lib/engine/latest.ts';
	import { download } from '#lib/project/sources.ts';
	import { isLibraryFile, type Workspace } from '#lib/project/workspace.svelte.ts';
	import { toasts } from '#lib/ui/toasts.svelte.ts';
	import { setField, undoAction } from '#lib/workbench/actions.ts';
	import type { WorkbenchUi } from '#lib/workbench/ui.svelte.ts';
	import { viewElementOf, viewNamed, viewTitle } from '#lib/workbench/views.ts';
	import { buildReport } from './build.ts';
	import type { ReportContext } from './context.ts';
	import type { BaselineStatus } from '#lib/project/baselines.ts';
	import {
		baselineText,
		type Block,
		type EditTarget,
		type ReportBaseline,
		type ReportDocument,
		type Section,
		type Text,
		type TreeItem
	} from './document.ts';
	import { darkFigures, diagramsToAdd, type DrawnBefore, type Figure } from './figures.ts';
	import { prepareReport, renderParts } from './gather.ts';
	import { standardReport } from './kinds.ts';
	import EditableValue from './EditableValue.svelte';
	import Prose from './Prose.svelte';
	import { fileName, toMarkdown } from './markdown.ts';
	import { APP_PRINT_CSS, pageCss, standaloneHtml } from './print.ts';
	import reportCss from './report.css?raw';

	/**
	 * A report view as a document to read, print and send: built from the
	 * model each time it changes, with names that select their element.
	 */
	let {
		name,
		workspace,
		ui,
		engine
	}: { name: string; workspace: Workspace; ui: WorkbenchUi; engine: Engine } = $props();

	let doc = $state.raw<ReportDocument | null>(null);
	let context = $state.raw<ReportContext | null>(null);
	let error = $state<string | null>(null);
	let article = $state<HTMLElement>();
	let scroller = $state<HTMLElement>();
	let generation = 0;
	/** Its texts and attributes can be changed where they are read. */
	let editing = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;

	const info = $derived(workspace.views.find((v) => v.name === name || v.qualifiedName === name));
	const standard = $derived(info?.isUsage ? undefined : standardReport(name));

	/** The baseline the model is, or was last at, as the report names it. */
	const reportBaseline = (status: BaselineStatus | null): ReportBaseline | null =>
		status ? { name: status.baseline.name, exact: status.exact } : null;

	/** While text is typed, only the newest is worked out. */
	const newest = latestOnly();
	const drawn: DrawnBefore = new Map();
	async function refresh(forEditing = untrack(() => editing || opening)) {
		const current = ++generation;
		try {
			const base = prepareReport(name, {
				views: workspace.views,
				analyses: Object.values(workspace.analyses),
				// As they are now: a table's lines are of these texts.
				texts: { ...workspace.files },
				tree: workspace.tree,
				requirements: workspace.requirements,
				project: workspace.info,
				isLibrary: isLibraryFile,
				revision: workspace.revision
					? {
							stamp: workspace.revision.stamp,
							info: workspace.revision,
							baseline: reportBaseline(workspace.revision.baseline)
						}
					: null
			});
			const ctx = await renderParts(base, engine, workspace.sourceFiles(), forEditing, drawn);
			if (current !== generation) return;
			context = ctx;
			doc = buildReport(ctx);
			error = null;
		} catch (e) {
			if (current !== generation) return;
			error = e instanceof Error ? e.message : String(e);
		}
	}

	$effect(() => {
		void workspace.analyses;
		void workspace.views;
		void name;
		// Saved to GitHub, or changed since: the revision it names.
		void workspace.revision?.stamp;
		void workspace.revision?.baseline;
		if (!Object.keys(workspace.analyses).length) return;
		const delay = untrack(() => doc) ? 400 : 0;
		clearTimeout(timer);
		timer = setTimeout(() => void newest(() => refresh()), delay);
		return () => clearTimeout(timer);
	});

	/** What can be edited is worked out first, so the document is drawn again once. */
	let opening = $state(false);
	async function edit() {
		if (editing) {
			editing = false;
			return;
		}
		opening = true;
		await refresh(true);
		opening = false;
		editing = true;
	}

	/** The change being saved, if any: what is printed or downloaded waits for it. */
	let lastChange: Promise<unknown> = Promise.resolve();
	function change(target: EditTarget, value: string): Promise<string | null> {
		const run = (async () => {
			const error = await setField(
				workspace,
				target.source,
				target.edit.field,
				value,
				value
					? `Changed the ${target.label.toLowerCase()} of ${target.of}`
					: `Removed the ${target.label.toLowerCase()} of ${target.of}`
			);
			// A paragraph says why beside it; a value has no room to.
			if (error && target.edit.kind !== 'longText') toasts.show(error, { tone: 'error' });
			return error;
		})();
		lastChange = run;
		return run;
	}

	/** Make the document again from the model as it is now. */
	async function remade() {
		await workspace.whenSettled();
		// A newer refresh takes over from this one: then it is that one's turn to finish.
		for (let i = 0, made = false; i < 5 && !made; i++) {
			const mine = generation + 1;
			await refresh();
			made = generation === mine;
		}
	}

	/** Do something with the document as it reads: without what is there to edit it. */
	async function asRead(run: () => void) {
		if (!editing) return run();
		await lastChange;
		await remade();
		editing = false;
		await tick();
		run();
		editing = true;
	}

	/** Show an element named in the report, staying in the report. */
	function select(key: string) {
		ui.select(key, 'table');
		if (!ui.phone) ui.inspectorOpen = true;
	}

	/** Open a diagram of the report on its canvas. */
	function openDiagram(view: string) {
		const info = workspace.views.find((v) => (v.qualifiedName ?? v.name) === view);
		if (!info) return;
		const name = viewNamed(workspace.views, info.name) === info ? info.name : view;
		ui.open({ kind: 'view', name, title: viewTitle(info.name) });
	}

	/** Under this part of its own size a diagram's text can't be read: it scrolls sideways instead. */
	const LEAST_SCALE = 0.5;
	/** A tall diagram is drawn smaller, to see more of it at once. */
	const TALL = 900;
	/** Printed on a page of its own, on its side. */
	const isWide = ({ width = 0, height = 0 }: Figure) => width > 1000 && width > 1.25 * height;
	function figureSize({ width, height }: Figure): string | undefined {
		if (!width || !height) return undefined;
		const scale = Math.max(LEAST_SCALE, Math.min(1, TALL / height));
		const least = Math.round(width * LEAST_SCALE);
		return `width: ${Math.round(width * scale)}px; max-width: max(100%, ${least}px)`;
	}
	/** A diagram that scrolls starts at its first box, and scrolls with the keyboard too. */
	const scrollable =
		({ startX, width }: Figure) =>
		(node: HTMLElement) => {
			// One already scrolled stays where it is when the document is made again.
			let started = node.scrollLeft > 0;
			const observer = new ResizeObserver(() => {
				const scrolls = node.scrollWidth > node.clientWidth + 1;
				if (scrolls) node.tabIndex = 0;
				else node.removeAttribute('tabindex');
				if (!scrolls || started) return;
				started = true;
				const at = startX && width ? (startX / width) * node.scrollWidth : 0;
				if (at > node.clientWidth * 0.8) node.scrollLeft = at - node.clientWidth / 2;
			});
			observer.observe(node);
			return () => observer.disconnect();
		};

	/** In-page links scroll the report rather than change the address. */
	function onclick(event: MouseEvent) {
		const link = (event.target as HTMLElement).closest('a[href^="#"]');
		if (!link) return;
		const target = document.getElementById(link.getAttribute('href')!.slice(1));
		if (!target) return;
		event.preventDefault();
		goTo(target.id, 'smooth');
		target.querySelector<HTMLElement>('.rd-heading')?.focus({ preventScroll: true });
	}

	// The chapter and section in view, for the mini contents.
	let current = $state<string | null>(null);
	const first = $derived(doc?.sections[0]);
	$effect(() => {
		const root = scroller;
		void doc;
		if (!root || !article) return;
		const places = [...article.querySelectorAll<HTMLElement>('.rd-chapter, .rd-chapter > section')];
		const inView: Record<string, boolean> = {};
		const observer = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) inView[entry.target.id] = entry.isIntersecting;
				current = places.findLast((p) => inView[p.id])?.id ?? current;
			},
			{ root, rootMargin: '-15% 0px -70% 0px' }
		);
		for (const p of places) observer.observe(p);
		return () => observer.disconnect();
	});

	const print = () => asRead(() => window.print());

	/**
	 * Bring a section to the top, scrolling the document alone:
	 * `scrollIntoView` moves the app around it too on a phone.
	 */
	function goTo(id: string, behavior: ScrollBehavior = 'instant') {
		const target = document.getElementById(id);
		if (!target || !scroller) return;
		const padding = parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0;
		const from = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
		scroller.scrollTo({ top: scroller.scrollTop + from - padding, behavior });
	}

	/** The document's markup without the app: names as plain text, headings from h1. */
	function exportMarkup(): string {
		if (!article) return '';
		const clone = article.cloneNode(true) as HTMLElement;
		clone.classList.remove('rd-printable');
		for (const source of clone.querySelectorAll('.rd-source')) source.remove();
		for (const button of clone.querySelectorAll('button.rd-ref')) {
			const span = document.createElement('span');
			span.className = 'rd-ref';
			span.textContent = button.textContent;
			button.replaceWith(span);
		}
		for (const heading of clone.querySelectorAll<HTMLElement>('h2, h3, h4, h5, h6')) {
			const level = Number(heading.tagName[1]) - 1;
			const replacement = document.createElement(`h${level}`);
			for (const attribute of heading.attributes)
				replacement.setAttribute(attribute.name, attribute.value);
			replacement.removeAttribute('tabindex');
			replacement.append(...heading.childNodes);
			heading.replaceWith(replacement);
		}
		for (const element of clone.querySelectorAll('[class]')) {
			const classes = [...element.classList].filter((c) => !c.startsWith('svelte-'));
			element.setAttribute('class', classes.join(' '));
			if (!classes.length) element.removeAttribute('class');
		}
		return clone.outerHTML;
	}

	const downloadHtml = () =>
		asRead(() => {
			if (!doc) return;
			download(
				fileName(doc, 'html'),
				standaloneHtml(doc, exportMarkup(), reportCss),
				'text/html;charset=utf-8'
			);
		});

	const downloadMarkdown = () =>
		asRead(() => {
			if (doc) download(fileName(doc, 'md'), toMarkdown(doc), 'text/markdown;charset=utf-8');
		});

	function showSource() {
		if (!info || info.builtin) return;
		showView(info);
	}

	/** A view or view def of the report in its SysML file, at its declaration. */
	function showView(view: { file: string; name: string }) {
		const element = viewElementOf(workspace.elements, view);
		if (element) ui.showInText(element, 'table');
		else ui.open({ kind: 'file', path: view.file });
	}

	/** The view def the report is typed by, where the project declares it (its chapters are its views). */
	const definitionInfo = $derived(
		info?.isUsage
			? workspace.views.find((v) => !v.isUsage && !v.builtin && v.name === info.definition)
			: undefined
	);

	/** The project's saved diagrams that can be made a chapter of this one, its own view. */
	const addable = $derived(
		editing && info?.isUsage && !info.builtin && !isLibraryFile(info.file)
			? diagramsToAdd(info, workspace.views)
			: []
	);
	let toAdd = $state('');
	let adding = $state(false);
	async function addDiagram() {
		const view = addable.find((v) => (v.qualifiedName ?? v.name) === toAdd);
		if (!view || !info || adding) return;
		adding = true;
		const { addDiagramChapter } = await import('./save.ts');
		const { error, edit } = await addDiagramChapter(workspace, info, view);
		if (error) toasts.show(error, { tone: 'error' });
		else {
			toasts.show(`Added ${viewTitle(view.name)} as a chapter`, {
				tone: 'success',
				...(edit !== undefined ? { action: undoAction(workspace, edit) } : {})
			});
			toAdd = '';
			await remade();
		}
		adding = false;
	}

	let saving = $state(false);
	async function save() {
		if (!context || !standard || saving) return;
		saving = true;
		try {
			const { saveReport } = await import('./save.ts');
			const result = await saveReport(workspace, engine, context, standard.definition);
			if ('error' in result) {
				toasts.show(result.error, { tone: 'error' });
				return;
			}
			const { edit } = result;
			toasts.show(`Saved as the view ${result.name}; change its expose to change what it covers.`, {
				tone: 'success',
				...(edit !== undefined ? { action: undoAction(workspace, edit) } : {})
			});
			// Open it once the model has been read again.
			for (let i = 0; i < 40; i++) {
				if (workspace.views.some((v) => v.name === result.name)) {
					ui.open({ kind: 'view', name: result.name, title: viewTitle(result.name) });
					break;
				}
				await new Promise((resolve) => setTimeout(resolve, 100));
			}
		} finally {
			saving = false;
		}
	}

	// The report's stylesheet and page set-up (headers, page numbers) while it is open.
	$effect(() => {
		const style = document.createElement('style');
		style.dataset.report = '';
		style.textContent = `${reportCss}\n${APP_PRINT_CSS}\n${darkFigures()}\n${doc ? pageCss(doc) : ''}`;
		document.head.append(style);
		return () => style.remove();
	});

	/** Text after a name, kept on its line when it starts with punctuation (", "). */
	/** Punctuation right after a link, kept on the link's line ("A, B"). */
	const PUNCTUATION = /^[,;.)]+/;
	function trailing(text: Text, i: number): string {
		const next = text[i + 1];
		return next && !next.ref && !next.code ? (next.text.match(PUNCTUATION)?.[0] ?? '') : '';
	}
	/** A plain run without the punctuation its preceding link already shows. */
	function rest(text: Text, i: number): string {
		const run = text[i]!;
		return i > 0 && text[i - 1]!.ref ? run.text.replace(PUNCTUATION, '') : run.text;
	}

	const tones = new Set(['ok', 'warn', 'bad']);
	const headingTag = (depth: number) => `h${Math.min(6, depth + 2)}`;
	const isEntry = (s: Section, depth: number) =>
		depth >= 2 && !s.sections.length && !!(s.tag || s.ref);
	const anchor = (id: string) => `rd-${id}`;
	const chapters = $derived(doc?.sections ?? []);
	/** The labels of a section's attributes: while editing they are set there, not listed again. */
	const setHere = (s: Section) => (editing ? (s.fields ?? []).map((f) => f.label) : []);
	const metaRows = $derived(
		doc
			? ([
					['Document', doc.number],
					['Version', doc.version],
					['Status', doc.status],
					['Author', doc.author],
					['Date', doc.date],
					['Revision', doc.revision],
					[
						'Baseline',
						doc.baseline &&
							(doc.baseline.exact ? doc.baseline.name : `${doc.baseline.name}, changed since`)
					]
				].filter(([, v]) => v) as [string, string][])
			: []
	);
</script>

{#snippet runs(text: Text)}{#each text as run, i (i)}{#if run.ref}<span class="rd-tie">
				<button type="button" class="rd-ref" onclick={() => select(run.ref!)}>
					{@render path(run.text)}
				</button>{trailing(text, i)}
			</span>{:else if run.code}<code>{run.text}</code>{:else}{@render path(
				rest(text, i)
			)}{/if}{/each}{/snippet}

<!-- A long name goes on to the next line after a `.` or `::`, not in the middle of a word. -->
{#snippet path(
	name: string
)}{#each name.split(/(?<=\w\.|::)(?=[A-Za-z_])/) as part, i (i)}{#if i}<wbr
			/>{/if}{part}{/each}{/snippet}

{#snippet tree(items: TreeItem[])}
	{#each items as item, i (i)}
		<li>
			{@render runs(item.text)}
			{#if item.children.length}<ul>{@render tree(item.children)}</ul>{/if}
		</li>
	{/each}
{/snippet}

{#snippet blocks(s: Section)}
	{#if editing && s.prose && !s.blocks.some((b) => 'edit' in b && b.edit === s.prose)}
		<Prose target={s.prose} onsave={change} {remade} />
	{/if}
	{#each s.blocks as b, i (i)}
		{#if editing && s.fields?.length && b.type === 'facts'}
			<dl class="rd-facts">
				{#each s.fields as f (f.label)}
					<dt>{f.label}</dt>
					<dd><EditableValue target={f} onsave={change} {remade} /></dd>
				{/each}
			</dl>
		{/if}
		{#if editing && 'edit' in b && b.edit}
			{const target = $derived(b.edit)}
			{const same = $derived(s.blocks.filter((o) => 'edit' in o && o.edit === target))}
			<!-- The paragraphs of one text are edited together. -->
			{#if same[0] === b}
				<Prose {target} onsave={change} {remade}>
					{#each same as o, k (k)}{@render block(o)}{/each}
				</Prose>
			{/if}
		{:else}{@render block(b, setHere(s))}{/if}
	{/each}
{/snippet}

{#snippet block(b: Block, without: string[] = [])}
	{#if b.type === 'paragraph'}
		<p class={{ 'rd-muted': b.muted }}>{@render runs(b.text)}</p>
	{:else if b.type === 'statement'}
		<p class="rd-statement">{@render runs(b.text)}</p>
	{:else if b.type === 'facts'}
		<dl class="rd-facts">
			{#each b.facts.filter((f) => !without.includes(f.label)) as fact, i (i)}
				<dt>{fact.label}</dt>
				<dd>{@render runs(fact.value)}</dd>
			{/each}
		</dl>
	{:else if b.type === 'table'}
		<div class="rd-table-wrap">
			<table class="rd-table">
				{#if b.caption}<caption>{b.caption}</caption>{/if}
				<thead>
					<tr>
						{#each b.columns as column, c (c)}
							<th scope="col" class={{ num: b.numeric?.[c] }}>{column}</th>
						{/each}
					</tr>
				</thead>
				<tbody>
					{#each b.rows as row, r (r)}
						<tr>
							{#each row as cell, c (c)}
								<td class={{ num: b.numeric?.[c] }} data-label={b.columns[c]}>
									{#if editing && b.edits?.[r]?.[c]}<EditableValue
											target={b.edits[r]![c]!}
											onsave={change}
											{remade}
										/>{:else}<span>{@render runs(cell)}</span>{/if}
								</td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else if b.type === 'metrics'}
		<dl class="rd-metrics">
			{#each b.items as m, i (i)}
				<div class="rd-metric {m.tone && tones.has(m.tone) ? m.tone : ''}">
					<dt>{m.label}</dt>
					<dd>
						{m.value}{#if m.detail}<span class="rd-detail">{m.detail}</span>{/if}
					</dd>
				</div>
			{/each}
		</dl>
	{:else if b.type === 'tree'}
		<ul class="rd-tree">{@render tree(b.items)}</ul>
	{:else if b.type === 'note'}
		<p class="rd-note {b.tone}"><strong>{b.label}</strong>{@render runs(b.text)}</p>
	{:else if b.type === 'diagram'}
		<figure class={['rd-figure', { 'rd-sideways': isWide(b) }]}>
			<div class="rd-diagram" role="img" aria-label={b.alt} {@attach scrollable(b)}>
				<div class="rd-picture" style={figureSize(b)}>
					<!-- Built by diagram.ts and export/svg.ts with every name escaped. -->
					<!-- eslint-disable-next-line svelte/no-at-html-tags -->
					{@html b.svg}
				</div>
			</div>
			<figcaption>
				{#if b.view}{const view = $derived(b.view)}<button
						type="button"
						class="rd-ref"
						title="Open this diagram"
						onclick={() => openDiagram(view)}
					>
						{b.caption}
					</button>{:else}{b.caption}{/if}
				{#if b.detail}<span>{b.detail}</span>{/if}
			</figcaption>
		</figure>
	{/if}
{/snippet}

{#snippet section(s: Section, depth: number)}
	<section
		id={anchor(s.id)}
		class={depth === 1 ? 'rd-chapter' : isEntry(s, depth) ? 'rd-entry' : 'rd-section'}
	>
		<svelte:element this={headingTag(depth)} class="rd-heading" tabindex="-1">
			<span class="rd-num">{s.number}</span>
			{#if s.tag}<span class="rd-tag">{s.tag}</span>{/if}
			{#if s.ref}<button type="button" class="rd-ref" onclick={() => select(s.ref!)}>
					{s.title}
				</button>{:else}<span>{s.title}</span>{/if}
			{#if s.badge}<span class="rd-badge {tones.has(s.badge.tone) ? s.badge.tone : ''}">
					{s.badge.text}
				</span>{/if}
		</svelte:element>
		{#if depth === 1 && s.source}
			{const src = $derived(s.source)}
			<!-- Where the chapter comes from in the model: on screen only. -->
			<p class="rd-source">
				<span>From</span>
				{#if src.file}
					<button
						type="button"
						onclick={() => showView({ file: src.file!, name: src.name })}
						title="Show this chapter's view in its SysML file"
					>
						<Code size={13} aria-hidden="true" /><code>view {src.name} : {src.definition}</code>
					</button>
				{:else}
					<code>view {src.name} : {src.definition}</code>
				{/if}
			</p>
		{/if}
		{@render blocks(s)}
		{#each s.sections as child (child.id)}{@render section(child, depth + 1)}{/each}
		{#if editing && s.addTo}
			<button type="button" class="add" onclick={() => ui.add({ owner: s.addTo! })}>
				<Plus size={14} aria-hidden="true" />Add to {s.title}
			</button>
		{/if}
	</section>
{/snippet}

<div class="report-screen" bind:this={scroller}>
	<div class="toolbar">
		<div class="what">
			<span class="eyebrow">{doc?.kindLabel ?? standard?.title ?? 'Report'}</span>
			<code class="keyword">
				{#if info?.isUsage}view {info.name}{info.definition ? ' : ' : ''}{#if definitionInfo}<button
							type="button"
							class="definition"
							onclick={() => showView(definitionInfo)}
							title="Show {info.definition}, which gives the report its chapters, in its SysML file"
						>
							{info.definition}
						</button>{:else}{info.definition ?? ''}{/if}{:else}view def {standard?.definition ??
						name}{/if}
			</code>
		</div>
		<div class="reading">
			<select
				class="goto"
				aria-label="Go to section"
				value={current ?? (first ? anchor(first.id) : '')}
				onchange={(e) => goTo(e.currentTarget.value)}
			>
				{#each chapters as c (c.id)}
					<option value={anchor(c.id)}>{c.number} {c.title}</option>
					{#each c.sections as s (s.id)}
						<option value={anchor(s.id)}>{s.number} {s.tag ? `${s.tag} ` : ''}{s.title}</option>
					{/each}
				{/each}
			</select>
			<button
				type="button"
				aria-pressed={editing || opening}
				disabled={!doc || opening}
				onclick={() => void edit()}
				title={editing ? 'Back to reading' : 'Change the text and attributes here'}
			>
				<Pencil size={16} aria-hidden="true" /><span>Edit</span>
			</button>
		</div>
		<div class="actions">
			<button type="button" onclick={print} disabled={!doc} title="Print, or save as PDF">
				<Printer size={16} aria-hidden="true" /><span>Print / PDF</span>
			</button>
			<button
				type="button"
				onclick={downloadHtml}
				disabled={!doc}
				title="Download as one HTML file"
			>
				<FileDown size={16} aria-hidden="true" /><span>HTML</span>
			</button>
			<button type="button" onclick={downloadMarkdown} disabled={!doc} title="Download as Markdown">
				<FileText size={16} aria-hidden="true" /><span>Markdown</span>
			</button>
			{#if info?.isUsage && !info.builtin}
				<button type="button" onclick={showSource} title="Show the view in its SysML file">
					<Code size={16} aria-hidden="true" /><span>SysML</span>
				</button>
			{:else if standard}
				<button
					type="button"
					onclick={save}
					disabled={!doc || saving}
					title="Save this report as a view"
				>
					<BookmarkPlus size={16} aria-hidden="true" /><span>Save to model</span>
				</button>
			{/if}
		</div>
	</div>

	{#if error}
		<p class="state" role="alert">The report could not be built: {error}</p>
	{:else if !doc}
		<p class="state">
			<LoaderCircle size={16} class="spin" aria-hidden="true" /> Building the report…
		</p>
	{:else}
		<div class="layout">
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
			<article class="rd rd-printable" bind:this={article} aria-label={doc.title} {onclick}>
				<header class="rd-title-page">
					<p class="rd-kind">{doc.kindLabel}</p>
					<h2 class="rd-title">{doc.title}</h2>
					<p class="rd-project">{doc.project}</p>
					{#if editing && doc.prose}
						<Prose target={doc.prose} onsave={change} {remade}>
							<p class="rd-description">{doc.description}</p>
						</Prose>
					{:else if doc.description}<p class="rd-description">{doc.description}</p>{/if}
					{#if info?.isUsage && definitionInfo}
						{const def = $derived(definitionInfo)}
						<!-- Where the chapters are defined: on screen only. -->
						<p class="rd-source">
							<span>Chapters from</span>
							<button
								type="button"
								onclick={() => showView(def)}
								title="Show the view def in its SysML file"
							>
								<Code size={13} aria-hidden="true" /><code>view def {def.name}</code>
							</button>
						</p>
					{/if}
					<dl class="rd-meta">
						{#each metaRows as [label, value] (label)}
							<div>
								<dt>{label}</dt>
								<dd>{value}</dd>
							</div>
						{/each}
						<div class="rd-wide">
							<dt>Covers</dt>
							<dd>
								{#if doc.scope.length}{#each doc.scope as s, i (i)}{i ? ', ' : ''}<code>
											{s}
										</code>{/each}{:else}The whole model{/if}
							</dd>
						</div>
					</dl>
					{#if doc.summary.length}
						<dl class="rd-metrics">
							{#each doc.summary as m (m.label)}
								<div class="rd-metric">
									<dt>{m.label}</dt>
									<dd>{m.value}</dd>
								</div>
							{/each}
						</dl>
					{/if}
				</header>

				<nav class="rd-contents" aria-labelledby="rd-contents-label">
					<h3 class="rd-label" id="rd-contents-label">Contents</h3>
					<ol>
						{#each chapters as c (c.id)}
							<li>
								<a href="#{anchor(c.id)}"><span class="rd-num">{c.number}</span>{c.title}</a>
								{#if c.sections.length}
									<ol>
										{#each c.sections as s (s.id)}
											<li>
												<a href="#{anchor(s.id)}">
													<span class="rd-num">{s.number}</span>{s.tag ? `${s.tag} ` : ''}{s.title}
												</a>
											</li>
										{/each}
									</ol>
								{/if}
							</li>
						{/each}
					</ol>
				</nav>

				{#each chapters as c (c.id)}{@render section(c, 1)}{/each}
				{#if addable.length}
					<div class="add-diagram">
						<select bind:value={toAdd} aria-label="Diagram to add as a chapter">
							<option value="">Choose a diagram…</option>
							{#each addable as v (v.qualifiedName)}
								<option value={v.qualifiedName ?? v.name}>{viewTitle(v.name)}</option>
							{/each}
						</select>
						<button type="button" class="add" disabled={!toAdd || adding} onclick={addDiagram}>
							<Plus size={14} aria-hidden="true" />Add as a chapter
						</button>
					</div>
				{/if}

				<footer class="rd-footer">
					Generated by Tessera from the {doc.project} model on {doc.date} ({doc.revision
						.charAt(0)
						.toLowerCase() + doc.revision.slice(1)}{doc.baseline
						? `; ${baselineText(doc.baseline).charAt(0).toLowerCase()}${baselineText(doc.baseline).slice(1)}`
						: ''}). View
					<code>{doc.view}</code>.
				</footer>
			</article>

			<nav class="mini-toc" aria-label="On this page">
				<p class="mini-title">On this page</p>
				<ol>
					{#each chapters as c (c.id)}
						<li>
							<a
								href="#{anchor(c.id)}"
								class={{ current: current === anchor(c.id) }}
								aria-current={current === anchor(c.id) ? 'location' : undefined}
								onclick={(event) => {
									event.preventDefault();
									goTo(anchor(c.id), 'smooth');
								}}
							>
								<span class="n">{c.number}</span>{c.title}
							</a>
							{#if c.sections.length && (current === anchor(c.id) || c.sections.some((s) => current === anchor(s.id)))}
								<ol class="within">
									{#each c.sections as s (s.id)}
										<li>
											<a
												href="#{anchor(s.id)}"
												class={{ current: current === anchor(s.id) }}
												aria-current={current === anchor(s.id) ? 'location' : undefined}
												onclick={(event) => {
													event.preventDefault();
													goTo(anchor(s.id));
												}}
											>
												{s.tag ?? s.title}
											</a>
										</li>
									{/each}
								</ol>
							{/if}
						</li>
					{/each}
				</ol>
			</nav>
		</div>
	{/if}
</div>

<style>
	/* A link and the comma after it wrap together; long names still wrap inside the link. */
	.rd-tie {
		white-space: nowrap;
	}
	.rd-tie :global(.rd-ref) {
		white-space: normal;
	}
	.report-screen {
		/* What is hidden for the eye in a table stays inside, and can't scroll the app around it. */
		position: relative;
		container: report / inline-size;
		height: 100%;
		overflow-y: auto;
		background: var(--bg);
		scroll-padding-top: 4.5rem;
	}
	.toolbar {
		position: sticky;
		top: 0;
		z-index: 2;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding: var(--space-2) var(--space-4);
		border-bottom: 1px solid var(--border);
		background: color-mix(in oklab, var(--bg) 88%, transparent);
		backdrop-filter: blur(8px);
	}
	.what {
		display: flex;
		align-items: baseline;
		gap: var(--space-3);
		min-width: 0;
	}
	.eyebrow {
		font-size: var(--text-sm);
		font-weight: 600;
		white-space: nowrap;
	}
	.keyword {
		overflow: hidden;
		color: var(--text-2);
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.keyword .definition {
		padding: 0;
		color: var(--accent);
		background: none;
		border: 0;
		font: inherit;
		text-decoration: underline dotted;
		text-underline-offset: 2px;
		cursor: pointer;
	}
	.rd :global(.rd-source) {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: -4px 0 12px;
		color: var(--text-3);
		font-size: var(--text-xs);
	}
	.rd :global(.rd-source button) {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 2px 6px;
		color: var(--accent);
		background: none;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		cursor: pointer;
	}
	.rd :global(.rd-source button:hover) {
		background: var(--surface-hover);
	}
	.rd :global(.rd-source code) {
		font-size: 11.5px;
	}
	@media print {
		.rd :global(.rd-source) {
			display: none;
		}
	}
	.reading {
		display: flex;
		flex-shrink: 0;
		gap: var(--space-2);
		margin-left: auto;
	}
	.goto {
		display: none;
		min-width: 0;
		height: 2rem;
		padding: 0 var(--space-2);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		font: inherit;
		font-size: var(--text-sm);
		text-overflow: ellipsis;
	}
	.add {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 2.5rem;
		margin-top: var(--space-4);
		padding: 0 var(--space-3);
		border: 1px dashed var(--border-strong);
		border-radius: var(--radius-sm);
		background: none;
		color: var(--accent);
		font-family: var(--rd-sans);
		font-size: var(--text-sm);
		font-weight: 600;
		cursor: pointer;
	}
	.add:hover:not(:disabled) {
		background: var(--accent-weak);
	}
	.add:disabled {
		color: var(--text-3);
		cursor: default;
	}
	.add-diagram {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin-top: var(--space-6);
		padding-top: var(--space-4);
		border-top: 1px solid var(--border);
	}
	.add-diagram .add {
		margin-top: 0;
	}
	.add-diagram select {
		min-width: 0;
		max-width: 100%;
		min-height: 2.5rem;
		padding: 0 var(--space-3);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		font: inherit;
		font-family: var(--rd-sans);
		font-size: var(--text-sm);
	}
	.actions {
		display: flex;
		flex-shrink: 0;
		gap: var(--space-2);
	}
	:is(.actions, .reading) button {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 2rem;
		padding: 0 var(--space-3);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		font: inherit;
		font-size: var(--text-sm);
		cursor: pointer;
		transition:
			border-color var(--duration) var(--ease),
			background var(--duration) var(--ease);
	}
	:is(.actions, .reading) button:hover:not(:disabled) {
		border-color: var(--border-strong);
		background: var(--surface-hover);
	}
	.reading button[aria-pressed='true'] {
		border-color: var(--accent);
		background: var(--accent-weak);
		color: var(--accent);
	}
	:is(.actions, .reading) button:disabled {
		opacity: 0.55;
		cursor: default;
	}
	.state {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		margin: var(--space-6) auto;
		max-width: 46rem;
		padding: 0 var(--space-5);
		color: var(--text-2);
	}
	.layout {
		display: grid;
		grid-template-columns: minmax(0, 50rem) 12.5rem;
		justify-content: center;
		align-items: start;
		gap: var(--space-6);
		padding: var(--space-6) var(--space-5) var(--space-7);
	}

	/* The report on a sheet of paper, in the app's colours. */
	@media screen {
		.layout :global(.rd) {
			--rd-paper: var(--surface);
			--rd-ink: var(--text);
			--rd-ink-2: var(--text-2);
			--rd-ink-3: var(--text-3);
			--rd-rule: var(--border);
			--rd-rule-strong: var(--border-strong);
			--rd-tint: var(--surface-2);
			--rd-accent: var(--accent);
			--rd-accent-weak: var(--accent-weak);
			--rd-ok: var(--ok);
			--rd-ok-weak: var(--ok-weak);
			--rd-warn: var(--warn);
			--rd-warn-weak: var(--warn-weak);
			--rd-bad: var(--danger);
			--rd-bad-weak: var(--danger-weak);
			--rd-structure: var(--kind-structure);
			--rd-interface: var(--kind-interface);
			min-width: 0;
			padding: 3.5rem 4rem 3rem;
			border: 1px solid var(--border);
			border-radius: var(--radius-md);
			box-shadow: var(--shadow-sm);
		}
	}
	.layout :global(.rd-ref) {
		padding: 0;
		border: 0;
		background: none;
		font: inherit;
		text-align: inherit;
		cursor: pointer;
	}
	.layout :global(button.rd-ref:hover) {
		color: var(--accent);
		text-decoration-color: var(--accent);
	}
	.layout :global(.rd-heading:focus) {
		outline: none;
	}
	.mini-toc {
		position: sticky;
		top: 4.25rem;
		max-height: calc(100vh - 8rem);
		overflow-y: auto;
		font-size: var(--text-sm);
	}
	.mini-title {
		margin: 0 0 var(--space-2);
		padding-left: var(--space-3);
		color: var(--text-3);
		font-size: var(--text-xs);
		font-weight: 600;
	}
	.mini-toc ol {
		margin: 0;
		padding: 0;
		list-style: none;
		border-left: 1px solid var(--border);
	}
	.mini-toc a {
		display: flex;
		gap: var(--space-2);
		margin-left: -1px;
		padding: 0.3rem var(--space-3);
		border-left: 2px solid transparent;
		color: var(--text-2);
		text-decoration: none;
		line-height: 1.35;
	}
	.mini-toc .within {
		border-left: 0;
	}
	.mini-toc .within a {
		padding-left: 2.25rem;
		font-size: var(--text-xs);
	}
	.mini-toc a:hover {
		color: var(--text);
	}
	.mini-toc a.current {
		border-left-color: var(--accent);
		color: var(--accent);
		font-weight: 550;
	}
	.mini-toc .n {
		min-width: 1.1rem;
		color: var(--text-3);
		font-variant-numeric: tabular-nums;
	}
	@container report (max-width: 1080px) {
		.layout {
			grid-template-columns: minmax(0, 50rem);
		}
		.mini-toc {
			display: none;
		}
		.goto {
			display: block;
			max-width: 14rem;
		}
	}
	@container report (max-width: 900px) {
		.what .keyword {
			display: none;
		}
	}
	@container report (max-width: 640px) {
		.what {
			display: none;
		}
		/* The way around and Edit stay on screen; the rest scrolls away with the title page. */
		.toolbar {
			top: calc(-1 * (3rem + var(--space-2)));
			flex-wrap: wrap;
			gap: var(--space-2);
		}
		.actions {
			order: -1;
			flex: 1 0 100%;
			justify-content: space-between;
		}
		.reading {
			flex: 1 0 100%;
		}
		.goto {
			flex: 1;
			max-width: none;
			height: 2.75rem;
			font-size: 16px;
		}
		.reading button {
			height: 2.75rem;
		}
		.actions button {
			flex: 1;
			justify-content: center;
			height: 3rem;
			padding: 0 var(--space-2);
		}
		.layout {
			padding: 0;
		}
	}
	@media screen {
		@container report (max-width: 640px) {
			.layout :global(.rd) {
				padding: var(--space-5) var(--space-4) var(--space-7);
				border: 0;
				border-radius: 0;
				box-shadow: none;
			}
		}
	}
	@container report (max-width: 440px) {
		.actions button {
			flex-direction: column;
			gap: 2px;
			height: 3rem;
			font-size: 0.6875rem;
			white-space: nowrap;
		}
	}
</style>
