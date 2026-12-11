import { Link } from 'react-router-dom';
import { ArrowLeft, Compass } from 'lucide-react';
import { Card, EmptyState } from '../components/ui';

export function NotFound() {
  return (
    <Card>
      <EmptyState
        icon={<Compass className="h-5 w-5" />}
        title="Page not found"
        description="The requested workspace page does not exist. Return to the dashboard or start a new compatibility analysis."
        action={
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Link to="/" className="inline-flex h-9 items-center gap-2 rounded-lg bg-accent-blue px-3.5 text-sm font-medium text-white hover:bg-[#659aff]">
              <ArrowLeft className="h-4 w-4" /> Dashboard
            </Link>
            <Link to="/analysis/new" className="inline-flex h-9 items-center gap-2 rounded-lg border border-line bg-base-800 px-3.5 text-sm font-medium text-ink-100 hover:bg-base-750">
              New analysis
            </Link>
          </div>
        }
      />
    </Card>
  );
}
