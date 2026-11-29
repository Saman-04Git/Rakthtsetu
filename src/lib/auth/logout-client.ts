export interface LogoutResult {
  success: boolean;
  message?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export async function requestLogout(
  fetcher: typeof fetch = fetch
): Promise<LogoutResult> {
  let response: Response;
  try {
    response = await fetcher('/api/auth/logout', { method: 'POST' });
  } catch {
    return {
      success: false,
      message: 'Unable to confirm sign out. Please retry.',
    };
  }

  try {
    const payload: unknown = await response.json();
    const message =
      isRecord(payload) && typeof payload.message === 'string'
        ? payload.message
        : undefined;

    if (!response.ok || !isRecord(payload) || payload.success !== true) {
      return {
        success: false,
        message: message || 'Unable to securely sign out. Please retry.',
      };
    }

    return { success: true };
  } catch {
    return {
      success: false,
      message: 'Unable to confirm sign out. Please retry.',
    };
  }
}
