/**
 * Takes the pictures on the landing page: the app itself with the demo open,
 * in the light and dark themes, on a computer and on a phone. Run it when the
 * workbench's look changes:
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node scripts/landing-pictures.mjs http://localhost:4173 [name …]
 *
 * With names (`simulation`), only those. The sizes go to `sizes.json`, for the
 * page to leave room. PW_CHROMIUM_PATH: a Chromium to use instead of
 * Playwright's own.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const site = process.argv[2] ?? 'http://localhost:4173';
const only = process.argv.slice(3);
const folder = fileURLToPath(new URL('../src/lib/landing/shots/', import.meta.url));

const browser = await chromium.launch({
	executablePath: process.env.PW_CHROMIUM_PATH || undefined
});

/** Chromium writes the WebP: a PNG drawn on a canvas and read back. */
async function webp(page, png, quality) {
	const data = await page.evaluate(
		async ({ png, quality }) => {
			const image = new Image();
			image.src = `data:image/png;base64,${png}`;
			await image.decode();
			const canvas = document.createElement('canvas');
			canvas.width = image.width;
			canvas.height = image.height;
			canvas.getContext('2d').drawImage(image, 0, 0);
			return canvas.toDataURL('image/webp', quality).split(',')[1];
		},
		{ png: png.toString('base64'), quality }
	);
	return Buffer.from(data, 'base64');
}

/** Left of this is the explorer; above and below, the app's bars. */
const WORK = { x: 264, y: 52, bottom: 26 };

/** The whole diagram. */
const fit = (page) => page.getByRole('button', { name: /^Fit/ }).first().click();

/** The battery in the drone's own parts: its line, and its box in the diagram. */
async function architecture(page, phone) {
	if (phone) {
		const nav = page.getByRole('navigation', { name: 'Sections' });
		await nav.getByRole('button', { name: 'Model' }).click();
	}
	await page.getByRole('tab', { name: 'Files' }).click();
	await page.getByRole('button', { name: 'DroneArchitecture.sysml', exact: true }).click();
	await page.locator('.svelte-flow__node').first().waitFor();
	if (phone) return fit(page);
	const text = page.locator('.cm-scroller');
	const line = page.locator('.cm-line', { hasText: 'part battery : Battery' });
	while (!(await line.count())) await text.evaluate((e) => (e.scrollTop += 200));
	await line.getByText('battery', { exact: true }).click();
	// From the drone's first line, whole.
	const first = page.locator('.cm-line', { hasText: 'part drone : DeliveryDrone' });
	const gap = (await first.boundingBox()).y - (await text.boundingBox()).y;
	await text.evaluate((e, by) => (e.scrollTop += by), gap - 6);
	await closeInspector(page);
	await page.waitForTimeout(500);
	await fit(page);
}

/** The drone in the air for a quarter of an hour, its battery running down. */
async function flight(page) {
	const run = page.locator('section.emulator');
	await run.getByText(/Started in idle/).waitFor();
	await run.getByRole('button', { name: 'preflightChecksPassed', exact: true }).click();
	await run.getByRole('switch', { name: /preflightChecksPassed/ }).click();
	await run.getByRole('button', { name: 'ArmCommand to armed' }).click();
	await run.getByRole('button', { name: 'TakeOffCommand to flying' }).click();
	for (const minutes of [5, 10, 15]) {
		await run.getByRole('button', { name: /^Step/ }).click();
		await run.getByText(`at ${minutes} min`).first().waitFor();
	}
}

/** Only the work itself: no panel beside it. */
async function closeInspector(page) {
	const inspector = page.getByRole('complementary', { name: 'Inspector' });
	if (await inspector.isVisible())
		await page
			.getByRole('button', { name: /inspector/i })
			.first()
			.click();
}

/** A document at a heading or a figure. */
const reading = (find) => async (page) => {
	const at = find(page.getByRole('article')).first();
	await at.waitFor({ state: 'attached' });
	await page.waitForTimeout(1500);
	await at.evaluate((e) => {
		e.scrollIntoView({ block: 'start' });
		for (let p = e.parentElement; p; p = p.parentElement)
			if (p.scrollTop) return void (p.scrollTop -= 16);
	});
};

/** Each picture: where in the demo it is, what is done there, and how big. */
const PICTURES = [
	{ name: 'text-diagram', open: architecture, desk: [1264, 690], phone: [390, 640] },
	{ name: 'requirements', at: '#view=requirementCoverage', desk: [1400, 680], phone: [390, 640] },
	{
		name: 'simulation',
		at: '#emulate=FlightControl::FlightModes',
		open: flight,
		desk: [1400, 740],
		phone: [390, 720]
	},
	{ name: 'fault-tree', at: '#view=droneFallsTree', desk: [1264, 545], phone: [390, 560] },
	{
		name: 'document-text',
		at: '#view=SystemDescription',
		open: reading((a) => a.getByRole('heading', { name: /SYS-001/ })),
		phone: [390, 700]
	},
	{
		name: 'document-diagram',
		at: '#view=SystemDescription',
		open: reading((a) => a.getByRole('figure').filter({ hasText: 'Delivery sequence' })),
		phone: [390, 700]
	},
	{
		name: 'document-matrix',
		at: '#view=SystemDescription',
		open: reading((a) => a.getByRole('figure').filter({ hasText: 'Drone DSM' })),
		phone: [390, 700]
	}
];

const sizes = JSON.parse(await readFile(`${folder}sizes.json`, 'utf8').catch(() => '{}'));

async function take({ name, at = '', open }, screen, [width, height], theme) {
	const phone = screen === 'phone';
	const context = await browser.newContext({
		colorScheme: theme,
		reducedMotion: 'reduce',
		deviceScaleFactor: 2,
		viewport: { width, height },
		isMobile: phone,
		hasTouch: phone
	});
	const page = await context.newPage();
	page.setDefaultTimeout(60_000);
	await page.goto(`${site}/p/demo${at}`);
	await page.getByRole('status').filter({ hasText: 'Model ready' }).first().waitFor();
	if (!phone) await closeInspector(page);
	await open?.(page, phone);
	if (!phone) await page.mouse.move(100, height - 5);
	await page.waitForTimeout(2000);
	const clip = phone
		? { x: 0, y: 0, width, height }
		: { x: WORK.x, y: WORK.y, width: width - WORK.x, height: height - WORK.y - WORK.bottom };
	const picture = await webp(page, await page.screenshot({ clip }), 0.8);
	await writeFile(`${folder}${name}-${screen}-${theme}.webp`, picture);
	(sizes[name] ??= {})[screen] = { width: clip.width * 2, height: clip.height * 2 };
	await context.close();
}

const jobs = PICTURES.filter((p) => !only.length || only.includes(p.name)).flatMap((p) =>
	['desk', 'phone'].flatMap((screen) =>
		p[screen] ? ['light', 'dark'].map((theme) => () => take(p, screen, p[screen], theme)) : []
	)
);
// Three at a time.
await Promise.all(
	[0, 1, 2].map(async () => {
		for (let job; (job = jobs.shift());) await job();
	})
);
await writeFile(`${folder}sizes.json`, JSON.stringify(sizes, null, '\t') + '\n');
await browser.close();
