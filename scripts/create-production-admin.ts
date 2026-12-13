import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import {
  createProductionAdmin,
  ProductionAdminProvisioningError,
  validateProductionMongoUri,
} from '../src/lib/services/production-admin-provisioning.ts';

const PRODUCTION_URI_ENV = 'RAKHTSETU_PRODUCTION_MONGODB_URI';

class ProvisioningCliError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProvisioningCliError';
  }
}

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
    return Promise.reject(
      new ProvisioningCliError('Password entry requires an interactive terminal.')
    );
  }

  return new Promise((resolve, reject) => {
    const wasRaw = stdin.isRaw;
    let value = '';
    let invalidInput = false;
    let settled = false;
    let rawModeEnabled = false;

    const cleanup = () => {
      stdin.removeListener('data', onData);
      if (rawModeEnabled) {
        stdin.setRawMode(Boolean(wasRaw));
        rawModeEnabled = false;
      }
      stdin.pause();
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
          finish(new ProvisioningCliError('Password entry was cancelled.'));
          return;
        }
        if (byte === 10 || byte === 13) {
          if (invalidInput || value.length < 12 || value.length > 128) {
            finish(
              new ProvisioningCliError(
                'Password must be 12-128 printable ASCII characters.'
              )
            );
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
      rawModeEnabled = true;
      stdin.resume();
      stdin.on('data', onData);
    } catch {
      try {
        cleanup();
      } catch {
        // Preserve the safe terminal error without exposing any entered data.
      }
      reject(new ProvisioningCliError('Could not enable hidden password input.'));
    }
  });
}

async function run(): Promise<void> {
  if (!stdin.isTTY || !stdout.isTTY) {
    throw new ProvisioningCliError(
      'Production admin provisioning requires an interactive terminal.'
    );
  }

  const uri = process.env[PRODUCTION_URI_ENV];
  if (!uri) {
    throw new ProvisioningCliError(
      `${PRODUCTION_URI_ENV} must be supplied explicitly in the current terminal.`
    );
  }

  const target = validateProductionMongoUri(uri);
  let operationError: unknown;
  let createdEmail: string | undefined;

  try {
    try {
      await mongoose.connect(uri, {
        bufferCommands: false,
        autoCreate: false,
        autoIndex: false,
        maxPoolSize: 1,
        serverSelectionTimeoutMS: 10000,
        socketTimeoutMS: 45000,
      });
    } catch {
      throw new ProvisioningCliError(
        'Could not connect to the validated Atlas target. No credentials were displayed.'
      );
    }

    const database = mongoose.connection.db;
    if (!database || database.databaseName !== target.databaseName) {
      throw new ProvisioningCliError(
        'Connected database identity did not match the required production database.'
      );
    }

    stdout.write(
      `Verified production database: ${target.hostname}/${database.databaseName}\n`
    );

    const confirmationPhrase =
      `CREATE ADMIN IN ${target.databaseName} ON ${target.hostname}`;
    const confirmation = await promptLine(
      `Type "${confirmationPhrase}" to continue: `
    );
    if (confirmation !== confirmationPhrase) {
      throw new ProvisioningCliError(
        'Confirmation did not match; no account was created.'
      );
    }

    const name = await promptLine('Admin name: ');
    const email = await promptLine('Admin email: ');
    const phone = await promptLine('Admin phone number: ');
    const password = await promptHidden('Admin password (hidden): ');
    const passwordConfirmation = await promptHidden('Confirm password (hidden): ');

    const result = await createProductionAdmin({
      name,
      email,
      phone,
      password,
      passwordConfirmation,
    });
    createdEmail = result.email;
  } catch (error) {
    operationError = error;
  } finally {
    if (mongoose.connection.readyState !== 0) {
      try {
        await mongoose.disconnect();
      } catch {
        if (!operationError) {
          operationError = new ProvisioningCliError(
            'The admin was created, but MongoDB did not disconnect cleanly.'
          );
        }
      }
    }
  }

  if (operationError) throw operationError;
  stdout.write(
    `Production ADMIN account created for ${createdEmail}. Sign in through the existing production login page.\n`
  );
}

function getSafeErrorMessage(error: unknown): string {
  if (
    error instanceof ProvisioningCliError ||
    error instanceof ProductionAdminProvisioningError
  ) {
    return error.message;
  }
  return 'Provisioning failed. Sensitive connection and account details were withheld.';
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  run().catch((error: unknown) => {
    console.error(`[admin:create-production] ${getSafeErrorMessage(error)}`);
    process.exitCode = 1;
  });
}
