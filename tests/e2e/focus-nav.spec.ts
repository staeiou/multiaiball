// Focus and navigation regressions: controls kept across store updates, and
// the reachability rule for steps already visited in a draft.
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const STUB_BASE = 'http://localhost:8787'

const csv = [
  'headline,body,frame,confidence',
  '"Council approves budget","The city council voted 7-2 to approve a budget.",economic,4',
  '"Residents rally","Hundreds gathered to demand the city keep the park open.",civic,5',
  '"New cafe opens","A family-owned cafe opened on Main Street this week.",,',
  '"School board","Parents clashed over masking rules for the fall term.",,',
].join('\n')

async function connectStub(page: Page): Promise<void> {
  await page.selectOption('.provider-band select', 'custom')
  await page.fill('input[placeholder*="Base URL"]', STUB_BASE)
  await page.click('text=Load models')
  await expect(page.locator('.pick-col .model-row')).toHaveCount(7)
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.step.active h2')).toHaveText('Your data')
})

test('typing into the optional system prompt keeps every character and keeps focus', async ({ page }) => {
  await page.click('button.wizard-next')
  await page.click('.more-options summary')
  const box = page.locator('textarea[data-field="system"]')
  await box.click()
  await box.pressSequentially('You are a patient science teacher.', { delay: 8 })
  await expect(box).toHaveValue('You are a patient science teacher.')
  await expect(box).toBeFocused()
})

test('a column role checkbox keeps focus when the role changes', async ({ page }) => {
  await page.click('button.chip[data-flow="sheet"]')
  await page.setInputFiles('input[type=file][accept*=".csv"]', { name: 'articles.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await expect(page.locator('.data-preview .sheet-table tbody tr')).toHaveCount(4)

  const read = page.locator('input[data-role="input"][data-column="frame"]')
  await read.focus()
  await page.keyboard.press('Space')
  await expect(read).toBeFocused()
  // and the change took effect, so the patch is real
  await expect(read).toBeChecked()

  // Tabbing to the next control works: the row was patched, not rebuilt.
  await page.keyboard.press('Tab')
  await expect(page.locator('input[data-role="output"][data-column="frame"]')).toBeFocused()
})

test('a result row opens its detail from the keyboard', async ({ page }) => {
  await page.click('button.wizard-next')
  await page.fill('textarea[data-field="prompt"]', 'Classify this request')
  await page.click('button.wizard-next')
  await page.click('button.wizard-next')
  await connectStub(page)
  await page.click('.pick-col .model-row >> nth=0')
  await page.click('button.wizard-next')
  await page.click('button.wizard-next')
  await page.click('button.run-button')
  await expect(page.locator('.final-table tbody tr.result-row')).toHaveCount(1, { timeout: 30_000 })

  const row = page.locator('.final-table tbody tr.result-row').first()
  await row.focus()
  await expect(row).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('.detail-dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.detail-dialog')).toHaveCount(0)
})

test('a finished run stays one click away after going back to edit', async ({ page }) => {
  await page.click('button.wizard-next')
  await page.fill('textarea[data-field="prompt"]', 'Prompt A')
  await page.click('button.wizard-next')
  await page.click('button.wizard-next')
  await connectStub(page)
  await page.click('.pick-col .model-row >> nth=0')
  await page.click('button.wizard-next')
  await page.click('button.wizard-next')
  await page.click('button.run-button')
  await expect(page.locator('.status-line')).toContainText('Done', { timeout: 30_000 })

  await page.locator('.step-chip').nth(1).click()
  await page.fill('textarea[data-field="prompt"]', 'Prompt B')
  await page.locator('.step-chip').nth(5).click()
  await expect(page.locator('.step.active h2')).toHaveText('Check & run')
  await expect(page.locator('button.run-button')).toBeVisible()
  await expect(page.locator('button.run-button')).toBeEnabled()
  await expect(page.locator('.wizard-bar .wizard-blocker')).toBeHidden()
  const results = page.locator('.step-chip').nth(6)
  await expect(results).toBeEnabled()
  await results.click()
  await expect(page.locator('.step.active h2')).toHaveText('Results')
  await expect(page.locator('.final-table tbody tr')).toHaveCount(1)
})

test('Check & run explains a running run instead of showing a silent greyed button', async ({ page }) => {
  await page.click('button.wizard-next')
  await page.fill('textarea[data-field="prompt"]', 'Slowly')
  await page.click('button.wizard-next')
  await page.click('button.wizard-next')
  await connectStub(page)
  await page.click('.pick-col .model-row:has(.model-id:text-is("stub-slow"))')
  await page.click('button.wizard-next')
  await page.click('button.wizard-next')
  await page.click('button.run-button')
  await expect(page.locator('.step.active h2')).toHaveText('Results')
  await page.locator('.step-chip').nth(1).click()
  await page.fill('textarea[data-field="prompt"]', 'Changed while running')
  await page.locator('.step-chip').nth(5).click()
  await expect(page.locator('.step.active h2')).toHaveText('Check & run')
  await expect(page.locator('button.run-button')).toBeDisabled()
  await expect(page.locator('.wizard-bar .wizard-blocker')).toContainText('A run is in progress')
  await expect(page.locator('.review-summary')).toContainText('A run is in progress')
  await expect(page.locator('button.run-button')).toBeEnabled({ timeout: 30_000 })
  await expect(page.locator('.wizard-bar .wizard-blocker')).toBeHidden()
  await page.click('button.run-button')
  await expect(page.locator('.step.active h2')).toHaveText('Results')
  await expect(page.locator('.status-line')).toContainText('Done', { timeout: 30_000 })
})

test('pressing the already-selected flow chip does not clear the draft', async ({ page }) => {
  await page.click('button.wizard-next')
  await page.fill('textarea[data-field="prompt"]', 'A prompt I typed carefully')
  await page.locator('.step-chip').nth(0).click()
  await page.click('button.chip[data-flow="single"]')
  await page.locator('.step-chip').nth(1).click()
  await expect(page.locator('textarea[data-field="prompt"]')).toHaveValue('A prompt I typed carefully')
})

test('focus on a result row and sort header survives live run updates', async ({ page }) => {
  await page.click('button.wizard-next')
  await page.fill('textarea[data-field="prompt"]', 'Slowly')
  await page.click('button.wizard-next')
  await page.click('button.wizard-next')
  await connectStub(page)
  await page.click('.pick-col .model-row:has(.model-id:text-is("stub-slow"))')
  await page.click('button.wizard-next')
  await page.fill('[data-field="repeats"]', '3')
  await page.locator('[data-field="repeats"]').press('Tab')
  await page.fill('[data-field="concurrency"]', '1')
  await page.locator('[data-field="concurrency"]').press('Tab')
  await page.click('button.wizard-next')
  await page.click('button.run-button')
  await expect(page.locator('.run-tally')).toContainText('1 running', { timeout: 10_000 })

  const row = page.locator('.final-table tbody tr.result-row[data-focus-key="row:1"]')
  await row.focus()
  await expect(page.locator('.status.ok')).toHaveCount(1, { timeout: 10_000 })
  await expect(page.locator('.final-table tbody tr.result-row:focus')).toHaveCount(1)

  const breakdown = page.locator('.final-table thead th:has-text("Status") .th-breakdown')
  await breakdown.click()
  await expect(page.locator('.breakdown-box .bar-list')).toBeVisible()
  const breakdownHandle = await breakdown.elementHandle()

  const sort = page.locator('.final-table thead .th-sort').first()
  await sort.focus()
  await expect(page.locator('.status.ok')).toHaveCount(2, { timeout: 10_000 })
  await expect(page.locator('.final-table thead .th-sort:focus')).toHaveCount(1)
  expect(await breakdownHandle!.evaluate(el => el.isConnected)).toBe(true)
  await expect(page.locator('.breakdown-box .bar-list')).toBeVisible()
})

test('Start over clears the draft and resets visited-step reach', async ({ page }) => {
  await expect(page.locator('.wizard-bar button.start-over')).toBeVisible()
  await page.click('button.wizard-next')
  await page.fill('textarea[data-field="prompt"]', 'A prompt I typed carefully')
  await page.click('button.wizard-next')
  await page.click('button.wizard-next')
  await expect(page.locator('.step.active h2')).toHaveText('Provider & models')
  await page.locator('.step-chip').nth(0).click()
  await page.click('button.start-over')
  await expect(page.locator('.step.active h2')).toHaveText('Your data')
  await expect(page.locator('.step-chip').nth(2)).toBeDisabled()
  await expect(page.locator('.step-chip').nth(3)).toBeDisabled()
  const prompt = await page.evaluate(() => JSON.parse(localStorage.getItem('multiaiball:state:v3') ?? '{}').prompt)
  expect(prompt).toBe('')
})

test('replacing a sheet keeps custom prompt, answer format, and visited-step reach', async ({ page }) => {
  await page.click('button.chip[data-flow="sheet"]')
  await page.setInputFiles('input[type=file][accept*=".csv"]', { name: 'first.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await expect(page.locator('.data-preview .sheet-table tbody tr')).toHaveCount(4)
  await page.click('button.wizard-next')
  await page.click('button:has-text("Edit how each row is shown to the model")')
  await page.fill('textarea[data-field="prompt"]', 'Custom prompt kept across sheets')
  await page.click('button.wizard-next')
  const meaning = page.locator('input[placeholder^="Explain this field"]').first()
  await meaning.fill('Keep the frame carefully')
  await meaning.press('Tab')
  await page.locator('.step-chip').nth(0).click()

  const replacement = [
    'headline,body,frame,score',
    '"Second council vote","Another long body paragraph about the city council and budget.",economic,4',
    '"Second rally","A long body paragraph about residents gathering in the park.",civic,5',
    '"Second cafe","A long body paragraph about a new cafe on Main Street.",,',
    '"Second board","A long body paragraph about parents and masking rules.",,',
  ].join('\n')
  await page.setInputFiles('input[type=file][accept*=".csv"]', { name: 'second.csv', mimeType: 'text/csv', buffer: Buffer.from(replacement) })
  await expect(page.locator('.data-preview .sheet-table tbody tr')).toHaveCount(4)
  await expect(page.locator('.step-chip').nth(2)).toBeEnabled()
  await page.locator('.step-chip').nth(1).click()
  await expect(page.locator('textarea[data-field="prompt"]')).toHaveValue('Custom prompt kept across sheets')
  await page.locator('.step-chip').nth(2).click()
  await expect(page.locator('.field-entry')).toHaveCount(2)
  const fieldNames = page.locator('.field-entry input[placeholder="e.g. sentiment"]')
  await expect(fieldNames.nth(0)).toHaveValue('frame')
  await expect(fieldNames.nth(1)).toHaveValue('confidence')
  await expect(page.locator('input[placeholder^="Explain this field"]').first()).toHaveValue('Keep the frame carefully')
})

test('partition editor redraws after resetting to the automatic split', async ({ page }) => {
  await page.click('button.chip[data-flow="sheet"]')
  await page.setInputFiles('input[type=file][accept*=".csv"]', { name: 'articles.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await expect(page.locator('.data-preview .sheet-table tbody tr')).toHaveCount(4)
  await page.click('.partition-editor summary')
  const first = page.locator('.partition-editor select').first()
  await expect(first).toHaveValue('example')
  await first.selectOption('skip')
  await page.click('text=Back to the automatic split')
  await expect(page.locator('.partition-editor select').first()).toHaveValue('example')
})
