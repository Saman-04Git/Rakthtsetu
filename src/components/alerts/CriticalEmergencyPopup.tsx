'use client';

import Link from 'next/link';
import { useId } from 'react';
import { AlertTriangle, Building2, Droplets, MapPin, Minimize2 } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { COMPONENT_LABELS } from '@/lib/engine/compatibility';
import { cn } from '@/lib/utils';
import { getEmergencyAlertDestination } from '@/lib/alerts/client-state';
import type { EmergencyAlertItem } from '@/lib/alerts/types';

interface CriticalEmergencyPopupProps {
  alert: EmergencyAlertItem | null;
  open: boolean;
  acknowledging?: boolean;
  acknowledgmentError?: string;
  onAcknowledge: (alertId: string) => void;
  onDismiss: () => void;
}

export function CriticalEmergencyPopup({
  alert,
  open,
  acknowledging = false,
  acknowledgmentError,
  onAcknowledge,
  onDismiss,
}: CriticalEmergencyPopupProps) {
  const descriptionId = useId();
  if (!alert) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onDismiss();
      }}
    >
      <DialogContent
        role="alertdialog"
        aria-describedby={descriptionId}
        showCloseButton={false}
        className="max-h-[calc(100dvh-2rem)] max-w-[calc(100%-1rem)] gap-0 overflow-y-auto border-2 border-red-600 p-0 shadow-2xl shadow-red-950/20 sm:max-w-xl"
      >
        <div className="flex items-start gap-4 bg-red-700 px-5 py-4 text-white sm:px-6">
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-6 w-6 shrink-0" />
          <div className="min-w-0 flex-1">
            <DialogHeader className="gap-1">
              <DialogTitle className="text-lg font-bold text-white">
                Critical emergency alert
              </DialogTitle>
              <DialogDescription
                id={descriptionId}
                className="text-white/90"
              >
                Immediate coordination may be required. Acknowledging confirms you saw this alert;
                it does not change the emergency status.
              </DialogDescription>
            </DialogHeader>
            <p className="mt-2 font-mono text-sm font-semibold" aria-label="Emergency identifier">
              {alert.emergency.requestDisplayId}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Minimize alert for ${alert.emergency.requestDisplayId}`}
            onClick={onDismiss}
            className="text-white hover:bg-white/15 hover:text-white"
          >
            <Minimize2 aria-hidden="true" />
          </Button>
        </div>

        <div className="grid gap-3 p-5 sm:grid-cols-2 sm:p-6">
          <div className="flex items-center gap-3 rounded-lg border bg-card p-3">
            <Droplets aria-hidden="true" className="h-5 w-5 text-red-700" />
            <div>
              <p className="text-xs text-muted-foreground">Blood group</p>
              <p className="font-semibold">
                {alert.emergency.bloodGroup}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 rounded-lg border bg-card p-3">
            <Droplets aria-hidden="true" className="h-5 w-5 text-red-700" />
            <div>
              <p className="text-xs text-muted-foreground">Component and required units</p>
              <p className="font-semibold">
                {COMPONENT_LABELS[alert.emergency.component]} · {alert.emergency.requiredUnits} units
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 rounded-lg border bg-card p-3">
            <Building2 aria-hidden="true" className="h-5 w-5 text-red-700" />
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Hospital</p>
              <p className="truncate font-semibold">{alert.emergency.hospitalName}</p>
            </div>
          </div>
          <div className="flex items-center gap-3 rounded-lg border bg-card p-3">
            <MapPin aria-hidden="true" className="h-5 w-5 text-red-700" />
            <div>
              <p className="text-xs text-muted-foreground">Location</p>
              <p className="font-semibold">{alert.emergency.city}</p>
            </div>
          </div>
          <div className="rounded-lg border border-red-200 bg-red-50 p-3">
            <p className="text-xs text-red-800">Severity</p>
            <p className="mt-1 font-bold uppercase tracking-wide text-red-800">
              {alert.severity}
            </p>
          </div>
        </div>

        {acknowledgmentError && (
          <p role="alert" className="mx-5 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive sm:mx-6">
            {acknowledgmentError}
          </p>
        )}

        <DialogFooter className="flex-col-reverse p-5 sm:flex-row sm:p-6">
          <Button type="button" variant="outline" onClick={onDismiss}>
            Minimize
          </Button>
          <Link
            href={
              alert.recipientRole === 'DONOR'
                ? '/donor#emergency-requests'
                : getEmergencyAlertDestination(alert)
            }
            className={cn(buttonVariants({ variant: 'secondary' }), 'w-full sm:w-auto')}
          >
            {alert.recipientRole === 'DONOR' ? 'View Details' : 'View emergency'}
          </Link>
          <Button
            type="button"
            disabled={acknowledging || alert.status !== 'ACTIVE'}
            onClick={() => onAcknowledge(alert.id)}
            aria-label={`Acknowledge emergency ${alert.emergency.requestDisplayId}`}
            className="w-full sm:w-auto"
          >
            {acknowledging ? 'Saving acknowledgment…' : 'Acknowledge'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
