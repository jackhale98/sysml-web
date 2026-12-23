<script lang="ts">
	/** A short value of the document (an attribute, a table's cell) changed as in a table. */
	import { tick } from 'svelte';
	import CellEditor from '#lib/workbench/CellEditor.svelte';
	import type { EditTarget } from './document.ts';

	let {
		target,
		onsave,
		remade
	}: {
		target: EditTarget;
		onsave: (target: EditTarget, value: string) => Promise<string | null>;
		/** Resolves once the document has been made again with what was saved. */
		remade: () => Promise<void>;
	} = $props();

	let editing = $state(false);
	/** What was saved, until the document has been made again with it. */
	let saved = $state.raw<{ value: string } | null>(null);
	const value = $derived(saved ? saved.value : target.value);
	let opener = $state<HTMLButtonElement>();

	async function close() {
		editing = false;
		await tick();
		// Back to where it was, unless leaving the field went elsewhere.
		if (document.activeElement === document.body) opener?.focus();
	}

	async function save(next: string) {
		const from = target;
		await close();
		const mine = (saved = { value: next });
		if (!(await onsave(from, next))) await remade();
		if (saved === mine) saved = null;
	}
</script>

{#if editing}
	<CellEditor
		edit={target.edit}
		{value}
		label="{target.label} of {target.of}"
		onsave={(v) => void save(v)}
		oncancel={() => void close()}
	/>
{:else}
	<button
		type="button"
		class="value"
		class:none={!value}
		class:choice={target.edit.kind.startsWith('enum')}
		bind:this={opener}
		onclick={() => (editing = true)}
		aria-label="{value ? 'Edit' : 'Add'} {target.label} of {target.of}{value ? `: ${value}` : ''}"
	>
		{value || 'Add'}
	</button>
{/if}

<style>
	.value {
		min-height: 1.75rem;
		padding: 0.1rem 0.4rem;
		border: 0;
		border-bottom: 1px dashed var(--border-strong);
		border-radius: var(--radius-sm) var(--radius-sm) 0 0;
		background: var(--surface-2);
		color: inherit;
		font: inherit;
		text-align: left;
		overflow-wrap: anywhere;
		cursor: pointer;
	}
	.value:hover {
		background: var(--accent-weak);
	}
	.choice::first-letter {
		text-transform: uppercase;
	}
	.none {
		color: var(--text-3);
	}
	@media (pointer: coarse) {
		.value {
			min-height: 2.5rem;
			min-width: 2.75rem;
		}
	}
</style>
