// INVARIANT 4, and the navigation rule that replaced the forward-only rail.
// These are the regressions behind four separate symptoms that all came from
// one habit: rebuilding a live control instead of patching it. A store update
// must never detach the element the user is working in.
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
  const results = page.locator('.step-chip').nth(6)
  await expect(results).toBeEnabled()
  await results.click()
  await expect(page.locator('.step.active h2')).toHaveText('Results')
  await expect(page.locator('.final-table tbody tr')).toHaveCount(1)
})

test('pressing the already-selected flow chip does not clear the draft', async ({ page }) => {
  await page.click('button.wizard-next')
  await page.fill('textarea[data-field="prompt"]', 'A prompt I typed carefully')
  await page.locator('.step-chip').nth(0).click()
  await page.click('button.chip[data-flow="single"]')
  await page.locator('.step-chip').nth(1).click()
  await expect(page.locator('textarea[data-field="prompt"]')).toHaveValue('A prompt I typed carefully')
})
