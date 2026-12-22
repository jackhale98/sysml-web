<script lang="ts">
	import { untrack } from 'svelte';
	import type { ModelElement } from '#lib/project/elements.ts';
	import type { Workspace } from '#lib/project/workspace.svelte.ts';
	import { addElement } from '#lib/workbench/actions.ts';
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
	let ownerKey = $state('');
	let round = $state(0);
	$effect.pre(() => {
		if (!ui.addSheet) return;
		untrack(() => {
			asked = { owner: ui.addOwner, kind: ui.addKind };
			ownerKey = choice.start?.key ?? '';
			ui.addOwner = null;
			ui.addKind = null;
			round++;
		});
	});
	const owner = $derived(choice.places.find((c) => c.key === ownerKey) ?? choice.start);

	const describe = (e: ModelElement) => `${e.label} (${keywordOf(e.kind, e.isDefinition)})`;
</script>

{#snippet form()}
	{#if !owner}
		<p class="none">Add a file with a package first.</p>
	{:else}
		<label class="owner">
			<span>Add inside</span>
			<select bind:value={ownerKey}>
				{#each choice.places as c (c.key)}
					<option value={c.key}>{describe(c)}</option>
				{/each}
			</select>
		</label>
		{#key `${round} ${owner.key}`}
			<AddForm
				ownerLabel={owner.label}
				kinds={addableIn(owner)}
				initialKind={asked.kind ?? undefined}
				onadd={async (kind, name, type) => {
					const error = await addElement(workspace, owner, kind, name, type);
					if (!error) ui.addSheet = false;
					return error;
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
	.owner ~ :global(form.add-form button) {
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
