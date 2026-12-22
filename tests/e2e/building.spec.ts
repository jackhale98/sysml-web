/**
 * Building a model up without writing text: adding elements from the
 * explorer, an element's menu, its details and the search box, on a desktop
 * and on a phone.
 */
import { expect, test, type Page } from '@playwright/test';
import { analyze } from './axe';

test.describe.configure({ timeout: 120_000 });

async function expectAccessible(page: Page, where: string) {
	const results = await analyze(page);
	expect(
		results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`),
		`accessibility of ${where}`
	).toEqual([]);
}

async function newProject(page: Page, name: string) {
	await page.goto('/projects');
	await page.getByLabel('Name').fill(name);
	await page.getByRole('button', { name: /Create project/ }).click();
	await expect(page).toHaveURL(/\/p\//);
	await expect(page.getByRole('status').filter({ hasText: 'Model ready' }).first()).toBeVisible({
		timeout: 30_000
	});
}

const tree = (page: Page) => page.getByRole('tree', { name: 'Model' });
/** An element's row in the tree, by its name. */
const row = (page: Page, name: string) => tree(page).getByRole('button', { name, exact: true });
/** An element's ⋯ button. */
const more = (page: Page, name: string) =>
	tree(page).getByRole('button', { name: 'More actions', description: name, exact: true });
const adding = (page: Page) => page.getByRole('dialog', { name: 'Add an element' });
const inspector = (page: Page) => page.getByRole('complementary', { name: 'Inspector' });
const add = (page: Page) => adding(page).getByRole('button', { name: 'Add', exact: true });
/** The place the form adds to, as it reads. */
const place = (page: Page) => adding(page).getByLabel('Add inside').locator('option:checked');

test.describe('on a desktop', () => {
	test.use({ viewport: { width: 1440, height: 900 } });

	test('elements are added from New, a menu, the inspector and the search box', async ({
		page
	}) => {
		await newProject(page, 'Build bench');

		// New, with the keyboard: a package.
		await page.getByRole('button', { name: 'New', exact: true }).focus();
		await page.keyboard.press('Enter');
		const menu = page.getByRole('list', { name: 'New', exact: true });
		await expect(menu.getByRole('button')).toContainText(['Requirement…', 'Part…', 'Package…']);
		await menu.getByRole('button', { name: 'Package…' }).focus();
		await page.keyboard.press('Enter');
		await expect(adding(page).getByLabel('Kind')).toHaveValue('package');
		await expect(adding(page).getByLabel('Name', { exact: true })).toBeFocused();
		await expectAccessible(page, 'the form for a new element');
		await page.keyboard.type('Structure');
		await page.keyboard.press('Enter');
		await expect(row(page, 'Structure')).toBeVisible({ timeout: 10_000 });

		// Its menu: a part inside it.
		await more(page, 'Structure').click();
		await page.getByRole('menuitem', { name: 'Add inside…' }).click();
		await expect(place(page)).toHaveText('Structure (package)');
		await adding(page).getByLabel('Kind').selectOption('part');
		await adding(page).getByLabel('Name', { exact: true }).fill('chassis');
		await add(page).click();
		await page.getByRole('button', { name: 'Expand Structure' }).click();
		await expect(row(page, 'chassis')).toBeVisible({ timeout: 10_000 });

		// The inspector: a part of that part.
		await row(page, 'chassis').click();
		await inspector(page).getByRole('button', { name: 'Add inside' }).click();
		await expect(place(page)).toHaveText('chassis (part)');
		await adding(page).getByLabel('Name', { exact: true }).fill('wheel');
		await add(page).click();
		await expect(inspector(page).getByRole('button', { name: /^wheel/ })).toBeVisible({
			timeout: 10_000
		});

		// The search box: a kind, and inside the selection.
		await page.keyboard.press('Control+k');
		await page.getByRole('combobox').fill('new part definition');
		await page.keyboard.press('Enter');
		await expect(adding(page).getByLabel('Kind')).toHaveValue('part def');
		await page.keyboard.press('Escape');
		await expect(adding(page)).toBeHidden();
		await page.keyboard.press('Control+k');
		await page.getByRole('combobox').fill('add inside');
		await page.keyboard.press('Enter');
		await expect(place(page)).toHaveText('chassis (part)');
	});
});

test.describe('on a phone', () => {
	test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

	test('elements are added from New, a menu and the details', async ({ page }) => {
		await newProject(page, 'Build bench');
		const sections = page.getByRole('navigation', { name: 'Sections' });
		await sections.getByRole('button', { name: 'Model' }).tap();
		await page.getByRole('button', { name: 'New', exact: true }).tap();
		await page.getByRole('button', { name: 'Package…' }).tap();
		await expect(adding(page).getByLabel('Kind')).toHaveValue('package');
		await expectAccessible(page, 'the sheet for a new element');
		await adding(page).getByLabel('Name', { exact: true }).fill('Structure');
		await add(page).tap();
		await expect(row(page, 'Structure')).toBeVisible({ timeout: 10_000 });

		await more(page, 'Structure').tap();
		await page.getByRole('menuitem', { name: 'Add inside…' }).tap();
		await expect(place(page)).toHaveText('Structure (package)');
		await adding(page).getByLabel('Kind').selectOption('part');
		await adding(page).getByLabel('Name', { exact: true }).fill('chassis');
		await add(page).tap();
		await page.getByRole('button', { name: 'Expand Structure' }).tap();
		await expect(row(page, 'chassis')).toBeVisible({ timeout: 10_000 });

		await row(page, 'chassis').tap();
		const inside = inspector(page).getByRole('button', { name: 'Add inside' });
		await expect(inside).toBeInViewport();
		expect((await inside.boundingBox())!.height).toBeGreaterThanOrEqual(44);
		await inside.tap();
		await expect(place(page)).toHaveText('chassis (part)');
	});
});
