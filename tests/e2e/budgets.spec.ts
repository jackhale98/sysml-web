/**
 * Budgets and constraint checks: the mass and power budgets add up the parts
 * tree with the values the engine evaluates; the checks view says whether
 * the design meets each requirement stated as a constraint, and shows the
 * claim in the text; a violation is a problem until it is undone; the
 * inspector shows what an expression comes to.
 */
import { expect, test, type Page } from '@playwright/test';
import { analyze } from './axe';

async function expectAccessible(page: Page) {
	const results = await analyze(page);
	expect(results.violations.map((v) => v.id)).toEqual([]);
}

async function openDemo(page: Page) {
	await page.goto('/p/demo');
	await expect(page.getByRole('status').filter({ hasText: 'Model ready' })).toBeVisible({
		timeout: 30_000
	});
}

const views = (page: Page) => page.locator('section[aria-labelledby="views-heading"]');
const toasts = (page: Page) => page.getByRole('region', { name: 'Notifications' });
const problems = (page: Page) => page.getByRole('button', { name: /^Problems:/ });

async function openView(page: Page, title: string) {
	await views(page).getByRole('button', { name: title }).click();
	return page.getByRole('region', { name: `${title} view` });
}

/**
 * Select an element with the command palette: the `nth` one of that name and kind (in `file`,
 * when given: the trade study's evaluation function has attributes of the same names).
 */
async function select(page: Page, name: string, kind: string, nth = 0, file?: string) {
	await page.keyboard.press('Control+k');
	const palette = page.getByRole('dialog', { name: 'Command palette' });
	await palette.getByRole('combobox').fill(name);
	await palette
		.getByRole('option')
		.filter({ hasText: new RegExp(`^\\s*${name}\\s+${kind}\\b`) })
		.filter({ hasText: file ?? '' })
		.nth(nth)
		.click();
	await expect(palette).toBeHidden();
	return page.getByRole('complementary', { name: 'Inspector' });
}

test('the mass budget fits beside the inspector without scrolling sideways', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await openDemo(page);
	const table = await openView(page, 'Drone mass budget');
	await expect(table.getByText('28 rows')).toBeVisible({ timeout: 15_000 });
	// It opens with something to show: the drone's row.
	await table.getByRole('button', { name: 'drone', exact: true }).click();
	await expect(page.getByRole('complementary', { name: 'Inspector' })).toBeVisible();
	const overflow = await table.locator('.scroll').evaluate((el) => el.scrollWidth - el.clientWidth);
	expect(overflow).toBeLessThanOrEqual(1);
	// The margin's percentage moves under it; the verdict is an icon, named for screen readers.
	await expect(table.locator('tbody tr').last()).toContainText('0.23 kg (5.8 %)');
	await expect(table.locator('tbody tr').last().getByText('Satisfied')).toBeAttached();
});

test('the mass budget adds up the parts tree, with units and the limit a requirement sets', async ({
	page
}) => {
	await openDemo(page);
	const table = await openView(page, 'Drone mass budget');
	await expect(table.getByText('28 rows')).toBeVisible({ timeout: 15_000 });
	const row = (path: string) =>
		table
			.locator('tbody tr')
			.filter({ has: page.getByRole('button', { name: path, exact: true }) });
	// The drone has no mass of its own: its row adds up its parts.
	await expect(row('drone')).toContainText('2770 g');
	await expect(row('drone')).toContainText('100 %');
	await expect(row('drone.frontLeft').locator('td')).toHaveText([
		'frontLeft',
		'Rotor',
		'1',
		'180 g',
		'180 g',
		// Its likely range: none, nothing in a rotor varies (uncertainty.spec.ts has the battery's).
		'',
		'6.5 %',
		'',
		'',
		''
	]);
	// The drone's own masses, with the limit 'Maximum take-off mass' sets on one of them.
	await expect(row('drone.takeOffMass')).toContainText('≤ 4 kg');
	await expect(row('drone.payloadCapacity')).toContainText('1 kg');
	await expect(row('drone.payloadCapacity').getByText('Satisfied')).toBeAttached();
	await expectAccessible(page);

	const power = await openView(page, 'Drone power budget');
	await expect(
		power
			.locator('tbody tr')
			.filter({ has: page.getByRole('button', { name: 'drone', exact: true }) })
	).toContainText('397 W');
	await expect(power).not.toContainText('airframe');
});

test('the checks view says which requirements the design meets, and shows the claim', async ({
	page
}) => {
	await openDemo(page);
	const table = await openView(page, 'Design checks');
	const rows = table.locator('tbody tr');
	// The four requirement claims (the reliability requirement's decided by its budget), after
	// the risk review's two (the camera's FMEA line).
	await expect(rows).toHaveCount(6, { timeout: 15_000 });
	await expect(rows.first()).toContainText('Violated');
	await expect(rows.first()).toContainText('drone::camera');
	const mass = rows.filter({ hasText: 'SYS-003' });
	await expect(mass).toContainText('Satisfied');
	await expect(mass).toContainText('0.23 kg (5.8 %)');
	// The battery's values vary (docs/uncertainty.md): how often each is met comes first.
	await expect(mass).toContainText(
		'Met in all 10,000 sampled cases: drone.takeOffMass = 3.77 kg, in 90 % of cases between 3.752 and 3.808 kg (needs ≤ 4 kg).'
	);
	const endurance = rows.filter({ hasText: 'SYS-001' });
	await expect(endurance).toContainText('Satisfied');
	await expect(endurance).toContainText('2.54 min (10 %)');
	await expect(endurance).toContainText(
		'Met in 98.8 % of cases: drone.endurance = 27.54 min, in 90 % of cases between 25.59 and 29.54 min (needs ≥ 25 min).'
	);
	// What the value is worked out from, and the values that go into it.
	await expect(endurance).toContainText(
		'drone.endurance = HoverEndurance(battery.usableEnergy, hoverPower), with battery.usableEnergy = 183.6 W·h'
	);
	await expect(endurance).toContainText('and hoverPower = 400 W');
	await expectAccessible(page);

	await endurance
		.getByRole('button', { name: /SYS-001 Flight endurance, show in the text/ })
		.click();
	await expect(page.getByRole('button', { name: 'Satisfaction.sysml', exact: true })).toBeVisible();
	await expect(
		page.locator('.cm-line').filter({ hasText: "satisfy 'Flight endurance' by drone;" })
	).toBeVisible();
	await expect(page.locator('.cm-selectionBackground').first()).toBeAttached();
});

test('a value that breaks a requirement is a violation and a problem, until undone', async ({
	page
}) => {
	await openDemo(page);
	// The demo's two warnings are its risk review item (an unacceptable FMEA line).
	await expect(problems(page)).toHaveAccessibleName('Problems: 0 errors, 2 warnings');
	// The drone's own hover power (the second `hoverPower` attribute: DeliveryDrone declares it).
	const inspector = await select(page, 'hoverPower', 'attribute', 1, 'DroneArchitecture.sysml');
	const value = inspector.getByRole('textbox', { name: /^Value \(/ });
	await expect(value).toHaveValue('400 [W]');
	await value.fill('450 [W]');
	await value.press('Enter');
	await expect(problems(page)).toHaveAccessibleName('Problems: 0 errors, 3 warnings', {
		timeout: 15_000
	});

	const table = await openView(page, 'Design checks');
	const endurance = table.locator('tbody tr').filter({ hasText: 'SYS-001' });
	await expect(endurance).toContainText('Violated');
	await expect(endurance).toContainText(
		/Met in only \d+\.\d % of cases; not met at the values given: drone\.endurance = 24\.48 min/
	);
	await expect(table.locator('tbody tr').first()).toContainText('Violated');
	await problems(page).click();
	await expect(page.locator('section.problems-pane')).toContainText(
		'SYS-001 Flight endurance is not met by drone: drone.endurance = 24.48 min (needs ≥ 25 min)'
	);
	// Reached by keyboard, the toast waits while the page is checked.
	const undo = toasts(page).getByRole('button', { name: 'Undo' }).last();
	await undo.focus();
	await expectAccessible(page);

	await undo.click();
	await expect(endurance).toContainText('Satisfied', { timeout: 15_000 });
	await expect(problems(page)).toHaveAccessibleName('Problems: 0 errors, 2 warnings');
});

test('the inspector shows what an expression comes to, and why when it cannot', async ({
	page
}) => {
	await openDemo(page);
	const endurance = await select(page, 'endurance', 'attribute', 1, 'DroneArchitecture.sysml');
	await expect(endurance.getByRole('textbox', { name: /^Value \(/ })).toHaveValue(
		'HoverEndurance(battery.usableEnergy, hoverPower)'
	);
	await expect(endurance.getByText('= 27.54 min')).toBeVisible({ timeout: 10_000 });

	// The roll-up over the parts, the four rotors included.
	const empty = await select(page, 'emptyMass', 'attribute', 1);
	await expect(empty.getByText('= 2.77 kg')).toBeVisible({ timeout: 10_000 });
	await expect(empty.getByRole('button', { name: 'Why?' })).toHaveCount(0);

	// What nothing gives a value stays unknown, with the reason.
	const takeOff = await select(page, 'takeOffMass', 'attribute', 0, 'DroneArchitecture.sysml');
	await expect(takeOff.getByText('= ?')).toBeVisible({ timeout: 10_000 });
	await takeOff.getByRole('button', { name: 'Why?' }).click();
	await expect(takeOff).toContainText('`emptyMass` has no value in `DeliveryDrone`');
	await expectAccessible(page);

	// A part's attributes, with their values.
	const battery = await select(page, 'Battery', 'part def');
	await expect(battery.getByRole('button', { name: /usableEnergy/ })).toContainText('183.6 W·h');
});

test('the requirements table says whether the design meets each requirement', async ({ page }) => {
	await openDemo(page);
	await page
		.getByRole('button', { name: /^All requirements/ })
		.first()
		.click();
	const table = page.getByRole('region', { name: /Requirements table view/ });
	const row = table.locator('tbody tr').filter({ hasText: 'SYS-001' });
	await expect(row.getByText('Satisfied')).toBeAttached({ timeout: 15_000 });
	await expect(
		table.locator('tbody tr').filter({ hasText: 'SYS-003' }).getByText('Satisfied')
	).toBeAttached();
	await expectAccessible(page);
});
