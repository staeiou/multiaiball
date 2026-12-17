// The stage registry and its transitions. app.ts builds the DOM shells; the
// wizard owns which stage is visible, which chips are reachable, and why a
// Next is blocked — always derived from model.stageGate so navigation and the
// Run button can never disagree.

import { h } from './dom'

export const WIZARD_STEPS = ['Your data', 'Instructions', 'Answer format', 'Models', 'Settings', 'Check & run', 'Results'] as const
export const STEP_SLUGS = ['data', 'instructions', 'format', 'models', 'settings', 'check', 'results'] as const

export function stepFromHash(hash: string): number {
  const slug = hash.replace(/^#\/?/, '')
  const index = (STEP_SLUGS as readonly string[]).indexOf(slug)
  return index >= 0 ? index : 0
}

export type Gate = (step: number) => { ok: boolean; why: string }

export interface WizardHost {
  nav: HTMLElement
  back: HTMLButtonElement
  next: HTMLButtonElement
  /** The Run action occupies the primary slot on the review step. Its
   * disabled state belongs to the review screen; the wizard only shows it. */
  run?: HTMLButtonElement
  /** Always-visible reason the Next/Run action is disabled. A `title` tooltip is
   * not an answer: a user who cannot advance is already stuck, and asking them
   * to hover the control that looks broken to find out why is how "models
   * loaded, I picked one, nothing happens" happens. */
  blocker: HTMLElement
  gate: Gate
  /** A step that can always be opened, whatever the gates say. The results of
   * a frozen run are a fact, not a draft: going back to edit the prompt must
   * not strand them behind a forward-only rail. */
  reachable?(step: number): boolean
  /** Called on every settled step change (review render, results render). */
  onStep?(step: number): void
}

export class Wizard {
  private current = 0
  /** The furthest step this visit has shown. Revisiting it is always allowed:
   * a gate protects the run, not the reader's ability to look back. */
  private maxReached = 0
  private chips: HTMLButtonElement[] = []

  constructor(private host: WizardHost) {
    host.back.addEventListener('click', () => this.goTo(this.current - 1))
    host.next.addEventListener('click', () => this.goTo(this.current + 1))
    // Step 0 must become active on boot; otherwise every stage stays
    // display:none and the app boots to an empty main.
    this.render()
    this.refresh()
  }

  step(): number {
    return this.current
  }

  /** Clear visited-step reach when the draft is explicitly discarded.
   * Replacing a sheet does not call this: iterating on data keeps later steps
   * reachable. */
  resetReach(): void {
    this.maxReached = 0
    this.refresh()
  }

  /** A step may be opened if it is behind us, was already shown, is always
   * reachable, or is the next one and its gate passes. */
  private canGo(step: number): boolean {
    if (step <= this.current || step <= this.maxReached) return true
    if (this.host.reachable?.(step)) return true
    return step === this.current + 1 && this.host.gate(this.current).ok
  }

  goTo(step: number): void {
    const target = Math.max(0, Math.min(WIZARD_STEPS.length - 1, step))
    if (target > this.current && !this.canGo(target)) return
    this.current = target
    this.maxReached = Math.max(this.maxReached, target)
    if (typeof location !== 'undefined') history.replaceState(null, '', `#/${STEP_SLUGS[this.current]}`)
    this.render()
    this.host.onStep?.(this.current)
  }

  /** Walk forward towards `target` while each step's gate allows it; stop at
   * the first that does not. Used to come back to where a refresh left off. */
  goTowards(target: number): void {
    let step = 0
    while (step < target && this.host.gate(step).ok) step++
    this.goTo(step)
  }

  /** Re-evaluate chips/buttons after any state change (idempotent). */
  refresh(): void {
    const gate = this.host.gate(this.current)
    const review = this.current === WIZARD_STEPS.length - 2
    const results = this.current === WIZARD_STEPS.length - 1
    this.host.next.disabled = review || results || !gate.ok
    this.host.next.hidden = review || results
    this.host.next.title = gate.ok ? '' : gate.why
    if (this.host.run) this.host.run.hidden = !review
    const blocked = !gate.ok && !results
    this.host.blocker.textContent = blocked ? gate.why : ''
    this.host.blocker.hidden = !blocked
    this.host.back.disabled = this.current === 0
    this.renderChips()
  }

  /** Show the current step, then re-derive every control from the gate — one
   * path, so a step change and a state change can never leave the buttons
   * saying different things. */
  private render(): void {
    document.querySelectorAll<HTMLElement>('.step').forEach(el => {
      el.classList.toggle('active', Number(el.dataset.step) === this.current)
      if (el.classList.contains('active')) el.scrollTop = 0
    })
    this.refresh()
    // On a narrow screen the rail is wider than the header; keep the step you
    // are on in view instead of leaving it somewhere off to the right.
    if (typeof matchMedia === 'function' && matchMedia('(max-width: 780px)').matches) {
      this.chips[this.current]?.scrollIntoView({ block: 'nearest', inline: 'center' })
    }
  }

  /** Built once and patched from then on, so a chip holding keyboard focus is
   * not replaced under the user's hands on every store notification. */
  private renderChips(): void {
    if (this.chips.length !== WIZARD_STEPS.length) {
      this.chips = WIZARD_STEPS.map((label, i) => {
        const chip = h('button', { class: 'step-chip', type: 'button' }, `${i + 1}. ${label}`)
        chip.addEventListener('click', () => this.goTo(i))
        return chip
      })
      this.host.nav.replaceChildren(...this.chips)
    }
    this.chips.forEach((chip, i) => {
      chip.className = `step-chip${i === this.current ? ' active' : ''}${i < this.current ? ' done' : ''}`
      chip.disabled = !this.canGo(i)
      if (i === this.current) chip.setAttribute('aria-current', 'step')
      else chip.removeAttribute('aria-current')
    })
  }
}
