<script lang="ts">
	/** Review mode's legend: what the marks mean, and what was removed (not drawn). */
	import { MARK_WORDS, reviewMarks } from '#lib/review/marks.svelte.ts';

	let { removed }: { removed: string[] } = $props();
</script>

<div class="review-legend" role="note" aria-label="Review changes">
	<strong>Review</strong>
	<span class="key added">{MARK_WORDS.added.badge}</span>
	<span class="key changed">{MARK_WORDS.changed.badge}</span>
	{#if removed.length}
		<span class="removed">
			Removed: {removed.slice(0, 3).join(', ')}{removed.length > 3
				? ` and ${removed.length - 3} more`
				: ''}
		</span>
	{/if}
	<button type="button" onclick={() => (reviewMarks.visible = false)}>Hide marks</button>
</div>

<style>
	.review-legend {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		max-width: min(28rem, calc(100vw - 7rem));
		padding: 6px 8px 6px 10px;
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		background: color-mix(in oklab, var(--surface) 94%, transparent);
		box-shadow: var(--shadow-md);
		color: var(--text-2);
		font-size: var(--text-xs);
	}
	.review-legend strong {
		color: var(--text);
		font-weight: 650;
	}
	.review-legend .key {
		padding: 0 6px;
		border: 1.5px solid;
		border-radius: var(--radius-pill);
		font-size: 10px;
		font-weight: 700;
		letter-spacing: 0.02em;
		text-transform: uppercase;
	}
	.review-legend .key.added {
		border-color: var(--ok);
		color: var(--ok);
	}
	.review-legend .key.changed {
		border-color: var(--warn);
		color: var(--warn);
	}
	.review-legend .removed {
		color: var(--danger);
		overflow-wrap: anywhere;
	}
	.review-legend button {
		min-height: 1.75rem;
		padding: 0 6px;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text-2);
		font-size: var(--text-xs);
		font-weight: 600;
		text-decoration: underline;
		text-underline-offset: 2px;
		cursor: pointer;
	}
</style>
