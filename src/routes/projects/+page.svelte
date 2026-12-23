<script lang="ts">
	import Wordmark from '#lib/ui/Wordmark.svelte';
	import { onMount, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		CircleQuestionMark,
		Copy,
		Ellipsis,
		FileInput,
		FilePlus,
		Flashlight,
		FolderOpen,
		GitBranch,
		ListChecks,
		Pencil,
		Plus,
		Search,
		Settings as SettingsIcon,
		Trash2
	} from '@lucide/svelte';
	import { accounts } from '#lib/git/account.svelte.ts';
	import GitHubMark from '#lib/git/GitHubMark.svelte';
	import OpenRepository from '#lib/git/OpenRepository.svelte';
	import { takeResume } from '#lib/git/oauth.ts';
	import { keepRepository } from '#lib/git/project.ts';
	import type { Progress, RepoChoice } from '#lib/git/types.ts';
	import Settings from '#lib/settings/Settings.svelte';
	import { settings } from '#lib/settings/settings.svelte.ts';
	import { getEngine } from '#lib/engine/instance.ts';
	import {
		canOpenFolders,
		infoFromFiles,
		isProjectFile,
		pickFolder,
		readUploadedFolder,
		refusedNote
	} from '#lib/project/sources.ts';
	import {
		isTemplateId,
		loadTemplate,
		TEMPLATES,
		type TemplateId
	} from '#lib/project/templates/catalog.ts';
	import {
		deleteProject,
		duplicateProject,
		listProjects,
		newProjectId,
		persistStorage,
		renameProject,
		saveProject,
		type ProjectSummary,
		type StoredProject
	} from '#lib/project/store.ts';
	import type { ProjectFile } from '#lib/project/workspace.svelte.ts';
	import type { InterchangeImport } from '#lib/exchange/types.ts';
	import { pendingLabel } from '#lib/project/pending.ts';
	import InstallCard from '#lib/offline/InstallCard.svelte';
	import {
		forgetProject,
		lastProject,
		launchTarget,
		LAUNCH_PARAM,
		openedTimes
	} from '#lib/offline/launch.ts';
	import { pwa } from '#lib/offline/pwa.svelte.ts';
	import Logo from '#lib/ui/Logo.svelte';
	import { toasts } from '#lib/ui/toasts.svelte.ts';
	import ThemeToggle from '#lib/ui/ThemeToggle.svelte';

	let projects = $state<ProjectSummary[] | null>(null);
	let name = $state('');
	let description = $state('');
	let template = $state<TemplateId>('blank');
	const TEMPLATE_ICONS = { blank: FilePlus, requirements: ListChecks, flashlight: Flashlight };
	let busy = $state<string | null>(null);
	let error = $state<string | null>(null);
	let folderAccess = $state(false);
	let nameField: HTMLInputElement | undefined = $state();
	/** Opened with "New project"; with no projects yet it is open from the start. */
	let creating = $state(false);
	const formOpen = $derived(creating || projects?.length === 0);
	let confirmDelete = $state<string | null>(null);
	let githubOpen = $state(false);
	let settingsOpen = $state(false);

	onMount(() => {
		settings.init();
		accounts.init();
		folderAccess = canOpenFolders();
		const params = new URLSearchParams(location.search);
		// Also back from GitHub (signing in, or choosing repositories) after starting there.
		if (params.has('github') || location.hash === '#github' || takeResume('open-repository'))
			githubOpen = true;
		if (params.has('settings')) settingsOpen = true;
		const asked = params.get('template');
		if (isTemplateId(asked)) template = asked;
		void (async () => {
			await refresh();
			// The installed app was just opened: back into the project that was open, if any.
			const launched = params.has(LAUNCH_PARAM);
			const reopen = launchTarget({
				launched,
				last: lastProject(),
				stored: (projects ?? []).map((p) => p.id)
			});
			if (reopen) await goto(resolve('/p/[project]', { project: reopen }), { replaceState: true });
			else {
				// Here by choice: no project is open, so the next launch starts here.
				forgetProject();
				if (launched) history.replaceState(history.state, '', location.pathname);
			}
		})();
		if (params.has('new') || params.has('template') || location.hash === '#new') void startNew();
	});

	async function startNew() {
		creating = true;
		await tick();
		nameField?.focus();
	}

	async function refresh() {
		try {
			projects = await listProjects();
			opened = openedTimes();
		} catch (e) {
			projects = [];
			error = `This browser can't store projects: ${e instanceof Error ? e.message : String(e)}`;
		}
	}

	/** Store a project and open it; `note` is said once it is stored (what didn't come across). */
	async function keep(
		project: Omit<StoredProject, 'id' | 'created' | 'updated'>,
		label: string,
		note?: { message: string; tone: 'info' | 'error' }
	) {
		busy = label;
		error = null;
		try {
			const id = await newProjectId(project.info.name);
			const now = new Date().toISOString();
			await saveProject({ ...project, id, created: now, updated: now });
			// Stays until dismissed: it is read once the project has opened.
			if (note) toasts.show(note.message, { tone: note.tone, duration: 0 });
			void persistStorage();
			await goto(resolve('/p/[project]', { project: id }));
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
			busy = null;
		}
	}

	/** The engine takes seconds to load on a phone: started while the form is filled in. */
	const warmUp = () =>
		void getEngine()
			.version()
			.catch(() => {});

	async function create(event: SubmitEvent) {
		event.preventDefault();
		if (!name.trim()) return;
		busy = 'Creating…';
		const [{ viewLibraries }, { make }] = await Promise.all([
			import('#lib/engine/toolkit/views/libraries.ts'),
			loadTemplate(template)
		]);
		const starter = make(name.trim(), description, viewLibraries());
		await keep({ ...starter, origin: 'new', template }, 'Creating…');
	}

	/** Model files only: `.project.json` is kept as the project's info. */
	const modelFiles = (files: ProjectFile[]) =>
		files.filter((f) => f.path !== '.project.json' && isProjectFile(f.path));

	/** Why a folder didn't open: no model files, or none that are UTF-8. */
	const noModelFiles = (folder: { name: string; refused: string[] }) =>
		folder.refused.length
			? refusedNote(folder.refused)
			: `No .sysml or .kerml files in “${folder.name}”.`;
	const refusedNoteOf = (folder: { refused: string[] }) =>
		folder.refused.length
			? { message: refusedNote(folder.refused), tone: 'error' as const }
			: undefined;

	async function openFolder() {
		try {
			const folder = await pickFolder();
			if (!folder.files.some((f) => /\.(sysml|kerml)$/.test(f.path))) {
				error = noModelFiles(folder);
				return;
			}
			await keep(
				{
					info: infoFromFiles(folder.files, folder.name),
					files: modelFiles(folder.files),
					origin: 'folder',
					folder: folder.handle
				},
				'Opening…',
				refusedNoteOf(folder)
			);
		} catch (e) {
			if ((e as DOMException)?.name !== 'AbortError') error = String(e);
		}
	}

	async function uploadFolder(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		if (!input.files?.length) return;
		const folder = await readUploadedFolder(input.files);
		input.value = '';
		if (!folder.files.some((f) => /\.(sysml|kerml)$/.test(f.path))) {
			error = noModelFiles(folder);
			return;
		}
		await keep(
			{
				info: infoFromFiles(folder.files, folder.name),
				files: modelFiles(folder.files),
				origin: 'archive'
			},
			'Opening…',
			refusedNoteOf(folder)
		);
	}

	/** A SysML v2 JSON file waiting to be opened, with what came across. */
	let imported = $state<{
		result: InterchangeImport;
		source: string;
		name: string;
	} | null>(null);
	let importedOpen = $state(false);

	/** A `.json` file, or one whose content starts as JSON does (an archive starts with `PK`). */
	async function isJson(file: File): Promise<boolean> {
		if (/\.json$/i.test(file.name)) return true;
		if (/\.(kpar|zip)$/i.test(file.name)) return false;
		const start = new TextDecoder().decode(await file.slice(0, 64).arrayBuffer()).trimStart();
		return start.startsWith('[') || start.startsWith('{');
	}

	/** SysML v2 JSON (KerML 10.4 elements): the engine writes it as SysML text. */
	async function importJson(file: File) {
		busy = 'Reading the model…';
		error = null;
		try {
			const result = await getEngine().importInterchange(await file.text());
			imported = { result, source: file.name, name: file.name.replace(/\.json$/i, '') };
			importedOpen = true;
		} catch (e) {
			const message = (e instanceof Error ? e.message : String(e)).replace(/^\w*Error: /, '');
			error = `${file.name} could not be imported: ${message}`;
		} finally {
			busy = null;
		}
	}

	async function openImported() {
		if (!imported) return;
		// Plain data: the browser's storage can't keep reactive state.
		const { result, name } = $state.snapshot(imported);
		await keep({ info: { name: name.trim() }, files: result.files, origin: 'archive' }, 'Opening…');
	}

	async function importArchive(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		if (await isJson(file)) {
			await importJson(file);
			return;
		}
		busy = 'Reading the archive…';
		try {
			const { readProjectArchive } = await import('#lib/interchange/kpar.ts');
			const archive = await readProjectArchive(
				new Uint8Array(await file.arrayBuffer()),
				file.name.replace(/\.(kpar|zip)$/i, '')
			);
			const files = modelFiles(archive.files);
			// What didn't come across: project files that aren't text, and checks that didn't hold.
			const unreadable = archive.skipped.filter(isProjectFile);
			const leftOut = unreadable.length
				? `Left out ${unreadable.length === 1 ? 'a file that isn’t' : `${unreadable.length} files that aren’t`} readable as text (save as UTF-8 and import again): ${unreadable.join(', ')}.`
				: '';
			if (!files.some((f) => /\.(sysml|kerml)$/.test(f.path))) {
				error = `No .sysml or .kerml files in ${file.name}.${leftOut ? ` ${leftOut}` : ''}`;
				busy = null;
				return;
			}
			const notes = [leftOut, ...archive.warnings].filter(Boolean);
			await keep(
				{ info: archive.info, files, origin: 'archive' },
				'Opening…',
				notes.length
					? { message: `${file.name}: ${notes.join(' ')}`, tone: leftOut ? 'error' : 'info' }
					: undefined
			);
		} catch (e) {
			error = `${file.name} could not be read: ${e instanceof Error ? e.message : String(e)}`;
			busy = null;
		}
	}

	async function openFromGitHub(choice: RepoChoice, progress: Progress) {
		const { id } = await keepRepository(choice, progress);
		await goto(resolve('/p/[project]', { project: id }));
	}

	async function remove(id: string) {
		await deleteProject(id);
		confirmDelete = null;
		await refresh();
	}

	// --- Finding one of many ------------------------------------------------

	/** With this many projects or fewer, the list is read at a glance: no search or sort. */
	const HANDFUL = 5;
	const many = $derived((projects?.length ?? 0) > HANDFUL);
	let search = $state('');
	let order = $state<'opened' | 'name'>('opened');
	let opened = $state.raw<Record<string, string>>({});
	const shown = $derived.by(() => {
		const words = many ? search.trim().toLowerCase().split(/\s+/).filter(Boolean) : [];
		const found = (projects ?? []).filter((p) => {
			const text =
				`${p.info.name} ${p.info.description ?? ''} ${p.git ? `${p.git.owner}/${p.git.repo}` : ''}`.toLowerCase();
			return words.every((w) => text.includes(w));
		});
		const last = (p: ProjectSummary) => opened[p.id] ?? p.updated;
		return many && order === 'name'
			? found.sort((a, b) =>
					a.info.name.localeCompare(b.info.name, undefined, { numeric: true, sensitivity: 'base' })
				)
			: found.sort((a, b) => last(b).localeCompare(last(a)));
	});

	// --- Each project's menu ------------------------------------------------

	const uid = $props.id();
	const moreId = (id: string) => `${uid}-more-${id}`;
	let menuFor = $state<string | null>(null);
	let menu = $state<HTMLElement>();
	let renaming = $state<{ id: string; name: string } | null>(null);
	let renameField = $state<HTMLInputElement>();

	async function openMenu(id: string) {
		menuFor = id;
		await tick();
		menu?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
	}

	/** Back to the project's ⋯ button, so the keyboard keeps its place. */
	async function focusMore(id: string) {
		await tick();
		document.getElementById(moreId(id))?.focus();
	}

	function menuKeys(event: KeyboardEvent) {
		const items = [...(menu?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
		const at = items.indexOf(document.activeElement as HTMLElement);
		const id = menuFor;
		if (event.key === 'Escape' && id) {
			menuFor = null;
			void focusMore(id);
		} else if (event.key === 'ArrowDown') items[(at + 1) % items.length]?.focus();
		else if (event.key === 'ArrowUp') items[(at - 1 + items.length) % items.length]?.focus();
		else if (event.key === 'Home') items[0]?.focus();
		else if (event.key === 'End') items.at(-1)?.focus();
		else {
			if (event.key === 'Tab') menuFor = null;
			return;
		}
		event.preventDefault();
	}

	async function startRename(p: ProjectSummary) {
		menuFor = null;
		confirmDelete = null;
		renaming = { id: p.id, name: p.info.name };
		await tick();
		renameField?.select();
	}

	async function rename(event: SubmitEvent) {
		event.preventDefault();
		const to = renaming;
		if (!to?.name.trim()) return;
		renaming = null;
		await tryTo(() => renameProject(to.id, to.name.trim()));
		await focusMore(to.id);
	}

	async function duplicate(id: string) {
		menuFor = null;
		await tryTo(async () => {
			const copy = await duplicateProject(id);
			await refresh();
			await focusMore(copy);
		});
	}

	async function tryTo(change: () => Promise<unknown>) {
		error = null;
		try {
			await change();
			await refresh();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	/** Show which account a GitHub project saves with, when several are connected. */
	const severalAccounts = $derived(accounts.list.length > 1);

	/** Where a project came from, when that says something (one made here says nothing). */
	const ORIGIN: Record<StoredProject['origin'], string> = {
		new: '',
		folder: 'Folder on this computer',
		archive: 'Imported',
		demo: 'Demo',
		git: 'GitHub'
	};

	/** The line under a project's name, after its repository: what it is and when it changed. */
	function details(p: ProjectSummary): string {
		const account = p.git && severalAccounts && (p.git.account ?? accounts.github?.user.login);
		return [
			p.git ? (account ? `as @${account}` : '') : ORIGIN[p.origin],
			p.fileCount === 1 ? '1 file' : `${p.fileCount} files`,
			`edited ${ago(p.updated)}`
		]
			.filter(Boolean)
			.join(' · ');
	}

	function ago(iso: string): string {
		const minutes = Math.round((Date.now() - Date.parse(iso)) / 60000);
		if (minutes < 1) return 'just now';
		if (minutes < 60) return `${minutes} min ago`;
		const hours = Math.round(minutes / 60);
		if (hours < 24) return `${hours} h ago`;
		return new Date(iso).toLocaleDateString();
	}
</script>

<svelte:head>
	<title>Your projects · Tessera</title>
	<meta name="description" content="Create, open and import SysML v2 projects." />
</svelte:head>

<div class="page">
	<header class="top">
		<a class="brand" href={resolve('/')}><Logo size={26} /> <Wordmark height={19} /></a>
		<span class="tools">
			<a class="icon-button" href={resolve('/help')} aria-label="Help" title="Help">
				<CircleQuestionMark size={17} />
			</a>
			<button
				type="button"
				class="icon-button"
				aria-label="Settings"
				title="Settings"
				onclick={() => (settingsOpen = true)}
			>
				<SettingsIcon size={17} />
			</button>
			<ThemeToggle />
		</span>
	</header>

	<main>
		<div class="head">
			<div>
				<h1>Your projects</h1>
				<p class="lede">Kept in this browser. Save to GitHub or download to back up.</p>
			</div>
			<div class="ways">
				<button
					type="button"
					class="primary"
					aria-expanded={formOpen}
					onclick={startNew}
					disabled={!!busy}
				>
					<Plus size={16} aria-hidden="true" /> New project
				</button>
				<button
					type="button"
					onclick={() => (githubOpen = true)}
					disabled={!!busy || !pwa.online}
					aria-describedby={pwa.online ? undefined : 'github-offline'}
				>
					<GitHubMark size={16} /> Open from GitHub…
				</button>
				{#if folderAccess}
					<button type="button" onclick={openFolder} disabled={!!busy}>
						<FolderOpen size={16} aria-hidden="true" /> Open folder…
					</button>
				{:else}
					<label class="file-button">
						<FolderOpen size={16} aria-hidden="true" /> Open folder…
						<input
							type="file"
							webkitdirectory
							multiple
							onchange={uploadFolder}
							aria-describedby="folder-copy"
						/>
					</label>
				{/if}
				<label class="file-button" title=".kpar, .zip or SysML v2 JSON">
					<FileInput size={16} aria-hidden="true" /> Import file…
					<input
						type="file"
						accept=".kpar,.zip,.json,application/zip,application/json"
						onchange={importArchive}
					/>
				</label>
			</div>
		</div>
		{#if !pwa.online}
			<p class="notice" id="github-offline">
				You're offline. Opening a repository needs a connection to GitHub.
			</p>
		{/if}
		{#if projects && !folderAccess}
			<p class="limit" id="folder-copy">
				This browser opens a copy of a folder and can't save back to it.
			</p>
		{/if}

		{#if error}<p class="error" role="alert">{error}</p>{/if}
		{#if busy}<p class="busy" role="status">{busy}</p>{/if}

		<InstallCard />

		{#if formOpen}
			<form class="new" onsubmit={create} oninput={warmUp} id="new" aria-label="New project">
				<div class="fields">
					<label>
						<span>Name</span>
						<input
							bind:this={nameField}
							bind:value={name}
							placeholder="e.g. Delivery drone"
							required
						/>
					</label>
					<label>
						<span>Description <small>(optional)</small></span>
						<input bind:value={description} />
					</label>
				</div>
				<fieldset class="templates">
					<legend>Start from</legend>
					{#each TEMPLATES as t (t.id)}
						{const Icon = $derived(TEMPLATE_ICONS[t.id])}
						<label class={['template', { chosen: template === t.id }]}>
							<input type="radio" name="template" value={t.id} bind:group={template} />
							<span class="template-icon" aria-hidden="true"><Icon size={18} /></span>
							<span class="template-text">
								<strong>{t.title}</strong>
								<span>{t.summary}</span>
							</span>
						</label>
					{/each}
				</fieldset>
				<div class="form-actions">
					<button type="submit" class="primary" disabled={!!busy || !name.trim()}>
						Create project
					</button>
					{#if projects?.length}
						<button type="button" onclick={() => (creating = false)}>Cancel</button>
					{/if}
				</div>
			</form>
		{/if}

		<section class="stored" aria-label="In this browser">
			{#if projects === null}
				<p class="muted">Looking…</p>
			{:else if projects.length === 0}
				<p class="muted">No projects yet.</p>
			{:else}
				{#if many}
					<div class="find">
						<label class="search">
							<Search size={16} aria-hidden="true" />
							<span class="visually-hidden">Search projects</span>
							<input type="search" bind:value={search} placeholder="Search" />
						</label>
						<label class="sort">
							<span>Sort by</span>
							<select bind:value={order} aria-label="Sort by">
								<option value="opened">Last opened</option>
								<option value="name">Name</option>
							</select>
						</label>
					</div>
				{/if}
				{#if shown.length === 0}
					<p class="muted" role="status">No project matches “{search.trim()}”.</p>
				{/if}
				<ul class="list">
					{#each shown as p (p.id)}
						<li>
							{#if renaming?.id === p.id}
								<form class="rename" onsubmit={rename}>
									<input
										bind:this={renameField}
										bind:value={renaming.name}
										aria-label="New name for {p.info.name}"
										required
										onkeydown={(e) => {
											if (e.key !== 'Escape') return;
											renaming = null;
											void focusMore(p.id);
										}}
									/>
									<button type="submit" class="primary" disabled={!renaming.name.trim()}>
										Rename
									</button>
									<button
										type="button"
										onclick={() => {
											renaming = null;
											void focusMore(p.id);
										}}
									>
										Cancel
									</button>
								</form>
							{:else}
								<a href={resolve('/p/[project]', { project: p.id })}>
									<strong>{p.info.name}</strong>
									{#if p.info.description}<span class="desc">{p.info.description}</span>{/if}
									<span class="meta">
										{#if p.git}
											<span class="gh">
												<GitHubMark size={12} />
												{p.git.owner}/{p.git.repo}
												<GitBranch size={12} aria-hidden="true" />{p.git.branch}
											</span>&nbsp;·
										{/if}{details(p)}
									</span>
									{#if pendingLabel(p)}
										<span class="pending">{pendingLabel(p)}</span>
									{/if}
								</a>
								{#if confirmDelete === p.id}
									<span class="confirm" role="group" aria-label="Delete {p.info.name}">
										<span>Delete from this browser?</span>
										<button type="button" class="danger" onclick={() => remove(p.id)}>
											Delete
										</button>
										<button
											type="button"
											onclick={() => {
												confirmDelete = null;
												void focusMore(p.id);
											}}
										>
											Cancel
										</button>
									</span>
								{:else}
									<button
										type="button"
										class="icon"
										id={moreId(p.id)}
										aria-label="{p.info.name}: more"
										aria-haspopup="menu"
										aria-expanded={menuFor === p.id}
										onclick={() => (menuFor === p.id ? (menuFor = null) : void openMenu(p.id))}
									>
										<Ellipsis size={18} aria-hidden="true" />
									</button>
								{/if}
								{#if menuFor === p.id}
									<div
										class="menu"
										role="menu"
										tabindex="-1"
										aria-label={p.info.name}
										bind:this={menu}
										onkeydown={menuKeys}
										onfocusout={(e) => {
											const to = e.relatedTarget as Node | null;
											if (
												!e.currentTarget.contains(to) &&
												to !== document.getElementById(moreId(p.id))
											)
												menuFor = null;
										}}
									>
										<button type="button" role="menuitem" onclick={() => startRename(p)}>
											<Pencil size={15} aria-hidden="true" /> Rename
										</button>
										<button type="button" role="menuitem" onclick={() => duplicate(p.id)}>
											<Copy size={15} aria-hidden="true" /> Duplicate
										</button>
										<button
											type="button"
											role="menuitem"
											class="delete"
											onclick={() => {
												menuFor = null;
												confirmDelete = p.id;
											}}
										>
											<Trash2 size={15} aria-hidden="true" /> Delete…
										</button>
									</div>
								{/if}
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
			{#if projects && !projects.some((p) => p.id === 'demo')}
				<p class="demo">
					<a href={resolve('/p/[project]', { project: 'demo' })}>Open the demo</a>: a delivery drone
					with requirements, interfaces, tests and an FMEA.
				</p>
			{/if}
		</section>
	</main>
</div>

<OpenRepository bind:open={githubOpen} run={openFromGitHub} />

<!-- Loaded when a JSON file is imported, to keep the first load small. -->
{#if imported}
	{#await import('#lib/exchange/ImportReport.svelte') then { default: ImportReport }}
		<ImportReport
			bind:open={importedOpen}
			bind:name={imported.name}
			result={imported.result}
			source={imported.source}
			busy={!!busy}
			onopen={openImported}
		/>
	{/await}
{/if}
<Settings bind:open={settingsOpen} />

<style>
	.page {
		min-height: 100dvh;
		background: var(--bg);
	}
	.top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		max-width: 72rem;
		margin: 0 auto;
		padding: var(--space-4) var(--space-5);
	}
	.brand {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		color: var(--text);
		font-weight: 700;
		text-decoration: none;
	}
	.tools {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
	}
	.icon-button {
		display: inline-grid;
		place-items: center;
		width: 2.125rem;
		height: 2.125rem;
		min-height: 0;
		padding: 0;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text-2);
		cursor: pointer;
	}
	.icon-button:hover {
		background: var(--surface-hover);
		color: var(--text);
	}
	.gh {
		display: inline-flex;
		vertical-align: bottom;
		align-items: center;
		gap: 4px;
	}
	main {
		max-width: 72rem;
		margin: 0 auto;
		padding: var(--space-4) var(--space-5) var(--space-8, 4rem);
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		justify-content: space-between;
		gap: var(--space-4) var(--space-5);
		margin-bottom: var(--space-5);
	}
	h1 {
		font-size: var(--text-2xl);
		letter-spacing: -0.02em;
	}
	.lede {
		margin-top: var(--space-1);
		color: var(--text-2);
	}
	.ways {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.notice {
		margin-bottom: var(--space-4);
		padding: var(--space-2) var(--space-3);
		border-radius: var(--radius-sm);
		background: var(--warn-weak);
		color: var(--text);
	}
	.limit {
		margin: calc(-1 * var(--space-2)) 0 var(--space-4);
		color: var(--text-2);
		font-size: var(--text-sm);
	}
	.error {
		margin-bottom: var(--space-4);
		padding: var(--space-3);
		border-radius: var(--radius-md);
		background: color-mix(in oklab, var(--danger) 12%, var(--surface));
		color: var(--text);
	}
	.busy {
		margin-bottom: var(--space-4);
		color: var(--text-2);
	}
	.new {
		display: grid;
		gap: var(--space-4);
		margin-bottom: var(--space-5);
		padding: var(--space-4);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		background: var(--surface);
	}
	.fields {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
		gap: var(--space-3) var(--space-4);
	}
	.form-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.fields label {
		display: grid;
		gap: 4px;
		min-width: 0;
		color: var(--text-2);
		font-size: var(--text-sm);
	}
	.templates {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
		min-width: 0;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		border: 0;
	}
	.templates legend {
		margin-bottom: 4px;
		padding: 0;
		color: var(--text-2);
		font-size: var(--text-sm);
	}
	.template {
		position: relative;
		display: flex;
		align-items: center;
		gap: var(--space-3);
		width: 100%;
		justify-content: flex-start;
		min-height: 2.75rem;
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		background: var(--surface);
		color: var(--text);
		font: inherit;
		font-weight: 400;
		text-align: left;
		cursor: pointer;
	}
	.template:hover {
		border-color: var(--border-strong);
	}
	.template.chosen {
		border-color: var(--accent);
		background: var(--accent-weak);
		box-shadow: inset 0 0 0 1px var(--accent);
	}
	/* The radio covers the card, so a tap anywhere on it chooses it. */
	.template input {
		position: absolute;
		inset: 0;
		z-index: 1;
		width: 100%;
		height: 100%;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}
	.template:focus-within {
		outline: 2px solid var(--focus);
		outline-offset: 1px;
	}
	.template-icon {
		display: inline-grid;
		flex: none;
		place-items: center;
		width: 2rem;
		height: 2rem;
		border-radius: var(--radius-sm);
		background: var(--surface-2);
		color: var(--text-2);
	}
	.chosen .template-icon {
		background: var(--accent);
		color: var(--accent-text);
	}
	.template-text {
		display: grid;
		flex: 1;
		min-width: 0;
		gap: 1px;
	}
	.template-text strong {
		font-size: var(--text-sm);
	}
	.template-text span {
		color: var(--text-2);
		font-size: var(--text-xs);
		line-height: 1.35;
	}
	small {
		color: var(--text-3);
	}
	input:not([type='file'], [type='radio']),
	select {
		width: 100%;
		min-width: 0;
		height: 2.5rem;
		padding: 0 var(--space-3);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		font: inherit;
	}
	button,
	.file-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		min-height: 2.5rem;
		padding: 0 var(--space-4);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		font: inherit;
		font-weight: 550;
		white-space: nowrap;
		cursor: pointer;
	}
	button:hover:not(:disabled),
	.file-button:hover {
		background: var(--surface-hover);
	}
	button:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
	.file-button {
		position: relative;
		overflow: hidden;
	}
	.file-button input {
		position: absolute;
		inset: 0;
		opacity: 0;
		cursor: pointer;
	}
	.file-button:focus-within {
		outline: 2px solid var(--focus);
	}
	button.primary {
		border-color: transparent;
		background: var(--accent);
		color: var(--accent-text);
	}
	button.primary:hover:not(:disabled) {
		background: var(--accent-hover);
	}
	.muted {
		color: var(--text-2);
	}
	.find {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		margin-bottom: var(--space-3);
	}
	.search {
		position: relative;
		flex: 1;
		max-width: 22rem;
		color: var(--text-3);
	}
	.search :global(svg) {
		position: absolute;
		top: 50%;
		left: var(--space-3);
		translate: 0 -50%;
		pointer-events: none;
	}
	.search input {
		padding-left: 2.25rem;
	}
	.sort {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		color: var(--text-2);
		white-space: nowrap;
	}
	.list {
		margin: 0;
		padding: 0;
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		background: var(--surface);
		list-style: none;
	}
	.list:empty {
		display: none;
	}
	.list li {
		position: relative;
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}
	.list li + li {
		border-top: 1px solid var(--border);
	}
	.list a {
		display: grid;
		flex: 1;
		gap: 2px;
		min-width: 0;
		padding: var(--space-3) var(--space-4);
		color: var(--text);
		text-decoration: none;
	}
	.list a:hover strong {
		color: var(--accent);
	}
	.desc,
	.meta {
		overflow: hidden;
		color: var(--text-2);
		font-size: var(--text-sm);
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.meta {
		color: var(--text-3);
		font-size: var(--text-xs);
	}
	.pending {
		color: var(--warn);
		font-size: var(--text-xs);
		font-weight: 600;
	}
	.icon {
		width: 2.5rem;
		margin-right: var(--space-2);
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--text-2);
	}
	.menu {
		position: absolute;
		top: calc(50% + 1.25rem);
		right: var(--space-2);
		z-index: 6;
		display: grid;
		min-width: 11rem;
		padding: var(--space-1);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		background: var(--surface);
		box-shadow: var(--shadow-lg);
	}
	.menu button {
		justify-content: flex-start;
		padding: 0 var(--space-3);
		border: 0;
		background: transparent;
		font-weight: 400;
	}
	.menu .delete {
		color: var(--danger);
	}
	.rename {
		display: flex;
		flex: 1;
		flex-wrap: wrap;
		gap: var(--space-2);
		padding: var(--space-3);
	}
	.rename input {
		flex: 1 1 14rem;
	}
	.demo {
		margin-top: var(--space-4);
		color: var(--text-2);
	}
	.demo a {
		font-weight: 550;
	}
	.confirm {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		margin-right: var(--space-3);
		color: var(--text-2);
		font-size: var(--text-sm);
		white-space: nowrap;
	}
	button.danger,
	button.danger:hover:not(:disabled) {
		border-color: transparent;
		background: var(--danger);
		color: var(--surface);
	}
	@media (max-width: 760px) {
		/* Comfortable to tap. */
		button,
		.file-button,
		.icon-button {
			min-height: 2.75rem;
		}
		.icon,
		.icon-button {
			width: 2.75rem;
			height: 2.75rem;
		}
		.ways {
			display: grid;
			grid-template-columns: 1fr 1fr;
			width: 100%;
		}
		.ways > * {
			padding: 0 var(--space-2);
		}
		input:not([type='file'], [type='radio']),
		select {
			height: 2.75rem;
		}
		/* The question under the project's name, its buttons within reach. */
		.list li:has(.confirm) {
			flex-wrap: wrap;
		}
		.confirm {
			flex-wrap: wrap;
			width: 100%;
			margin: 0;
			padding: 0 var(--space-4) var(--space-3);
			white-space: normal;
		}
		.confirm span {
			width: 100%;
		}
		.sort span {
			display: none;
		}
	}
</style>
