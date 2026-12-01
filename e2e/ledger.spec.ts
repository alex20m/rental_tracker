import { readFileSync } from 'node:fs';
import { expect, test } from './fixtures';
import { coOwned, ledger, m, YEAR } from './data';
import { jpegInfo, pngOfSize } from './images';
import { alert, openInfo, section } from './nav';

const photo = `${__dirname}/receipt.jpg`;

test.describe('the rent log', () => {
  test('closes a form with Escape, and only with Escape, handing focus back to where it was opened', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' });
    await page.goto('/');
    await section(page, 'Rent');
    const january = page.locator('.month').first();
    await january.click();
    const sheet = page.getByRole('dialog', { name: `January ${YEAR}` });

    await page.keyboard.press('a');
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(january).toBeFocused();
  });

  test('logs a paid month with the usual rent pre-filled, and a note', async ({ page, api }) => {
    const apt = api.addApartment({ name: 'Flat', monthlyRent: 750 });
    await page.goto('/');
    await section(page, 'Rent');
    await page.locator('.month').first().click();

    const sheet = page.getByRole('dialog', { name: `January ${YEAR}` });
    await expect(sheet.getByLabel('Amount received (€)')).toHaveValue('750');
    await sheet.getByLabel('Received on').fill(`${m(2)}-02`);
    await sheet.getByRole('button', { name: '+ Add a note' }).click();
    await sheet.getByLabel('Note').fill(' late ');
    await sheet.getByRole('button', { name: 'Save' }).click();

    await expect(page.locator('.month.paid')).toContainText('750,00 €');
    await expect(page.locator('.hero')).toContainText('750,00 €');
    expect(apt.rents).toEqual([{ month: m(1), status: 'paid', amount: 750, receivedDate: `${m(2)}-02`, note: 'late' }]);
  });

  test('suggests the day the rent came in last time for a month already over, and today only for the running month', async ({ page, api }) => {
    const apt = api.addApartment({ name: 'Flat', monthlyRent: 800 }, ledger());
    await page.clock.setFixedTime(new Date(`${YEAR}-06-15T12:00:00`));
    await page.goto('/');
    await section(page, 'Rent');

    // May is over: rent came in on the 3rd in March, the last paid month before it.
    await page.locator('.month').nth(4).click();
    await expect(page.getByLabel('Received on')).toHaveValue(`${m(5)}-03`);
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('.month.paid')).toHaveCount(4);
    expect(apt.rents.find((r) => r.month === m(5))).toMatchObject({ receivedDate: `${m(5)}-03` });

    await page.locator('.month').nth(5).click();
    await expect(page.getByLabel('Received on')).toHaveValue(`${m(6)}-15`);
  });

  test('dates a past month on its first day when no rent was received before it', async ({ page, api }) => {
    api.addApartment({ name: 'Flat', monthlyRent: 800 });
    await page.clock.setFixedTime(new Date(`${YEAR}-06-15T12:00:00`));
    await page.goto('/');
    await section(page, 'Rent');

    await page.locator('.month').first().click();
    await expect(page.getByLabel('Received on')).toHaveValue(`${m(1)}-01`);
  });

  test('marks a month vacant or unpaid, edits it, and deletes it', async ({ page, api }) => {
    const apt = api.addApartment({ name: 'Flat' });
    await page.goto('/');
    await section(page, 'Rent');

    await page.locator('.month').nth(1).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled(); // paid needs an amount
    await sheet.getByRole('radio', { name: 'Vacant' }).click();
    await sheet.getByRole('button', { name: '+ Add a note' }).click();
    await expect(sheet.getByLabel('Note')).toHaveAttribute('placeholder', 'e.g. between tenants');
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('.month.vacant')).toContainText('Vacant');
    expect(apt.rents[0]).toMatchObject({ status: 'vacant', amount: 0, receivedDate: '' });

    await page.locator('.month.vacant').click();
    // An empty note was not saved, so the field stays folded away.
    await expect(sheet.getByRole('button', { name: '+ Add a note' })).toBeVisible();
    await sheet.getByRole('radio', { name: 'Unpaid' }).click();
    await expect(sheet.getByText('Unpaid rent isn’t counted as income until you receive it.')).toBeVisible();
    await sheet.getByRole('button', { name: '+ Add a note' }).click();
    await expect(sheet.getByLabel('Note')).toHaveAttribute('placeholder', '');
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('.month.unpaid')).toContainText('Unpaid');

    await page.locator('.month.unpaid').click();
    await sheet.getByRole('button', { name: 'Delete' }).click();
    await expect(page.locator('.month.unpaid')).toHaveCount(0);
    expect(apt.rents).toEqual([]);
  });

  test('reopens a month with its note showing', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' }, ledger());
    await page.goto('/');
    await section(page, 'Rent');
    await page.locator('.month.vacant').click();

    await expect(page.getByRole('dialog').getByLabel('Note')).toHaveValue('Between tenants');
  });

  test('shows months still to come, and explains a failed save', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' });
    api.failNext('PUT', /\/rents\//, { status: 400, body: { error: 'A paid month needs an amount and the date it was received' } });
    await page.clock.setFixedTime(new Date(`${YEAR}-06-15T12:00:00`));
    await page.goto('/');
    await section(page, 'Rent');

    await expect(page.locator('.month.future')).toHaveCount(6);
    await expect(page.locator('.month.future').first()).toBeDisabled();
    await expect(page.locator('.month:not(.future)').first()).toBeEnabled();
    await expect(page.locator('.month').first()).toContainText('Add');
    await page.locator('.month').first().click();
    await page.getByLabel('Amount received (€)').fill('700');
    await page.getByRole('button', { name: 'Save' }).click();

    await expect(alert(page)).toHaveText('A paid month needs an amount and the date it was received');
  });

  test('explains rent timing, mentioning co-owners only for a shared apartment', async ({ page, api }) => {
    coOwned(api);
    await page.goto('/');
    await section(page, 'Rent');
    await page.getByRole('button', { name: 'About rent timing' }).click();

    await expect(page.getByRole('note')).toContainText('Log the rent for the whole apartment');
  });
});

test.describe('costs and receipts', () => {
  test('adds a cost with a receipt photo, then shows its thumbnail', async ({ page, api }) => {
    const apt = api.addApartment({ name: 'Flat' });
    await page.clock.setFixedTime(new Date(`${YEAR}-12-15T12:00:00`));
    await page.goto('/');
    await section(page, 'Costs');
    await expect(page.getByText(`No costs logged for ${YEAR}.`)).toBeVisible();

    await page.getByRole('button', { name: 'Add cost' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add cost' });
    await sheet.getByLabel('Amount (€)').fill('142.50');
    await sheet.getByRole('combobox', { name: 'Category' }).selectOption({ label: 'Financing charge' });
    await expect(sheet.getByText('Not deductible', { exact: true })).toBeVisible();
    await sheet.getByRole('combobox', { name: 'Category' }).selectOption({ label: 'Repairs & upkeep' });
    await expect(sheet.getByText('Not deductible', { exact: true })).toHaveCount(0);
    await sheet.getByLabel('Description').fill('Kitchen tap ');
    await sheet.getByLabel('Date').fill(`${m(2)}-14`);
    // The button's accessible name is its label, "Receipt"; its text says what it will do.
    const receipt = sheet.getByRole('button', { name: 'Receipt' });
    await expect(receipt).toHaveText('Add photo');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), receipt.click()]);
    await chooser.setFiles(photo);
    await expect(sheet.getByAltText('Receipt preview')).toBeVisible();
    await sheet.getByRole('button', { name: 'Save' }).click();

    await expect(page.locator('.list li')).toContainText('Kitchen tap');
    await expect(page.locator('.list li')).toContainText('14 Feb, Repairs & upkeep');
    await expect(page.locator('.list img.thumb')).toBeVisible();
    expect(apt.costs[0]).toMatchObject({ date: `${m(2)}-14`, category: 'repairs', description: 'Kitchen tap', amount: 142.5, hasReceipt: true });
  });

  test('keeps the dialog title flush with the top edge while the form scrolls beneath it', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' });
    await page.setViewportSize({ width: 390, height: 500 });
    await page.goto('/');
    await section(page, 'Costs');
    await page.getByRole('button', { name: 'Add cost' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add cost' });
    const scrolled = await sheet.locator('.sheet-body').evaluate((el) => {
      el.scrollTo(0, el.scrollHeight);
      return el.scrollTop;
    });
    expect(scrolled, 'the form is taller than the dialog, so it scrolled').toBeGreaterThan(0);

    const gap = await sheet.evaluate((el) => {
      const head = el.querySelector('.sheet-head')!.getBoundingClientRect();
      return head.top - el.getBoundingClientRect().top;
    });
    expect(gap).toBe(0);
  });

  test('keeps a receipt photo readable: 2000 px on its longest side, at high JPEG quality', async ({ page, api }) => {
    const apt = api.addApartment({ name: 'Flat' });
    await page.clock.setFixedTime(new Date(`${YEAR}-12-15T12:00:00`));
    await page.goto('/');
    await section(page, 'Costs');
    await page.getByRole('button', { name: 'Add cost' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add cost' });
    await sheet.getByLabel('Amount (€)').fill('10');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), sheet.getByRole('button', { name: 'Receipt' }).click()]);
    await chooser.setFiles({ name: 'phone.png', mimeType: 'image/png', buffer: pngOfSize(3000, 2250) });
    await expect(sheet.getByAltText('Receipt preview')).toBeVisible();
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('.list img.thumb')).toBeVisible();

    const stored = api.receipts.get(apt.costs[0]!.id)!;
    expect(stored.contentType).toBe('image/jpeg');
    const { width, height, firstQuantValue } = jpegInfo(stored.data);
    expect({ width, height }).toEqual({ width: 2000, height: 1500 });
    // The first luminance quantisation value is 9 at quality 0.72 and 5 at 0.85.
    expect(firstQuantValue).toBeLessThanOrEqual(6);
  });

  test('lets the receipt come from the photo library or files, not only the camera', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' });
    await page.goto('/');
    await section(page, 'Costs');
    await page.getByRole('button', { name: 'Add cost' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add cost' });
    await Promise.all([page.waitForEvent('filechooser'), sheet.getByRole('button', { name: 'Receipt' }).click()]);
    // A `capture` attribute makes phones open the camera and nothing else.
    await expect(page.locator('input[type=file]')).not.toHaveAttribute('capture');
  });

  test('does not enlarge a receipt photo that is already small', async ({ page, api }) => {
    const apt = api.addApartment({ name: 'Flat' });
    await page.clock.setFixedTime(new Date(`${YEAR}-12-15T12:00:00`));
    await page.goto('/');
    await section(page, 'Costs');
    await page.getByRole('button', { name: 'Add cost' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add cost' });
    await sheet.getByLabel('Amount (€)').fill('10');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), sheet.getByRole('button', { name: 'Receipt' }).click()]);
    await chooser.setFiles({ name: 'small.png', mimeType: 'image/png', buffer: pngOfSize(800, 600) });
    await expect(sheet.getByAltText('Receipt preview')).toBeVisible();
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('.list img.thumb')).toBeVisible();

    const { width, height } = jpegInfo(api.receipts.get(apt.costs[0]!.id)!.data);
    expect({ width, height }).toEqual({ width: 800, height: 600 });
  });

  test('saves a cost dated in a coming month, so a planned expense can be logged ahead of time', async ({ page, api }) => {
    const apt = api.addApartment({ name: 'Flat' });
    await page.clock.setFixedTime(new Date(`${YEAR}-06-15T12:00:00`));
    await page.goto('/');
    await section(page, 'Costs');
    await page.getByRole('button', { name: 'Add cost' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add cost' });
    const save = sheet.getByRole('button', { name: 'Save' });
    await sheet.getByLabel('Date').fill(`${m(12)}-01`);
    await expect(save).toBeDisabled(); // still needs an amount
    await sheet.getByLabel('Amount (€)').fill('50');
    await expect(save).toBeEnabled();
    await save.click();

    await expect(page.locator('li').filter({ hasText: '50,00 €' })).toBeVisible();
    expect(apt.costs.map((c) => [c.date, c.amount])).toEqual([[`${m(12)}-01`, 50]]);
  });

  test('lists costs, leaves the financing charge out of the total, and says how many there are', async ({ page, api }) => {
    const apt = api.addApartment({ name: 'Flat' }, ledger());
    apt.costs[0]!.hasReceipt = true;
    api.receipts.set(apt.costs[0]!.id, { contentType: 'image/jpeg', data: readFileSync(photo) });
    await page.goto('/');
    await section(page, 'Costs');

    await expect(page.locator('.hero .big')).toHaveText('216,00 €');
    await expect(page.locator('li').filter({ hasText: 'Rahoitusvastike' })).toContainText('not deductible');
    await expect(page.getByRole('img', { name: 'No receipt photo' })).toHaveCount(2);
    await page.getByRole('button', { name: 'About costs' }).click();
    await expect(page.getByRole('note')).toContainText('3 entries this year.');
  });

  test('says "1 entry", and mentions co-owners for a shared apartment', async ({ page, api }) => {
    const apt = coOwned(api);
    apt.costs = apt.costs.slice(0, 1);
    await page.goto('/');
    await section(page, 'Costs');
    await page.getByRole('button', { name: 'About costs' }).click();

    await expect(page.getByRole('note')).toContainText('1 entry this year.');
    await expect(page.getByRole('note')).toContainText('Log costs for the whole apartment');
  });

  test('opens a saved cost to read, with nothing editable until Edit is pressed, and Cancel goes back unchanged', async ({ page, api }) => {
    const apt = api.addApartment({ name: 'Flat' }, ledger());
    apt.costs[0]!.hasReceipt = true;
    api.receipts.set('c-repair', { contentType: 'image/jpeg', data: readFileSync(photo) });
    await page.goto('/');
    await section(page, 'Costs');

    await page.getByRole('button', { name: /Kitchen tap/ }).click();
    const view = page.getByRole('dialog', { name: 'Cost' });
    await expect(view.locator('.big')).toHaveText('120,00 €');
    await expect(view.locator('.kv')).toHaveText(['CategoryRepairs & upkeep', 'DescriptionKitchen tap', `Date10 Feb ${YEAR}`]);
    await expect(view.getByAltText('Receipt')).toHaveAttribute('src', `/api/apartments/${apt.id}/costs/c-repair/receipt`);
    await expect(view.getByRole('link', { name: 'Open' })).toBeVisible();
    await expect(view.locator('input')).toHaveCount(0);
    await expect(view.getByRole('button', { name: 'Save' })).toHaveCount(0);
    await expect(view.getByRole('button', { name: 'Delete' })).toHaveCount(0);

    await view.getByRole('button', { name: 'Edit' }).click();
    const edit = page.getByRole('dialog', { name: 'Edit cost' });
    await expect(edit.getByLabel('Amount (€)')).toHaveValue('120');
    await edit.getByLabel('Amount (€)').fill('999');
    await edit.getByRole('button', { name: 'Cancel' }).click();

    await expect(view.locator('.big')).toHaveText('120,00 €');
    expect(api.callsTo('PUT')).toEqual([]);
    await view.getByRole('button', { name: 'Edit' }).click();
    await expect(edit.getByLabel('Amount (€)')).toHaveValue('120');
  });

  test('shows how a saved cost is deducted, and leaves out a description it does not have', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' }, {
      costs: [
        { id: 'c1', date: `${m(3)}-01`, category: 'insurance', description: '', amount: 96, hasReceipt: false },
        { id: 'c2', date: `${m(3)}-02`, category: 'improvement', description: 'Bathroom', amount: 5000, spreadYears: 10, hasReceipt: false },
      ],
    });
    await page.goto('/');
    await section(page, 'Costs');

    await page.getByRole('button', { name: /Insurance/ }).click();
    const view = page.getByRole('dialog', { name: 'Cost' });
    await expect(view.locator('.kv')).toHaveText(['CategoryInsurance', `Date1 Mar ${YEAR}`]);
    await expect(view.getByText('No receipt photo yet')).toBeVisible();
    await expect(view.getByRole('img')).toHaveCount(0);
    await expect(view.locator('.chip')).toHaveCount(0);
    await view.getByRole('button', { name: 'Close' }).click();

    await page.getByRole('button', { name: /Bathroom/ }).click();
    await expect(view.locator('.chip')).toHaveText('over 10 years');
  });

  test('keeps a long description beside its label without running into it', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' }, {
      costs: [
        { id: 'c1', date: `${m(3)}-01`, category: 'other', description: 'Hotel night in connection with the renovation', amount: 79.64, hasReceipt: false },
      ],
    });
    await page.goto('/');
    await section(page, 'Costs');
    await page.getByRole('button', { name: /Hotel night/ }).click();

    const row = page.getByRole('dialog', { name: 'Cost' }).locator('.kv').filter({ hasText: 'Description' });
    const sides = await row.evaluate((kv) => {
      const [label, value] = [kv.children[0] as HTMLElement, kv.children[1] as HTMLElement];
      return { labelFits: label.scrollWidth <= label.clientWidth, labelRight: label.getBoundingClientRect().right, valueLeft: value.getBoundingClientRect().left };
    });
    // The label's one word is never squeezed narrower than itself, so it cannot spill under the value.
    expect(sides.labelFits).toBe(true);
    expect(sides.labelRight).toBeLessThanOrEqual(sides.valueLeft);
  });

  test('holds the page still while a sheet is open, and lets it scroll again once it closes', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' }, {
      costs: Array.from({ length: 30 }, (_, i) => ({
        id: `c${i}`, date: `${m(3)}-${String(i % 28 + 1).padStart(2, '0')}`, category: 'repairs' as const, description: `Repair ${i + 1}`, amount: 10, hasReceipt: false,
      })),
    });
    await page.goto('/');
    await section(page, 'Costs');
    await page.getByRole('button', { name: /Repair 7\D/ }).click();
    const view = page.getByRole('dialog', { name: 'Cost' });
    await expect(view).toBeVisible();
    const scrollY = () => page.evaluate(() => window.scrollY);
    const settled = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const before = await scrollY();

    // A scroll on the dimmed page around the sheet, and one on the sheet itself.
    const box = (await view.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, 4);
    await page.mouse.wheel(0, 600);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 600);
    await settled();
    expect(await scrollY()).toBe(before);

    await view.getByRole('button', { name: 'Close' }).click();
    await expect(view).toHaveCount(0);
    await page.mouse.wheel(0, 600);
    await expect.poll(scrollY).toBeGreaterThan(before);
  });

  test('edits a cost, removes its photo, and deletes another', async ({ page, api }) => {
    const apt = api.addApartment({ name: 'Flat' }, ledger());
    apt.costs[0]!.hasReceipt = true;
    api.receipts.set(apt.costs[0]!.id, { contentType: 'image/jpeg', data: readFileSync(photo) });
    await page.goto('/');
    await section(page, 'Costs');

    await page.getByRole('button', { name: /Kitchen tap/ }).click();
    await page.getByRole('dialog', { name: 'Cost' }).getByRole('button', { name: 'Edit' }).click();
    const sheet = page.getByRole('dialog', { name: 'Edit cost' });
    await expect(sheet.getByRole('button', { name: 'Receipt' })).toHaveText('Replace photo');
    await sheet.getByRole('button', { name: 'Remove' }).click();
    await sheet.getByLabel('Amount (€)').fill('130');
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('li').filter({ hasText: 'Kitchen tap' })).toContainText('130,00 €');
    expect(apt.costs.find((c) => c.id === 'c-repair')).toMatchObject({ amount: 130, hasReceipt: false });

    // A cost without a description is listed by its category. (A row's name
    // starts with its thumbnail's — "No receipt photo" — so it is not anchored.)
    await page.getByRole('button', { name: /Insurance/ }).click();
    await page.getByRole('dialog', { name: 'Cost' }).getByRole('button', { name: 'Edit' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByRole('button', { name: /Insurance/ })).toHaveCount(0);
  });

  test('opens a saved receipt in a new tab and downloads it named after the cost’s date, but not a photo still unsaved', async ({ page, api }) => {
    const apt = api.addApartment({ name: 'Flat' }, ledger());
    apt.costs[0]!.hasReceipt = true;
    api.receipts.set('c-repair', { contentType: 'image/jpeg', data: readFileSync(photo) });
    await page.goto('/');
    await section(page, 'Costs');
    await page.getByRole('button', { name: /Kitchen tap/ }).click();
    await page.getByRole('dialog', { name: 'Cost' }).getByRole('button', { name: 'Edit' }).click();
    const sheet = page.getByRole('dialog', { name: 'Edit cost' });

    const [tab] = await Promise.all([page.waitForEvent('popup'), sheet.getByRole('link', { name: 'Open' }).click()]);
    expect(new URL(tab.url()).pathname).toBe(`/api/apartments/${apt.id}/costs/c-repair/receipt`);
    await tab.close();

    // The photo gone from the server in the meantime: said, not silently nothing.
    api.failNext('GET', /\/receipt$/, { status: 404, body: { error: 'Not found' } });
    await sheet.getByRole('button', { name: 'Download' }).click();
    await expect(alert(page)).toHaveText('Could not download the photo.');

    const [file] = await Promise.all([page.waitForEvent('download'), sheet.getByRole('button', { name: 'Download' }).click()]);
    expect(file.suggestedFilename()).toBe(`receipt-${m(2)}-10.jpg`);
    expect(readFileSync((await file.path())!)).toEqual(readFileSync(photo));

    // A photo just picked is not stored yet: there is nothing to open or download.
    await sheet.locator('input[type=file]').setInputFiles(photo);
    await expect(sheet.getByAltText('Receipt preview')).toHaveAttribute('src', /^data:/);
    await expect(sheet.getByRole('link')).toHaveCount(0);
    await expect(sheet.getByRole('button', { name: 'Download' })).toHaveCount(0);
  });

  test('adds a photo to an existing cost, and drops an unsaved one without calling the server', async ({ page, api }) => {
    const apt = api.addApartment({ name: 'Flat' }, ledger());
    await page.goto('/');
    await section(page, 'Costs');

    await page.getByRole('button', { name: /Kitchen tap/ }).click();
    await page.getByRole('dialog', { name: 'Cost' }).getByRole('button', { name: 'Edit' }).click();
    const sheet = page.getByRole('dialog');
    await sheet.locator('input[type=file]').setInputFiles(photo);
    await sheet.getByRole('button', { name: 'Remove' }).click();
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(sheet).toHaveCount(0);
    expect(api.callsTo('DELETE')).toEqual([]);

    await page.getByRole('button', { name: /Kitchen tap/ }).click();
    await page.getByRole('dialog', { name: 'Cost' }).getByRole('button', { name: 'Edit' }).click();
    await sheet.locator('input[type=file]').setInputFiles(photo);
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('.list img.thumb')).toHaveCount(1);
    expect(apt.costs.find((c) => c.id === 'c-repair')!.hasReceipt).toBe(true);
  });

  test('adds a cost after a photo was picked and dropped again, uploading nothing', async ({ page, api }) => {
    const apt = api.addApartment({ name: 'Flat' });
    await page.goto('/');
    await section(page, 'Costs');
    await page.getByRole('button', { name: 'Add cost' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add cost' });
    await sheet.getByLabel('Amount (€)').fill('20');
    await sheet.locator('input[type=file]').setInputFiles(photo);
    await sheet.getByRole('button', { name: 'Remove' }).click();
    await sheet.getByRole('button', { name: 'Save' }).click();

    await expect(sheet).toHaveCount(0);
    expect(apt.costs).toHaveLength(1);
    expect(api.calls.map((c) => c.call.replace(apt.id, ':id'))).toEqual(['POST /api/apartments/:id/costs']);
  });

  test('explains a photo it cannot read and a save that failed', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' });
    api.failNext('POST', /\/costs$/, { status: 400, body: { error: 'Amount must be more than zero' } });
    await page.goto('/');
    await section(page, 'Costs');
    await page.getByRole('button', { name: 'Add cost' }).click();
    const sheet = page.getByRole('dialog');

    await sheet.locator('input[type=file]').setInputFiles({ name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not an image') });
    await expect(alert(page)).toHaveText('Could not read that image.');
    await sheet.locator('input[type=file]').setInputFiles([]);

    await sheet.getByLabel('Amount (€)').fill('5');
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(alert(page)).toHaveText('Amount must be more than zero');
  });

  test('spreads a basic improvement over the years chosen, and counts only this year’s part', async ({ page, api }) => {
    const apt = api.addApartment({ name: 'Flat' });
    await page.goto('/');
    await section(page, 'Costs');
    await page.getByRole('button', { name: 'Add cost' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add cost' });
    await sheet.getByLabel('Amount (€)').fill('3000');
    await expect(sheet.getByLabel('Spread over (years)')).toHaveCount(0);
    await sheet.getByRole('combobox', { name: 'Category' }).selectOption({ label: 'Basic improvement' });
    await expect(sheet.getByLabel('Spread over (years)')).toHaveValue('10');
    await sheet.getByRole('button', { name: 'About spreading' }).click();
    await expect(page.getByRole('note')).toContainText('over as many years as it lasts: from 3 to 10 years');
    await page.keyboard.press('Escape');
    // Eleven years is more than the law allows, and two is less than an improvement lasts: neither can be saved.
    await sheet.getByLabel('Spread over (years)').fill('11');
    await expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled();
    await sheet.getByLabel('Spread over (years)').fill('2');
    await expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled();
    await sheet.getByLabel('Spread over (years)').fill('4');
    await sheet.getByLabel('Description').fill('New kitchen');
    await sheet.getByLabel('Date').fill(`${m(5)}-02`);
    await sheet.getByRole('button', { name: 'Save' }).click();

    await expect(page.locator('.list li')).toContainText('over 4 years');
    // 3 000 € over four years: 750 € this year.
    await expect(page.locator('.hero .big')).toHaveText('750,00 €');
    expect(apt.costs[0]).toMatchObject({ category: 'improvement', amount: 3000, spreadYears: 4 });
  });

  test('depreciates dear furniture at 25 % a year unless it lasts under three years', async ({ page, api }) => {
    const apt = api.addApartment({ name: 'Flat' });
    await page.goto('/');
    await section(page, 'Costs');
    await page.getByRole('button', { name: 'Add cost' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add cost' });
    await sheet.getByRole('combobox', { name: 'Category' }).selectOption({ label: 'Furniture & appliances' });
    const shortLived = sheet.getByRole('switch', { name: 'Lasts under 3 years: deduct at once' });
    // Up to 1 200 € it is deducted at once anyway.
    await sheet.getByLabel('Amount (€)').fill('1200');
    await expect(shortLived).toHaveCount(0);
    await sheet.getByLabel('Amount (€)').fill('2000');
    await sheet.getByLabel('Description').fill('Sofa');
    await sheet.getByLabel('Date').fill(`${m(3)}-02`);
    await sheet.getByRole('button', { name: 'Save' }).click();

    await expect(page.locator('.list li')).toContainText('25 % a year');
    await expect(page.locator('.hero .big')).toHaveText('500,00 €');
    expect(apt.costs[0]).toMatchObject({ category: 'furniture', amount: 2000, spreadYears: 10 });

    await page.locator('.list li').click();
    await page.getByRole('dialog', { name: 'Cost' }).getByRole('button', { name: 'Edit' }).click();
    const edit = page.getByRole('dialog', { name: 'Edit cost' });
    await edit.getByRole('switch', { name: 'Lasts under 3 years: deduct at once' }).click();
    await edit.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('.list li')).not.toContainText('25 % a year');
    await expect(page.locator('.hero .big')).toHaveText('2 000,00 €');
    expect(apt.costs[0]).toMatchObject({ spreadYears: 1 });

    await page.locator('.list li').click();
    await page.getByRole('dialog', { name: 'Cost' }).getByRole('button', { name: 'Edit' }).click();
    await page.getByRole('dialog', { name: 'Edit cost' }).getByRole('switch', { name: 'Lasts under 3 years: deduct at once' }).click();
    await page.getByRole('dialog', { name: 'Edit cost' }).getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('.hero .big')).toHaveText('500,00 €');
  });

  test('counts the financing charge once the housing company books it as income', async ({ page, api }) => {
    api.addApartment({ name: 'Flat', financingChargeDeductible: true }, ledger());
    await page.goto('/');
    await section(page, 'Costs');

    // 120 repair + 96 insurance + 80 financing charge.
    await expect(page.locator('.hero .big')).toHaveText('296,00 €');
    await expect(page.locator('li').filter({ hasText: 'Rahoitusvastike' })).not.toContainText('not deductible');
  });

  test('adds a property’s improvement to the building’s cost instead of spreading it', async ({ page, api }) => {
    const apt = api.addApartment({ name: 'House', propertyType: 'property', useDepreciation: true, purchasePrice: 100000 });
    await page.clock.setFixedTime(new Date(`${YEAR}-12-15T12:00:00`));
    await page.goto('/');
    await section(page, 'Costs');
    await page.getByRole('button', { name: 'Add cost' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add cost' });
    await sheet.getByLabel('Amount (€)').fill('20000');
    await sheet.getByRole('combobox', { name: 'Category' }).selectOption({ label: 'Basic improvement' });

    await expect(sheet.getByLabel('Spread over (years)')).toHaveCount(0);
    await expect(sheet.getByText('added to building cost')).toBeVisible();
    await openInfo(page, 'About the building’s cost');
    await expect(page.getByRole('note')).toContainText('added to the building’s remaining cost and depreciated with it');
    await page.keyboard.press('Escape');
    await sheet.getByLabel('Description').fill('New roof');
    await sheet.getByLabel('Date').fill(`${m(5)}-02`);
    await sheet.getByRole('button', { name: 'Save' }).click();

    await expect(page.locator('.list li')).toContainText('added to building cost');
    // It is not a cost of the year: it raises the building's cost, which Tax then depreciates.
    await expect(page.locator('.hero .big')).toHaveText('0,00 €');
    expect(apt.costs[0]).toMatchObject({ category: 'improvement', amount: 20000 });
  });

  test('refuses furniture the flat-rate deduction already covers, saying why', async ({ page, api }) => {
    api.addApartment({ name: 'Flat', furnishing: 'flat' });
    await page.goto('/');
    await section(page, 'Costs');
    await page.getByRole('button', { name: 'Add cost' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add cost' });
    await sheet.getByLabel('Amount (€)').fill('2000');
    await sheet.getByRole('combobox', { name: 'Category' }).selectOption({ label: 'Furniture & appliances' });

    await expect(sheet.getByText('Not deductible', { exact: true })).toBeVisible();
    // Nothing to decide about how long it lasts: it is not deducted either way.
    await expect(sheet.getByRole('switch', { name: /Lasts under/ })).toHaveCount(0);
    await openInfo(page, 'About not deductible');
    await expect(page.getByRole('note')).toContainText('Covered by the flat-rate furniture deduction chosen in Settings.');
    await page.keyboard.press('Escape');
    await sheet.getByLabel('Description').fill('Sofa');
    await sheet.getByRole('button', { name: 'Save' }).click();

    await expect(page.locator('.list li')).toContainText('not deductible');
    await expect(page.locator('.hero .big')).toHaveText('0,00 €');
  });

  test('keeps loan interest logged before apart: says it belongs to the loan, and offers the category to no new cost', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' }, {
      costs: [{ id: 'c1', date: `${m(3)}-01`, category: 'loan_interest', description: 'Old interest', amount: 300, hasReceipt: false }],
    });
    await page.goto('/');
    await section(page, 'Costs');

    await expect(page.locator('.list li')).toContainText('Interest belongs to the loan');
    await page.getByRole('button', { name: /Old interest/ }).click();
    const view = page.getByRole('dialog', { name: 'Cost' });
    await expect(view.locator('.chip')).toHaveText('Interest belongs to the loan');

    // Its own category stays on show while it is edited, so it can be moved to another.
    await view.getByRole('button', { name: 'Edit' }).click();
    const edit = page.getByRole('dialog', { name: 'Edit cost' });
    const category = edit.getByRole('combobox', { name: 'Category' });
    await expect(category).toHaveValue('loan_interest');
    await expect(category.locator('option', { hasText: 'Loan interest' })).toHaveCount(1);
    await openInfo(page, 'About not deductible');
    await expect(page.getByRole('note')).toContainText('it is part of the loan payments you enter on the Investment page');
    await page.keyboard.press('Escape');
    await edit.getByRole('button', { name: 'Cancel' }).click();
    await view.getByRole('button', { name: 'Close' }).click();

    // A new cost cannot take it.
    await page.getByRole('button', { name: 'Add cost' }).click();
    const add = page.getByRole('dialog', { name: 'Add cost' });
    await expect(add.getByRole('combobox', { name: 'Category' }).locator('option', { hasText: 'Loan interest' })).toHaveCount(0);
  });

  test('works out a trip in one’s own car from the kilometres, at the rate of the year', async ({ page, api }) => {
    const apt = api.addApartment({ name: 'Flat' });
    await page.clock.setFixedTime(new Date(`${YEAR}-12-15T12:00:00`));
    await page.goto('/');
    await section(page, 'Costs');
    await page.getByRole('button', { name: 'Add cost' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add cost' });
    await expect(sheet.getByLabel('Kilometres driven (optional)')).toHaveCount(0);
    await sheet.getByRole('combobox', { name: 'Category' }).selectOption({ label: 'Travel' });

    await sheet.getByLabel('Kilometres driven (optional)').fill('120');
    await expect(sheet.getByLabel('Amount (€)')).toHaveValue('32.4');
    await expect(sheet.getByText('120 km × €0.27 = 32,40 €')).toBeVisible();
    await openInfo(page, 'About the kilometre rate');
    await expect(page.getByRole('note')).toContainText(`Your own car: €0.27 per kilometre for ${YEAR}`);
    await page.keyboard.press('Escape');
    // Clearing the kilometres leaves the amount as it was.
    await sheet.getByLabel('Kilometres driven (optional)').fill('');
    await expect(sheet.getByText(/ km × /)).toHaveCount(0);
    await expect(sheet.getByLabel('Amount (€)')).toHaveValue('32.4');
    await sheet.getByLabel('Kilometres driven (optional)').fill('200');
    await expect(sheet.getByLabel('Amount (€)')).toHaveValue('54');
    await sheet.getByLabel('Date').fill(`${m(5)}-02`);
    await sheet.getByRole('button', { name: 'Save' }).click();

    expect(apt.costs[0]).toMatchObject({ category: 'travel', amount: 54 });
  });

  test('names the category on the Finnish form', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' });
    await page.goto('/');
    await section(page, 'Costs');
    await page.getByRole('button', { name: 'Add cost' }).click();
    await openInfo(page, 'About this category');

    await expect(page.getByRole('note')).toHaveText('On the Finnish form: Hoitovastike. Deducted in the year it is paid.');
  });
});

test.describe('popups on a narrow phone', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  for (const popup of ['rent', 'cost'] as const) {
    test(`the ${popup} popup never scrolls sideways and keeps its two fields apart`, async ({ page, api }) => {
      api.addApartment({ name: 'Flat', monthlyRent: 750 });
      await page.goto('/');
      let sheet;
      if (popup === 'rent') {
        await section(page, 'Rent');
        await page.locator('.month').first().click();
        sheet = page.getByRole('dialog', { name: `January ${YEAR}` });
      } else {
        await section(page, 'Costs');
        await page.getByRole('button', { name: 'Add cost' }).click();
        sheet = page.getByRole('dialog', { name: 'Add cost' });
      }
      await expect(sheet).toBeVisible();

      expect(await sheet.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      const [left, right] = (await sheet.locator('.cols > *').evaluateAll((els) =>
        els.map((el) => {
          const r = el.querySelector('input:not([hidden]), button')!.getBoundingClientRect();
          return { left: r.left, right: r.right };
        }),
      )) as { left: number; right: number }[] as [{ left: number; right: number }, { left: number; right: number }];
      expect(left.right).toBeLessThan(right.left);
    });
  }
});

test.describe('the cost form', () => {
  test('gives every field and the photo button one height, and lines up the two that share a row', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' });
    await page.goto('/');
    await section(page, 'Costs');
    await page.getByRole('button', { name: 'Add cost' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add cost' });
    // Measure the form at rest: while the dialog slides in, each box is read at a different point of the slide.
    await sheet.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));

    const box = async (control: import('@playwright/test').Locator) => (await control.boundingBox())!;
    const amount = await box(sheet.getByLabel('Amount (€)'));
    const category = await box(sheet.getByRole('combobox', { name: 'Category' }));
    const description = await box(sheet.getByLabel('Description'));
    const date = await box(sheet.getByLabel('Date'));
    const photo = await box(sheet.getByRole('button', { name: 'Receipt' }));

    for (const [name, b] of Object.entries({ amount, category, description, photo })) {
      expect(b.height, `${name} is as tall as the date field`).toBeCloseTo(date.height, 0);
    }
    expect(photo.y, 'the photo button starts level with the date field beside it').toBeCloseTo(date.y, 0);
  });

  test('keeps the category arrow inside the field, as far from the right edge as the text is from the left', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' });
    await page.goto('/');
    await section(page, 'Costs');
    await page.getByRole('button', { name: 'Add cost' }).click();
    const select = page.getByRole('dialog', { name: 'Add cost' }).getByRole('combobox', { name: 'Category' });

    const { appearance, arrowInset, textInset } = await select.evaluate((el) => {
      const s = getComputedStyle(el);
      // The arrow is drawn by the page (the browser's own sits flush against the edge), at calc(100% - Npx).
      const insets = [...s.backgroundPositionX.matchAll(/calc\(100% - ([\d.]+)px\)/g)].map((m) => Number(m[1]));
      return { appearance: s.appearance, arrowInset: insets.length ? Math.min(...insets) : 0, textInset: parseFloat(s.paddingLeft) };
    });
    expect(appearance).toBe('none');
    expect(arrowInset).toBeGreaterThanOrEqual(textInset);
  });
});
