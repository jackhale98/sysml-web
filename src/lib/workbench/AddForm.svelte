<script lang="ts">
	import { tick, untrack } from 'svelte';
	import {
		fieldsOf,
		newElementText,
		nextIdIn,
		typeLabel,
		usualRequirementDef,
		type NewElement,
		type NewType
	} from '#lib/create/element.ts';
	import type { ModelElement } from '#lib/project/elements.ts';
	import type { Workspace } from '#lib/project/workspace.svelte.ts';
	import { optionsFor, type AddKind } from './templates.ts';
	import TypePicker from './TypePicker.svelte';
	import type { TypeSuggestion } from './typeSuggestions.ts';

	/**
	 * What a new element is, asked field by field: a requirement's ID, title
	 * and statement, a part's type and number, an attribute's value. The ID
	 * and a requirement's type start with what the project uses.
	 */
	let {
		workspace,
		owner,
		kinds,
		initialKind,
		preview = true,
		more = false,
		onadd,
		oncancel
	}: {
		workspace: Workspace;
		/** What it is added to. */
		owner: ModelElement;
		kinds: AddKind[];
		/** The kind chosen to start with. */
		initialKind?: AddKind;
		/** Show the SysML it becomes. */
		preview?: boolean;
		/** Offer "Add another", which keeps the form open for the next one, instead of Cancel. */
		more?: boolean;
		/** Adds it; gives back what is wrong, or null. `another`: the form stays open. */
		onadd: (element: NewElement, another: boolean) => Promise<string | null>;
		oncancel: () => void;
	} = $props();

	const uid = $props.id();
	const options = $derived(optionsFor(kinds));
	const usages = $derived(options.filter((o) => !o.kind.endsWith(' def')));
	const definitions = $derived(options.filter((o) => o.kind.endsWith(' def')));
	let kind = $state<AddKind>(untrack(() => initialKind) ?? 'part');
	// Keep the chosen kind valid for this owner.
	$effect.pre(() => {
		if (!kinds.includes(kind)) kind = kinds[0] ?? 'part';
	});
	const option = $derived(options.find((o) => o.kind === kind));
	const fields = $derived(fieldsOf(kind));
	const isRequirement = $derived(kind === 'requirement');

	let name = $state('');
	let doc = $state('');
	let many = $state('');
	let value = $state('');
	/** Undefined until changed: the project's next ID, and the definition its requirements use. */
	let id = $state<string>();
	let type = $state.raw<NewType | null>();
	let error = $state<string | null>(null);
	let busy = $state(false);
	let nameField = $state<HTMLInputElement>();

	const usual = $derived(isRequirement ? usualRequirementDef(workspace, owner) : null);
	const chosenType = $derived(type === undefined ? (usual ? { element: usual.key } : null) : type);
	const element = $derived<NewElement>({
		kind,
		name,
		id: id ?? (isRequirement ? nextIdIn(workspace, owner) : ''),
		doc,
		type: chosenType,
		many,
		value
	});
	const typeText = $derived(typeLabel(workspace, chosenType));

	/** A type picked from the list is that definition; anything else is what was typed. */
	function setType(text: string, suggestion?: TypeSuggestion) {
		if (!text) type = null;
		else if (suggestion?.source === 'project')
			type = { element: suggestion.id.slice('project:'.length) };
		else if (suggestion) type = { library: suggestion.id.slice('library:'.length) };
		else type = { text };
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		const another = (event.submitter as HTMLButtonElement | null)?.value === 'another';
		busy = true;
		error = await onadd(element, another);
		busy = false;
		if (error || !another) return;
		// The next one is likely of the same kind and type, with an ID and a name of its own.
		name = doc = many = value = '';
		id = undefined;
		await tick();
		nameField?.focus();
	}
</script>

<form class="add-form" onsubmit={submit} aria-label="Add to {owner.label}">
	<p class="where">Add to <strong>{owner.label}</strong></p>
	<label>
		<span>Kind</span>
		<select
			bind:value={
				() => kind,
				(next) => {
					kind = next;
					type = undefined;
					error = null;
				}
			}
		>
			{#if usages.length && definitions.length}
				{#each usages as o (o.kind)}
					<option value={o.kind}>{o.label}</option>
				{/each}
				<optgroup label="Definitions">
					{#each definitions as o (o.kind)}
						<option value={o.kind}>{o.label}</option>
					{/each}
				</optgroup>
			{:else}
				{#each options as o (o.kind)}
					<option value={o.kind}>{o.label}</option>
				{/each}
			{/if}
		</select>
	</label>
	<div class={['names', { 'with-id': fields.includes('id') }]}>
		{#if fields.includes('id')}
			<label>
				<span>ID</span>
				<input
					bind:value={() => element.id ?? '', (v) => (id = v)}
					autocomplete="off"
					autocapitalize="characters"
					spellcheck="false"
				/>
			</label>
		{/if}
		<label>
			<span>{isRequirement ? 'Title' : 'Name'}</span>
			<!-- svelte-ignore a11y_autofocus -->
			<input
				bind:this={nameField}
				bind:value={name}
				placeholder={option?.placeholder}
				autocomplete="off"
				autofocus
				required
			/>
		</label>
	</div>
	{#if fields.includes('doc')}
		<label>
			<span>
				{isRequirement ? 'Statement' : 'Description'}
				{#if !isRequirement}<small>(optional)</small>{/if}
			</span>
			<textarea
				bind:value={doc}
				rows={isRequirement ? 3 : 2}
				placeholder={isRequirement ? 'The system shall …' : undefined}></textarea>
		</label>
	{/if}
	{#if fields.includes('type')}
		<div class="field">
			<label for="{uid}-type">Type <small>(optional)</small></label>
			{#key kind}
				<TypePicker
					id="{uid}-type"
					value={typeText}
					{kind}
					file={workspace.text(owner.file) ?? ''}
					{workspace}
					placeholder="Choose or type a definition"
					emptyClears
					create={{
						label: (n) => `New ${kind} def ${n}`,
						run: (n) => (type = { create: n })
					}}
					oncommit={setType}
				/>
			{/key}
			{#if chosenType && 'create' in chosenType}
				<p class="hint">New {kind} definition</p>
			{/if}
		</div>
	{/if}
	{#if fields.includes('many')}
		<label>
			<span>How many <small>(optional)</small></span>
			<input bind:value={many} placeholder="1" autocomplete="off" />
		</label>
	{/if}
	{#if fields.includes('value')}
		<label>
			<span>Value <small>(optional)</small></span>
			<input
				class="mono"
				bind:value
				placeholder="1.2 [kg]"
				autocomplete="off"
				autocapitalize="off"
				spellcheck="false"
			/>
		</label>
	{/if}
	{#if preview && name.trim()}
		<pre class="preview" aria-label="SysML that will be added">{newElementText(
				element,
				typeText,
				owner
			)}</pre>
	{/if}
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	<div class="buttons">
		<!-- First in the form, so the Enter key in a field uses it. -->
		<button type="submit" class="primary" disabled={busy}>Add</button>
		{#if more}
			<button type="submit" class="ghost" value="another" disabled={busy}>Add another</button>
		{:else}
			<button type="button" class="ghost" onclick={oncancel}>Cancel</button>
		{/if}
	</div>
</form>

<style>
	.add-form {
		display: grid;
		gap: var(--space-3);
		width: min(20rem, 100%);
		padding: var(--space-4);
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		box-shadow: var(--shadow-lg);
	}
	.where {
		color: var(--text-2);
		font-size: var(--text-sm);
	}
	label,
	.field {
		display: grid;
		gap: var(--space-1);
		font-size: var(--text-sm);
		color: var(--text-2);
	}
	small {
		color: var(--text-3);
	}
	.names {
		display: grid;
		gap: var(--space-3);
	}
	.names.with-id {
		grid-template-columns: minmax(5.5rem, 1fr) 2.4fr;
		gap: var(--space-2);
	}
	.field label {
		display: inline;
	}
	.hint {
		color: var(--text-3);
		font-size: var(--text-xs);
	}
	textarea {
		padding: var(--space-2) var(--space-3);
		line-height: 1.45;
		resize: vertical;
	}
	.mono {
		font-family: var(--font-mono);
	}
	input,
	select {
		height: 2.25rem;
		padding: 0 var(--space-3);
	}
	input,
	select,
	textarea {
		width: 100%;
		min-width: 0;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		font: inherit;
		font-size: max(var(--text-sm), 16px);
	}
	@media (pointer: fine) {
		input,
		select,
		textarea {
			font-size: var(--text-sm);
		}
	}
	input:focus,
	select:focus,
	textarea:focus {
		outline: 2px solid var(--focus);
		outline-offset: 0;
	}
	.preview {
		margin: 0;
		padding: var(--space-2) var(--space-3);
		border-radius: var(--radius-sm);
		background: var(--surface-2);
		font-size: var(--text-xs);
		white-space: pre-wrap;
	}
	.error {
		color: var(--danger);
		font-size: var(--text-sm);
	}
	.buttons {
		/* Add is on the right, though it comes first for the Enter key. */
		display: flex;
		flex-direction: row-reverse;
		justify-content: flex-start;
		gap: var(--space-2);
	}
	button {
		height: 2.25rem;
		padding: 0 var(--space-4);
		border-radius: var(--radius-sm);
		font-weight: 560;
		cursor: pointer;
	}
	.primary {
		border: 0;
		background: var(--accent);
		color: var(--accent-text);
	}
	.primary:disabled {
		opacity: 0.6;
	}
	.ghost {
		border: 1px solid var(--border);
		background: var(--surface);
		color: var(--text);
	}
</style>
