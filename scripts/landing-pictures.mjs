/**
 * Takes the pictures on the landing page: the app itself, with a small model
 * open as text and diagram, in the light and dark themes, on a computer and
 * on a phone. Run it when the workbench's look changes:
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node scripts/landing-pictures.mjs http://localhost:4173
 *
 * PW_CHROMIUM_PATH: a Chromium to use instead of Playwright's own.
 */
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const site = process.argv[2] ?? 'http://localhost:4173';
const folder = fileURLToPath(new URL('../src/lib/landing/shots/', import.meta.url));

const MODEL = `package DroneDesign {
    private import ISQ::*;
    private import SI::*;

    port def PowerPort;

    part def Battery {
        attribute :>> mass = 1250 [g];
        port power : PowerPort;
    }
    part def Motor {
        attribute :>> mass = 180 [g];
        port power : ~PowerPort;
    }

    part drone {
        part battery : Battery;
        part motor : Motor;
        connect battery.power to motor.power;
    }
}
`;

const now = new Date().toISOString();
const project = {
	id: 'drone',
	info: { name: 'Drone' },
	files: [{ path: 'Drone.sysml', text: MODEL }],
	origin: 'new',
	created: now,
	updated: now
};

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

async function open(theme, options) {
	const context = await browser.newContext({
		colorScheme: theme,
		reducedMotion: 'reduce',
		deviceScaleFactor: 2,
		...options
	});
	const page = await context.newPage();
	await page.goto(`${site}/projects`);
	await page.getByRole('heading', { level: 1 }).waitFor();
	await page.evaluate(
		(record) =>
			new Promise((resolve, reject) => {
				const open = indexedDB.open('sysml-web', 1);
				open.onupgradeneeded = () => open.result.createObjectStore('projects', { keyPath: 'id' });
				open.onerror = () => reject(open.error);
				open.onsuccess = () => {
					const tx = open.result.transaction('projects', 'readwrite');
					tx.objectStore('projects').put(record);
					tx.oncomplete = () => (open.result.close(), resolve());
				};
			}),
		project
	);
	await page.goto(`${site}/p/drone`);
	await page
		.getByRole('status')
		.filter({ hasText: 'Model ready' })
		.first()
		.waitFor({ timeout: 60_000 });
	return page;
}

/** The open file: its tabs, text and diagram, without the panels around them. */
const WORK = { x: 264, y: 52, width: 1016, height: 538 };

for (const theme of ['light', 'dark']) {
	const desk = await open(theme, { viewport: { width: 1280, height: 616 } });
	await desk.getByRole('tab', { name: 'Files' }).click();
	await desk.getByRole('button', { name: 'Drone.sysml', exact: true }).click();
	const inspector = desk.getByRole('complementary', { name: 'Inspector' });
	if (await inspector.isVisible())
		await desk
			.getByRole('button', { name: /inspector/i })
			.first()
			.click();
	await desk.locator('.svelte-flow__node').first().waitFor();
	await desk
		.locator('.cm-line', { hasText: 'part battery' })
		.getByText('battery', { exact: true })
		.click();
	await desk.mouse.move(100, 600);
	await desk.waitForTimeout(1500);
	await writeFile(
		`${folder}desk-${theme}.webp`,
		await webp(desk, await desk.screenshot({ clip: WORK }), 0.82)
	);
	await desk.context().close();

	const phone = await open(theme, {
		viewport: { width: 390, height: 640 },
		isMobile: true,
		hasTouch: true
	});
	const nav = phone.getByRole('navigation', { name: 'Sections' });
	await nav.getByRole('button', { name: 'Model' }).click();
	await phone.getByRole('tab', { name: 'Files' }).click();
	await phone.getByRole('button', { name: 'Drone.sysml', exact: true }).click();
	await phone.waitForTimeout(1500);
	await writeFile(
		`${folder}phone-${theme}.webp`,
		await webp(phone, await phone.screenshot(), 0.82)
	);
	await phone.context().close();
}
await browser.close();
