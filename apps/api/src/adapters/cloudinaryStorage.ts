import crypto from 'node:crypto';
import type {
  SignedUploadParams,
  SignedUploadTicket,
  StoragePort,
  StoredFile,
} from '../ports/storage.js';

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

    // Cloudinary signature: sorted params joined with & + apiSecret, SHA-1 hex.
    // `folder` is deliberately not sent: public_id already contains the path, and sending both
    // would store the file at folder/folder/name and break every saved link.
    const toSign = `public_id=${publicId}&timestamp=${timestamp}`;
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
        public_id: publicId,
        signature,
      },
      publicId,
      expiresAt: new Date((timestamp + 3600) * 1000).toISOString(),
    };
  }

  async delete(publicId: string, resourceType: 'image' | 'raw' | 'video' = 'image'): Promise<void> {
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

    const res = await fetch(
      `https://api.cloudinary.com/v1_1/${this.cfg.cloudName}/${resourceType}/destroy`,
      { method: 'POST', body, signal: AbortSignal.timeout(15_000) },
    );
    if (!res.ok) throw new Error(`Cloudinary delete failed: ${res.status}`);
  }

  async list(prefix: string): Promise<StoredFile[]> {
    const auth = Buffer.from(`${this.cfg.apiKey}:${this.cfg.apiSecret}`).toString('base64');
    const files: StoredFile[] = [];
    for (const resourceType of ['image', 'raw', 'video'] as const) {
      let cursor = '';
      do {
        const url = new URL(
          `https://api.cloudinary.com/v1_1/${this.cfg.cloudName}/resources/${resourceType}/upload`,
        );
        url.searchParams.set('prefix', prefix);
        url.searchParams.set('max_results', '500');
        if (cursor) url.searchParams.set('next_cursor', cursor);
        const res = await fetch(url, {
          headers: { Authorization: `Basic ${auth}` },
          signal: AbortSignal.timeout(20_000),
        });
        if (!res.ok) throw new Error(`Cloudinary list failed: ${res.status}`);
        const page = (await res.json()) as {
          resources?: Array<{ public_id: string; bytes?: number; created_at: string }>;
          next_cursor?: string;
        };
        for (const r of page.resources ?? []) {
          files.push({
            publicId: r.public_id,
            resourceType,
            bytes: r.bytes ?? 0,
            createdAt: new Date(r.created_at),
          });
        }
        cursor = page.next_cursor ?? '';
      } while (cursor);
    }
    return files;
  }

  getPublicUrl(publicId: string, resourceType: 'image' | 'raw' | 'auto' = 'auto'): string {
    return `https://res.cloudinary.com/${this.cfg.cloudName}/${resourceType}/upload/${publicId}`;
  }
}
