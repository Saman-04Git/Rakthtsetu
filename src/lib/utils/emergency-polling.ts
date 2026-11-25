export const EMERGENCY_POLL_INTERVAL_MS = 5000;

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException
    ? error.name === 'AbortError'
    : error instanceof Error && error.name === 'AbortError';
}

export class EmergencyPollingGuard {
  private activeEmergencyId: string | null;
  private activeController: AbortController | null = null;
  private pollingInProgress = false;

  constructor(emergencyId: string | null) {
    this.activeEmergencyId = emergencyId;
  }

  setActiveEmergencyId(emergencyId: string | null) {
    if (this.activeEmergencyId === emergencyId) return;

    this.activeEmergencyId = emergencyId;
    this.abortActiveRequest();
  }

  beginPoll(emergencyId: string): AbortController | null {
    if (this.pollingInProgress || this.activeEmergencyId !== emergencyId) {
      return null;
    }

    const controller = new AbortController();
    this.activeController = controller;
    this.pollingInProgress = true;
    return controller;
  }

  finishPoll(controller: AbortController) {
    if (this.activeController === controller) {
      this.activeController = null;
      this.pollingInProgress = false;
    }
  }

  isResponseCurrent(emergencyId: string): boolean {
    return this.activeEmergencyId === emergencyId;
  }

  abortActiveRequest() {
    this.activeController?.abort();
    this.activeController = null;
    this.pollingInProgress = false;
  }
}
