import crypto from 'node:crypto';
import type { SignedUploadParams, SignedUploadTicket, StoragePort } from '../ports/storage.js';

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

  async delete(publicId: string): Promise<void> {
    this.deleted.push(publicId);
  }

  getPublicUrl(publicId: string, _resourceType: 'image' | 'raw' | 'auto' = 'auto'): string {
    return `https://storage.local.test/${publicId}`;
  }
}
