<script lang="ts">
	/** SysML's accept symbol: a box with a notch, which the send's point fits. */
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
	<path fill="currentColor" d="M2 5 H22 V19 H2 L10 12 Z" />
</svg>
