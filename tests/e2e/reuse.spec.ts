/**
 * Adding what the project already has: a definition, a part or a
 * requirement, found by name and used where one is, or shown on a diagram.
 */
import { expect, test, type Page } from '@playwright/test';
import { analyze } from './axe';

test.describe.configure({ timeout: 60_000 });
test.use({ actionTimeout: 8_000 });

async function openDemo(page: Page) {
	await page.goto('/p/demo');
	await expect(page.getByRole('status').filter({ hasText: 'Model ready' }).first()).toBeVisible({
		timeout: 30_000
	});
}
async function expectAccessible(page: Page) {
	const results = await analyze(page);
	expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
}
/** The Add form for an element, opened from its details. */
async function addInside(page: Page, name: string) {
	const explorer = page.getByRole('navigation', { name: 'Explorer' });
	await explorer.getByRole('searchbox', { name: 'Filter the model' }).fill(name);
	await explorer
		.getByRole('button', { name: new RegExp(`^${name}`) })
		.first()
		.click();
	await page
		.getByRole('complementary', { name: 'Inspector' })
		.getByRole('button', { name: 'Add inside' })
		.click();
	const dialog = page.getByRole('dialog', { name: 'Add an element' });
	await dialog.getByRole('tab', { name: 'Existing' }).click();
	return dialog;
}
/** The status bar's count, with the demo's own two warnings and nothing more. */
const onlyItsOwnProblems = (page: Page) =>
	expect(page.getByRole('button', { name: 'Problems: 0 errors, 2 warnings' })).toBeVisible();

test.describe('on a desktop', () => {
	test.use({ viewport: { width: 1440, height: 900 } });

	test('a definition becomes a new part of that type', async ({ page }) => {
		await openDemo(page);
		await onlyItsOwnProblems(page);
		const dialog = await addInside(page, 'DeliveryDrone');
		await expect(dialog.getByRole('searchbox')).toBeFocused();
		await dialog.getByRole('searchbox').fill('camera');
		await expectAccessible(page);
		await dialog
			.getByRole('list', { name: 'In the project' })
			.getByRole('button', { name: /^Camera\b.*part def/ })
			.click();
		await dialog.getByRole('textbox', { name: 'Name' }).fill('rearCamera');
		await dialog.getByRole('textbox', { name: 'How many' }).fill('2');
		await expect(dialog.getByLabel('SysML that will be added')).toHaveText(
			'part rearCamera : Camera[2];'
		);
		await expectAccessible(page);
		await dialog.getByRole('button', { name: 'Add', exact: true }).click();
		await expect(dialog).toBeHidden();
		await expect(
			page.getByRole('complementary', { name: 'Inspector' }).getByRole('heading', { level: 2 })
		).toHaveText('rearCamera');
		await onlyItsOwnProblems(page);
	});

	test('a part is put into an assembly from its own menu, in one or in all of a type', async ({
		page
	}) => {
		await openDemo(page);
		const explorer = page.getByRole('navigation', { name: 'Explorer' });
		await explorer.getByRole('searchbox', { name: 'Filter the model' }).fill('Camera');
		await explorer
			.getByRole('button', { name: /^Camera\b/ })
			.first()
			.click();
		await page
			.getByRole('complementary', { name: 'Inspector' })
			.getByRole('button', { name: 'Use in…' })
			.click();
		const dialog = page.getByRole('dialog', { name: 'Use Camera in' });
		await dialog.getByRole('searchbox', { name: 'Find where to use it' }).fill('drone');
		await expectAccessible(page);
		await dialog.getByRole('button', { name: /^drone\b.*DroneArchitecture/ }).click();
		await expect(dialog).toContainText('Only drone gets it.');
		await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveValue('camera2');
		await dialog.getByRole('button', { name: 'Add to every DeliveryDrone' }).click();
		await expect(dialog).toContainText('Every DeliveryDrone gets it.');
		await expectAccessible(page);
		await dialog.getByRole('textbox', { name: 'Name' }).fill('rearCamera');
		await dialog.getByRole('button', { name: 'Add', exact: true }).click();
		await expect(dialog).toBeHidden();
		await expect(
			page.getByRole('complementary', { name: 'Inspector' }).getByRole('heading', { level: 2 })
		).toHaveText('rearCamera');
	});

	test('a diagram shows an element it does not have, by its name with spaces', async ({ page }) => {
		await openDemo(page);
		await page.getByRole('tab', { name: 'Files' }).click();
		await page
			.getByRole('navigation', { name: 'Explorer' })
			.getByRole('button', { name: /^Components\.sysml/ })
			.click();
		const diagram = page.getByRole('region', { name: /DroneComponents diagram/ });
		await expect(diagram.locator('.svelte-flow__node').first()).toBeVisible({ timeout: 15_000 });
		const before = await diagram.locator('.svelte-flow__node').count();
		await diagram.getByRole('button', { name: 'Add', exact: true }).click();
		await diagram.getByRole('tab', { name: 'Existing' }).click();
		const form = diagram.getByRole('form', { name: /Use something from the project/ });
		await form.getByRole('searchbox').fill('Maximum take-off mass');
		await form.getByRole('listitem').first().getByRole('button').click();
		await expectAccessible(page);
		await form.getByRole('button', { name: 'Show', exact: true }).click();
		await expect(form).toBeHidden();
		await expect.poll(() => diagram.locator('.svelte-flow__node').count()).toBeGreaterThan(before);
		await page.getByRole('button', { name: 'Undo' }).last().click();
		await expect.poll(() => diagram.locator('.svelte-flow__node').count()).toBe(before);
	});
});

test.describe('on a phone', () => {
	test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

	test('something existing is found and used from the sheet', async ({ page }) => {
		await openDemo(page);
		await page
			.getByRole('navigation', { name: 'Sections' })
			.getByRole('button', { name: 'Model' })
			.tap();
		const dialog = await addInside(page, 'DeliveryDrone');
		await dialog.getByRole('searchbox').fill('camera');
		const first = dialog.getByRole('list', { name: 'In the project' }).getByRole('button').first();
		expect((await first.boundingBox())!.height).toBeGreaterThanOrEqual(44);
		await expectAccessible(page);
		await first.tap();
		await dialog.getByRole('textbox', { name: 'Name' }).fill('rearCamera');
		const add = dialog.getByRole('button', { name: 'Add', exact: true });
		expect((await add.boundingBox())!.height).toBeGreaterThanOrEqual(44);
		await add.tap();
		await expect(dialog).toBeHidden();
		await expect(
			page
				.getByRole('tree', { name: 'Model' })
				.getByRole('button', { name: 'rearCamera', exact: true })
		).toBeVisible({ timeout: 10_000 });
	});
});
