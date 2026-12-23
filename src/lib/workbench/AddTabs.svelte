<script lang="ts">
	import type { Snippet } from 'svelte';

	/** The two ways to add: something new, or something the project already has. */
	let {
		fresh,
		existing,
		start = 'new'
	}: { fresh: Snippet; existing: Snippet; start?: 'new' | 'existing' } = $props();

	// svelte-ignore state_referenced_locally
	let mode = $state(start);
	const uid = $props.id();
	const TABS = [
		{ id: 'new', label: 'New' },
		{ id: 'existing', label: 'Existing' }
	] as const;

	function onkeydown(event: KeyboardEvent) {
		if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
		event.preventDefault();
		mode = mode === 'new' ? 'existing' : 'new';
		document.getElementById(`${uid}-${mode}`)?.focus();
	}
</script>

<div class="add-tabs" role="tablist" aria-label="Add">
	{#each TABS as t (t.id)}
		<button
			type="button"
			role="tab"
			id="{uid}-{t.id}"
			aria-selected={mode === t.id}
			aria-controls="{uid}-panel"
			tabindex={mode === t.id ? 0 : -1}
			{onkeydown}
			onclick={() => (mode = t.id)}
		>
			{t.label}
		</button>
	{/each}
</div>
<div role="tabpanel" id="{uid}-panel" aria-labelledby="{uid}-{mode}">
	{@render (mode === 'new' ? fresh : existing)()}
</div>

<style>
	.add-tabs {
		margin-bottom: var(--space-3);
		display: flex;
		gap: 2px;
		padding: 2px;
		border-radius: var(--radius-sm);
		background: var(--surface-2);
	}
	button {
		flex: 1;
		height: 2rem;
		border: 0;
		border-radius: 4px;
		background: transparent;
		color: var(--text-2);
		font-weight: 550;
		cursor: pointer;
	}
	@media (pointer: coarse) {
		button {
			height: 2.5rem;
		}
	}
	button[aria-selected='true'] {
		background: var(--surface);
		color: var(--text);
		box-shadow: var(--shadow-sm);
	}
</style>
