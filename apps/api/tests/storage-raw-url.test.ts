import { describe, expect, it } from 'vitest';
import { CloudinaryStorageAdapter } from '../src/adapters/cloudinaryStorage.js';

describe('CloudinaryStorageAdapter.getPublicUrl', () => {
  const adapter = new CloudinaryStorageAdapter({
    cloudName: 'demo-cloud',
    apiKey: 'key',
    apiSecret: 'secret',
  });

  it('uses /auto/upload by default for backwards compatibility', () => {
    expect(adapter.getPublicUrl('avatars/u1')).toBe(
      'https://res.cloudinary.com/demo-cloud/auto/upload/avatars/u1',
    );
  });

  it('uses /raw/upload for raw workshop resource files', () => {
    expect(adapter.getPublicUrl('workshops/w1/resources/doc.pdf', 'raw')).toBe(
      'https://res.cloudinary.com/demo-cloud/raw/upload/workshops/w1/resources/doc.pdf',
    );
  });
});
