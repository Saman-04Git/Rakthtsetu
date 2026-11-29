import Link from 'next/link';
import { AlertTriangle, ArrowUpRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  getEmergencyAlertDestination,
  groupEmergencyAlerts,
} from '@/lib/alerts/client-state';
import type { EmergencyAlertItem } from '@/lib/alerts/types';

export function EmergencyAlertBanner({ alerts }: { alerts: EmergencyAlertItem[] }) {
  const activeAlerts = groupEmergencyAlerts(alerts).active;
  if (activeAlerts.length === 0) return null;

  return (
    <section
      aria-label="Unacknowledged critical emergencies"
      aria-live="polite"
      className="sticky top-0 z-30 border-b-2 border-red-700 bg-red-50 shadow-md"
    >
      <div className="mx-auto flex max-w-screen-2xl flex-col gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-2 text-red-900">
          <AlertTriangle aria-hidden="true" className="h-5 w-5 shrink-0" />
          <h2 className="font-bold">Unacknowledged emergencies</h2>
          <Badge variant="destructive" aria-label={`${activeAlerts.length} active alerts`}>
            {activeAlerts.length}
          </Badge>
        </div>
        <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {activeAlerts.map((alert) => (
            <li
              key={alert.id}
              className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-red-200 bg-white px-3 py-2"
            >
              <div className="min-w-0">
                <div className="flex min-w-0 items-center gap-2">
                  <p className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
                    {alert.emergency.requestDisplayId} · {alert.emergency.bloodGroup} ·{' '}
                    {alert.emergency.requiredUnits} units
                  </p>
                  <Badge variant="destructive">Critical</Badge>
                </div>
                <p className="truncate text-xs text-muted-foreground">
                  {alert.emergency.hospitalName} · {alert.emergency.city}
                </p>
              </div>
              <Link
                aria-label={`View emergency ${alert.emergency.requestDisplayId}`}
                href={getEmergencyAlertDestination(alert)}
                className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'shrink-0')}
              >
                {alert.recipientRole === 'DONOR' ? 'Dashboard' : 'View'}{' '}
                <ArrowUpRight aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
