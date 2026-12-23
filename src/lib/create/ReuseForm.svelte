<script lang="ts">
	import { untrack } from 'svelte';
	import { modelContext } from '#lib/diagram/modelContext.ts';
	import type { ModelElement } from '#lib/project/elements.ts';
	import type { Workspace } from '#lib/project/workspace.svelte.ts';
	import type { AddKind } from '#lib/workbench/templates.ts';
	import ElementList from './ElementList.svelte';
	import ElementRow from './ElementRow.svelte';
	import {
		nameFor,
		reusable,
		useElement,
		useText,
		waysToUse,
		whereIs,
		type Reusable,
		type Way
	} from './reuse.ts';

	/**
	 * Add something the project already has: find it, then say how it is used
	 * where that isn't clear (a new part of its type, or a reference to it).
	 */
	let {
		workspace,
		owner,
		kind,
		element = null,
		preview = true,
		show,
		onadded,
		oncancel
	}: {
		workspace: Workspace;
		/** What it is used in. */
		owner: ModelElement;
		/** The kind asked for, listed first. */
		kind?: AddKind | undefined;
		/** What to use, when that is known already. */
		element?: ModelElement | null;
		/** Show the SysML it becomes. */
		preview?: boolean;
		/** On a diagram: which elements it can also show as they are, and showing one. */
		show?: {
			can: (element: ModelElement) => boolean;
			run: (element: ModelElement) => Promise<string | null>;
		};
		/** Written, with the new element once it is read (null: it has no name of its own). */
		onadded: (created: Promise<ModelElement | null>, name: string) => void;
		oncancel: () => void;
	} = $props();

	const uid = $props.id();
	type Choice = { id: 'show'; label: string } | Way;

	const ctx = $derived(modelContext(workspace));
	const list = (query: string) => reusable(owner, query, ctx, { kind, also: show?.can });

	let chosen = $state.raw<Reusable | null>(null);
	let how = $state<Choice['id']>('typed');
	let name = $state('');
	let many = $state('');
	let error = $state<string | null>(null);
	let busy = $state(false);

	const choicesFor = (element: ModelElement): Choice[] => [
		...(show?.can(element) ? [{ id: 'show' as const, label: 'Show it on this diagram' }] : []),
		...waysToUse(owner, element, ctx)
	];
	const choices = $derived(chosen ? choicesFor(chosen.element) : []);
	const choice = $derived(choices.find((c) => c.id === how));
	const way = $derived(choice && choice.id !== 'show' ? choice : null);
	const text = $derived(
		chosen && way && (!way.named || name.trim())
			? useText(workspace, owner, { element: chosen.element, way, name, many })?.text
			: null
	);

	function choose(item: Reusable) {
		chosen = item;
		how = choicesFor(item.element)[0]?.id ?? 'typed';
		name = nameFor(owner, item.element, ctx);
		many = '';
		error = null;
	}

	untrack(() => {
		if (element && choicesFor(element).length) choose({ element, where: whereIs(element, ctx) });
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (busy || !chosen || !choice) return;
		busy = true;
		const { element } = chosen;
		if (choice.id === 'show') error = (await show?.run(element)) ?? null;
		else {
			const done = await useElement(workspace, owner, { element, way: choice, name, many });
			error = done.error;
			if (done.error === null) onadded(done.created, name.trim());
		}
		busy = false;
	}

	const focus = (node: HTMLElement) => node.focus();
</script>

<form onsubmit={submit} aria-label="Use something from the project in {owner.label}">
	{#if !chosen}
		<ElementList
			items={list}
			label="Find in the project"
			empty={(q) =>
				q
					? `Nothing called “${q}” can be used in ${owner.label}.`
					: `Nothing in the project can be used in ${owner.label} yet.`}
			onpick={choose}
		/>
	{:else}
		<div class="chosen">
			<ElementRow {...chosen} />
			<button type="button" class="ghost small" onclick={() => (chosen = null)}>Change</button>
		</div>
		{#if choices.length > 1}
			<fieldset>
				<legend class="visually-hidden">How to use it</legend>
				{#each choices as c, i (c.id)}
					<label class="way">
						{#if i === 0}
							<input type="radio" bind:group={how} value={c.id} {@attach focus} />
						{:else}
							<input type="radio" bind:group={how} value={c.id} />
						{/if}
						{c.label}
					</label>
				{/each}
			</fieldset>
		{:else if choice}
			<p class="hint">{choice.label}</p>
		{/if}
		{#if way?.named}
			<div class={['fields', { two: way.kind === 'part' || way.kind === 'item' }]}>
				<label for="{uid}-name">
					<span>Name</span>
					<input id="{uid}-name" bind:value={name} autocomplete="off" required />
				</label>
				{#if way.kind === 'part' || way.kind === 'item'}
					<label for="{uid}-many">
						<span>How many</span>
						<input id="{uid}-many" bind:value={many} placeholder="1" autocomplete="off" />
					</label>
				{/if}
			</div>
		{/if}
		{#if preview && text}
			<pre aria-label="SysML that will be added">{text}</pre>
		{/if}
		{#if error}<p class="error" role="alert">{error}</p>{/if}
		<div class="buttons">
			<!-- First in the form, so the Enter key in a field uses it. -->
			<button type="submit" class="primary" disabled={busy}>
				{choice?.id === 'show' ? 'Show' : 'Add'}
			</button>
			<button type="button" class="ghost" onclick={oncancel}>Cancel</button>
		</div>
	{/if}
</form>

<style>
	form {
		display: grid;
		gap: var(--space-3);
		min-width: 0;
	}
	.chosen {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-width: 0;
		min-height: 2.75rem;
		padding: var(--space-1) var(--space-2);
		color: var(--text);
	}
	.chosen {
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
	}
	.hint {
		color: var(--text-3);
		font-size: var(--text-xs);
	}
	fieldset {
		display: grid;
		gap: var(--space-1);
		margin: 0;
		padding: 0;
		border: 0;
	}
	.way {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-height: 2rem;
		color: var(--text);
		cursor: pointer;
	}
	.way input {
		width: auto;
		height: auto;
		accent-color: var(--accent);
	}
	.fields {
		display: grid;
		gap: var(--space-2);
	}
	.fields.two {
		grid-template-columns: 2.4fr minmax(5.5rem, 1fr);
	}
	.fields label {
		display: grid;
		gap: var(--space-1);
		color: var(--text-2);
		font-size: var(--text-sm);
	}
	input {
		width: 100%;
		min-width: 0;
		height: 2.25rem;
		padding: 0 var(--space-3);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		font: inherit;
		font-size: max(var(--text-sm), 16px);
	}
	@media (pointer: fine) {
		input {
			font-size: var(--text-sm);
		}
		.chosen {
			min-height: 2.5rem;
		}
	}
	pre {
		margin: 0;
		padding: var(--space-2) var(--space-3);
		border-radius: var(--radius-sm);
		background: var(--surface-2);
		font-size: var(--text-xs);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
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
	.buttons button,
	.small {
		height: 2.25rem;
		padding: 0 var(--space-4);
		border-radius: var(--radius-sm);
		font-weight: 560;
		cursor: pointer;
	}
	.small {
		height: 2rem;
		padding: 0 var(--space-3);
		font-size: var(--text-sm);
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
	@media (pointer: coarse) {
		input:not([type='radio']),
		.buttons button {
			height: 3rem;
			border-radius: var(--radius-md);
		}
		.buttons button {
			flex: 1;
		}
		.way,
		.small {
			min-height: 2.75rem;
		}
	}
</style>
