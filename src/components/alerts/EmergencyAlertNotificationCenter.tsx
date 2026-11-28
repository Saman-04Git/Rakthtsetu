import Link from 'next/link';
import { AlertTriangle, CheckCircle2, Clock3, RotateCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import {
  getEmergencyAlertDestination,
  getEmergencyAlertCenterPresentation,
  groupEmergencyAlerts,
  type EmergencyAlertClientState,
} from '@/lib/alerts/client-state';
import type { EmergencyAlertItem } from '@/lib/alerts/types';

interface EmergencyAlertNotificationCenterProps {
  state: EmergencyAlertClientState;
  onRetry: () => void;
  onRetryHistory: () => void;
  onAcknowledge: (alertId: string) => void;
  onRetryAcknowledgement: (alertId: string) => void;
}

function AlertRow({
  alert,
  pending,
  acknowledgmentError,
  onAcknowledge,
  onRetryAcknowledgement,
}: {
  alert: EmergencyAlertItem;
  pending: boolean;
  acknowledgmentError?: string;
  onAcknowledge: (alertId: string) => void;
  onRetryAcknowledgement: (alertId: string) => void;
}) {
  const statusLabel = alert.status.replace('_', ' ').toLowerCase();

  return (
    <li>
      <Card className="flex flex-col gap-3 border-l-4 border-l-red-600 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold">{alert.emergency.requestDisplayId}</p>
            <Badge variant={alert.status === 'RESOLVED' ? 'secondary' : 'destructive'}>
              {statusLabel}
            </Badge>
            <Badge variant="outline">{alert.severity}</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {alert.emergency.bloodGroup} · {alert.emergency.requiredUnits} units ·{' '}
            {alert.emergency.hospitalName} · {alert.emergency.city}
          </p>
          {alert.resolutionReason && (
            <p className="mt-1 text-xs text-muted-foreground">
              Resolved: {alert.resolutionReason.toLowerCase()}
            </p>
          )}
          {acknowledgmentError && (
            <p role="alert" className="mt-2 text-sm text-destructive">
              {acknowledgmentError}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Link
            href={getEmergencyAlertDestination(alert)}
            className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}
          >
            {alert.recipientRole === 'DONOR' ? 'Open donor dashboard' : 'View emergency'}
          </Link>
          {alert.status === 'ACTIVE' && (
            <Button
              size="sm"
              disabled={pending}
              onClick={() => onAcknowledge(alert.id)}
              aria-label={`Acknowledge emergency ${alert.emergency.requestDisplayId}`}
            >
              {pending ? 'Saving…' : 'Acknowledge'}
            </Button>
          )}
          {acknowledgmentError && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onRetryAcknowledgement(alert.id)}
            >
              Retry acknowledgment
            </Button>
          )}
        </div>
      </Card>
    </li>
  );
}

export function EmergencyAlertNotificationCenter({
  state,
  onRetry,
  onRetryHistory,
  onAcknowledge,
  onRetryAcknowledgement,
}: EmergencyAlertNotificationCenterProps) {
  const presentation = getEmergencyAlertCenterPresentation(state);
  const allAlerts = new Map(
    [...state.alerts, ...state.historyAlerts].map((alert) => [alert.id, alert])
  );
  const groups = groupEmergencyAlerts([...allAlerts.values()]);

  if (presentation === 'loading') {
    return (
      <div role="status" aria-live="polite" aria-busy="true" className="ops-panel p-8 text-center text-muted-foreground">
        Loading emergency alerts…
      </div>
    );
  }

  if (presentation === 'error') {
    return (
      <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-5">
        <p className="font-semibold text-destructive">
          {state.loadError || 'Unable to load emergency alerts.'}
        </p>
        <Button className="mt-3" variant="outline" onClick={onRetry}>
          <RotateCw aria-hidden="true" /> Retry
        </Button>
        {state.historyLoadError && (
          <p className="mt-3 text-sm text-destructive">{state.historyLoadError}</p>
        )}
        {state.historyLoadError && (
          <Button className="ml-3 mt-3" variant="outline" onClick={onRetryHistory}>
            <RotateCw aria-hidden="true" /> Retry history
          </Button>
        )}
      </div>
    );
  }

  const sections = [
    { title: 'Active critical alerts', alerts: groups.active, icon: AlertTriangle },
    { title: 'Acknowledged alerts', alerts: groups.acknowledged, icon: CheckCircle2 },
    { title: 'Resolved alerts', alerts: groups.resolved, icon: Clock3 },
  ];

  return (
    <div className="space-y-6">
      {state.loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          <p>{state.loadError} Showing the last received state.</p>
          <Button size="sm" variant="outline" onClick={onRetry}>
            <RotateCw aria-hidden="true" /> Retry
          </Button>
        </div>
      )}

      {sections.map(({ title, alerts, icon: Icon }) => (
        <section key={title} aria-label={title}>
          <div className="mb-3 flex items-center gap-2">
            <Icon aria-hidden="true" className="h-5 w-5 text-red-700" />
            <h2 className="text-lg font-semibold">
              {title}
            </h2>
            <Badge variant="outline">{alerts.length}</Badge>
          </div>
          {alerts.length === 0 ? (
            <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">
              No {title.toLowerCase()}.
            </p>
          ) : (
            <ul className="space-y-3">
              {alerts.map((alert) => (
                <AlertRow
                  key={alert.id}
                  alert={alert}
                  pending={state.pendingAcknowledgementIds.includes(alert.id)}
                  acknowledgmentError={state.acknowledgementErrors[alert.id]}
                  onAcknowledge={onAcknowledge}
                  onRetryAcknowledgement={onRetryAcknowledgement}
                />
              ))}
            </ul>
          )}
        </section>
      ))}

      <section aria-label="Emergency history">
        <h2 className="mb-3 text-lg font-semibold">
          Emergency history
        </h2>
        {state.historyLoadStatus === 'loading' && (
          <p role="status" className="mb-3 text-sm text-muted-foreground">
            Loading resolved emergency history…
          </p>
        )}
        {state.historyLoadError && (
          <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            <p>{state.historyLoadError}</p>
            <Button size="sm" variant="outline" onClick={onRetryHistory}>
              <RotateCw aria-hidden="true" /> Retry history
            </Button>
          </div>
        )}
        {groups.history.length === 0 && state.historyLoadStatus === 'ready' ? (
          <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">
            No emergency alert history yet.
          </p>
        ) : groups.history.length > 0 ? (
          <ul className="space-y-2">
            {groups.history.map((alert) => (
              <li key={`history-${alert.id}`} className="flex items-center justify-between gap-3 rounded-lg border bg-card p-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {alert.emergency.requestDisplayId} · {alert.emergency.hospitalName}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {alert.emergency.city} · {alert.eventType.replaceAll('_', ' ')}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Badge variant={alert.status === 'RESOLVED' ? 'secondary' : 'outline'}>
                    {alert.status.toLowerCase()}
                  </Badge>
                  <Link
                    className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }))}
                    href={getEmergencyAlertDestination(alert)}
                    aria-label={`Open emergency history for ${alert.emergency.requestDisplayId}`}
                  >
                    Details
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </div>
  );
}
