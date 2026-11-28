'use client';

import { useState } from 'react';
import { EmergencyAlertBanner } from '@/components/alerts/EmergencyAlertBanner';
import { CriticalEmergencyPopup } from '@/components/alerts/CriticalEmergencyPopup';
import { EmergencyAlertNotificationCenter } from '@/components/alerts/EmergencyAlertNotificationCenter';
import { groupEmergencyAlerts, type EmergencyAlertClientState } from '@/lib/alerts/client-state';

interface EmergencyAlertExperienceProps {
  state: EmergencyAlertClientState;
  onRetry: () => void;
  onRetryHistory: () => void;
  onAcknowledge: (alertId: string) => void;
  onRetryAcknowledgement: (alertId: string) => void;
}

export function EmergencyAlertExperience({
  state,
  onRetry,
  onRetryHistory,
  onAcknowledge,
  onRetryAcknowledgement,
}: EmergencyAlertExperienceProps) {
  const [minimizedAlertIds, setMinimizedAlertIds] = useState<string[]>([]);
  const activeAlerts = groupEmergencyAlerts(state.alerts).active;
  const popupAlert = activeAlerts.find((alert) => !minimizedAlertIds.includes(alert.id)) || null;

  return (
    <div className="space-y-6">
      <EmergencyAlertBanner alerts={state.alerts} />
      <CriticalEmergencyPopup
        alert={popupAlert}
        open={popupAlert !== null}
        acknowledging={
          popupAlert !== null &&
          state.pendingAcknowledgementIds.includes(popupAlert.id)
        }
        acknowledgmentError={
          popupAlert ? state.acknowledgementErrors[popupAlert.id] : undefined
        }
        onAcknowledge={onAcknowledge}
        onDismiss={() => {
          if (popupAlert) {
            setMinimizedAlertIds((current) =>
              current.includes(popupAlert.id) ? current : [...current, popupAlert.id]
            );
          }
        }}
      />
      <EmergencyAlertNotificationCenter
        state={state}
        onRetry={onRetry}
        onRetryHistory={onRetryHistory}
        onAcknowledge={onAcknowledge}
        onRetryAcknowledgement={onRetryAcknowledgement}
      />
    </div>
  );
}
