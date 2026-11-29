import mongoose from 'mongoose';
import { env } from '@/lib/config/env';
import { getMongoUriForEnvironment } from '@/lib/config/mongodb-test-uri';

interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
}

declare global {
  // eslint-disable-next-line no-var
  var mongooseCache: MongooseCache | undefined;
}

const cached: MongooseCache = global.mongooseCache || {
  conn: null,
  promise: null,
};

if (!global.mongooseCache) {
  global.mongooseCache = cached;
}

export async function connectToDatabase(): Promise<typeof mongoose> {
  const uri = getMongoUriForEnvironment({
    nodeEnv: env.NODE_ENV,
    mongodbUri: env.MONGODB_URI,
    mongodbTestUri: env.MONGODB_TEST_URI,
    mongodbDemoUri: env.MONGODB_DEMO_URI,
    demoMode: env.DEMO_MODE,
  });
  if (!uri) {
    throw new Error('MONGODB_TEST_URI is required before connecting in test mode.');
  }

  if (cached.conn) {
    return cached.conn;
  }

  if (!cached.promise) {
    const opts: mongoose.ConnectOptions = {
      bufferCommands: false,
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
    };

    cached.promise = mongoose
      .connect(uri, opts)
      .then((mongooseInstance) => {
        console.log('[MongoDB] Connected successfully');
        return mongooseInstance;
      });
  }

  try {
    cached.conn = await cached.promise;
  } catch (e) {
    cached.promise = null;
    throw e;
  }

  return cached.conn;
}
