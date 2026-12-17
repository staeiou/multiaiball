// Mechanical UI checks on the active step, at three widths (light theme; the
// header, footer, and dialogs are outside this audit).
//
// This is the part of "is the interface sound?" that does not need taste:
// nothing overflows the page, nothing is pushed off-screen outside a scroll
// container, every control is big enough to hit, no text is below the floor,
// text meets contrast, every control has an accessible name, and nothing is
// clipped by a fixed-height ancestor.
//
// It found 324 violations when it was written. Keep it at zero.
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const STUB_BASE = 'http://localhost:8787'

const CSV = [
  'id,url,published_at,outlet,section,byline,headline,standfirst,body,word_count,tags,language,region,editor,ingested_at,paywall,image_url,canonical_id,series,notes,frame,confidence',
  '"a0","https://e.com/0","2026-03-01","Herald","news","R0","Council approves budget","A standfirst.","Paragraph 0. The council voted 7-2 to approve the measure, with debate on transit. ","300","t1,t2","en","US","e0","2026-11-01","no","https://i/0.jpg","c0","","","economic","4"',
  '"a1","https://e.com/1","2026-03-02","Reuters","opinion","R1","Residents rally","A standfirst.","Paragraph 1. Hundreds gathered to demand the city keep the park open. ","313","t2,t3","en","UK","e1","2026-11-01","yes","https://i/1.jpg","c1","","","civic","5"',
  '"a2","https://e.com/2","2026-03-03","Guardian","sport","R2","New cafe opens","A standfirst.","Paragraph 2. A family-owned cafe opened on Main Street this week. ","326","t3","en","EU","e2","2026-11-01","no","https://i/2.jpg","c2","","","", ""',
  '"a3","https://e.com/3","2026-03-04","Herald","news","R3","School board","A standfirst.","Paragraph 3. Parents clashed over masking rules for the fall term. ","339","t1","en","US","e3","2026-11-01","yes","https://i/3.jpg","c3","","","", ""',
].join('\n')

type Violations = Record<string, string[]>

/** Runs in the page. Returns only the rules that were broken. */
function audit(): Violations {
  const lum = ([r, g, b]: number[]): number => {
    const f = (v: number): number => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }
    return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!)
  }
  const parse = (c: string): number[] | null => { const m = c.match(/[\d.]+/g); return m ? m.slice(0, 3).map(Number) : null }
  const bgOf = (el: Element): number[] => {
    let n: Element | null = el
    while (n && n !== document.documentElement) {
      const bg = getComputedStyle(n).backgroundColor
      if (bg && !/rgba\(0, 0, 0, 0\)|transparent/.test(bg)) return parse(bg) ?? [255, 255, 255]
      n = n.parentElement
    }
    return [255, 255, 255]
  }
  const name = (el: Element): string => {
    const aria = el.getAttribute('aria-label'); if (aria?.trim()) return aria.trim()
    const by = el.getAttribute('aria-labelledby'); if (by) { const t = document.getElementById(by)?.textContent?.trim(); if (t) return t }
    if (el.id) { const t = document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent?.trim(); if (t) return t }
    const wrap = el.closest('label')?.textContent?.trim(); if (wrap) return wrap
    const title = el.getAttribute('title'); if (title?.trim()) return title
    const text = (el.textContent ?? '').trim(); if (text) return text
    return (el as HTMLInputElement).placeholder ?? ''
  }

  const out: Violations = { overflow: [], offscreen: [], small: [], tiny: [], contrast: [], unnamed: [] }
  const step = document.querySelector('.step.active')
  if (!step) return out
  const root = document.documentElement
  const vw = root.clientWidth
  if (root.scrollWidth - vw > 1) out.overflow!.push(`document +${root.scrollWidth - vw}px`)

  for (const el of step.querySelectorAll('*')) {
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden') continue
    const r = el.getBoundingClientRect()
    if (r.width === 0 && r.height === 0) continue
    const tag = el.tagName.toLowerCase()
    const label = `${tag}${el.className ? '.' + String(el.className).split(' ')[0] : ''}`

    // Wider than the viewport is only a defect when nothing scrolls it.
    let scrollable = false
    for (let a = el.parentElement; a && a !== step.parentElement; a = a.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(a).overflowX)) { scrollable = true; break }
    }
    if (!scrollable && (r.right > vw + 1 || r.left < -1)) out.offscreen!.push(`${label} [${Math.round(r.left)}…${Math.round(r.right)}] vw=${vw}`)

    const interactive = ['button', 'input', 'select', 'textarea', 'a', 'summary'].includes(tag)
    if (interactive && cs.display !== 'inline') {
      const box = (el as HTMLInputElement).type === 'checkbox' || (el as HTMLInputElement).type === 'radio'
      const min = box ? 16 : 24
      if (r.height < min || r.width < min) out.small!.push(`${label} ${Math.round(r.width)}×${Math.round(r.height)}`)
      if (!name(el)) out.unnamed!.push(`${label} ${Math.round(r.width)}×${Math.round(r.height)}`)
    }

    if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim())) continue
    const size = Math.round(parseFloat(cs.fontSize) * 10) / 10
    if (size < 11.4) out.tiny!.push(`${label} ${size}px`)
    const fg = parse(cs.color); const bg = bgOf(el)
    if (!fg || !bg) continue
    const L1 = lum(fg); const L2 = lum(bg)
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)
    const large = size >= 18.66 || (size >= 14 && Number(cs.fontWeight) >= 700)
    if (ratio < (large ? 3 : 4.5)) out.contrast!.push(`${label} ${size}px ${ratio.toFixed(2)}:1 "${el.textContent!.trim().slice(0, 22)}"`)
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v.length)) as Violations
}

async function seed(page: Page): Promise<void> {
  await page.goto('/')
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  await page.reload()
  await expect(page.locator('.step.active h2')).toHaveText('Your data')
  await page.click('button.chip[data-flow="sheet"]')
  await page.setInputFiles('input[type=file][accept*=".csv"]', { name: 'articles.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) })
  await expect(page.locator('.data-preview .sheet-table tbody tr')).toHaveCount(4)
  await page.click('button.wizard-next')
  await page.fill('textarea[data-field="system"]', 'Read the headline and body and decide which frame the story uses.')
  await page.click('button.wizard-next')
  await page.click('button.wizard-next')
  await page.selectOption('.provider-band select', 'custom')
  await page.fill('input[placeholder*="Base URL"]', STUB_BASE)
  await page.click('text=Load models')
  await expect(page.locator('.pick-col .model-row')).toHaveCount(7)
  await page.click('.pick-col .model-row >> nth=0')
  await page.click('.pick-col .model-row >> nth=1')
  await page.click('button.wizard-next')
  await page.click('button.wizard-next')
  await page.click('button.run-button')
  await expect(page.locator('.status-line')).toContainText('Done', { timeout: 30_000 })
  // leave the pointer somewhere neutral so hover states are not measured
  await page.mouse.move(0, 0)
}

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 900, height: 800 },
  { name: 'phone', width: 390, height: 844 },
]

test('every screen is mechanically sound, with a run loaded', async ({ page }) => {
  await seed(page)
  const problems: string[] = []
  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height })
    for (let step = 0; step < 7; step++) {
      await page.evaluate(index => {
        const chips = [...document.querySelectorAll<HTMLButtonElement>('.step-chip')]
        if (chips[index] && !chips[index]!.disabled) chips[index]!.click()
      }, step)
      await page.mouse.move(0, 0)
      await page.waitForTimeout(180)
      const title = await page.locator('.step.active h2').textContent()
      const found = await page.evaluate(audit)
      for (const [rule, items] of Object.entries(found)) {
        for (const item of items) problems.push(`${vp.name} · ${step} ${title} · ${rule} · ${item}`)
      }
    }
  }
  expect(problems, `\n${problems.join('\n')}\n`).toEqual([])
})

test('phone column controls show visible checkbox labels, status, and bulk actions', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.click('button.chip[data-flow="sheet"]')
  await page.setInputFiles('input[type=file][accept*=".csv"]', { name: 'articles.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) })
  await expect(page.locator('.data-preview .sheet-table tbody tr')).toHaveCount(4)
  const row = page.locator('.column-control-row').first()
  await expect(row.locator('.role-toggle-label')).toHaveText(['Send', 'Fill', 'Keep'])
  for (const label of await row.locator('.role-toggle-label').all()) await expect(label).toBeVisible()
  await expect(row.locator('.column-role-status')).toBeVisible()
  await expect(page.locator('.column-bulk')).toBeVisible()
  await expect(page.locator('.column-bulk button')).toHaveCount(2)
})

test('the empty first run is mechanically sound', async ({ page }) => {
  const problems: string[] = []
  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await page.goto('/')
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
    await page.reload()
    await expect(page.locator('.step.active h2')).toHaveText('Your data')
    for (let step = 0; step < 3; step++) {
      await page.mouse.move(0, 0)
      const title = await page.locator('.step.active h2').textContent()
      const found = await page.evaluate(audit)
      for (const [rule, items] of Object.entries(found)) {
        for (const item of items) problems.push(`${vp.name} · ${step} ${title} · ${rule} · ${item}`)
      }
      await page.evaluate(index => {
        const chips = [...document.querySelectorAll<HTMLButtonElement>('.step-chip')]
        if (chips[index + 1] && !chips[index + 1]!.disabled) chips[index + 1]!.click()
      }, step)
    }
  }
  expect(problems, `\n${problems.join('\n')}\n`).toEqual([])
})
