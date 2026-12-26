import crypto from 'node:crypto';
import type {
  SignedUploadParams,
  SignedUploadTicket,
  StoragePort,
  StoredFile,
} from '../ports/storage.js';

export class MemoryStorageAdapter implements StoragePort {
  public readonly deleted: string[] = [];

  async createSignedUpload(params: SignedUploadParams): Promise<SignedUploadTicket> {
    const publicId = params.publicId ?? `${params.folder}/${crypto.randomUUID()}`;
    return {
      uploadUrl: `https://storage.local.test/upload/${publicId}`,
      method: 'POST',
      fields: { public_id: publicId, folder: params.folder },
      publicId,
      expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
    };
  }

  /** Test hook: files that `list` reports. */
  public files: StoredFile[] = [];

  async list(prefix: string): Promise<StoredFile[]> {
    return this.files.filter((f) => f.publicId.startsWith(prefix));
  }

  async delete(publicId: string): Promise<void> {
    this.files = this.files.filter((f) => f.publicId !== publicId);
    this.deleted.push(publicId);
  }

  getPublicUrl(publicId: string, _resourceType: 'image' | 'raw' | 'auto' = 'auto'): string {
    return `https://storage.local.test/${publicId}`;
  }
}
