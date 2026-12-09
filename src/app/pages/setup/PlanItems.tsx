import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { PanelHeader, PlanScopeContext } from '@/app/components/fields.tsx'
import { EmptyState } from '@/app/components/templates/templates.tsx'
import type { SectionId } from '@/app/views/setup/completeness.ts'
import { AssumptionsPanel } from '@/app/views/setup/panels/AssumptionsPanel.tsx'
import { DebtsPanel } from '@/app/views/setup/panels/DebtsPanel.tsx'
import { EarningsHistoryPanel } from '@/app/views/setup/panels/EarningsHistoryPanel.tsx'
import { ExpensesPanel } from '@/app/views/setup/panels/ExpensesPanel.tsx'
import { FamilyPanel } from '@/app/views/setup/panels/FamilyPanel.tsx'
import { HealthCarePanel } from '@/app/views/setup/panels/HealthCarePanel.tsx'
import { HomePanel } from '@/app/views/setup/panels/HomePanel.tsx'
import { IncomePanel } from '@/app/views/setup/panels/IncomePanel.tsx'
import { InheritancesPanel } from '@/app/views/setup/panels/InheritancesPanel.tsx'
import { InvestmentAccountsPanel } from '@/app/views/setup/panels/InvestmentAccountsPanel.tsx'
import { ProjectedEarningsPanel } from '@/app/views/setup/panels/ProjectedEarningsPanel.tsx'
import { RealEstatePanel } from '@/app/views/setup/panels/RealEstatePanel.tsx'
import { SavingPanel } from '@/app/views/setup/panels/SavingPanel.tsx'
import { SocialSecurityPanel } from '@/app/views/setup/panels/SocialSecurityPanel.tsx'
import { StrategyPanel } from '@/app/views/setup/panels/StrategyPanel.tsx'
import { WorkPanel } from '@/app/views/setup/panels/WorkPanel.tsx'
import { Button } from '@/components/ui/button'
import type { HouseholdT, PlanScenarioT } from '@/schema/model.ts'
import { useActiveScenario, useFile } from '@/state/scenario.ts'
import { SETUP_ITEMS } from './setupItems.ts'

// Setup's plan items [§8.1, §8.2]: ssmodel's Setup panels, one route each. They edit the open file's plan; a file
// without a plan offers the guided setup instead.

/** Home, then other real estate (P15.5). */
function HomeAndRealEstate() {
  return (
    <>
      <HomePanel />
      <RealEstatePanel />
    </>
  )
}

const PANELS: Record<SectionId, () => React.ReactNode> = {
  family: FamilyPanel,
  work: WorkPanel,
  projectedEarnings: ProjectedEarningsPanel,
  home: HomeAndRealEstate,
  saving: SavingPanel,
  debts: DebtsPanel,
  earningsHistory: EarningsHistoryPanel,
  socialSecurity: SocialSecurityPanel,
  investmentAccounts: InvestmentAccountsPanel,
  inheritances: InheritancesPanel,
  income: IncomePanel,
  expenses: ExpensesPanel,
  healthCare: HealthCarePanel,
  assumptions: AssumptionsPanel,
  strategy: StrategyPanel,
}

/** A plan item's page. */
export function PlanItemPage({ id }: { id: SectionId }) {
  const file = useFile()
  const scenario = useActiveScenario()
  if (!file || !scenario) return <NoHousehold />
  const Panel = PANELS[id]
  const shared = SETUP_ITEMS.find((i) => i.id === id)?.shared
  return (
    <PlanScopeContext.Provider value={shared ? 'all' : 'this'}>
      <LifeStage key={id} title={setupItemLabel(id)} note={lifeStageNote(file, scenario, id)}>
        <Panel />
      </LifeStage>
    </PlanScopeContext.Provider>
  )
}

/**
 * Items that don't apply yet at the household's ages are collapsed with a one-line explanation, not hidden
 * [FR-UI-35, D: OQ-UI-3]: Medicare for adults under 50; inheritances, when none is entered, are off until turned on.
 */
export function lifeStageNote(
  file: { household: HouseholdT },
  scenario: PlanScenarioT,
  section: SectionId,
): string | null {
  const base = Number(file.household.baseDate.slice(0, 4))
  const people = [file.household.people.person1, file.household.people.person2].filter((p) => p !== undefined)
  const oldest = Math.max(...people.map((p) => base - Number(p.birthDate.slice(0, 4))))
  if (section === 'healthCare' && oldest < 50) {
    return 'Medicare starts at 65, years from now. Coverage before Medicare is set here when you need it.'
  }
  // Inheritances stay hidden until turned on, at any age [FR-RET-5, D: OQ-RET-4].
  if (section === 'inheritances' && scenario.inheritances.length === 0) {
    return oldest < 45
      ? 'Expected inheritances are rarely part of a plan at this age. Turn this on if you expect one.'
      : 'Turn this on if you expect an inheritance: when and how much, and from whom.'
  }
  return null
}

function LifeStage({ title, note, children }: { title: string; note: string | null; children: React.ReactNode }) {
  const [shown, setShown] = useState(false)
  if (!note || shown) return <>{children}</>
  return (
    <div className="grid gap-3">
      <PanelHeader title={title} />
      <div className="flex max-w-xl flex-col items-start gap-2 rounded-md border p-3 text-sm" data-testid="life-stage">
        <p className="text-muted-foreground">{note}</p>
        <Button size="sm" variant="outline" onClick={() => setShown(true)}>
          {note.includes('Turn this on') ? 'Turn on' : 'Show this section'}
        </Button>
      </div>
    </div>
  )
}

const setupItemLabel = (id: SectionId) => SETUP_ITEMS.find((i) => i.id === id)?.label ?? id

/** A file without a plan yet. */
export function NoHousehold() {
  return (
    <EmptyState
      title="No plan yet"
      why="The plan holds your household, work and retirement dates, goals and assumptions. A few questions set it up; your budget supplies the spending."
      actions={
        <Button asChild size="sm">
          <Link to="/onboarding">Set up your household</Link>
        </Button>
      }
    />
  )
}
