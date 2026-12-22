<script lang="ts">
	import type { ModelElement } from '#lib/project/elements.ts';
	import KindGlyph from '#lib/ui/KindGlyph.svelte';
	import { keywordOf } from '#lib/ui/kinds.ts';

	/** An element in a list: its kind's icon, ID and name, and where it is. */
	let { element, where }: { element: ModelElement; where: string } = $props();
	const keyword = $derived(keywordOf(element.kind, element.isDefinition));
</script>

<KindGlyph kind={element.kind} isDefinition={element.isDefinition} />
<span class="names">
	<span class="name"
		>{#if element.shortName}<span class="id">{element.shortName}</span>
		{/if}{element.label}</span
	>
	<span class="place">{keyword}{where ? ` · ${where}` : ''}</span>
</span>

<style>
	.names {
		display: grid;
		flex: 1;
		min-width: 0;
	}
	.name,
	.place {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.name {
		font-weight: 550;
	}
	.id {
		color: var(--text-3);
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		font-weight: 400;
	}
	.place {
		color: var(--text-3);
		font-size: var(--text-xs);
	}
</style>
