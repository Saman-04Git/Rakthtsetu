import { NextRequest, NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db/mongodb';
import { User } from '@/models/User';
import { comparePasswords } from '@/lib/auth/password';
import { signAccessToken, signRefreshToken } from '@/lib/auth/jwt';
import { setAuthCookies } from '@/lib/auth/cookies';
import { loginSchema } from '@/lib/validations/auth.schema';
import { validateRequestBody } from '@/lib/validations/common';
import { canMaintainSession } from '@/lib/auth/account-status';
import {
  createRefreshFamily,
  revokeRefreshFamily,
} from '@/lib/auth/refresh-family';

export async function POST(req: NextRequest) {
  try {
    const validation = await validateRequestBody(req, loginSchema);
    if (!validation.success) return validation.response;

    const { email, password } = validation.data;
    const normalizedEmail = email.trim().toLowerCase();

    await connectToDatabase();

    const user = await User.findOne({ email: normalizedEmail }).select('+password');
    if (!user || !(await comparePasswords(password, user.password))) {
      return NextResponse.json(
        { success: false, message: 'Invalid email or password.' },
        { status: 401 }
      );
    }

    if (!canMaintainSession(user.isActive, user.verificationStatus)) {
      if (!user.isActive) {
        return NextResponse.json(
          { success: false, message: 'This account has been deactivated. Please contact support.' },
          { status: 403 }
        );
      }
      return NextResponse.json(
        { success: false, message: 'This account has been suspended or rejected. Please contact support.' },
        { status: 403 }
      );
    }

    // Update last login
    user.lastLoginAt = new Date();
    await user.save();

    // Sign tokens
    const refreshFamily = await createRefreshFamily(user._id, user.__v);
    const currentUser = await User.findById(user._id).select(
      '_id email name role isActive verificationStatus __v'
    );
    if (
      !currentUser ||
      !canMaintainSession(currentUser.isActive, currentUser.verificationStatus) ||
      currentUser.__v !== refreshFamily.accountVersion
    ) {
      await revokeRefreshFamily(refreshFamily.sessionId, user._id.toString());
      return NextResponse.json(
        { success: false, message: 'Account status changed during login. Please try again.' },
        { status: 403 }
      );
    }

    const accessToken = await signAccessToken({
      userId: currentUser._id.toString(),
      sessionId: refreshFamily.sessionId,
      email: currentUser.email,
      role: currentUser.role,
      name: currentUser.name,
      verificationStatus: currentUser.verificationStatus,
    });
    const refreshToken = await signRefreshToken({
      userId: currentUser._id.toString(),
      sessionId: refreshFamily.sessionId,
      jti: refreshFamily.jti,
      expiresAt: refreshFamily.expiresAt,
    });

    await setAuthCookies(accessToken, refreshToken, refreshFamily.expiresAt);

    return NextResponse.json({
      success: true,
      data: {
        user: {
          id: user._id,
          email: user.email,
          name: user.name,
          role: user.role,
          phone: user.phone,
          verificationStatus: user.verificationStatus,
        },
      },
    });
  } catch (error) {
    console.error('[Login] Error:', error);
    return NextResponse.json(
      { success: false, message: 'Internal server error' },
      { status: 500 }
    );
  }
}
