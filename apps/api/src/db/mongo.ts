import mongoose from 'mongoose';
import type { AppConfig } from '../config/env.js';
import type { Logger } from '../lib/logger.js';

export async function connectMongo(config: AppConfig, logger: Logger): Promise<void> {
  mongoose.set('strictQuery', true);
  await mongoose.connect(config.MONGODB_URI, {
    dbName: config.MONGODB_DB_NAME,
    autoIndex: config.NODE_ENV !== 'production',
    maxPoolSize: 20,
    serverSelectionTimeoutMS: config.MONGO_SERVER_SELECTION_TIMEOUT_MS,
    connectTimeoutMS: 10000,
    family: config.MONGO_IP_FAMILY,
  });

  const connectedDb = mongoose.connection.db?.databaseName;
  if (connectedDb !== config.MONGODB_DB_NAME) {
    await mongoose.disconnect();
    throw new Error(
      `Connected to unexpected database "${connectedDb}", expected "${config.MONGODB_DB_NAME}"`,
    );
  }

  logger.info({ dbName: connectedDb }, 'Connected to MongoDB');
}

export async function pingMongo(): Promise<boolean> {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    return false;
  }
  try {
    await mongoose.connection.db.admin().ping();
    return true;
  } catch {
    return false;
  }
}

export async function disconnectMongo(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
