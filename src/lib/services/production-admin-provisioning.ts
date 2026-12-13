import { z } from 'zod';
import { hashPassword } from '@/lib/auth/password';
import { User } from '@/models/User';

export const PRODUCTION_ADMIN_DATABASE_NAME = 'rakhtsetu_prod';
export const PRODUCTION_ADMIN_ATLAS_HOST =
  'rakhtsetu.nh4g1nv.mongodb.net';

export class ProductionAdminProvisioningError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProductionAdminProvisioningError';
  }
}

export function validateProductionMongoUri(value: string): {
  hostname: typeof PRODUCTION_ADMIN_ATLAS_HOST;
  databaseName: typeof PRODUCTION_ADMIN_DATABASE_NAME;
} {
  let uri: URL;
  try {
    if (!value || value !== value.trim()) throw new Error();
    uri = new URL(value);
  } catch {
    throw new ProductionAdminProvisioningError(
      'The production MongoDB URI is invalid.'
    );
  }

  const queryOptions = [...uri.searchParams.entries()];
  const hasOption = (name: string) =>
    queryOptions.some(([key]) => key.toLowerCase() === name.toLowerCase());
  const hasOptionValue = (name: string, value: string) =>
    queryOptions.some(
      ([key, optionValue]) =>
        key.toLowerCase() === name.toLowerCase() &&
        optionValue.toLowerCase() === value.toLowerCase()
    );

  if (
    uri.protocol !== 'mongodb+srv:' ||
    uri.hostname.toLowerCase() !== PRODUCTION_ADMIN_ATLAS_HOST ||
    uri.port ||
    uri.pathname !== `/${PRODUCTION_ADMIN_DATABASE_NAME}` ||
    uri.hash ||
    !uri.username ||
    !uri.password ||
    hasOption('srvServiceName') ||
    hasOptionValue('tls', 'false') ||
    hasOptionValue('ssl', 'false') ||
    hasOptionValue('directConnection', 'true') ||
    hasOptionValue('tlsInsecure', 'true') ||
    hasOptionValue('tlsAllowInvalidCertificates', 'true') ||
    hasOptionValue('tlsAllowInvalidHostnames', 'true') ||
    hasOptionValue('sslValidate', 'false')
  ) {
    throw new ProductionAdminProvisioningError(
      `The URI must use the expected Atlas host and the ${PRODUCTION_ADMIN_DATABASE_NAME} database.`
    );
  }

  return {
    hostname: PRODUCTION_ADMIN_ATLAS_HOST,
    databaseName: PRODUCTION_ADMIN_DATABASE_NAME,
  };
}

const adminInputSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Name must be at least 2 characters.')
      .max(100, 'Name must be at most 100 characters.'),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email('Enter a valid email address.')
      .max(254, 'Email must be at most 254 characters.'),
    phone: z
      .string()
      .trim()
      .refine(
        (value) =>
          /^\+?[0-9][0-9\s()-]*$/.test(value) &&
          value.replace(/\D/g, '').length >= 10 &&
          value.replace(/\D/g, '').length <= 15,
        'Enter a phone number containing 10-15 digits.'
      ),
    password: z
      .string()
      .min(12, 'Password must be at least 12 characters.')
      .max(128, 'Password must be at most 128 characters.')
      .regex(
        /^[\x20-\x7E]+$/,
        'Password must contain printable ASCII characters only.'
      ),
    passwordConfirmation: z.string(),
  })
  .strict()
  .superRefine((data, context) => {
    if (data.password !== data.passwordConfirmation) {
      context.addIssue({
        code: 'custom',
        path: ['passwordConfirmation'],
        message: 'Passwords do not match.',
      });
    }
  });

export interface ProductionAdminAccount {
  email: string;
  password: string;
  name: string;
  phone: string;
  role: 'ADMIN';
  isActive: true;
  verificationStatus: 'VERIFIED';
}

export interface ProductionAdminDependencies {
  findUserByEmail(email: string): Promise<boolean>;
  createUser(account: ProductionAdminAccount): Promise<unknown>;
  hashPassword(password: string): Promise<string>;
}

const defaultDependencies: ProductionAdminDependencies = {
  async findUserByEmail(email) {
    return Boolean(await User.exists({ email }));
  },
  async createUser(account) {
    return User.create(account);
  },
  hashPassword,
};

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000
  );
}

export async function createProductionAdmin(
  input: {
    name: string;
    email: string;
    phone: string;
    password: string;
    passwordConfirmation: string;
  },
  dependencies: ProductionAdminDependencies = defaultDependencies
): Promise<{ email: string }> {
  const parsed = adminInputSchema.safeParse(input);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join(' ');
    throw new ProductionAdminProvisioningError(
      `Admin details are invalid. ${details}`
    );
  }

  const { name, email, phone, password } = parsed.data;
  const details = { name, email, phone };
  let alreadyExists: boolean;
  try {
    alreadyExists = await dependencies.findUserByEmail(details.email);
  } catch {
    throw new ProductionAdminProvisioningError(
      'Could not check the email address. No account was created.'
    );
  }

  if (alreadyExists) {
    throw new ProductionAdminProvisioningError(
      'An account with this email already exists. No account was changed.'
    );
  }

  let hashedPassword: string;
  try {
    hashedPassword = await dependencies.hashPassword(password);
  } catch {
    throw new ProductionAdminProvisioningError(
      'Password hashing failed. No account was created.'
    );
  }

  try {
    await dependencies.createUser({
      ...details,
      password: hashedPassword,
      role: 'ADMIN',
      isActive: true,
      verificationStatus: 'VERIFIED',
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new ProductionAdminProvisioningError(
        'An account with this email already exists. No account was changed.'
      );
    }
    throw new ProductionAdminProvisioningError(
      'Admin account creation failed. Existing accounts were not modified.'
    );
  }

  return { email: details.email };
}
