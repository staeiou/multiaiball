// Screen 1: your data. Three ways to say where the cases come from. For a
// spreadsheet the app looks at the sheet first and proposes answers to the
// only two questions that matter (what the model reads, what it fills in);
// every other column is kept and never sent. Nothing is required of the user
// beyond checking the guesses.

import { parseSweepValues, sweepCaseCount } from '../../core/cases'
import { columnFacts } from '../../core/guess'
import { columnsWithRole, isBlank } from '../../core/partition'
import type { ColumnRole } from '../../core/types'
import type { Flow } from '../../state'
import type { Actions } from '../actions'
import { h } from '../dom'
import { SWEEP_MAX, SWEEP_WARN, currentPartition, currentRows, dataProblems, sweepPlaceholders, sweepVariables } from '../model'
import { renderPromptTemplate } from '../../core/template'
import type { AppData, Store } from '../store'
import type { Screen } from './screen'

export function buildDataScreen(store: Store, actions: Actions): Screen {
  const flowTabs = h('div', { class: 'chips flow-tabs' })
  const intro = h('p', { class: 'muted' })
  const restoredDraftNotice = h('div', { class: 'restored-sheet-notice' })
  const sheetInput = h('input', { type: 'file', accept: '.csv,.tsv,.xlsx,.xls,.json,.jsonl,.ndjson' })
  sheetInput.hidden = true
  const uploadBtn = h('button', { class: 'btn primary', type: 'button' }, 'Upload a spreadsheet…')
  const sheetFacts = h('span', { class: 'muted small' })
  const restoredSheetNotice = h('div', { class: 'restored-sheet-notice' })
  const previewBox = h('div', { class: 'data-preview' })
  const columnBox = h('div', { class: 'question-box column-role-grid' })
  const partitionBox = h('div', { class: 'partition-box' })
  const sweepBox = h('div', { class: 'sweep-box' })
  const problems = h('p', { class: 'wizard-blocker inline-blocker' })

  const clearSheetBtn = h('button', { class: 'minibtn danger', type: 'button' }, 'Clear spreadsheet')
  clearSheetBtn.addEventListener('click', () => void actions.clearSheet())
  const sheetSection = h('div', { class: 'sheet-section' }, restoredSheetNotice, h('div', { class: 'row' }, uploadBtn, sheetInput, clearSheetBtn, sheetFacts), previewBox, columnBox, partitionBox)
  const el = h('section', { class: 'card stage-card' },
    h('div', { class: 'stage-heading' }, h('h2', {}, 'Your data'), h('p', {}, 'What are you asking the models about?')),
    flowTabs,
    restoredDraftNotice,
    intro,
    sheetSection,
    sweepBox,
    problems,
  )

  uploadBtn.addEventListener('click', () => sheetInput.click())
  sheetInput.addEventListener('change', () => { const f = sheetInput.files?.[0]; if (f) void actions.loadSheet(f); sheetInput.value = '' })

  const FLOWS: Array<[Flow, string, string]> = [
    ['single', 'One question', 'Ask the same thing of several models and compare their answers side by side.'],
    ['sheet', 'A spreadsheet', 'Each row is one case. Pick the column the model reads and the column it fills in. Rows you already filled in teach the model by example.'],
    ['sweep', 'Variations', 'Write one prompt with blanks like {{name}} and lists of values to try in each blank; every combination is asked.'],
  ]

  function renderFlowTabs(data: AppData): void {
    flowTabs.replaceChildren(...FLOWS.map(([flow, label]) => {
      const chip = h('button', { class: `chip ${data.state.flow === flow ? 'active' : ''}`, type: 'button', 'data-flow': flow }, label)
      // The chip selects a mode. Pressing the one already selected used to
      // clear the prompt, the instructions and the picked models.
      chip.addEventListener('click', () => { if (flow !== store.state.flow) actions.startNewFlow(flow) })
      return chip
    }))
    intro.textContent = FLOWS.find(([f]) => f === data.state.flow)?.[2] ?? ''
    restoredDraftNotice.hidden = !data.session.restoredDraft || data.session.restoredSheet
    if (!restoredDraftNotice.hidden) restoredDraftNotice.replaceChildren(
      h('span', {}, 'This is the draft from your previous visit. Continue it, or use Start over to begin again.'),
    )
    sheetSection.hidden = data.state.flow !== 'sheet'
    sweepBox.hidden = data.state.flow !== 'sweep'
  }

  let renderedSheet: AppData['session']['sheet'] = null
  let syncRoles: ((roles: Record<string, ColumnRole>) => void) | null = null
  let syncPartition: ((data: AppData) => void) | null = null

  function renderSheet(data: AppData): void {
    if (data.state.flow !== 'sheet') return
    const { sheet, sheetError, loadingSheet } = data.session
    clearSheetBtn.hidden = !sheet
    restoredSheetNotice.hidden = !data.session.restoredSheet || !sheet
    if (!restoredSheetNotice.hidden) {
      restoredSheetNotice.replaceChildren(h('span', {}, 'This spreadsheet was restored from a previous visit.'))
    }
    sheetFacts.textContent = loadingSheet ? 'Reading…' : sheetError ?? (sheet ? `${sheet.name}: ${sheet.rows.length.toLocaleString()} rows, ${sheet.columns.length} columns` : 'Excel or CSV (also TSV, JSON, JSONL). The first row should hold the column names.')
    if (!sheet) { previewBox.replaceChildren(); columnBox.replaceChildren(); partitionBox.replaceChildren(); renderedSheet = null; syncRoles = null; syncPartition = null; return }
    const { rows, roles } = currentRows(data)
    // Rebuild controls only for a new sheet; roles are patched into the
    // existing checkboxes so changing one keeps focus and scroll position.
    if (sheet !== renderedSheet) {
      renderedSheet = sheet
      renderPreview(sheet, rows)
      syncRoles = buildColumnControls(sheet.columns)
      syncPartition = buildPartitionBox()
    }
    syncRoles?.(roles)
    syncPartition?.(data)
  }

  /** A glance at the data: the first five rows. Structure only. */
  function renderPreview(sheet: { columns: string[] }, rows: Record<string, unknown>[]): void {
    const table = h('table', { class: 'sheet-table' })
    table.append(h('thead', {}, h('tr', {}, h('th', {}, '#'), ...sheet.columns.map(c => h('th', { title: c }, c)))))
    const body = h('tbody')
    rows.slice(0, 5).forEach((row, i) => body.append(h('tr', {}, h('td', { class: 'sheet-index' }, String(i + 1)), ...sheet.columns.map(c => { const v = isBlank(row[c]) ? '' : String(row[c]); return h('td', { title: v }, v.length > 60 ? `${v.slice(0, 60)}…` : v) }))))
    table.append(body)
    previewBox.replaceChildren(h('p', { class: 'muted small' }, rows.length > 5 ? `The first 5 of ${rows.length.toLocaleString()} rows:` : 'Your rows:'), h('div', { class: 'sheet-table-wrap' }, table))
  }

  /** Built once per sheet. The returned function patches role-dependent state
   * into the controls that already exist — same reason as `renderSheet`. */
  function buildColumnControls(columns: string[]): (roles: Record<string, ColumnRole>) => void {
    const grid = h('div', { class: 'column-controls' })
    const allOn = h('button', { class: 'minibtn', type: 'button' }, 'Keep all')
    const allOff = h('button', { class: 'minibtn', type: 'button' }, 'Keep only model columns')
    allOn.addEventListener('click', () => actions.setAllForward(columns, true))
    allOff.addEventListener('click', () => actions.setAllForward(columns, false))
    grid.append(h('div', { class: 'column-control-head' }, h('span', {}, 'Column'), h('span', {}, 'Send to model'), h('span', {}, 'Model answers'), h('span', {}, 'Keep in results')))

    const { rows } = currentRows({ state: store.state, session: store.session })
    const controls = columns.map(column => {
      const facts = columnFacts(rows, column)
      const completion = facts.blank === 0 ? 'all filled' : facts.filled === 0 ? 'empty' : `${facts.filled} of ${facts.filled + facts.blank} filled`
      const kind = facts.filled === 0 ? '' : facts.numeric ? 'numbers' : facts.avgLength > 120 ? 'long text' : facts.distinct <= 8 ? `${facts.distinct} distinct values` : 'text'
      // The columns header labels these on desktop; the short label is shown
      // inside the card layout on phones. The aria-label carries both.
      const read = h('input', { type: 'checkbox', 'data-role': 'input', 'data-column': column, 'aria-label': `Send ${column} to the model` })
      const fill = h('input', { type: 'checkbox', 'data-role': 'output', 'data-column': column, 'aria-label': `Fill in ${column}` })
      const forward = h('input', { type: 'checkbox', 'data-role': 'forward', 'data-column': column, 'aria-label': `Keep ${column} in the results` })
      const status = h('span', { class: 'muted small column-role-status' })
      const toggle = (label: string, input: HTMLInputElement): HTMLElement => h('label', { class: 'role-toggle' }, input, h('span', { class: 'role-toggle-label' }, label))
      read.addEventListener('change', () => setRole(column, read.checked ? 'input' : (forward.checked ? 'reference' : 'metadata')))
      fill.addEventListener('change', () => setRole(column, fill.checked ? 'output' : (forward.checked ? 'reference' : 'metadata')))
      forward.addEventListener('change', () => actions.setForward(column, forward.checked))
      grid.append(h('div', { class: 'column-control-row' },
        h('span', { class: 'column-info' },
          h('span', { class: 'column-name' }, column),
          h('span', { class: 'muted small column-facts' }, `${completion}${kind ? ` · ${kind}` : ''}`),
          status),
        toggle('Send', read), toggle('Fill', fill), toggle('Keep', forward)))
      return { column, read, fill, forward, status }
    })

    const newColumn = h('input', { class: 'input new-column', placeholder: 'e.g. sentiment' })
    const addNew = h('button', { class: 'btn', type: 'button' }, 'Add a new column')
    const add = (): void => {
      const name = newColumn.value.trim()
      if (!name || columns.includes(name)) return
      setRole(name, 'output')
      newColumn.value = ''
    }
    addNew.addEventListener('click', add)
    newColumn.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); add() } })
    const extraBox = h('div', { class: 'chips', hidden: true })
    let extraKey = ''

    columnBox.replaceChildren(
      h('h3', {}, 'Choose what happens to each column'),
      h('p', { class: 'muted small' }, 'Send to model shares a column with the model. Model answers is where its answer goes. Keep in results carries the original value alongside each answer; it is never sent to a model. Columns sent to or answered by the model are always kept.'),
      h('div', { class: 'column-bulk row' }, allOn, allOff),
      grid,
      extraBox,
      h('div', { class: 'row' }, newColumn, addNew),
    )

    return roles => {
      for (const control of controls) {
        const role = roles[control.column] ?? 'metadata'
        control.read.checked = role === 'input'
        control.fill.checked = role === 'output'
        control.forward.checked = role !== 'metadata'
        control.forward.disabled = role === 'input' || role === 'output'
        const label = role === 'input' ? 'sent to model' : role === 'output' ? 'model answer' : role === 'reference' ? 'kept with results' : 'omitted'
        if (control.status.textContent !== label) control.status.textContent = label
      }
      const extra = columnsWithRole(roles, 'output').filter(column => !columns.includes(column))
      const key = extra.join('|')
      if (key === extraKey) return
      extraKey = key
      extraBox.hidden = extra.length === 0
      extraBox.replaceChildren(
        h('span', { class: 'muted small' }, 'New columns to fill:'),
        ...extra.map(column => {
          const chip = h('button', { class: 'chip active', type: 'button' }, `${column} ×`)
          chip.addEventListener('click', () => removeRole(column))
          return chip
        }),
      )
    }
  }

  /** Summary follows the partition; the row editor is built when it is opened
   * and left alone after that, so choosing a role for one row neither closes
   * it nor sends the reader back to page one. External changes (roles, the
   * reset button) redraw it. */
  function buildPartitionBox(): (data: AppData) => void {
    const summary = h('p')
    const editor = h('details', { class: 'schema-preview partition-editor' }, h('summary', {}, 'Change which rows are examples, which get filled in, and which are skipped'))
    const editorBody = h('div')
    editor.append(editorBody)
    let last: AppData = { state: store.state, session: store.session }
    const editorState = { page: 0 }
    const structureKey = (data: AppData): string => {
      const { roles } = currentRows(data)
      return JSON.stringify([columnsWithRole(roles, 'input'), columnsWithRole(roles, 'output')])
    }
    let editorKey = ''
    editor.addEventListener('toggle', () => {
      if (!editor.open) return
      editorKey = structureKey(last)
      renderPartitionEditor(last, editorBody, editorState)
    })
    partitionBox.replaceChildren(summary, editor)

    return data => {
      last = data
      const { roles } = currentRows(data)
      if (columnsWithRole(roles, 'output').length === 0) {
        editor.hidden = true
        summary.replaceChildren(h('span', { class: 'preview-warn' }, 'Pick a column to fill in, or add a new one, so the answers have somewhere to go.'))
        return
      }
      editor.hidden = false
      if (editor.open) {
        const key = structureKey(data)
        if (key !== editorKey) {
          editorKey = key
          renderPartitionEditor(data, editorBody, editorState)
        }
      }
      const partition = currentPartition(data)
      const parts: (Node | string)[] = [h('strong', {}, `${partition.targets.length.toLocaleString()} row${partition.targets.length === 1 ? '' : 's'} will be filled in`)]
      if (partition.examples.length) parts.push(`. ${partition.examples.length.toLocaleString()} row${partition.examples.length === 1 ? ' is' : 's are'} already filled in and will be shown to the model as examples of what you want.`)
      else parts.push('. No row is filled in yet, so the model works from your instructions alone.')
      if (partition.ambiguous.length) parts.push(h('span', { class: 'preview-warn' }, ` ${partition.ambiguous.length} row${partition.ambiguous.length === 1 ? ' has' : 's have'} some answers filled in and some blank; ${partition.ambiguous.length === 1 ? 'it is' : 'they are'} skipped unless you decide below.`))
      summary.replaceChildren(...parts)
    }
  }

  function setRole(column: string, role: ColumnRole): void {
    actions.setRole(column, role)
  }
  function removeRole(column: string): void {
    actions.removeRole(column)
  }

  function renderPartitionEditor(data: AppData, into: HTMLElement, state: { page: number }): void {
    const { rows, roles } = currentRows(data)
    const partition = currentPartition(data)
    const role = new Map<number, 'example' | 'target' | 'skip'>()
    partition.examples.forEach(o => role.set(o, 'example'))
    partition.targets.forEach(o => role.set(o, 'target'))
    partition.ambiguous.forEach(o => role.set(o, 'skip'))
    const outputs = columnsWithRole(roles, 'output')
    const inputs = columnsWithRole(roles, 'input').slice(0, 2)
    const PAGE = 100
    const table = h('table', { class: 'sheet-table partition-table' })
    const pager = h('div', { class: 'row' })
    const draw = (): void => {
      table.replaceChildren(h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', {}, 'This row…'), ...inputs.map(c => h('th', {}, c)), ...outputs.map(c => h('th', {}, c)))))
      const body = h('tbody')
      for (let o = state.page * PAGE; o < Math.min(rows.length, (state.page + 1) * PAGE); o++) {
        const row = rows[o]!
        const select = h('select', { class: 'input row-role' }, h('option', { value: 'example' }, 'is an example for the model'), h('option', { value: 'target' }, 'gets filled in'), h('option', { value: 'skip' }, 'is skipped'))
        select.value = role.get(o) ?? 'target'
        select.addEventListener('change', () => {
          role.set(o, select.value as 'example' | 'target' | 'skip')
          const next = { examples: [] as number[], targets: [] as number[], ambiguous: [] as number[] }
          for (let i = 0; i < rows.length; i++) {
            const r = role.get(i) ?? 'target'
            if (r === 'example') next.examples.push(i)
            else if (r === 'target') next.targets.push(i)
            else next.ambiguous.push(i)
          }
          store.update(d => { d.session.partitionOverride = next })
        })
        body.append(h('tr', {}, h('td', { class: 'sheet-index' }, String(o + 1)), h('td', {}, select),
          ...inputs.map(c => h('td', { title: String(row[c] ?? '') }, String(row[c] ?? '').slice(0, 60))),
          ...outputs.map(c => h('td', {}, String(row[c] ?? '').slice(0, 40)))))
      }
      table.append(body)
      pager.replaceChildren()
      if (rows.length > PAGE) {
        const prev = h('button', { class: 'minibtn', type: 'button' }, '← previous 100')
        const next = h('button', { class: 'minibtn', type: 'button' }, 'next 100 →')
        prev.disabled = state.page === 0
        next.disabled = (state.page + 1) * PAGE >= rows.length
        prev.addEventListener('click', () => { state.page--; draw() })
        next.addEventListener('click', () => { state.page++; draw() })
        pager.append(prev, h('span', { class: 'muted small' }, `rows ${state.page * PAGE + 1}–${Math.min(rows.length, (state.page + 1) * PAGE)} of ${rows.length}`), next)
      }
    }
    draw()
    const reset = h('button', { class: 'minibtn', type: 'button' }, 'Back to the automatic split')
    reset.addEventListener('click', () => {
      store.update(d => { d.session.partitionOverride = null })
      renderPartitionEditor({ state: store.state, session: store.session }, into, state)
    })
    into.replaceChildren(h('div', { class: 'row' }, h('span', { class: 'muted small' }, 'Examples are shown to the model in row order.'), reset), h('div', { class: 'sheet-table-wrap' }, table), pager)
  }

  // --- variations: the prompt and its blanks on one screen -------------------------
  const sweepPrompt = h('textarea', { class: 'input', rows: '6', placeholder: 'e.g. Evaluate this candidate for the {{role}} position. Name: {{name}}. Hometown: {{city}}.', 'data-field': 'sweep-prompt' })
  sweepPrompt.value = store.state.prompt
  let sweepCaret = sweepPrompt.value.length
  sweepPrompt.addEventListener('input', () => { sweepCaret = sweepPrompt.selectionStart ?? sweepPrompt.value.length; store.update(d => { d.state.prompt = sweepPrompt.value }) })
  for (const event of ['click', 'keyup', 'select'] as const) sweepPrompt.addEventListener(event, () => { sweepCaret = sweepPrompt.selectionStart ?? sweepPrompt.value.length })
  const sweepVars = h('div', { class: 'sweep-list' })
  const sweepFacts = h('p', { class: 'muted small' })
  const sweepPreview = h('div', { class: 'preview-prompt' })
  const addBlank = h('button', { class: 'btn', type: 'button' }, '+ Add a blank at the cursor')
  addBlank.addEventListener('click', () => {
    const used = new Set(sweepPlaceholders(store.state))
    let n = 1
    while (used.has(`blank${n}`)) n++
    const marker = `{{blank${n}}}`
    const start = Math.max(0, Math.min(sweepCaret, sweepPrompt.value.length))
    sweepPrompt.value = `${sweepPrompt.value.slice(0, start)}${marker}${sweepPrompt.value.slice(start)}`
    sweepCaret = start + marker.length
    sweepPrompt.focus()
    sweepPrompt.setSelectionRange(start + 2, start + 2 + `blank${n}`.length)
    store.update(d => { d.state.prompt = sweepPrompt.value })
  })
  sweepBox.append(
    h('p', { class: 'muted small' }, 'Write the prompt once. Wherever a value should vary, put a blank like {{name}}; each blank gets a list of values below, and every combination is asked of every model.'),
    h('label', { class: 'field' }, h('span', {}, 'The prompt, with blanks'), sweepPrompt),
    h('div', { class: 'row' }, addBlank, sweepFacts),
    sweepVars,
    sweepPreview,
  )

  let sweepKey = ''
  function renderSweep(data: AppData): void {
    if (data.state.flow !== 'sweep') return
    if (sweepPrompt.value !== data.state.prompt && document.activeElement !== sweepPrompt) sweepPrompt.value = data.state.prompt
    const names = sweepPlaceholders(data.state)
    const stored = new Map(data.state.sweep.map(v => [v.name.trim(), v.values]))
    const variables = sweepVariables(data.state)
    const count = sweepCaseCount(variables)
    const key = JSON.stringify([names, data.state.sweep])
    if (key !== sweepKey) {
      sweepKey = key
      sweepVars.replaceChildren(...names.map((name, i) => {
        const values = h('textarea', { class: 'input', rows: '4', placeholder: 'one value per line' })
        values.value = stored.get(name) ?? ''
        values.addEventListener('change', () => store.update(d => {
          const entry = d.state.sweep.find(v => v.name.trim() === name)
          if (entry) entry.values = values.value
          else d.state.sweep.push({ name, values: values.value })
        }))
        const n = parseSweepValues(values.value).length
        return h('div', { class: `sweep-var colour-${i % 5}`, 'data-name': name },
          h('div', { class: 'row' }, h('span', { class: 'sweep-name' }, `{{${name}}}`), h('span', { class: 'muted small' }, n ? `${n} value${n === 1 ? '' : 's'}` : 'needs values')),
          values)
      }))
      const orphans = data.state.sweep.filter(v => v.name.trim() && !names.includes(v.name.trim()))
      if (orphans.length) {
        sweepVars.append(h('p', { class: 'muted small' }, `Values kept for blanks no longer in the prompt: ${orphans.map(v => `{{${v.name.trim()}}}`).join(', ')}. Put the blank back to use them.`))
      }
    }
    sweepFacts.textContent = names.length === 0 ? '' : count > SWEEP_MAX
      ? `${count.toLocaleString()} combinations: above the ${SWEEP_MAX.toLocaleString()} limit`
      : count > SWEEP_WARN
        ? `${count.toLocaleString()} combinations: each is one call per model per repeat`
        : count ? `${count.toLocaleString()} combination${count === 1 ? '' : 's'} (${variables.map(v => `${v.values.length} ${v.name}`).join(' × ')})` : ''
    sweepFacts.classList.toggle('preview-warn', count > SWEEP_WARN)
    const { rows } = currentRows(data)
    sweepPreview.replaceChildren()
    if (rows.length) {
      sweepPreview.append(h('p', { class: 'preview-user' }, h('span', { class: 'preview-label' }, `First of ${count.toLocaleString()}: `), document.createTextNode(renderPromptTemplate(data.state.prompt, rows[0]!))))
      if (rows.length > 1) sweepPreview.append(h('p', { class: 'preview-user' }, h('span', { class: 'preview-label' }, 'Last: '), document.createTextNode(renderPromptTemplate(data.state.prompt, rows[rows.length - 1]!))))
    }
  }

  function refresh(data: AppData): void {
    renderFlowTabs(data)
    renderSheet(data)
    renderSweep(data)
    const list = dataProblems(data)
    problems.hidden = list.length === 0 || (data.state.flow === 'sheet' && !data.session.sheet)
    problems.textContent = list.join(' · ')
  }

  return { el, refresh }
}
