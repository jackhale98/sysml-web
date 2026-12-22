<script lang="ts">
	/** How a table's rows are sorted and grouped: in its Sort menu, and in the phone's sheet. */
	import { ArrowDown, ArrowUp } from '@lucide/svelte';
	import type { RenderedTable } from '#lib/engine/types.ts';
	import { groupColumns } from './tableOrder.ts';

	let {
		table,
		sort = $bindable(null),
		descending = $bindable(false),
		group = $bindable(null),
		heading
	}: {
		table: RenderedTable;
		sort?: string | null;
		descending?: boolean;
		group?: string | null;
		heading: (column: string) => string;
	} = $props();

	const uid = $props.id();
	const sortable = $derived(
		table.columns.filter((_, c) => table.rows.some((r) => (r[c] ?? '') !== ''))
	);
	const groupable = $derived(groupColumns(table));
</script>

<div class="order">
	<label for="{uid}-sort">Sort by</label>
	<div class="pair">
		<select
			id="{uid}-sort"
			value={sort ?? ''}
			onchange={(e) => (sort = e.currentTarget.value || null)}
		>
			<option value="">As in the model</option>
			{#each sortable as column (column)}<option value={column}>{heading(column)}</option>{/each}
		</select>
		<button
			type="button"
			disabled={!sort}
			aria-label={descending ? 'Descending' : 'Ascending'}
			title={descending ? 'Descending' : 'Ascending'}
			onclick={() => (descending = !descending)}
		>
			{#if descending}<ArrowDown size={16} />{:else}<ArrowUp size={16} />{/if}
		</button>
	</div>
	{#if groupable.length}
		<label for="{uid}-group">Group by</label>
		<select
			id="{uid}-group"
			value={group ?? ''}
			onchange={(e) => (group = e.currentTarget.value || null)}
		>
			<option value="">None</option>
			{#each groupable as column (column)}<option value={column}>{heading(column)}</option>{/each}
		</select>
	{/if}
</div>

<style>
	.order {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: center;
		gap: var(--space-2) var(--space-3);
	}
	label {
		color: var(--text-2);
		font-size: var(--text-sm);
		white-space: nowrap;
	}
	.pair {
		display: flex;
		gap: var(--space-2);
	}
	select {
		flex: 1;
		width: 100%;
		min-width: 0;
		height: 2.25rem;
		padding: 0 var(--space-2);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
	}
	button {
		display: grid;
		place-items: center;
		flex: none;
		width: 2.25rem;
		height: 2.25rem;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		cursor: pointer;
	}
	button:disabled {
		opacity: 0.45;
		cursor: default;
	}
	@media (max-width: 760px) {
		select,
		button {
			height: 2.75rem;
			font-size: 1rem;
		}
		button {
			width: 2.75rem;
		}
	}
</style>
