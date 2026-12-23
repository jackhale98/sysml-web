<script lang="ts">
	/** A labelled proportion bar, e.g. requirements that have a test. */
	let {
		value,
		total,
		label,
		ready = true
	}: { value: number; total: number; label: string; ready?: boolean } = $props();

	const fraction = $derived(ready && total > 0 ? value / total : 0);
</script>

<div class="meter">
	<span class="label">{label}</span>
	<div
		class="track"
		role="meter"
		aria-label={label}
		aria-valuemin={0}
		aria-valuemax={Math.max(total, 1)}
		aria-valuenow={ready ? value : 0}
		aria-valuetext={ready ? `${value} of ${total}` : 'Analysing'}
	>
		<div class={['fill', { full: fraction === 1 }]} style:width="{fraction * 100}%"></div>
	</div>
	<span class="figure" aria-hidden="true">{ready ? `${value} of ${total}` : '–'}</span>
</div>

<style>
	.meter {
		display: grid;
		grid-template-columns: 6.5rem minmax(0, 1fr) 4.5rem;
		align-items: center;
		gap: var(--space-3);
	}
	.label {
		color: var(--text);
	}
	.figure {
		color: var(--text-2);
		text-align: right;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}
	.track {
		height: 0.5rem;
		overflow: hidden;
		border-radius: 2px;
		background: var(--surface-2);
	}
	.fill {
		height: 100%;
		background: var(--info);
		transition: width 400ms var(--ease);
	}
	.fill.full {
		background: var(--ok);
	}
	@media (forced-colors: active) {
		.track {
			border: 1px solid CanvasText;
		}
		.fill {
			forced-color-adjust: none;
			background: CanvasText;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.fill {
			transition: none;
		}
	}
</style>
