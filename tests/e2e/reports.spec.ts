import { readFileSync } from 'node:fs';
import { viewTitle } from '../../src/lib/workbench/views.ts';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { analyze } from './axe';

async function expectAccessible(page: Page) {
	const results = await analyze(page);
	const violations = results.violations.map(
		(v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`
	);
	expect(violations).toEqual([]);
}

async function openDemo(page: Page) {
	await page.goto('/p/demo');
	await expect(page.getByRole('status').filter({ hasText: 'Model ready' })).toBeVisible({
		timeout: 30_000
	});
}

async function expectNoSidewaysScroll(page: Page) {
	const widths = await page.evaluate(() => {
		const d = document.documentElement;
		return { scroll: d.scrollWidth, client: d.clientWidth, x: window.scrollX };
	});
	expect(widths.scroll).toBe(widths.client);
	expect(widths.x).toBe(0);
}

const SPEC_TITLE = 'Delivery drone requirements specification';

async function openSpecification(page: Page) {
	await openDemo(page);
	await page
		.getByRole('navigation', { name: 'Explorer' })
		.getByRole('button', { name: 'Drone specification' })
		.click();
	const report = page.getByRole('article', { name: SPEC_TITLE });
	await expect(report.getByRole('heading', { name: SPEC_TITLE })).toBeVisible({ timeout: 15_000 });
	return report;
}

test('the specification report shows each requirement with its trace', async ({ page }) => {
	const report = await openSpecification(page);
	const sys1 = report.locator('section.rd-entry', {
		has: page.getByRole('heading', { name: /SYS-001\s*Flight endurance/ })
	});
	await expect(sys1).toContainText('The drone shall fly for at least 25 minutes');
	await expect(sys1).toContainText(/Satisfied by\s*drone/);
	await expect(sys1).toContainText(/Verified by\s*enduranceFlightTest/);
	await expect(sys1).toContainText(/Derived from\s*STK-001 Parcel delivery/);
	await expect(report.getByRole('heading', { name: /Gaps/ })).toBeVisible();
	await expectAccessible(page);

	// Names in the report select their element, and the report stays open.
	await sys1.getByRole('button', { name: 'enduranceFlightTest' }).click();
	const inspector = page.getByRole('complementary', { name: 'Inspector' });
	await expect(inspector.getByRole('heading', { level: 2 })).toContainText('enduranceFlightTest');
	await expect(report).toBeVisible();
});

/** The whole model as a document, from the home page. */
async function openDocument(page: Page) {
	await openDemo(page);
	await page.getByRole('button', { name: 'Read as a document' }).click();
	const report = page.getByRole('article', { name: 'Drone UAV system description' });
	await expect(report.getByRole('heading', { name: 'Drone architecture' })).toBeVisible({
		timeout: 20_000
	});
	return report;
}

const requirement = (page: Page, report: Locator, name: RegExp) =>
	report.locator('section.rd-entry', { has: page.getByRole('heading', { name }) }).first();

test('the whole model reads as a document, and is changed where it is read', async ({ page }) => {
	// The accessibility check reads every element of a long document.
	test.setTimeout(180_000);
	const report = await openDocument(page);
	const entry = requirement(page, report, /SYS-001\s*Flight endurance/);
	await expect(entry).toContainText('The drone shall fly for at least 25 minutes');
	await expect(entry.getByRole('button', { name: /^Edit/ })).toHaveCount(0);

	const edit = page.getByRole('button', { name: 'Edit', exact: true });
	await edit.click();
	await expect(edit).toHaveAttribute('aria-pressed', 'true');
	// The statement, in place; a requirement's attributes as in its table.
	await entry.getByRole('button', { name: 'Edit Statement of Flight endurance' }).click();
	const field = entry.getByRole('textbox', { name: 'Statement of Flight endurance' });
	await expect(field).toBeFocused();
	await field.fill('The drone shall fly for at least 27 minutes.');
	await expectAccessible(page);
	await entry.getByRole('button', { name: 'Save' }).click();
	await expect(entry).toContainText('at least 27 minutes.');
	const toast = page.locator('.toast').filter({ hasText: 'Changed the statement' });
	await toast.getByRole('button', { name: 'Undo' }).click();
	// The whole model is read again first.
	await expect(entry).toContainText('at least 25 minutes', { timeout: 20_000 });
	await entry.getByRole('button', { name: 'Edit Statement of Flight endurance' }).click();
	await field.fill('The drone shall fly for at least 27 minutes.');
	// The next value opened while the text is still being saved stays open.
	await entry.evaluate((e) => {
		const buttons = [...e.querySelectorAll('button')];
		buttons.find((b) => b.textContent?.trim() === 'Save')!.click();
		buttons.find((b) => b.ariaLabel?.startsWith('Edit Priority of Flight endurance'))!.click();
	});
	await expect(entry).toContainText('at least 27 minutes');
	await entry.getByRole('combobox', { name: /Priority/ }).selectOption('low');
	await expect(entry.getByRole('button', { name: /Priority of .*: low/ })).toBeVisible();
	await expect(page.getByRole('button', { name: /^Problems: 0 errors/ })).toBeVisible();

	// What is downloaded is what it says now, without anything to edit it.
	const [html] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('button', { name: 'HTML' }).click()
	]);
	const text = readFileSync((await html.path())!, 'utf8');
	expect(text).toContain('at least 27 minutes.');
	expect(text).not.toMatch(/<button|Write its text|Add to /);

	// Reading again shows the change, which is in the SysML.
	await edit.click();
	await expect(entry.getByRole('button', { name: /^Edit/ })).toHaveCount(0);
	await expect(entry).toContainText('at least 27 minutes.');
	await expect(entry).toContainText(/Priority\s*Low/);
});

test('a document shows the diagrams of the model, and takes another as a chapter', async ({
	page
}) => {
	test.setTimeout(120_000);
	const report = await openDocument(page);
	// A table's columns are wide enough for its names, whole.
	const parts = report.getByRole('table').filter({ hasText: 'powerDistribution' }).first();
	const split = await parts.locator('td .rd-ref').evaluateAll((names) =>
		names
			.filter((e) => /^\w+$/.test(e.textContent!.trim()))
			.filter((e) => e.getClientRects().length > 1 || e.getBoundingClientRect().height > 30)
			.map((e) => e.textContent)
	);
	expect(split).toEqual([]);
	// Beside what it shows; its name opens it.
	const modes = report.getByRole('figure').filter({ hasText: 'Flight mode states' });
	await expect(modes.getByRole('img').first()).toHaveAccessibleName(/idle.*returningHome/);
	await modes.getByRole('button', { name: 'Flight mode states' }).click();
	await expect(page.getByRole('region', { name: 'Flight mode states diagram' })).toBeVisible();

	// A document of the project's own, each of its views a chapter.
	const views = page.locator('section[aria-labelledby="views-heading"]');
	await views.getByRole('button', { name: 'Delivery operations' }).click();
	const operations = page.getByRole('article', { name: 'Delivery operations' });
	await expect(operations.getByRole('figure')).toHaveCount(4, { timeout: 20_000 });
	await expectAccessible(page);
	await page.getByRole('button', { name: 'Edit', exact: true }).click();
	const choice = page.getByRole('combobox', { name: 'Diagram to add as a chapter' });
	await choice.selectOption({ label: 'Drone breakdown' });
	await page.getByRole('button', { name: 'Add as a chapter' }).click();
	await expect(operations.getByRole('heading', { name: '6 Drone breakdown' })).toBeVisible({
		timeout: 20_000
	});
	await expect(operations.getByRole('figure')).toHaveCount(5);
	await expect(choice.getByRole('option', { name: 'Drone breakdown' })).toHaveCount(0);
	await expect(page.getByRole('button', { name: /^Problems: 0 errors/ })).toBeVisible();
	await expectAccessible(page);
});

test.describe('on a phone', () => {
	test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

	test('only the document scrolls, not the app around it', async ({ page }) => {
		const report = await openDocument(page);
		// Going to a place in it (a search in the page, a link) once left the bar
		// above it out of sight and an empty strip below.
		await report.getByRole('heading', { name: 'Drone architecture' }).evaluate((heading) => {
			heading.scrollIntoView({ block: 'start' });
		});
		await expect(page.getByRole('combobox', { name: 'Go to section' })).toBeInViewport();
		const around = await page
			.locator('.report-screen')
			.evaluate((e) => [
				e.parentElement!.scrollTop,
				e.parentElement!.scrollHeight - e.clientHeight
			]);
		expect(around).toEqual([0, 0]);
	});

	test('a section of the document is found and edited in place', async ({ page }) => {
		test.setTimeout(90_000);
		const report = await openDocument(page);
		await expectNoSidewaysScroll(page);
		// A wide diagram scrolls in its own frame, large enough to read.
		const wide = report.getByRole('img', { name: /^Drone interconnection/ });
		const sizes = await wide.evaluate((e) => [e.scrollWidth, e.clientWidth, e.tabIndex]);
		expect(sizes[0]).toBeGreaterThan(sizes[1]! * 2);
		expect(sizes[2]).toBe(0);
		const goTo = page.getByRole('combobox', { name: 'Go to section' });
		await goTo.selectOption({ label: '2.5 System requirements' });
		const heading = report.getByRole('heading', { name: '2.5 System requirements' });
		await expect(heading).toBeInViewport();
		await expect(goTo).toBeInViewport();
		await page.getByRole('button', { name: 'Edit', exact: true }).tap();
		const pencil = report.getByRole('button', { name: 'Edit Text of SystemRequirements' });
		await pencil.tap();
		const field = report.getByRole('textbox', { name: 'Text of SystemRequirements' });
		await field.fill('What the drone shall do.');
		await expectAccessible(page);
		await expectNoSidewaysScroll(page);
		await report.getByRole('button', { name: 'Save' }).tap();
		await expect(pencil).toBeFocused();
		await expect(report.getByText('What the drone shall do.')).toBeVisible();
		// New elements go in the package being read.
		await report.getByRole('button', { name: 'Add to System requirements' }).tap();
		await expect(page.getByRole('dialog')).toContainText('SystemRequirements');
	});
});

test('a report prints without the app around it', async ({ page }) => {
	const report = await openSpecification(page);
	await page.emulateMedia({ media: 'print' });
	await expect(report).toBeVisible();
	await expect(page.getByRole('navigation', { name: 'Explorer' })).toBeHidden();
	await expect(page.getByRole('button', { name: /Search the model/ })).toBeHidden();
	await expect(page.getByRole('button', { name: /Print/ })).toBeHidden();
	await expect(page.getByRole('navigation', { name: 'On this page' })).toBeHidden();
	await expect(page.getByRole('status').filter({ hasText: 'Model ready' })).toBeHidden();
	// The document flows over pages instead of scrolling inside the app.
	const height = await report.evaluate((e) => e.getBoundingClientRect().height);
	const viewport = page.viewportSize()!.height;
	expect(height).toBeGreaterThan(viewport * 3);
	// Printed, it runs over many pages: title page, contents, then a page per chapter at least.
	const pdf = (await page.pdf({ format: 'A4', preferCSSPageSize: true })).toString('latin1');
	expect(pdf.match(/\/Type\s*\/Page\b/g)?.length ?? 0).toBeGreaterThan(6);
	await page.emulateMedia({ media: 'screen' });
	await expect(page.getByRole('navigation', { name: 'Explorer' })).toBeVisible();
});

test('a report downloads as one HTML file and as Markdown', async ({ page }) => {
	await openSpecification(page);
	const [html] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('button', { name: 'HTML' }).click()
	]);
	expect(html.suggestedFilename()).toBe(
		'drn-spec-001-delivery-drone-requirements-specification.html'
	);
	const text = readFileSync((await html.path())!, 'utf8');
	expect(text).toContain(`<title>${SPEC_TITLE}</title>`);
	expect(text).toContain('<h1 class="rd-title">');
	expect(text).toContain('SYS-001');
	expect(text).toContain('<style>');
	expect(text).not.toContain('<button');
	expect(text).not.toMatch(/<(script|link)\b/);

	const [md] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('button', { name: 'Markdown' }).click()
	]);
	const markdown = readFileSync((await md.path())!, 'utf8');
	expect(markdown).toMatch(new RegExp(`^# ${SPEC_TITLE}`));
	expect(markdown).toContain('SYS-001 Flight endurance');
});

test('the interface control document draws the interconnection and lists connections', async ({
	page
}) => {
	await openDemo(page);
	await page
		.getByRole('navigation', { name: 'Explorer' })
		.getByRole('button', { name: 'Drone interface control' })
		.click();
	const report = page.getByRole('article', { name: 'Delivery drone interface control document' });
	const diagram = report.getByRole('img', { name: /Diagram of the parts of drone/ });
	await expect(diagram.locator('svg')).toBeVisible({ timeout: 20_000 });
	await expect(diagram).toContainText('powerDistribution');
	const connections = report.locator('section', {
		has: page.getByRole('heading', { name: /^\s*3\s*Connections/ })
	});
	await expect(connections.getByRole('row', { name: /batteryPower/ })).toContainText(
		'battery.powerOut'
	);
	await expect(report.getByRole('heading', { name: /PowerSupply/ })).toBeVisible();
	await expectAccessible(page);
});

test('a standard report can be saved into the model as a view', async ({ page }) => {
	// A new project has no saved reports, so the standard specification is offered.
	await page.goto('/projects');
	await page.getByLabel('Name').fill('Report bench');
	await page.getByRole('button', { name: /Create project/ }).click();
	await expect(page.getByRole('status').filter({ hasText: 'Model ready' })).toBeVisible({
		timeout: 30_000
	});
	const explorer = page.getByRole('navigation', { name: 'Explorer' });
	await explorer.getByRole('button', { name: 'Specification', exact: true }).click();
	await expect(
		page.getByRole('article', { name: 'Report bench requirements specification' })
	).toBeVisible({ timeout: 15_000 });
	await page.getByRole('button', { name: 'Save to model' }).click();
	const saved = page.getByText(/Saved as the view (\w+)/);
	await expect(saved).toBeVisible();
	const name = (await saved.textContent())!.match(/Saved as the view (\w+)/)![1]!;
	// The saved copy takes the standard one's place in the list.
	await expect(explorer.getByRole('button', { name: viewTitle(name), exact: true })).toBeVisible();
	await expect(explorer.getByRole('button', { name: 'Specification', exact: true })).toBeHidden();
	await expect(page.getByRole('button', { name: 'SysML' })).toBeVisible();
});

test.describe('on a phone', () => {
	test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

	test('on a phone, a report opens from the views drawer and reads without sideways scrolling', async ({
		page
	}) => {
		await openDemo(page);
		await page.getByRole('button', { name: /Switch view$/ }).click();
		const drawer = page.getByRole('dialog', { name: 'Views' });
		await drawer.getByRole('button', { name: /Drone specification/ }).click();
		const report = page.getByRole('article', { name: SPEC_TITLE });
		await expect(report.getByRole('heading', { name: SPEC_TITLE })).toBeVisible({
			timeout: 15_000
		});
		await expect(page.getByRole('button', { name: 'Add an element' })).toBeHidden();
		await report.getByRole('heading', { name: /SYS-001/ }).scrollIntoViewIfNeeded();
		await report.getByRole('heading', { name: /Traceability/ }).scrollIntoViewIfNeeded();
		await expectNoSidewaysScroll(page);
		const overflow = await report.evaluate((e) => e.scrollWidth - e.clientWidth);
		expect(overflow).toBeLessThanOrEqual(0);
		await expectAccessible(page);
	});
});
