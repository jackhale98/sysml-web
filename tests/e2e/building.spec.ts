/**
 * Building a model up without writing text: adding elements from the
 * explorer, an element's menu, its details and the search box, and moving
 * them, on a desktop and on a phone.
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
const palette = (page: Page) =>
	page.getByRole('dialog', { name: 'Command palette' }).getByRole('combobox');
const noProblems = (page: Page) =>
	expect(page.getByRole('button', { name: 'Problems: 0 errors, 0 warnings' })).toBeVisible();
const sections = (page: Page) => page.getByRole('navigation', { name: 'Sections' });
const add = (page: Page) => adding(page).getByRole('button', { name: 'Add', exact: true });
const moving = (page: Page, name: string) => page.getByRole('dialog', { name: `Move ${name} to` });
/** What the package lists, in order. */
const members = (page: Page) =>
	tree(page).getByRole('group').first().locator('> li > .row .label').allTextContents();
async function addPackage(page: Page, name: string) {
	await page.getByRole('button', { name: 'New', exact: true }).click();
	await page.getByRole('list', { name: 'New', exact: true }).getByText('Package…').click();
	await adding(page).getByLabel('Name', { exact: true }).fill(name);
	await add(page).click();
	await expect(row(page, name)).toBeVisible({ timeout: 10_000 });
}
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
		// What holds it opens, and it is selected.
		await expect(row(page, 'chassis')).toBeVisible({ timeout: 10_000 });
		await expect(inspector(page).getByRole('heading', { level: 2 })).toHaveText('chassis');

		// The inspector: a part of that part.
		await inspector(page).getByRole('button', { name: 'Add inside' }).click();
		await expect(place(page)).toHaveText('chassis (part)');
		await adding(page).getByLabel('Name', { exact: true }).fill('wheel');
		await add(page).click();
		await expect(row(page, 'wheel')).toBeInViewport({ timeout: 10_000 });
		await expect(inspector(page).getByRole('heading', { level: 2 })).toHaveText('wheel');

		// The search box: a kind, and inside the selection.
		await page.keyboard.press('Control+k');
		await palette(page).fill('new part definition');
		await page.keyboard.press('Enter');
		await expect(adding(page).getByLabel('Kind')).toHaveValue('part def');
		await page.keyboard.press('Escape');
		await expect(adding(page)).toBeHidden();
		await page.keyboard.press('Control+k');
		await palette(page).fill('add inside');
		await page.keyboard.press('Enter');
		await expect(place(page)).toHaveText('wheel (part)');
	});

	test('requirements are written with an ID, a title and a statement, one after another', async ({
		page
	}) => {
		await newProject(page, 'Build bench');
		await page.getByRole('button', { name: 'New', exact: true }).click();
		await page.getByRole('button', { name: 'Requirement…' }).click();
		const form = adding(page);
		// The next ID after the starter's REQ-001, and its definition.
		await expect(form.getByRole('textbox', { name: 'ID', exact: true })).toHaveValue('REQ-002');
		await expect(form.getByLabel('Type')).toHaveValue('SystemRequirement');
		await form.getByLabel('Title').fill('Range');
		await form.getByLabel('Statement').fill('The rover shall drive 12 km.');
		await expect(form.getByLabel('SysML that will be added')).toContainText(
			"requirement <'REQ-002'> Range : SystemRequirement {"
		);
		await form.getByRole('button', { name: 'Add another' }).click();
		await expect(form.getByRole('textbox', { name: 'ID', exact: true })).toHaveValue('REQ-003', {
			timeout: 10_000
		});
		await expect(form.getByLabel('Title')).toBeFocused();
		await form.getByLabel('Title').fill('Range');
		await add(page).click();
		await expect(form.getByRole('alert')).toHaveText(
			'BuildBench already has a Range. Choose another name.'
		);
		await form.getByLabel('Title').fill('Mass');
		await page.keyboard.press('Enter');
		await expect(form).toBeHidden();
		await expect(tree(page).getByRole('button', { name: /REQ-003 Mass/ })).toBeVisible({
			timeout: 10_000
		});
		await expect(inspector(page).getByRole('heading', { level: 2 })).toContainText('Mass');
		await noProblems(page);
	});

	test('a requirements table and a diagram add to what they show', async ({ page }) => {
		await newProject(page, 'Build bench');
		const explorer = page.getByRole('navigation', { name: 'Explorer' });
		await explorer
			.getByRole('button', { name: /^All requirements/ })
			.first()
			.click();
		const table = page.getByRole('table');
		await expect(table).toContainText('First requirement', { timeout: 20_000 });
		await page.getByRole('button', { name: 'Add requirement' }).click();
		await expect(adding(page).getByLabel('Kind')).toHaveValue('requirement');
		await adding(page).getByLabel('Title').fill('Range');
		await add(page).click();
		await expect(table).toContainText('Range', { timeout: 20_000 });
		await expect(inspector(page).getByRole('heading', { level: 2 })).toContainText('Range');

		// A diagram, with nothing in it selected.
		await page.reload();
		await explorer.getByRole('button', { name: 'Structure', exact: true }).click();
		const diagram = page.getByRole('region', { name: /diagram$/ });
		await expect(diagram.locator('.svelte-flow__node').first()).toBeVisible({ timeout: 20_000 });
		await diagram.getByRole('button', { name: 'Add', exact: true }).click();
		const form = page.getByRole('form', { name: 'Add to BuildBench' });
		await form.getByLabel('Kind').selectOption('part def');
		await form.getByLabel('Name', { exact: true }).fill('Payload');
		await form.getByRole('button', { name: 'Add', exact: true }).click();
		await expect(diagram.getByText('Payload', { exact: true })).toBeVisible({ timeout: 20_000 });
	});

	test('a new view of what the project lacks offers to add the first one', async ({ page }) => {
		await newProject(page, 'Build bench');
		await page.getByRole('button', { name: 'New view' }).first().click();
		const form = page.getByRole('dialog', { name: 'New view' });
		await expect(form.getByRole('radio', { name: /Requirements table/ })).toBeAttached();
		await expect(form.getByRole('radio', { name: /State diagram/ })).toHaveCount(0);
		await expect(form.getByText('No states yet')).toBeVisible();
		await expectAccessible(page, 'the kinds of view');
		await form.getByRole('button', { name: 'Add a state definition' }).click();
		await adding(page).getByLabel('Name', { exact: true }).fill('Modes');
		await add(page).click();
		await expect(form.getByRole('radio', { name: /State diagram/ })).toBeAttached({
			timeout: 20_000
		});
	});

	test('a package has no type or more general definition to choose', async ({ page }) => {
		await newProject(page, 'Build bench');
		await row(page, 'BuildBench').click();
		await expect(inspector(page).getByLabel('Name')).toHaveValue('BuildBench');
		await expect(inspector(page).getByLabel(/^Documentation/)).toBeVisible();
		await expect(inspector(page).getByText('Specializes')).toHaveCount(0);
		await expect(inspector(page).getByText('Abstract')).toHaveCount(0);
		await row(page, 'System').click();
		await expect(inspector(page).getByText('Specializes')).toBeVisible();
	});

	test('a type is picked from another package, and imported', async ({ page }) => {
		await newProject(page, 'Build bench');
		const make = async (kind: string, name: string) => {
			await page.getByRole('button', { name: 'New', exact: true }).click();
			await page.getByRole('button', { name: `${kind}…`, exact: true }).click();
			await adding(page).getByLabel('Name', { exact: true }).fill(name);
		};
		await make('Package', 'Catalogue');
		await add(page).click();
		await expect(row(page, 'Catalogue')).toBeVisible({ timeout: 10_000 });
		// Inside the selected package.
		await make('Part definition', 'Wheel');
		await expect(place(page)).toHaveText('Catalogue (package)');
		await add(page).click();
		await expect(row(page, 'Wheel')).toBeVisible({ timeout: 10_000 });

		await row(page, 'System').click();
		await inspector(page).getByRole('button', { name: 'Add inside' }).click();
		await adding(page).getByLabel('Name', { exact: true }).fill('wheel');
		await adding(page).getByLabel('Type').fill('whe');
		await adding(page).getByRole('option', { name: /Wheel/ }).first().click();
		await adding(page).getByLabel('How many').fill('4');
		await add(page).click();
		await expect(row(page, 'wheel')).toBeVisible({ timeout: 10_000 });
		await noProblems(page);
		// The inspector's own type field does the same.
		await inspector(page).getByLabel(/^Type/).fill('');
		await page.keyboard.press('Enter');
		await expect(inspector(page).getByRole('button', { name: 'Go to Wheel' })).toBeHidden();
		await inspector(page).getByLabel(/^Type/).fill('Wheel');
		await page.keyboard.press('Enter');
		await expect(inspector(page).getByRole('button', { name: 'Go to Wheel' })).toBeVisible();
		await noProblems(page);
	});

	test('an element is moved to another package, and up and down', async ({ page }) => {
		await newProject(page, 'Build bench');
		await addPackage(page, 'Structure');

		await more(page, 'System').click();
		await page.getByRole('menuitem', { name: 'Move to…' }).click();
		const form = moving(page, 'System');
		await expectAccessible(page, 'the places to move to');
		await form.getByRole('button', { name: 'Move', exact: true }).click();
		await expect(form.getByRole('alert')).toHaveText('Choose where it goes.');
		await form.getByRole('radio', { name: /^Structure/ }).check();
		await form.getByRole('button', { name: 'Move', exact: true }).click();
		await expect(form).toBeHidden({ timeout: 15_000 });
		const moved = tree(page)
			.locator('li', { has: page.getByRole('button', { name: 'Structure', exact: true }) })
			.last();
		await expect(moved.getByRole('button', { name: 'System', exact: true })).toBeVisible({
			timeout: 10_000
		});
		await expect(inspector(page).getByRole('heading', { level: 2 })).toHaveText('System');
		// What is typed by it still finds it.
		await noProblems(page);
		await page
			.locator('.toast', { hasText: 'Moved System to Structure' })
			.getByRole('button', { name: 'Undo' })
			.click();
		await expect(moved.getByRole('button', { name: 'System', exact: true })).toHaveCount(0, {
			timeout: 10_000
		});

		// With the keyboard, past what is above it and back.
		const before = await members(page);
		const at = before.indexOf('System');
		expect(at).toBeGreaterThan(0);
		await row(page, 'System').focus();
		await page.keyboard.press('Alt+ArrowUp');
		const up = [...before];
		up.splice(at - 1, 2, before[at]!, before[at - 1]!);
		await expect.poll(() => members(page), { timeout: 10_000 }).toEqual(up);
		await expect(row(page, 'System')).toBeFocused();
		await page.keyboard.press('Alt+ArrowDown');
		await expect.poll(() => members(page), { timeout: 10_000 }).toEqual(before);
	});
});

test.describe('on a phone', () => {
	test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

	test('elements are added from New, a menu and the details', async ({ page }) => {
		await newProject(page, 'Build bench');
		await sections(page).getByRole('button', { name: 'Model' }).tap();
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
		await expect(row(page, 'chassis')).toBeVisible({ timeout: 10_000 });

		// It is selected: its details peek over the model, where its row stays in view.
		await expect(row(page, 'chassis')).toBeInViewport();
		const inside = inspector(page).getByRole('button', { name: 'Add inside' });
		await expect(inside).toBeInViewport();
		expect((await inside.boundingBox())!.height).toBeGreaterThanOrEqual(44);
		await inside.tap();
		await expect(place(page)).toHaveText('chassis (part)');
	});

	test('a requirement is written with an ID, a title and a statement', async ({ page }) => {
		await newProject(page, 'Build bench');
		await sections(page).getByRole('button', { name: 'Model' }).tap();
		await page.getByRole('button', { name: 'New', exact: true }).tap();
		await page.getByRole('button', { name: 'Requirement…' }).tap();
		const form = adding(page);
		await expect(form.getByRole('textbox', { name: 'ID', exact: true })).toHaveValue('REQ-002');
		for (const label of ['ID', 'Title', 'Statement', 'Type (optional)']) {
			const field = form.getByRole(label.startsWith('Type') ? 'combobox' : 'textbox', {
				name: label,
				exact: true
			});
			const size = await field.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
			expect(size, `${label}`).toBeGreaterThanOrEqual(16);
			expect((await field.boundingBox())!.height, `${label}`).toBeGreaterThanOrEqual(44);
		}
		await form.getByLabel('Title').fill('Range');
		await form.getByLabel('Statement').fill('The rover shall drive 12 km.');
		await add(page).tap();
		await expect(tree(page).getByRole('button', { name: /REQ-002 Range/ })).toBeInViewport({
			timeout: 10_000
		});

		// And from the requirements table.
		await sections(page)
			.getByRole('button', { name: /^Views/ })
			.tap();
		await page
			.getByRole('region', { name: 'Editor' })
			.getByRole('button', { name: /^All requirements/ })
			.first()
			.tap();
		await expect(page.getByRole('list', { name: 'Requirements table rows' })).toContainText(
			'Range',
			{ timeout: 20_000 }
		);
		const button = page.getByRole('button', { name: 'Add requirement' });
		const box = (await button.boundingBox())!;
		expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
		await button.tap();
		await expect(form.getByLabel('Kind')).toHaveValue('requirement');
	});

	test('a package is moved to a file of its own', async ({ page }) => {
		await newProject(page, 'Build bench');
		await sections(page).getByRole('button', { name: 'Model' }).tap();
		await addPackage(page, 'Structure');
		await page.getByRole('button', { name: 'Close details' }).tap();
		await more(page, 'Structure').tap();
		const item = page.getByRole('menuitem', { name: 'Move to…' });
		expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44);
		await item.tap();
		const form = moving(page, 'Structure');
		const file = form.locator('label').filter({ hasText: 'New file' });
		expect((await file.boundingBox())!.height).toBeGreaterThanOrEqual(44);
		await file.tap();
		const name = form.getByLabel('New file name');
		await expect(name).toHaveValue('Structure.sysml');
		expect(await name.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThan(
			15.9
		);
		await expectAccessible(page, 'the places to move to');
		await form.getByRole('button', { name: 'Move', exact: true }).tap();
		await expect(form).toBeHidden({ timeout: 15_000 });
		await expect(page.getByText('Moved Structure to model/Structure.sysml')).toBeVisible();
		await expect(row(page, 'Structure')).toBeInViewport({ timeout: 10_000 });
	});
});
