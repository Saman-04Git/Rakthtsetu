import { NextRequest, NextResponse } from 'next/server';
import { verifyAccessToken, UserTokenPayload, UserRole } from './jwt';
import { COOKIE_NAMES } from './cookies';
import { connectToDatabase } from '@/lib/db/mongodb';
import { User } from '@/models/User';
import { canMaintainSession } from '@/lib/auth/account-status';
import {
  isRefreshFamilyActive,
  revokeRefreshFamily,
  revokeUserRefreshFamilies,
} from '@/lib/auth/refresh-family';

export interface AuthenticatedContext {
  user: UserTokenPayload;
  params: Record<string, string | string[]>;
}

export type AuthenticatedHandler = (
  req: NextRequest,
  context: AuthenticatedContext
) => Promise<NextResponse> | NextResponse;

interface AuthOptions {
  roles?: UserRole[];
  /** If true, rejects PENDING/SUSPENDED/REJECTED accounts (default: false - PENDING allowed through) */
  requireVerified?: boolean;
}

export function withAuth(
  handler: AuthenticatedHandler,
  options: AuthOptions = {}
) {
  return async (
    req: NextRequest,
    { params }: { params: Promise<Record<string, string | string[]>> }
  ) => {
    try {
      const token =
        req.cookies.get(COOKIE_NAMES.ACCESS_TOKEN)?.value ||
        req.headers.get('authorization')?.replace(/^Bearer\s+/, '');

      if (!token) {
        return NextResponse.json(
          { success: false, message: 'Authentication required.' },
          { status: 401 }
        );
      }

      const decoded = await verifyAccessToken(token);
      if (!decoded) {
        return NextResponse.json(
          { success: false, message: 'Invalid or expired token.' },
          { status: 401 }
        );
      }

      await connectToDatabase();
      const currentUser = await User.findById(decoded.userId).select(
        '_id email name role isActive verificationStatus __v'
      );
      if (!currentUser) {
        return NextResponse.json(
          { success: false, message: 'Account not found or has been deactivated.' },
          { status: 403 }
        );
      }

      if (!canMaintainSession(currentUser.isActive, currentUser.verificationStatus)) {
        await revokeUserRefreshFamilies(currentUser._id);
        return NextResponse.json(
          { success: false, message: 'Account has been suspended, rejected, or deactivated.' },
          { status: 403 }
        );
      }

      if (!await isRefreshFamilyActive(
        decoded.sessionId,
        currentUser._id.toString(),
        currentUser.__v
      )) {
        await revokeRefreshFamily(decoded.sessionId, currentUser._id.toString());
        return NextResponse.json(
          { success: false, message: 'Session is invalid or has been revoked.' },
          { status: 401 }
        );
      }

      // Routes that explicitly require full verification
      if (options.requireVerified && currentUser.verificationStatus !== 'VERIFIED') {
        return NextResponse.json(
          { success: false, message: 'Account verification is required for this operation.' },
          { status: 403 }
        );
      }

      if (options.roles && options.roles.length > 0) {
        if (!options.roles.includes(currentUser.role)) {
          return NextResponse.json(
            {
              success: false,
              message: `Forbidden: requires role [${options.roles.join(', ')}]`,
            },
            { status: 403 }
          );
        }
      }

      const resolvedParams = await params;

      return await handler(req, {
        user: {
          ...decoded,
          userId: currentUser._id.toString(),
          email: currentUser.email,
          name: currentUser.name,
          role: currentUser.role,
          verificationStatus: currentUser.verificationStatus,
        },
        params: resolvedParams,
      });
    } catch (error) {
      console.error('[withAuth] Error:', error);
      return NextResponse.json(
        { success: false, message: 'Internal authorization error' },
        { status: 500 }
      );
    }
  };
}
