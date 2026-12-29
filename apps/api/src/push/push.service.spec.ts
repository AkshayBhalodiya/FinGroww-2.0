import { isPushEndpoint } from './push.service';

describe('isPushEndpoint', () => {
  it('accepts browser push services only', () => {
    expect(isPushEndpoint('https://fcm.googleapis.com/fcm/send/abc')).toBe(true);
    expect(isPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/abc')).toBe(true);
    expect(isPushEndpoint('https://web.push.apple.com/abc')).toBe(true);
    expect(isPushEndpoint('http://fcm.googleapis.com/abc')).toBe(false);
    expect(isPushEndpoint('https://localhost/abc')).toBe(false);
    expect(isPushEndpoint('https://fcm.googleapis.com.evil.test/abc')).toBe(false);
    expect(isPushEndpoint('not a url')).toBe(false);
  });
});
