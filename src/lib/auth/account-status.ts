export type AccountVerificationStatus =
  | 'PENDING'
  | 'VERIFIED'
  | 'REJECTED'
  | 'SUSPENDED';

export function canMaintainSession(
  isActive: boolean,
  verificationStatus: AccountVerificationStatus
) {
  return (
    isActive &&
    verificationStatus !== 'REJECTED' &&
    verificationStatus !== 'SUSPENDED'
  );
}
