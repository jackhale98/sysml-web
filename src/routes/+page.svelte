<script lang="ts">
	import Wordmark from '#lib/ui/Wordmark.svelte';
	import { resolve } from '$app/paths';
	import Logo from '#lib/ui/Logo.svelte';
	import ThemeToggle from '#lib/ui/ThemeToggle.svelte';
	import { LANDING_REDIRECT } from '#lib/offline/launch.ts';
	// The app itself, taken by scripts/landing-pictures.mjs.
	import deskDark from '#lib/landing/shots/desk-dark.webp';
	import deskLight from '#lib/landing/shots/desk-light.webp';
	import phoneDark from '#lib/landing/shots/phone-dark.webp';
	import phoneLight from '#lib/landing/shots/phone-light.webp';

	/** The installed app opens on the projects page, never here (run before the page paints). */
	const launchScript = `<script>${LANDING_REDIRECT}</` + 'script>';

	const SOURCE = 'https://github.com/jackhale98/sysml-web';

	const demo = resolve('/p/[project]', { project: 'demo' });
	const newProject = resolve('/projects?new');

	const pictures = [
		{ theme: 'light', desk: deskLight, phone: phoneLight },
		{ theme: 'dark', desk: deskDark, phone: phoneDark }
	];

	const features = [
		['Diagrams', 'Structure, interconnection, action flow, states, sequence and use cases.'],
		['Requirements', 'Traced to parts and tests. Import them from Excel, CSV or ReqIF.'],
		['Interfaces', 'Every port and what it connects to.'],
		['Budgets', 'Add up mass, power or cost; check it against a limit.'],
		['Trade studies', 'Rank options on weighted criteria.'],
		['Simulation', 'Step through states, timers and flows.'],
		['Risk', 'FMEA, hazard log, fault trees and a risk matrix.'],
		['Reports', 'Specification and interface control document; any table to Excel.'],
		['Your files', 'Plain .sysml text, in a folder or a GitHub repository.'],
		['Anywhere', 'On a computer or a phone, with or without a connection.']
	];

	const starts = [
		{
			title: 'New project',
			text: 'Blank, requirements first, or a small example.',
			href: newProject
		},
		{
			title: 'Start from a spreadsheet',
			text: 'Turn an Excel or CSV list into requirements.',
			href: resolve('/projects?new&template=requirements')
		},
		{
			title: 'Open a GitHub repository',
			text: 'Save to a branch, or as a pull request.',
			href: resolve('/projects?github')
		},
		{
			title: 'Open a folder or a file',
			text: '.sysml, .kpar or SysML v2 JSON.',
			href: resolve('/projects')
		}
	];
</script>

<svelte:head>
	<title>Tessera: SysML v2 in text and diagrams</title>
	<meta
		name="description"
		content="Edit a SysML v2 model as text or as diagrams, in your browser. Requirements, interfaces, budgets, trade studies, simulation and FMEA, saved as standard .sysml files."
	/>
	<!-- eslint-disable-next-line svelte/no-at-html-tags -- a fixed script of ours, not content -->
	{@html launchScript}
</svelte:head>

<header class="wrap bar">
	<a class="brand" href={resolve('/')}><Logo size={26} /> <Wordmark height={19} /></a>
	<nav aria-label="Site">
		<a href={resolve('/projects')}>Projects</a>
		<a href={resolve('/help')}>Help</a>
		<a class="wide" href={SOURCE} rel="noopener noreferrer">GitHub</a>
		<ThemeToggle />
	</nav>
</header>

<main class="wrap">
	<section class="hero" aria-labelledby="hero-title">
		<h1 id="hero-title">SysML v2 in text and diagrams</h1>
		<p class="lede">
			Edit either one; the other follows. Runs in your browser and saves standard .sysml files.
		</p>
		<div class="actions">
			<a class="button primary" href={demo}>Try the demo</a>
			<a class="button" href={newProject}>New project</a>
			<span class="note">No sign-up</span>
		</div>
	</section>

	{#each pictures as p (p.theme)}
		<picture class={p.theme}>
			<source media="(max-width: 40rem)" srcset={p.phone} width="780" height="1280" />
			<img
				src={p.desk}
				width="2032"
				height="1076"
				loading="lazy"
				alt="A small drone model open in Tessera, as SysML text and as a diagram."
			/>
		</picture>
	{/each}

	<section class="block" aria-labelledby="features-title">
		<h2 id="features-title">What it does</h2>
		<dl>
			{#each features as [name, text] (name)}
				<div>
					<dt>{name}</dt>
					<dd>{text}</dd>
				</div>
			{/each}
		</dl>
	</section>

	<section class="block" aria-labelledby="start-title">
		<h2 id="start-title">Get started</h2>
		<ul>
			{#each starts as start (start.title)}
				<li>
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- hrefs above come from resolve() -->
					<a href={start.href}>{start.title}</a>
					<span>{start.text}</span>
				</li>
			{/each}
			<li>
				<a href={resolve('/help')}>New to SysML?</a>
				<span>The main ideas, with examples.</span>
			</li>
		</ul>
	</section>
</main>

<footer class="wrap foot">
	<p>
		Open source, Apache-2.0 or MIT.
		<a href={SOURCE} rel="noopener noreferrer">Source on GitHub</a>
	</p>
	<p>SysML is a registered trademark of the Object Management Group.</p>
</footer>

<style>
	.wrap {
		width: 100%;
		max-width: 71rem;
		margin: 0 auto;
		padding-inline: var(--space-5);
	}

	.bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding-block: var(--space-4);
	}
	.brand {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		color: var(--text);
	}
	.brand:hover {
		text-decoration: none;
	}
	nav {
		display: flex;
		align-items: center;
		gap: var(--space-1);
	}
	nav a {
		display: inline-flex;
		align-items: center;
		min-height: 2.25rem;
		padding: 0 var(--space-3);
		color: var(--text-2);
	}
	nav a:hover {
		color: var(--text);
	}

	.hero {
		padding: clamp(2rem, 6vw, 4.5rem) 0 clamp(1.75rem, 4vw, 3rem);
	}
	h1 {
		font-size: clamp(2rem, 1.3rem + 2.8vw, 3.25rem);
		font-weight: 650;
		letter-spacing: -0.03em;
		line-height: 1.1;
		text-wrap: balance;
	}
	.lede {
		max-width: 50rem;
		margin-top: var(--space-4);
		color: var(--text-2);
		font-size: clamp(1rem, 0.95rem + 0.3vw, 1.1875rem);
		text-wrap: pretty;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3);
		margin-top: var(--space-5);
	}
	.button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: 2.75rem;
		padding: 0 1.125rem;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		font-size: var(--text-lg);
		font-weight: 550;
		white-space: nowrap;
	}
	.button:hover {
		border-color: var(--text-3);
		text-decoration: none;
	}
	.button.primary {
		border-color: transparent;
		background: var(--accent);
		color: var(--accent-text);
	}
	.button.primary:hover {
		background: var(--accent-hover);
	}
	.note {
		color: var(--text-3);
	}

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

	.block {
		display: grid;
		grid-template-columns: 16rem minmax(0, 1fr);
		gap: var(--space-4) var(--space-6);
		padding-top: clamp(2.5rem, 7vw, 5rem);
	}
	h2 {
		font-size: 1.375rem;
		letter-spacing: -0.02em;
		/* On the first row's line. */
		padding-top: var(--space-2);
	}
	dl,
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	dl div,
	li {
		display: grid;
		grid-template-columns: 13rem minmax(0, 1fr);
		gap: 0 var(--space-4);
		align-items: baseline;
		padding: 0.6875rem 0;
		border-top: 1px solid var(--border);
		font-size: var(--text-lg);
	}
	dl div:last-child,
	li:last-child {
		border-bottom: 1px solid var(--border);
	}
	dt,
	li a {
		font-weight: 600;
	}
	dd,
	li span {
		margin: 0;
		color: var(--text-2);
	}

	.foot {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: var(--space-2) var(--space-5);
		margin-top: clamp(3rem, 7vw, 5rem);
		padding-block: var(--space-5);
		color: var(--text-3);
		font-size: var(--text-sm);
	}
	.foot a {
		text-decoration: underline;
	}

	@media (max-width: 60rem) {
		.block {
			grid-template-columns: minmax(0, 1fr);
		}
		h2 {
			padding-top: 0;
		}
	}
	@media (max-width: 40rem) {
		.wrap {
			padding-inline: var(--space-4);
		}
		.wide {
			display: none;
		}
		nav a {
			min-height: 2.75rem;
		}
		picture {
			max-width: 24rem;
			margin-inline: auto;
		}
		dl div,
		li {
			grid-template-columns: minmax(0, 1fr);
		}
		/* The whole line above the text is the link: easy to tap. */
		li a {
			padding: var(--space-1) 0;
		}
	}
</style>
