<script lang="ts">
	import { untrack } from 'svelte';
	import { elementAt, placeOf, type ElementPlace } from '#lib/create/model.ts';
	import type { ModelElement } from '#lib/project/elements.ts';
	import type { Workspace } from '#lib/project/workspace.svelte.ts';
	import { createElement } from '#lib/create/element.ts';
	import AddForm from '#lib/workbench/AddForm.svelte';
	import { addPlaces } from '#lib/workbench/addPlaces.ts';
	import { addableIn, type AddKind } from '#lib/workbench/templates.ts';
	import type { WorkbenchUi } from '#lib/workbench/ui.svelte.ts';
	import SheetDialog from '#lib/ui/SheetDialog.svelte';
	import { keywordOf } from '#lib/ui/kinds.ts';
	import Sheet from './Sheet.svelte';

	/**
	 * Add an element by filling in a form (`ui.add`): a sheet on a phone, a
	 * dialog on wider screens. It starts with the kind and the place asked
	 * for, else the selected element, else the package of the open view
	 * (`addPlaces.ts`); both can be changed.
	 */
	let {
		workspace,
		ui,
		context = null
	}: { workspace: Workspace; ui: WorkbenchUi; context?: ModelElement | null } = $props();

	/** What was asked for, kept while the form is open. */
	let asked = $state.raw<{ owner: string | null; kind: AddKind | null }>({
		owner: null,
		kind: null
	});
	const choice = $derived(
		addPlaces(workspace.elements, workspace.tree, {
			...asked,
			selected: ui.selection?.key,
			context
		})
	);
	/** Where it goes, by name: the element's key changes with the text before it. */
	let at = $state.raw<ElementPlace | null>(null);
	/** A new form for each time it opens and for each place. */
	let round = $state(0);
	function goTo(element: ModelElement | null | undefined) {
		at = element ? placeOf(workspace.tree, element) : null;
		round++;
	}
	$effect.pre(() => {
		if (!ui.addSheet) return;
		untrack(() => {
			asked = { owner: ui.addOwner, kind: ui.addKind };
			goTo(choice.start);
			ui.addOwner = null;
			ui.addKind = null;
		});
	});
	/** Opened before the model was read: where it goes is known once it is. */
	const owner = $derived(at ? elementAt(workspace.tree, at) : (choice.start ?? null));
	const places = $derived(
		owner && !choice.places.some((p) => p.key === owner.key)
			? [owner, ...choice.places]
			: choice.places
	);

	const describe = (e: ModelElement) => `${e.label} (${keywordOf(e.kind, e.isDefinition)})`;
</script>

{#snippet form()}
	{#if !owner}
		<p class="none">
			{workspace.state.phase === 'ready'
				? 'Add a file with a package first.'
				: 'Reading the model…'}
		</p>
	{:else}
		<label class="owner">
			<span>Add inside</span>
			<select
				value={owner.key}
				onchange={(e) => goTo(places.find((p) => p.key === e.currentTarget.value))}
			>
				{#each places as c (c.key)}
					<option value={c.key}>{describe(c)}</option>
				{/each}
			</select>
		</label>
		{#key round}
			<AddForm
				{workspace}
				{owner}
				kinds={addableIn(owner)}
				initialKind={asked.kind ?? undefined}
				preview={!ui.phone}
				more
				onadd={async (element, another) => {
					const result = await createElement(workspace, owner, element);
					if (result.error !== null) return result.error;
					if (!another) ui.addSheet = false;
					const show = result.created.then((e) => e && ui.reveal(e.key));
					// The next one's ID follows this one's, once the model has read it.
					if (another) await show;
					return null;
				}}
				oncancel={() => (ui.addSheet = false)}
			/>
		{/key}
	{/if}
{/snippet}

{#if ui.phone}
	<Sheet bind:open={ui.addSheet} label="Add an element">
		{@render form()}
		<!-- Things made of several elements have guided forms of their own. -->
		<div class="forms">
			<span>Or make</span>
			{#each [['fmea', 'An FMEA'], ['hazard', 'A hazard'], ['trade', 'A trade study']] as const as [kind, label] (kind)}
				<button
					type="button"
					onclick={() => {
						ui.addSheet = false;
						ui.create = { kind };
					}}>{label}</button
				>
			{/each}
		</div>
	</Sheet>
{:else}
	<SheetDialog bind:open={ui.addSheet} title="Add an element" size="sm">
		{@render form()}
	</SheetDialog>
{/if}

<style>
	.owner {
		display: grid;
		gap: var(--space-1);
		margin: 0 0 var(--space-3);
		padding: 0 var(--space-1);
		color: var(--text-2);
		font-size: var(--text-sm);
	}
	select {
		height: 3rem;
		padding: 0 var(--space-3);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		background: var(--surface);
		color: var(--text);
	}
	/* The form sits in the sheet rather than floating as a card. */
	.owner ~ :global(form.add-form) {
		width: 100%;
		padding: 0 var(--space-1);
		border: 0;
		box-shadow: none;
		background: transparent;
	}
	.owner ~ :global(form.add-form input),
	.owner ~ :global(form.add-form select) {
		height: 3rem;
		border-radius: var(--radius-md);
	}
	.owner ~ :global(form.add-form textarea) {
		border-radius: var(--radius-md);
	}
	.owner ~ :global(form.add-form .buttons button) {
		height: 3rem;
		flex: 1;
		border-radius: var(--radius-md);
	}
	.owner ~ :global(form.add-form .where) {
		display: none;
	}
	.none {
		padding: var(--space-4) var(--space-2);
		color: var(--text-2);
	}
	.forms {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		margin-top: var(--space-4);
		padding: var(--space-3) var(--space-1) 0;
		border-top: 1px solid var(--border);
		color: var(--text-2);
		font-size: var(--text-sm);
	}
	.forms button {
		min-height: 2.75rem;
		padding: 0 var(--space-3);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-pill);
		background: var(--surface);
		color: var(--text);
		font: inherit;
		font-weight: 560;
		cursor: pointer;
	}
</style>
