import { loadEnvConfig } from '@next/env';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import mongoose from 'mongoose';

const CONFIRMATION_PREFIX = 'RECOVER';

async function promptLine(question: string): Promise<string> {
  const readline = createInterface({ input: stdin, output: stdout });
  try {
    return await readline.question(question);
  } finally {
    readline.close();
  }
}

function promptHidden(question: string): Promise<string> {
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
    return Promise.reject(new Error('Password entry requires an interactive local terminal.'));
  }

  return new Promise((resolve, reject) => {
    const wasRaw = stdin.isRaw;
    let value = '';
    let invalidInput = false;
    let settled = false;

    const cleanup = () => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(Boolean(wasRaw));
      stdout.write('\n');
    };

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve(value);
    };

    const onData = (chunk: Buffer | string) => {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
      for (const byte of bytes) {
        if (byte === 3 || byte === 4) {
          finish(new Error('Recovery cancelled by operator.'));
          return;
        }
        if (byte === 10 || byte === 13) {
          if (invalidInput || value.length < 12 || value.length > 128) {
            finish(new Error('Password must contain 12-128 printable ASCII characters.'));
          } else {
            finish();
          }
          return;
        }
        if (byte === 8 || byte === 127) {
          value = value.slice(0, -1);
          continue;
        }
        if (byte < 32 || byte > 126) {
          invalidInput = true;
          continue;
        }
        if (value.length < 129) value += String.fromCharCode(byte);
        else invalidInput = true;
      }
    };

    stdout.write(question);
    try {
      stdin.setRawMode(true);
      stdin.resume();
      stdin.on('data', onData);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

async function run(): Promise<void> {
  if (!stdin.isTTY || !stdout.isTTY) {
    throw new Error('Admin recovery requires an interactive local terminal.');
  }

  loadEnvConfig(process.cwd(), true);

  const [{ env }, recoveryConfig] = await Promise.all([
    import('../src/lib/config/env.ts'),
    import('../src/lib/config/demo-admin-recovery.ts'),
  ]);
  recoveryConfig.assertDemoAdminRecoveryEnvironment({
    nodeEnv: env.NODE_ENV,
    demoMode: env.DEMO_MODE,
    mongodbDemoUri: env.MONGODB_DEMO_URI,
    mongodbUri: env.MONGODB_URI,
    mongodbTestUri: env.MONGODB_TEST_URI,
    interactive: stdin.isTTY && stdout.isTTY,
  });

  const authorizationPhrase =
    `${CONFIRMATION_PREFIX} ${recoveryConfig.DEMO_ADMIN_EMAIL} on ${recoveryConfig.MONGODB_DEMO_DATABASE_NAME}`;
  const authorization = await promptLine(
    `This tool can only recover the local demo admin. Type "${authorizationPhrase}" to continue: `
  );
  if (authorization !== authorizationPhrase) {
    throw new Error('Authorization phrase did not match; no database was accessed.');
  }

  const { connectToDatabase } = await import('../src/lib/db/mongodb.ts');
  const { inspectDemoAdminRecoveryPlan, recoverDemoAdminAccount } =
    await import('../src/lib/services/demo-admin-recovery.service.ts');

  try {
    await connectToDatabase();
    const hello = await mongoose.connection.db?.admin().command({ hello: 1 });
    recoveryConfig.assertDemoAdminRecoveryReplicaSet({
      databaseName: mongoose.connection.db?.databaseName,
      replicaSetName: hello?.setName,
      member: hello?.me,
      hosts: hello?.hosts,
      isWritablePrimary: hello?.isWritablePrimary,
    });

    const plan = await inspectDemoAdminRecoveryPlan();
    const actionPhrase = `${plan.action} ${recoveryConfig.DEMO_ADMIN_EMAIL}`;
    stdout.write(
      plan.action === 'CREATE'
        ? 'No admin exists; one verified demo admin can be created.\n'
        : 'The existing verified demo admin will have its password reset.\n'
    );
    const confirmation = await promptLine(
      `Type "${actionPhrase}" to authorize this change: `
    );
    if (confirmation !== actionPhrase) {
      throw new Error('Recovery confirmation did not match; no changes were made.');
    }

    const password = await promptHidden('New password (12-128 printable ASCII characters): ');
    const confirmationPassword = await promptHidden('Confirm new password: ');
    if (password !== confirmationPassword) {
      throw new Error('Passwords do not match; no changes were made.');
    }

    const outcome = await recoverDemoAdminAccount(plan.action, password);
    stdout.write(
      `Recovery complete: ${outcome.action.toLowerCase()} succeeded for ${outcome.email} (user ID ${outcome.userId}). Sign in through the normal login page.\n`
    );
  } finally {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  }
}

run().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Admin recovery failed.';
  console.error(`[demo-admin-recovery] ${message}`);
  process.exitCode = 1;
});
