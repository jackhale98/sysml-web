<script lang="ts">
	import sizes from './shots/sizes.json';

	type Size = { width: number; height: number };

	/**
	 * A picture of the app, taken by scripts/landing-pictures.mjs: in the
	 * theme of the page, and on a phone the app as it is there. The browser
	 * fetches only the one it shows, once it is near the screen.
	 */
	let {
		name,
		alt,
		phoneOnly = false
	}: { name: keyof typeof sizes; alt: string; phoneOnly?: boolean } = $props();

	const files = import.meta.glob<string>('./shots/*.webp', {
		eager: true,
		import: 'default',
		query: '?url'
	});
	const file = (screen: string, theme: string) => files[`./shots/${name}-${screen}-${theme}.webp`];
	const size = $derived(sizes[name] as { desk?: Size; phone: Size });
	const main = $derived(phoneOnly || !size.desk ? 'phone' : 'desk');
</script>

{#each ['light', 'dark'] as theme (theme)}
	<picture class={theme}>
		{#if main === 'desk'}
			<source
				media="(max-width: 40rem)"
				srcset={file('phone', theme)}
				width={size.phone.width}
				height={size.phone.height}
			/>
		{/if}
		<img
			src={file(main, theme)}
			width={size[main]!.width}
			height={size[main]!.height}
			loading="lazy"
			{alt}
		/>
	</picture>
{/each}

<style>
	/* One picture for each theme; the one not shown is never fetched. */
	picture {
		display: block;
	}
	picture.dark {
		display: none;
	}
	:global(:root[data-theme='dark']) picture.dark {
		display: block;
	}
	:global(:root[data-theme='dark']) picture.light {
		display: none;
	}
	@media (prefers-color-scheme: dark) {
		:global(:root:not([data-theme='light'])) picture.dark {
			display: block;
		}
		:global(:root:not([data-theme='light'])) picture.light {
			display: none;
		}
	}
	img {
		display: block;
		width: 100%;
		height: auto;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		background: var(--surface);
	}
	@media (max-width: 40rem) {
		picture {
			max-width: 24rem;
			margin-inline: auto;
		}
	}
</style>
