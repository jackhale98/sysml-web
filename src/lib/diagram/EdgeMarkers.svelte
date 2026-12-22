<script lang="ts">
	/** The ends of the lines a diagram draws (`url(#sysml-…)`), once per canvas. */
</script>

<svg class="markers" aria-hidden="true">
	<defs>
		{@render markers('', 'var(--text-2)')}
		<!-- The same, for the highlighted connections of the selected node. -->
		{@render markers('-lit', 'var(--accent)')}
	</defs>
</svg>

{#snippet markers(suffix: string, ink: string)}
	<marker
		id="sysml-specialization{suffix}"
		viewBox="0 0 12 12"
		refX="11"
		refY="6"
		markerWidth="14"
		markerHeight="14"
		orient="auto-start-reverse"
	>
		<path d="M1 1 L11 6 L1 11 Z" fill="var(--surface)" stroke={ink} stroke-width="1.2" />
	</marker>
	<marker
		id="sysml-typing{suffix}"
		viewBox="0 0 20 12"
		refX="19"
		refY="6"
		markerWidth="22"
		markerHeight="14"
		orient="auto-start-reverse"
	>
		<rect x="0" y="3.5" width="9" height="5" fill="var(--surface)" />
		<circle cx="2" cy="6" r="1.4" fill={ink} />
		<circle cx="6" cy="6" r="1.4" fill={ink} />
		<path d="M9 1 L19 6 L9 11 Z" fill="var(--surface)" stroke={ink} stroke-width="1.2" />
	</marker>
	<marker
		id="sysml-composition{suffix}"
		viewBox="0 0 16 10"
		refX="15"
		refY="5"
		markerWidth="16"
		markerHeight="10"
		orient="auto-start-reverse"
	>
		<path d="M1 5 L8 1 L15 5 L8 9 Z" fill={ink} />
	</marker>
	<marker
		id="sysml-membership{suffix}"
		viewBox="0 0 14 14"
		refX="12.6"
		refY="7"
		markerWidth="14"
		markerHeight="14"
		orient="auto-start-reverse"
	>
		<circle cx="7" cy="7" r="5.6" fill="var(--surface)" stroke={ink} stroke-width="1.2" />
		<path d="M7 3.6 V10.4 M3.6 7 H10.4" stroke={ink} stroke-width="1.2" />
	</marker>
	<marker
		id="sysml-open-arrow{suffix}"
		viewBox="0 0 12 12"
		refX="11"
		refY="6"
		markerWidth="12"
		markerHeight="12"
		orient="auto-start-reverse"
	>
		<path d="M1 1 L11 6 L1 11" fill="none" stroke={ink} stroke-width="1.3" />
	</marker>
	<marker
		id="sysml-arrow{suffix}"
		viewBox="0 0 12 12"
		refX="11"
		refY="6"
		markerWidth="11"
		markerHeight="11"
		orient="auto-start-reverse"
	>
		<path d="M1 1 L11 6 L1 11 Z" fill={ink} />
	</marker>
{/snippet}

<style>
	.markers {
		position: absolute;
		width: 0;
		height: 0;
	}
</style>
