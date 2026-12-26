import type { AppConfig } from '../../config/env.js';
import type { Logger } from '../../lib/logger.js';
import { tryAcquireLease } from '../../platform/schedulerLease.js';
import type { StoragePort, StoredFile } from '../../ports/storage.js';
import { AssignmentSubmissionModel, ResourceModel } from '../resources/schema.js';
import { UserModel } from '../users/schema.js';
import { tracked } from './serviceStatus.js';

export const RETENTION_DAYS = 30;
/** Only folders this app writes to; anything else in the same Cloudinary account is never touched. */
export const APP_PREFIXES = ['workshops/', 'avatars/'];

export type CleanupMode = 'orphans' | 'expired';

export interface CleanupReport {
  dryRun: boolean;
  mode: CleanupMode;
  retentionDays: number;
  scanned: number;
  totalBytes: number;
  expired: number;
  expiredBytes: number;
  deleted: number;
  failed: number;
}

/** Scheduled cleanup is strictly opt-in and only runs on Cloudinary storage. */
export function shouldStartStorageCleanup(
  config: Pick<AppConfig, 'STORAGE_AUTO_CLEANUP'>,
  isCloudinary: boolean,
): boolean {
  return config.STORAGE_AUTO_CLEANUP === 'true' && isCloudinary;
}

async function getReferencedPublicIds(): Promise<Set<string>> {
  const [resources, submissions, users] = await Promise.all([
    ResourceModel.find({ deletedAt: null, filePublicId: { $ne: null } })
      .select('filePublicId')
      .lean(),
    AssignmentSubmissionModel.find({ filePublicId: { $ne: null } })
      .select('filePublicId')
      .lean(),
    UserModel.find({ avatarPublicId: { $ne: null } })
      .select('avatarPublicId')
      .lean(),
  ]);
  const active = new Set<string>();
  for (const r of resources) if (r.filePublicId) active.add(r.filePublicId);
  for (const s of submissions) if (s.filePublicId) active.add(s.filePublicId);
  for (const u of users) if (u.avatarPublicId) active.add(u.avatarPublicId);
  return active;
}

export async function cleanupStorage(
  storage: StoragePort,
  {
    dryRun,
    mode = 'orphans',
    now = Date.now(),
  }: { dryRun: boolean; mode?: CleanupMode; now?: number },
): Promise<CleanupReport> {
  const files: StoredFile[] = [];
  for (const prefix of APP_PREFIXES) {
    files.push(...(await tracked('storage', () => storage.list(prefix))));
  }

  let candidates: StoredFile[];
  if (mode === 'expired') {
    const cutoff = now - RETENTION_DAYS * 86_400_000;
    candidates = files.filter((f) => f.createdAt.getTime() < cutoff);
  } else {
    const referenced = await getReferencedPublicIds();
    candidates = files.filter((f) => !referenced.has(f.publicId));
  }

  const report: CleanupReport = {
    dryRun,
    mode,
    retentionDays: RETENTION_DAYS,
    scanned: files.length,
    totalBytes: files.reduce((sum, f) => sum + f.bytes, 0),
    expired: candidates.length,
    expiredBytes: candidates.reduce((sum, f) => sum + f.bytes, 0),
    deleted: 0,
    failed: 0,
  };
  if (dryRun) return report;

  const removed: string[] = [];
  for (const file of candidates) {
    try {
      await storage.delete(file.publicId, file.resourceType);
      removed.push(file.publicId);
    } catch {
      report.failed += 1;
    }
  }
  report.deleted = removed.length;

  // Only the explicit expired purge clears active DB references; orphan cleanup only deletes unreferenced blobs.
  if (mode === 'expired' && removed.length) {
    const match = { filePublicId: { $in: removed } };
    await ResourceModel.updateMany(match, {
      $set: { deletedAt: new Date(now), filePublicId: null },
    });
    await AssignmentSubmissionModel.updateMany(match, { $set: { filePublicId: null } });
    await UserModel.updateMany(
      { avatarPublicId: { $in: removed } },
      { $set: { avatarPublicId: null } },
    );
  }
  return report;
}

/** Runs orphan-only cleanup once a day; the lease stops several instances from doing it together. */
export function startStorageCleanupSchedule(storage: StoragePort, logger: Logger): () => void {
  const owner = `cleanup-${process.pid}-${Date.now()}`;
  const tick = async () => {
    try {
      if (!(await tryAcquireLease('storage-cleanup', owner, 23 * 3_600_000))) return;
      const report = await cleanupStorage(storage, { dryRun: false, mode: 'orphans' });
      logger.info(report, 'Storage cleanup finished');
    } catch (err) {
      logger.error(
        { err: err instanceof Error ? err.message : String(err) },
        'Storage cleanup failed',
      );
    }
  };
  const first = setTimeout(() => void tick(), 5 * 60_000);
  const hourly = setInterval(() => void tick(), 3_600_000);
  first.unref();
  hourly.unref();
  return () => {
    clearTimeout(first);
    clearInterval(hourly);
  };
}
