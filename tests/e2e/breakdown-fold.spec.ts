// The breakdown graph's "ignore case & punctuation" button, in the real page.
// This is the one result-screen control the stub cannot exercise: it always
// answers "civic", so the second spelling comes from route interception on the
// chat endpoint (as in providers.spec.ts) while the model list still comes from
// the stub.
import { expect, test } from '@playwright/test'
import type { Page, Route } from '@playwright/test'

const STUB_BASE = 'http://localhost:8787'

const csv = [
  'headline,body,frame,score',
  '"Council approves budget","The city council voted 7-2 to approve a budget.",economic,4',
  '"Residents rally","Hundreds gathered to demand the city keep the park open.",civic,5',
  '"New cafe opens","A family-owned cafe opened on Main Street this week.",,',
  '"School board","Parents clashed over masking rules for the fall term.",,',
].join('\n')

async function messy(page: Page): Promise<void> {
  let n = 0
  await page.route('**/v1/chat/completions', (route: Route) => {
    const content = JSON.stringify({ frame: n++ % 2 === 0 ? 'civic' : ' CIVIC.', score: 3 })
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: 'chatcmpl_tmp', object: 'chat.completion', model: 'stub-json',
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 40, completion_tokens: 12, total_tokens: 52 },
      }),
    })
  })
}

test('ignoring case and punctuation merges the spellings in the breakdown graph', async ({ page }) => {
  await page.goto('/')
  await messy(page)
  await page.click('button.chip[data-flow="sheet"]')
  await page.setInputFiles('input[type=file][accept*=".csv"]', { name: 'articles.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await expect(page.locator('.data-preview .sheet-table tbody tr')).toHaveCount(4)
  await page.click('button.wizard-next')
  await page.fill('textarea[data-field="system"]', 'Decide the frame.')
  await page.click('button.wizard-next')
  await page.click('button.wizard-next')
  await page.selectOption('.provider-band select', 'custom')
  await page.fill('input[placeholder*="Base URL"]', STUB_BASE)
  await page.click('text=Load models')
  await page.click('.pick-col .model-row:has(.model-id:text-is("stub-json"))')
  await page.click('button.wizard-next')
  await page.click('button.wizard-next')
  await page.click('button.run-button')
  await expect(page.locator('.final-table tbody tr.result-row')).toHaveCount(2, { timeout: 30_000 })
  await expect(page.locator('.status-line')).toContainText('Done', { timeout: 30_000 })

  await page.click('.final-table thead th:has-text("frame") .th-breakdown')
  const fold = page.locator('.breakdown-box .breakdown-fold')
  await expect(fold).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.breakdown-box .bar-label')).toHaveText(['civic'])
  await expect(page.locator('.breakdown-box .bar-count')).toHaveText(['2'])

  await fold.click()
  await expect(fold).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.breakdown-box .bar-label')).toHaveText(['civic', ' CIVIC.'])
  await expect(page.locator('.breakdown-box .bar-count')).toHaveText(['1', '1'])

  // Keyboard: pressing it keeps the keyboard on it.
  await fold.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.breakdown-box .breakdown-fold')).toBeFocused()
  await expect(page.locator('.breakdown-box .bar-label')).toHaveText(['civic'])
  await expect(fold).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Enter')
  await expect(page.locator('.breakdown-box .bar-label')).toHaveText(['civic', ' CIVIC.'])
  await expect(fold).toBeFocused()

  // A numeric column gets bins, so no fold button there.
  await page.click('.final-table thead th:has-text("score") .th-breakdown')
  await expect(page.locator('.breakdown-box .bar-label')).toHaveText(['3'])
  await expect(page.locator('.breakdown-box .breakdown-fold')).toHaveCount(0)

  // Status is app-generated text: no fold button either.
  await page.click('.final-table thead th:has-text("Status") .th-breakdown')
  await expect(page.locator('.breakdown-box .breakdown-fold')).toHaveCount(0)

  // The raw Response column gets a breakdown too, with the fold control offered.
  await page.click('.final-table thead th:has-text("Response") .th-breakdown')
  await expect(page.locator('.breakdown-box strong')).toHaveText('Response')
  await expect(page.locator('.breakdown-box .bar-count')).toHaveText(['1', '1'])
  const responseFold = page.locator('.breakdown-box .breakdown-fold')
  await expect(responseFold).toHaveCount(1)
  await expect(responseFold).toHaveAttribute('aria-pressed', 'false')
  await responseFold.click()
  await expect(responseFold).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.breakdown-box .bar-label')).toHaveCount(2)
})
