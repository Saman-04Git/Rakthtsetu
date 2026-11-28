'use client';

import { useMemo } from 'react';
import { createEmergencyAlertApi, getEmergencyAlertSessionKey } from '@/lib/alerts/api';
import { EmergencyAlertExperience } from '@/components/alerts/EmergencyAlertExperience';
import { useEmergencyAlerts } from '@/lib/alerts/use-emergency-alerts';
import type { IUser, UserRole } from '@/types';

export function DashboardEmergencyAlerts({ user }: { user: IUser }) {
  const sessionKey = getEmergencyAlertSessionKey(user._id, user.role);
  return (
    <EmergencyAlertSession
      key={sessionKey}
      userId={user._id}
      role={user.role}
    />
  );
}

function EmergencyAlertSession({
  userId,
  role,
}: {
  userId: string;
  role: UserRole;
}) {
  const api = useMemo(() => createEmergencyAlertApi(userId, role), [userId, role]);
  const alerts = useEmergencyAlerts(api);

  return (
    <EmergencyAlertExperience
      state={alerts}
      onRetry={() => void alerts.refresh()}
      onRetryHistory={() => void alerts.refreshHistory()}
      onAcknowledge={(alertId) => void alerts.acknowledge(alertId)}
      onRetryAcknowledgement={(alertId) => void alerts.retryAcknowledgement(alertId)}
    />
  );
}
