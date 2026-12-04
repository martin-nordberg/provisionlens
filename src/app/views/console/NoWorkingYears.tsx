import { Link } from '@tanstack/react-router'
import { CurrentPageHeader } from '@/app/pages/PageHeader.tsx'

// Building Years' Console and Results when nobody has working years ahead [FR-UI-21, D: OQ-UI-16]: both would only
// repeat Retiring Years, so they say why and point there, and to where working years are set.

export function NoWorkingYears({ page }: { page: 'Console' | 'Results' }) {
  return (
    <div className="p-4">
      <CurrentPageHeader />
      <p className="text-muted-foreground text-sm" data-testid="no-working-years">
        Nobody in this plan has working years ahead, so everything is in{' '}
        <Link to={page === 'Console' ? '/retiring/console' : '/retiring/results'} className="text-foreground underline">
          Retiring Years › {page}
        </Link>
        . To plan the working years, add pay or a business in{' '}
        <Link to="/setup/work" className="text-foreground underline">
          Setup › Work
        </Link>
        .
      </p>
    </div>
  )
}
