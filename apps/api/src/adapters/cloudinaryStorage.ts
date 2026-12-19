import crypto from 'node:crypto';
import type { SignedUploadParams, SignedUploadTicket, StoragePort } from '../ports/storage.js';

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export class CloudinaryStorageAdapter implements StoragePort {
  constructor(private readonly cfg: CloudinaryConfig) {}

  async createSignedUpload(params: SignedUploadParams): Promise<SignedUploadTicket> {
    const timestamp = Math.floor(Date.now() / 1000);
    const publicId = params.publicId ?? `${params.folder}/${crypto.randomUUID()}`;
    const resourceType = params.resourceType ?? 'auto';

    // Cloudinary signature: sorted params joined with & + apiSecret, SHA-1 hex
    const toSign = `folder=${params.folder}&public_id=${publicId}&timestamp=${timestamp}`;
    const signature = crypto
      .createHash('sha1')
      .update(`${toSign}${this.cfg.apiSecret}`)
      .digest('hex');

    return {
      uploadUrl: `https://api.cloudinary.com/v1_1/${this.cfg.cloudName}/${resourceType}/upload`,
      method: 'POST',
      fields: {
        api_key: this.cfg.apiKey,
        timestamp: String(timestamp),
        folder: params.folder,
        public_id: publicId,
        signature,
      },
      publicId,
      expiresAt: new Date((timestamp + 3600) * 1000).toISOString(),
    };
  }

  async delete(publicId: string, resourceType: 'image' | 'raw' = 'image'): Promise<void> {
    const timestamp = Math.floor(Date.now() / 1000);
    const toSign = `public_id=${publicId}&timestamp=${timestamp}`;
    const signature = crypto
      .createHash('sha1')
      .update(`${toSign}${this.cfg.apiSecret}`)
      .digest('hex');

    const body = new URLSearchParams({
      public_id: publicId,
      api_key: this.cfg.apiKey,
      timestamp: String(timestamp),
      signature,
    });

    await fetch(`https://api.cloudinary.com/v1_1/${this.cfg.cloudName}/${resourceType}/destroy`, {
      method: 'POST',
      body,
    });
  }

  getPublicUrl(publicId: string, resourceType: 'image' | 'raw' | 'auto' = 'auto'): string {
    return `https://res.cloudinary.com/${this.cfg.cloudName}/${resourceType}/upload/${publicId}`;
  }
}
