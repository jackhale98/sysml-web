<script lang="ts">
	/** SysML's send symbol: a pentagon pointing out. */
	import type { SVGAttributes } from 'svelte/elements';

	let {
		size = 24,
		strokeWidth,
		...rest
	}: { size?: number; strokeWidth?: number } & SVGAttributes<SVGSVGElement> = $props();
</script>

<svg
	viewBox="0 0 24 24"
	width={size}
	height={size}
	fill="currentColor"
	stroke-width={strokeWidth}
	{...rest}
>
	<path fill="currentColor" d="M2 5 H14 L22 12 L14 19 H2 Z" />
</svg>
