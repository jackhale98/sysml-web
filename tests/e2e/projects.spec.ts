/**
 * The projects page: your own projects first, latest opened on top; more
 * than a handful can be searched and sorted; each can be renamed, copied and
 * deleted; nothing runs out of the page at any width.
 */
import { expect, test, type Page } from '@playwright/test';
import { analyze } from './axe';

async function expectAccessible(page: Page) {
	const results = await analyze(page);
	expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
}

/** Keep projects of these names, the first edited last. */
async function seed(page: Page, names: string[]) {
	await page.goto('/projects');
	await expect(page.getByText('No projects yet.')).toBeVisible();
	await page.evaluate(
		(names) =>
			new Promise<void>((resolve, reject) => {
				const open = indexedDB.open('sysml-web', 1);
				open.onerror = () => reject(open.error);
				open.onsuccess = () => {
					const tx = open.result.transaction('projects', 'readwrite');
					names.forEach((name, i) =>
						tx.objectStore('projects').put({
							id: name.toLowerCase().replaceAll(' ', '-'),
							info: { name },
							files: [{ path: 'Model.sysml', text: `package P${i} { part def A; }` }],
							origin: 'new',
							created: '2026-01-01T09:00:00.000Z',
							updated: new Date(Date.now() - i * 3_600_000).toISOString()
						})
					);
					tx.oncomplete = () => (open.result.close(), resolve());
				};
			}),
		names
	);
	await page.reload();
}

const list = (page: Page) => page.getByRole('region', { name: 'In this browser' });
const shown = (page: Page) => list(page).getByRole('listitem').locator('strong');
const more = (page: Page, name: string) =>
	list(page).getByRole('button', { name: `${name}: more`, exact: true });

test('with projects, they come first and New project opens the form', async ({ page }) => {
	await seed(page, ['Rover', 'Pump station']);
	await expect(shown(page)).toHaveText(['Rover', 'Pump station']);
	// Two are read at a glance: nothing to search or sort.
	await expect(page.getByRole('searchbox')).toHaveCount(0);
	const name = page.getByRole('textbox', { name: 'Name', exact: true });
	await expect(name).toHaveCount(0);
	await page.getByRole('button', { name: 'New project' }).click();
	await expect(name).toBeFocused();
	await expectAccessible(page);
	await page.getByRole('button', { name: 'Cancel' }).click();
	await expect(name).toHaveCount(0);
});

test('many projects can be searched, and sorted by name or by when they were opened', async ({
	page
}) => {
	await seed(page, ['Rover', 'Rig 10', 'Rig 2', 'Pump station', 'Bike light', 'Antenna']);
	await expect(shown(page).first()).toHaveText('Rover');
	await page.getByRole('combobox', { name: 'Sort by' }).selectOption('Name');
	await expect(shown(page)).toHaveText([
		'Antenna',
		'Bike light',
		'Pump station',
		'Rig 2',
		'Rig 10',
		'Rover'
	]);
	await page.getByRole('searchbox', { name: 'Search projects' }).fill('rig');
	await expect(shown(page)).toHaveText(['Rig 2', 'Rig 10']);
	await page.getByRole('searchbox', { name: 'Search projects' }).fill('submarine');
	await expect(list(page).getByRole('status')).toHaveText('No project matches “submarine”.');
	await page.getByRole('searchbox', { name: 'Search projects' }).fill('');

	// The one opened last comes first, though it was edited long ago.
	await list(page).getByRole('link', { name: 'Antenna' }).click();
	await expect(page.getByRole('status').filter({ hasText: 'Model ready' })).toBeVisible({
		timeout: 30_000
	});
	await page.goto('/projects');
	await expect(shown(page).first()).toHaveText('Antenna');
	await expectAccessible(page);
});

test('a project can be renamed, copied and deleted, with the keyboard too', async ({ page }) => {
	await seed(page, ['Rover', 'Pump station']);
	await more(page, 'Rover').focus();
	await page.keyboard.press('Enter');
	await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeFocused();
	await expectAccessible(page);
	await page.keyboard.press('Enter');
	const field = page.getByRole('textbox', { name: 'New name for Rover' });
	await expect(field).toBeFocused();
	await field.fill('Lunar rover');
	await page.keyboard.press('Enter');
	await expect(shown(page)).toHaveText(['Lunar rover', 'Pump station']);
	await expect(more(page, 'Lunar rover')).toBeFocused();
	await page.reload();
	await expect(shown(page)).toHaveText(['Lunar rover', 'Pump station']);

	await more(page, 'Lunar rover').click();
	await page.getByRole('menuitem', { name: 'Duplicate' }).click();
	await expect(shown(page)).toHaveText(['Lunar rover copy', 'Lunar rover', 'Pump station']);

	await more(page, 'Lunar rover').click();
	await page.getByRole('menuitem', { name: 'Delete…' }).click();
	const ask = page.getByRole('group', { name: 'Delete Lunar rover' });
	await expectAccessible(page);
	await ask.getByRole('button', { name: 'Cancel' }).click();
	await expect(shown(page)).toHaveCount(3);
	await more(page, 'Lunar rover').click();
	await page.getByRole('menuitem', { name: 'Delete…' }).click();
	await ask.getByRole('button', { name: 'Delete' }).click();
	await expect(shown(page)).toHaveText(['Lunar rover copy', 'Pump station']);

	// The copy opens with the model of the original.
	await list(page).getByRole('link', { name: 'Lunar rover copy' }).click();
	await expect(page.getByRole('status').filter({ hasText: 'Model ready' })).toBeVisible({
		timeout: 30_000
	});
	await expect(page.getByRole('tree', { name: 'Model' })).toContainText('P0');
});

for (const width of [390, 820, 1440])
	test(`the page and the form's fields fit a window ${width} wide`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		await seed(page, ['Rover', 'A project with a name so long that it does not fit on a phone']);
		await page.getByRole('button', { name: 'New project' }).click();
		await more(page, 'Rover').click();
		await page.getByRole('menuitem', { name: 'Rename' }).click();
		const outside = await page.evaluate(() => {
			const fits = (el: Element, inside: Element) => {
				const a = el.getBoundingClientRect();
				const b = inside.getBoundingClientRect();
				return a.left >= b.left - 0.5 && a.right <= b.right + 0.5;
			};
			return [...document.querySelectorAll('main form :is(input, button, .template)')]
				.filter((el) => !fits(el, el.closest('form')!) || !fits(el, document.body))
				.map((el) => el.outerHTML.slice(0, 80));
		});
		expect(outside).toEqual([]);
		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(overflow).toBe(0);
		await expectAccessible(page);
	});
