import { test, expect } from '@playwright/test'
import { Buffer } from 'node:buffer'

const pasteIntoGrid = async (page: import('@playwright/test').Page, text: string) => {
  const grid = page.getByRole('grid', { name: 'Animal records' })
  await grid.evaluate((node, pastedText) => {
    const clipboard = new DataTransfer()
    clipboard.setData('text/plain', pastedText)
    node.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, clipboardData: clipboard }))
  }, text)
}

test('example data flow renders results and exports state', async ({ page }) => {
  await page.goto('/')
  await page.addStyleTag({ content: '* { transition: none !important; animation: none !important; } .signature { display: none !important; }' })

  // Use bundled example data
  await page.getByLabel('Use Example Data').check()

  // Distribute into groups
  await page.getByTestId('process-btn').click()
  await expect(page.getByRole('heading', { name: 'Group 1' })).toBeVisible()

  // Switch to pairing mode and pair animals
  await page.getByTestId('mode-pair').click()
  await page.getByTestId('process-btn').click()
  await expect(page.getByText('Pair 1')).toBeVisible()

  if (process.env.ANIMAL_QA_SCREENSHOT_PATH) {
    await page.screenshot({ path: process.env.ANIMAL_QA_SCREENSHOT_PATH, fullPage: true })
  }
})

test('seeded groups can be reviewed, locked, reopened, and exported', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Use Example Data').check()
  await page.getByTestId('process-btn').click()

  const review = page.getByTestId('allocation-review-summary')
  await expect(review).toBeVisible()
  await expect(review).toContainText('Balanced search')
  await expect(review).toContainText('Seed 42')
  await expect(review).toContainText('Eligible pool: 14')
  await expect(review).toContainText('Assigned: 14')
  await expect(page.locator('.group-capacity').filter({ hasText: '5 / 5' }).first()).toBeVisible()

  const lockHere = page.getByRole('button', { name: 'Lock here' }).first()
  if (await lockHere.count()) await lockHere.click()
  else {
    await page.locator('.animal-tile').first().click()
    await page.getByRole('button', { name: 'Lock in this group' }).click()
  }
  await expect(page.getByLabel('Assignment locked').first()).toBeVisible()

  const downloadPromise = page.waitForEvent('download')
  await page.getByTestId('pairing-export-btn').click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('animal_allocation.xlsx')

  await page.reload()
  await expect(page.getByTestId('allocation-review-summary')).toBeVisible()
  await expect(page.getByLabel('Assignment locked').first()).toBeVisible()
})

test('CSV upload preserves declared age units and blocks a mismatch', async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type="file"]').setInputFiles({
    name: 'unit-animals.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from([
      'Animal ID No.,Genotype Class,Sex,Age (w),Age Unit,Cage',
      'B1,WT,M,8,weeks,Cage 4',
      'B2,WT,F,9,weeks,Cage 5',
      'B3,KO,M,10,weeks,Cage 6',
      'B4,KO,F,11,weeks,Cage 7',
    ].join('\n')),
  })

  await expect(page.getByText('Parsed animals: 4')).toBeVisible()
  await expect(page.getByText(/age value\(s\) specify a unit/)).toHaveCount(0)
  await page.getByLabel('Age unit').selectOption('days')
  await expect(page.getByText('4 age value(s) specify a unit different from the selected days.')).toBeVisible()
  await page.getByTestId('process-btn').click()
  await expect(page.getByRole('alert')).toContainText('selected age unit is days')

  await page.getByLabel('Age unit').selectOption('weeks')
  await page.getByTestId('process-btn').click()
  await expect(page.getByTestId('allocation-review-summary')).toBeVisible()
  await expect(page.getByTestId('allocation-review-summary')).toContainText('weeks')
})

test('pasted table preserves metadata and accepts an in-grid correction before export', async ({ page }) => {
  await page.goto('/')
  await pasteIntoGrid(page, [
    'Animal_ID\tGenotype\tSex\tAge\tCage\tNote',
    'M-001\tWT\tM\twrong\tCage 1\t',
    'F 002\tWT\tF\t11\tCage 1\tpaired control',
    'M003\tKO\tM\t12\tCage 2\t',
    'F004\tKO\tF\t13\tCage 2\t',
  ].join('\n'))

  const grid = page.getByRole('grid', { name: 'Animal records' })
  await expect(grid.getByLabel('A2')).toHaveValue('M-001')
  await expect(grid.getByLabel('A3')).toHaveValue('F 002')
  await expect(grid.getByLabel('F2')).toHaveValue('')
  await expect(grid.getByLabel('F3')).toHaveValue('paired control')
  await expect(grid.getByLabel('D2').locator('..')).toHaveClass(/has-error/)
  await expect(page.getByTestId('process-btn')).toBeDisabled()

  await grid.getByLabel('D2').fill('10')
  await expect(grid.getByLabel('D2').locator('..')).not.toHaveClass(/has-error/)
  await expect(page.getByText('Parsed animals: 4')).toBeVisible()
  await expect(page.getByTestId('process-btn')).toBeEnabled()
  await page.getByTestId('process-btn').click()
  await expect(page.getByTestId('allocation-review-summary')).toContainText('Eligible pool: 4')

  const downloadPromise = page.waitForEvent('download')
  await page.getByTestId('pairing-export-btn').click()
  expect((await downloadPromise).suggestedFilename()).toBe('animal_allocation.xlsx')
})

test('saved genotype selection remains in force after reopening', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Use Example Data').check()
  await page.getByRole('button', { name: 'KO' }).click()
  await page.getByRole('button', { name: 'CRE' }).click()
  await page.getByTestId('process-btn').click()
  await expect(page.getByTestId('allocation-review-summary')).toContainText('Eligible pool: 6')

  await page.reload()
  await expect(page.getByTestId('allocation-review-summary')).toBeVisible()
  await expect(page.getByTestId('allocation-review-summary')).toContainText('Eligible pool: 6')
  await expect(page.getByRole('button', { name: 'KO' })).not.toHaveClass(/active-pill/)
  await expect(page.getByRole('button', { name: 'CRE' })).not.toHaveClass(/active-pill/)
})
