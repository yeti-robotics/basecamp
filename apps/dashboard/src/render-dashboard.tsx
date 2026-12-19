import { type RenderResult, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { DashboardQueries } from '@/app/DashboardQueries';

function TestViewer({ children }: { children: ReactNode }) {
  return <DashboardQueries viewer={['member', '1']}>{children}</DashboardQueries>;
}

/** Each mount gets a fresh cache. Rerenders preserve it like a dashboard navigation. */
export function renderDashboard(ui: ReactNode): RenderResult {
  return render(ui, { wrapper: TestViewer });
}
