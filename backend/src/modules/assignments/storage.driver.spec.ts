import { b2Missing } from './storage.driver';

describe('b2Missing', () => {
  const full = { B2_ENDPOINT: 'https://s3.us-west-004.backblazeb2.com', B2_REGION: 'us-west-004', B2_BUCKET: 'b', B2_KEY_ID: 'id', B2_APP_KEY: 'key' };
  it('accepts a complete set', () => expect(b2Missing(full)).toEqual([]));
  it('names every missing setting', () => expect(b2Missing({ ...full, B2_BUCKET: '', B2_APP_KEY: undefined })).toEqual(['B2_BUCKET', 'B2_APP_KEY']));
  it('treats spaces as empty', () => expect(b2Missing({ ...full, B2_KEY_ID: '   ' })).toEqual(['B2_KEY_ID']));
});
