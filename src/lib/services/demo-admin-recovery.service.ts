import mongoose, { type ClientSession } from 'mongoose';
import { assertDemoAdminRecoveryServiceDatabase, DEMO_ADMIN_EMAIL } from '../config/demo-admin-recovery';
import { env } from '../config/env';
import { hashPassword } from '../auth/password';
import { RefreshFamily } from '../../models/RefreshFamily';
import { User } from '../../models/User';

export type DemoAdminRecoveryAction = 'CREATE' | 'RESET';

export interface DemoAdminRecoveryPlan {
  action: DemoAdminRecoveryAction;
}

export interface DemoAdminRecoveryResult extends DemoAdminRecoveryPlan {
  userId: string;
  email: typeof DEMO_ADMIN_EMAIL;
}

interface RecoveryCandidate {
  action: DemoAdminRecoveryAction;
  userId?: mongoose.Types.ObjectId;
  accountVersion?: number;
}

function assertConnectedRecoveryDatabase(): void {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    throw new Error('Admin recovery requires an established MongoDB connection.');
  }
  assertDemoAdminRecoveryServiceDatabase({
    nodeEnv: env.NODE_ENV,
    databaseName: mongoose.connection.db.databaseName,
  });
}

async function findRecoveryCandidate(
  session?: ClientSession
): Promise<RecoveryCandidate> {
  const adminsQuery = User.find({ role: 'ADMIN' })
    .select('_id email isActive verificationStatus __v');
  if (session) adminsQuery.session(session);
  const admins = await adminsQuery.lean();

  if (admins.length === 0) {
    const targetQuery = User.findOne({ email: DEMO_ADMIN_EMAIL }).select('_id role');
    if (session) targetQuery.session(session);
    if (await targetQuery.lean()) {
      throw new Error('The intended demo admin email belongs to a non-admin account; no changes were made.');
    }
    return { action: 'CREATE' };
  }

  if (admins.length !== 1 || admins[0].email.toLowerCase() !== DEMO_ADMIN_EMAIL) {
    throw new Error('Existing admin accounts require manual review; no changes were made.');
  }

  const admin = admins[0];
  if (admin.isActive === false || admin.verificationStatus !== 'VERIFIED') {
    throw new Error('The intended admin account is not active and verified; no changes were made.');
  }

  return {
    action: 'RESET',
    userId: admin._id,
    accountVersion: admin.__v,
  };
}

export async function inspectDemoAdminRecoveryPlan(): Promise<DemoAdminRecoveryPlan> {
  assertConnectedRecoveryDatabase();
  const candidate = await findRecoveryCandidate();
  return { action: candidate.action };
}

export async function recoverDemoAdminAccount(
  expectedAction: DemoAdminRecoveryAction,
  password: string
): Promise<DemoAdminRecoveryResult> {
  assertConnectedRecoveryDatabase();
  if (password.length < 12 || password.length > 128) {
    throw new Error('The new password must be between 12 and 128 characters.');
  }

  const hashedPassword = await hashPassword(password);
  const session = await mongoose.startSession();
  let result: DemoAdminRecoveryResult | undefined;

  try {
    await session.withTransaction(async () => {
      assertConnectedRecoveryDatabase();
      const candidate = await findRecoveryCandidate(session);
      if (candidate.action !== expectedAction) {
        throw new Error('The admin account state changed after confirmation; no changes were made.');
      }

      if (candidate.action === 'RESET') {
        if (!candidate.userId || candidate.accountVersion === undefined) {
          throw new Error('The admin account could not be verified; no changes were made.');
        }

        const updatedAdmin = await User.findOneAndUpdate(
          {
            _id: candidate.userId,
            email: DEMO_ADMIN_EMAIL,
            role: 'ADMIN',
            isActive: { $ne: false },
            verificationStatus: 'VERIFIED',
            __v: candidate.accountVersion,
          },
          {
            $set: { password: hashedPassword },
            $inc: { __v: 1 },
          },
          { returnDocument: 'after', runValidators: true, session }
        ).select('_id');

        if (!updatedAdmin) {
          throw new Error('The admin account changed concurrently; no changes were made.');
        }

        await RefreshFamily.updateMany(
          { userId: updatedAdmin._id, revokedAt: null },
          { $set: { revokedAt: new Date() } },
          { session }
        );

        result = {
          action: 'RESET',
          userId: updatedAdmin._id.toString(),
          email: DEMO_ADMIN_EMAIL,
        };
        return;
      }

      const [createdAdmin] = await User.create(
        [
          {
            email: DEMO_ADMIN_EMAIL,
            password: hashedPassword,
            name: 'Demo Administrator',
            phone: '0000000000',
            role: 'ADMIN',
            verificationStatus: 'VERIFIED',
            isActive: true,
          },
        ],
        { session }
      );

      result = {
        action: 'CREATE',
        userId: createdAdmin._id.toString(),
        email: DEMO_ADMIN_EMAIL,
      };
    });
  } finally {
    await session.endSession();
  }

  if (!result) {
    throw new Error('Admin recovery transaction did not complete.');
  }
  return result;
}
