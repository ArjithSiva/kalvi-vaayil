export interface SignedUploadParams {
  folder: string;
  publicId?: string;
  maxBytes?: number;
  resourceType?: 'image' | 'raw' | 'auto';
}

export interface SignedUploadTicket {
  uploadUrl: string;
  method: 'POST';
  fields: Record<string, string>;
  publicId: string;
  expiresAt: string;
}

export interface StoredFile {
  publicId: string;
  resourceType: 'image' | 'raw' | 'video';
  bytes: number;
  createdAt: Date;
}

export interface StoragePort {
  /** Every stored file under a folder prefix such as `workshops/`. */
  list(prefix: string): Promise<StoredFile[]>;
  createSignedUpload(params: SignedUploadParams): Promise<SignedUploadTicket>;
  delete(publicId: string, resourceType?: 'image' | 'raw' | 'video'): Promise<void>;
  getPublicUrl(publicId: string, resourceType?: 'image' | 'raw' | 'auto'): string;
}
