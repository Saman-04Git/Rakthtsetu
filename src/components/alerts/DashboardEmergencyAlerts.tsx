'use client';

import { useMemo, useState } from 'react';
import { CriticalEmergencyPopup } from '@/components/alerts/CriticalEmergencyPopup';
import { createEmergencyAlertApi, getEmergencyAlertSessionKey } from '@/lib/alerts/api';
import { getActionableDonorCriticalAlerts } from '@/lib/alerts/client-state';
import { useEmergencyAlerts } from '@/lib/alerts/use-emergency-alerts';
import type { IUser } from '@/types';

export function DashboardEmergencyAlerts({
  user,
  actionableEmergencyIds,
}: {
  user: IUser;
  actionableEmergencyIds: string[];
}) {
  if (user.role !== 'DONOR') return null;

  const sessionKey = getEmergencyAlertSessionKey(user._id, user.role);
  return (
    <EmergencyAlertSession
      key={sessionKey}
      userId={user._id}
      actionableEmergencyIds={actionableEmergencyIds}
    />
  );
}

function EmergencyAlertSession({
  userId,
  actionableEmergencyIds,
}: {
  userId: string;
  actionableEmergencyIds: string[];
}) {
  const [minimizedAlertIds, setMinimizedAlertIds] = useState<string[]>([]);
  const api = useMemo(() => createEmergencyAlertApi(userId, 'DONOR'), [userId]);
  const alerts = useEmergencyAlerts(api);
  const popupAlert = getActionableDonorCriticalAlerts(
    alerts.alerts,
    actionableEmergencyIds,
    minimizedAlertIds
  )[0] || null;

  return (
    <CriticalEmergencyPopup
      alert={popupAlert}
      open={popupAlert !== null}
      acknowledging={
        popupAlert !== null &&
        alerts.pendingAcknowledgementIds.includes(popupAlert.id)
      }
      acknowledgmentError={
        popupAlert ? alerts.acknowledgementErrors[popupAlert.id] : undefined
      }
      onAcknowledge={(alertId) => void alerts.acknowledge(alertId)}
      onDismiss={() => {
        if (popupAlert) {
          setMinimizedAlertIds((current) =>
            current.includes(popupAlert.id) ? current : [...current, popupAlert.id]
          );
        }
      }}
    />
  );
}
