import { Copy, X } from 'lucide-react'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { calculatorAnswer } from '@/lib/calculator.ts'
import { cn } from '@/lib/utils.ts'
import { useUi } from '@/state/uiStore.ts'

// The calculator line [FR-UI-38, from Checquery]: below the section tabs on any page, opened and closed by the
// header's calculator button. The answer follows the expression after a pause; Copy to clipboard copies it and closes.

const PAUSE_MS = 400

export function CalculatorLine() {
  const open = useUi((s) => s.calculatorOpen)
  if (!open) return null
  return <Calculator />
}

function Calculator() {
  const close = () => useUi.getState().setCalculatorOpen(false)
  const [expr, setExpr] = useState('')
  const [settled, setSettled] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])
  useEffect(() => {
    const t = setTimeout(() => setSettled(expr), PAUSE_MS)
    return () => clearTimeout(t)
  }, [expr])
  const answer = calculatorAnswer(settled)
  const copy = async () => {
    const now = calculatorAnswer(expr)
    if (!now || 'error' in now) {
      setSettled(expr)
      return
    }
    try {
      await navigator.clipboard.writeText(now.copied)
      toast.success(`Copied ${now.shown}`)
      close()
    } catch {
      toast.error('The browser didn’t allow copying. Select the answer and copy it instead.')
    }
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      setSettled(expr)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      close()
    }
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: a landmark for the calculator line, not a form that submits
    <div role="region" aria-label="Calculator" className="flex items-center gap-2 border-b bg-muted/40 px-4 py-1.5">
      <label htmlFor="calculator-expr" className="shrink-0 font-medium text-xs">
        Calculate
      </label>
      <input
        id="calculator-expr"
        ref={input}
        value={expr}
        onChange={(e) => setExpr(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Type a calculation, such as 2*300.45 + 567.12"
        title="Numbers with + − * / and parentheses; “$” and commas are fine. Enter shows the answer at once."
        autoComplete="off"
        spellCheck={false}
        className="h-7 min-w-0 flex-1 rounded-md border bg-background px-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      />
      <output
        htmlFor="calculator-expr"
        aria-live="polite"
        aria-label="Answer"
        data-testid="calculator-answer"
        className={cn(
          'flex h-7 w-56 shrink-0 select-all items-center justify-end overflow-hidden rounded-md border bg-background px-2 text-xs',
          answer && 'error' in answer ? 'text-destructive' : 'font-mono tabular-nums',
        )}
      >
        {answer ? ('error' in answer ? answer.error : answer.shown) : ''}
      </output>
      <Button
        size="sm"
        variant="outline"
        className="h-7"
        disabled={!expr.trim()}
        title="Copy the answer, without thousands separators, and close the calculator."
        onClick={() => void copy()}
      >
        <Copy className="size-3.5" />
        Copy to clipboard
      </Button>
      <Button
        size="icon"
        variant="ghost"
        className="size-7"
        aria-label="Close the calculator"
        title="Close the calculator (Escape)"
        onClick={close}
      >
        <X className="size-4" />
      </Button>
    </div>
  )
}
