<script lang="ts">
	/**
	 * Where an element moves to: an element of the model that can hold it;
	 * for a package also the top of a file, or of a new one.
	 */
	import ModelPicker from '#lib/create/ModelPicker.svelte';
	import { flatten } from '#lib/create/model.ts';
	import type { ModelElement } from '#lib/project/elements.ts';
	import { checkFilePath, folderOf } from '#lib/project/filenames.ts';
	import type { Workspace } from '#lib/project/workspace.svelte.ts';
	import { filesFor, owners, type Destination } from './arrange.ts';

	let {
		workspace,
		element,
		onchoose
	}: {
		workspace: Workspace;
		element: ModelElement;
		/** The place chosen; a string says what is wrong with it, null that there is none yet. */
		onchoose: (to: Destination | string | null) => void;
	} = $props();

	const uid = $props.id();
	const can = $derived(owners(workspace.tree, element));
	const files = $derived(filesFor(workspace.tree, workspace.paths, element));

	const NEW = '\u0000new';
	/** An owner (its qualified name) or a file; choosing one leaves the other. */
	let owner = $state<string[]>([]);
	let file = $state('');
	// svelte-ignore state_referenced_locally
	let newName = $state(`${element.label}.sysml`);

	const chosen = $derived.by((): Destination | string | null => {
		if (owner.length) {
			const row = flatten(workspace.tree).find(
				(r) => r.qualifiedName === owner[0] && can.has(r.node.element.key)
			);
			return row ? { owner: row.node.element } : null;
		}
		if (file !== NEW) return file ? { file } : null;
		const checked = checkFilePath(folderOf(element.file), newName, workspace.paths);
		return checked.error ?? (checked.path ? { file: checked.path } : null);
	});
	$effect(() => onchoose(chosen));
</script>

<ModelPicker
	tree={workspace.tree}
	bind:selected={() => owner, (next) => ((owner = next), (file = ''))}
	selectable={(e) => can.has(e.key)}
	single
	label="Inside"
	empty="Nothing else in the model can hold it."
/>
{#if element.kind === 'package'}
	<fieldset>
		<legend>Or at the top of a file</legend>
		{#snippet choice(value: string, label: string)}
			<label>
				<input
					type="radio"
					name="{uid}-file"
					{value}
					checked={file === value && !owner.length}
					onchange={() => ((file = value), (owner = []))}
				/>
				<span>{label}</span>
			</label>
		{/snippet}
		{#each files as f (f)}{@render choice(f, f)}{/each}
		{@render choice(NEW, 'New file')}
		{#if file === NEW}
			<input
				class="name"
				bind:value={newName}
				aria-label="New file name"
				autocomplete="off"
				autocapitalize="off"
				spellcheck="false"
			/>
		{/if}
	</fieldset>
{/if}

<style>
	fieldset {
		display: grid;
		gap: 0;
		min-width: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}
	legend {
		padding: 0 0 var(--space-1);
		color: var(--text-2);
		font-size: var(--text-sm);
		font-weight: 600;
	}
	label {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-height: 2.25rem;
		padding: 0 var(--space-2);
		font-size: var(--text-sm);
		overflow-wrap: anywhere;
		cursor: pointer;
	}
	.name {
		min-height: 2.75rem;
		padding: 0 var(--space-3);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		font: inherit;
		font-size: var(--text-md);
	}
	@media (max-width: 760px) {
		label {
			min-height: 2.75rem;
		}
	}
</style>
