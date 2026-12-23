<script lang="ts">
	import Wordmark from '#lib/ui/Wordmark.svelte';
	import { resolve } from '$app/paths';
	import Logo from '#lib/ui/Logo.svelte';
	import ThemeToggle from '#lib/ui/ThemeToggle.svelte';
	import { LANDING_REDIRECT } from '#lib/offline/launch.ts';
	import Shot from '#lib/landing/Shot.svelte';

	/** The installed app opens on the projects page, never here (run before the page paints). */
	const launchScript = `<script>${LANDING_REDIRECT}</` + 'script>';

	const SOURCE = 'https://github.com/jackhale98/sysml-web';

	const demo = resolve('/p/[project]', { project: 'demo' });
	const newProject = resolve('/projects?new');

	const features = [
		{
			id: 'requirements',
			title: 'Requirements',
			text: 'Trace each one to the parts that satisfy it and the tests that verify it. Gaps stand out.',
			shot: 'requirements',
			alt: 'The drone’s requirements in a table, each with what satisfies and what verifies it, or “Not yet”.',
			link: 'See the coverage',
			at: '#view=requirementCoverage'
		},
		{
			id: 'simulation',
			title: 'Simulation',
			text: 'Run a state machine: send events, let time pass, change a value and see where it goes.',
			shot: 'simulation',
			alt: 'The drone’s flight modes running: cruising, fifteen minutes into a flight, its battery at 55 %.',
			link: 'Fly the drone',
			at: '#emulate=FlightControl::FlightModes'
		},
		{
			id: 'risk',
			title: 'Risk',
			text: 'Fault trees with the probability worked out, FMEA, a hazard log and a risk matrix.',
			shot: 'fault-tree',
			alt: 'The fault tree of the drone falling: its probability, 8.5E-6, is within the limit of 1E-5.',
			link: 'Open the fault tree',
			at: '#view=droneFallsTree'
		}
	] as const;

	const pages = [
		{
			shot: 'document-text',
			alt: 'The requirement “Flight endurance” in the document, on a phone.'
		},
		{ shot: 'document-diagram', alt: 'The sequence of a delivery, in the document.' },
		{ shot: 'document-matrix', alt: 'Which parts of the drone connect to which, in the document.' }
	] as const;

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

	<Shot
		name="text-diagram"
		alt="The demo’s drone as SysML text and as a diagram, its battery selected in both."
	/>

	{#each features as f (f.id)}
		<section class="block" aria-labelledby={f.id}>
			<div class="about">
				<h2 id={f.id}>{f.title}</h2>
				<p>{f.text}</p>
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- `demo` comes from resolve() -->
				<a href={demo + f.at}>{f.link}</a>
			</div>
			<Shot name={f.shot} alt={f.alt} />
		</section>
	{/each}

	<section class="block" aria-labelledby="documents">
		<div class="about">
			<h2 id="documents">Documents</h2>
			<p>
				Read the whole model as a document and edit it there, on a phone too. Print it, or save it
				as PDF, HTML or Markdown.
			</p>
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- `demo` comes from resolve() -->
			<a href="{demo}#view=SystemDescription">Read the drone’s</a>
		</div>
		<div class="phones">
			{#each pages as p (p.shot)}
				<div><Shot name={p.shot} alt={p.alt} phoneOnly /></div>
			{/each}
		</div>
	</section>

	<section class="block" aria-labelledby="also">
		<h2 id="also">Also</h2>
		<p class="also">
			Action flows, sequences and use cases. Interface tables. Mass, power and cost budgets. Trade
			studies. Excel, CSV and ReqIF in and out. Files in a folder or a GitHub repository. Works
			without a connection.
		</p>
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

	.block {
		display: grid;
		grid-template-columns: 16rem minmax(0, 1fr);
		gap: var(--space-4) var(--space-6);
		padding-top: clamp(3rem, 7vw, 5.5rem);
	}
	h2 {
		font-size: 1.375rem;
		letter-spacing: -0.02em;
		line-height: 1.25;
	}
	.about p {
		margin: var(--space-2) 0 var(--space-3);
		color: var(--text-2);
		font-size: var(--text-lg);
		text-wrap: pretty;
	}
	.about a {
		font-size: var(--text-lg);
		font-weight: 600;
	}
	.phones {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: var(--space-4);
	}
	.also {
		max-width: 44rem;
		color: var(--text-2);
		font-size: var(--text-lg);
		text-wrap: pretty;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: grid;
		grid-template-columns: 13rem minmax(0, 1fr);
		gap: 0 var(--space-4);
		align-items: baseline;
		padding: 0.5rem 0;
		border-top: 1px solid var(--border);
	}
	li:first-child {
		padding-top: 0;
		border-top: 0;
	}
	li:last-child {
		border-bottom: 1px solid var(--border);
	}
	li a {
		font-weight: 600;
	}
	li span {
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
		.about p {
			max-width: 40rem;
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
		/* One page of the document is enough on a phone. */
		.phones {
			grid-template-columns: minmax(0, 1fr);
		}
		.phones div + div {
			display: none;
		}
		.about a {
			display: inline-block;
			padding: var(--space-2) 0;
		}
		li {
			grid-template-columns: minmax(0, 1fr);
		}
		/* The whole line above the text is the link: easy to tap. */
		li a {
			padding: var(--space-1) 0;
		}
	}
</style>
