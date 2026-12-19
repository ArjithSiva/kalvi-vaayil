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

export interface StoragePort {
  createSignedUpload(params: SignedUploadParams): Promise<SignedUploadTicket>;
  delete(publicId: string, resourceType?: 'image' | 'raw'): Promise<void>;
  getPublicUrl(publicId: string, resourceType?: 'image' | 'raw' | 'auto'): string;
}
