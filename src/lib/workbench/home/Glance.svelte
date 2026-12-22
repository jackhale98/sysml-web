<script lang="ts">
	import { ArrowRight, X } from '@lucide/svelte';
	import type { ModelElement } from '#lib/project/elements.ts';
	import KindGlyph from '#lib/ui/KindGlyph.svelte';
	import { keywordOf, type Family } from '#lib/ui/kinds.ts';
	import type { FamilyCount } from './model.ts';

	let {
		families,
		ready,
		onpick
	}: {
		families: FamilyCount[];
		ready: boolean;
		/** Open an element of the chosen family. */
		onpick: (element: ModelElement) => void;
	} = $props();

	const LIMIT = 16;
	let chosen = $state<Family | null>(null);
	const current = $derived(families.find((f) => f.family === chosen) ?? null);
</script>

<section class="glance" aria-labelledby="glance-heading">
	<h3 id="glance-heading">Contents</h3>
	<ul class="strip">
		{#each families as f (f.family)}
			<li>
				<button
					type="button"
					class="tile"
					style:--fam="var(--kind-{f.family})"
					aria-pressed={chosen === f.family}
					aria-controls="glance-panel"
					disabled={!ready}
					onclick={() => (chosen = chosen === f.family ? null : f.family)}
				>
					<KindGlyph kind={f.glyph} isDefinition={true} size={20} />
					<span class="label">{f.label}</span>
					<span class="count">{ready ? f.total : '–'}</span>
				</button>
			</li>
		{/each}
	</ul>
	<div id="glance-panel" class="panel" aria-live="polite">
		{#if current}
			<div class="panel-inner" style:--fam="var(--kind-{current.family})">
				<div class="panel-head">
					<p>
						<strong>{current.label}</strong>
						{current.definitions}
						{current.definitions === 1 ? 'definition' : 'definitions'}, {current.usages}
						{current.usages === 1 ? 'usage' : 'usages'}
					</p>
					<button
						type="button"
						class="close"
						aria-label="Close {current.label}"
						onclick={() => (chosen = null)}
					>
						<X size={16} />
					</button>
				</div>
				{#if current.elements.length}
					<ul class="chips">
						{#each current.elements.slice(0, LIMIT) as e (e.key)}
							<li>
								<button type="button" class="chip" onclick={() => onpick(e)}>
									<KindGlyph kind={e.kind} isDefinition={e.isDefinition} size={18} />
									<span class="name">{e.label}</span>
									<span class="kw">{keywordOf(e.kind, e.isDefinition)}</span>
								</button>
							</li>
						{/each}
					</ul>
					{#if current.elements.length > LIMIT}
						<p class="more">
							<ArrowRight size={14} aria-hidden="true" />
							{current.elements.length - LIMIT} more in the explorer
						</p>
					{/if}
				{:else}
					<p class="more">None yet</p>
				{/if}
			</div>
		{/if}
	</div>
</section>

<style>
	.glance {
		display: grid;
		gap: var(--space-3);
		min-width: 0;
	}
	h3 {
		font-size: var(--text-lg);
		font-weight: 650;
	}
	.strip {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(15rem, 100%), 1fr));
		gap: 1px;
		margin: 0;
		padding: 0;
		overflow: hidden;
		list-style: none;
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		background: var(--surface);
	}
	.strip li {
		display: flex;
		box-shadow: 0 0 0 1px var(--border);
	}
	.tile {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: var(--space-2);
		width: 100%;
		min-height: 2.75rem;
		padding: 0 var(--space-3);
		border: 0;
		background: transparent;
		color: var(--text);
		text-align: left;
		cursor: pointer;
	}
	.tile:hover:not(:disabled) {
		background: var(--surface-hover);
	}
	.tile:focus-visible {
		outline-offset: -2px;
	}
	.tile[aria-pressed='true'] {
		background: color-mix(in oklab, var(--fam) 9%, var(--surface));
		box-shadow: inset 0 -2px 0 var(--fam);
	}
	.tile:disabled {
		cursor: default;
	}
	.count {
		color: var(--text-2);
		font-variant-numeric: tabular-nums;
	}
	.panel:empty {
		display: none;
	}
	.panel-inner {
		display: grid;
		gap: var(--space-3);
	}
	.panel-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
	}
	.panel-head p {
		color: var(--text-3);
		font-size: var(--text-sm);
	}
	.panel-head strong {
		margin-right: var(--space-2);
		color: var(--text);
		font-size: var(--text-md);
	}
	.close {
		display: grid;
		place-items: center;
		flex: none;
		width: 2.75rem;
		height: 2.75rem;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text-2);
		cursor: pointer;
	}
	.close:hover {
		background: var(--surface-hover);
		color: var(--text);
	}
	.chips {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(15rem, 100%), 1fr));
		gap: 0 var(--space-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.chip {
		display: grid;
		grid-template-columns: auto minmax(0, auto) 1fr;
		align-items: center;
		gap: var(--space-2);
		width: 100%;
		min-height: 2.5rem;
		padding: 0 var(--space-2);
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text);
		text-align: left;
		cursor: pointer;
	}
	.chip:hover {
		background: var(--surface-hover);
	}
	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.kw {
		color: var(--text-3);
		font-size: var(--text-xs);
		white-space: nowrap;
	}
	.more {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		color: var(--text-3);
		font-size: var(--text-sm);
	}
</style>
