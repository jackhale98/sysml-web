<script lang="ts">
	import { Search } from '@lucide/svelte';
	import ElementRow from './ElementRow.svelte';
	import type { Reusable } from './reuse.ts';

	/** Find an element of the project by name, and pick it. */
	let {
		items,
		label,
		empty,
		onpick
	}: {
		/** The elements a search finds, the best first. */
		items: (query: string) => Reusable[];
		label: string;
		/** What to say when it finds none. */
		empty: (query: string) => string;
		onpick: (item: Reusable) => void;
	} = $props();

	const MOST = 60;
	let query = $state('');
	const found = $derived(items(query));
	const focus = (node: HTMLElement) => node.focus();
</script>

<div class="list">
	<label class="search">
		<Search size={15} aria-hidden="true" />
		<span class="visually-hidden">{label}</span>
		<input
			type="search"
			bind:value={query}
			placeholder={label}
			autocomplete="off"
			autocapitalize="off"
			spellcheck="false"
			{@attach focus}
		/>
	</label>
	{#if found.length}
		<ul aria-label="In the project">
			{#each found.slice(0, MOST) as item (item.element.key)}
				<li>
					<button type="button" onclick={() => onpick(item)}><ElementRow {...item} /></button>
				</li>
			{/each}
		</ul>
		{#if found.length > MOST}
			<p class="hint">{found.length - MOST} more. Type to narrow them down.</p>
		{/if}
	{:else}
		<p class="hint">{empty(query.trim())}</p>
	{/if}
</div>

<style>
	.list {
		display: grid;
		gap: var(--space-3);
		min-width: 0;
	}
	.search {
		position: relative;
		display: flex;
		align-items: center;
		color: var(--text-3);
	}
	.search :global(svg) {
		position: absolute;
		left: var(--space-3);
		pointer-events: none;
	}
	.search input {
		padding-left: calc(15px + 2 * var(--space-3));
	}
	ul {
		display: grid;
		align-content: start;
		max-height: min(20rem, 45dvh);
		margin: 0 calc(-1 * var(--space-2));
		padding: 0;
		overflow-y: auto;
		list-style: none;
	}
	li {
		min-width: 0;
	}
	li button {
		width: 100%;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		text-align: left;
		cursor: pointer;
	}
	li button {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-width: 0;
		min-height: 2.75rem;
		padding: var(--space-1) var(--space-2);
		color: var(--text);
	}
	li button:hover {
		background: var(--surface-2);
	}
	.search input {
		width: 100%;
		min-width: 0;
		height: 2.25rem;
		padding-right: var(--space-3);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		font: inherit;
		font-size: max(var(--text-sm), 16px);
	}
	@media (pointer: fine) {
		.search input {
			font-size: var(--text-sm);
		}
		li button {
			min-height: 2.5rem;
		}
	}
	@media (pointer: coarse) {
		.search input {
			height: 3rem;
			border-radius: var(--radius-md);
		}
	}
	.hint {
		color: var(--text-3);
		font-size: var(--text-xs);
	}
</style>
