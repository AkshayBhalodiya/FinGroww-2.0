import { clientIp } from './client-ip';

describe('clientIp', () => {
  const env = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = env;
  });

  const req = { ip: '10.0.0.1', headers: { 'cf-connecting-ip': '203.0.113.7' } };

  it('uses the Cloudflare header in production', () => {
    process.env.NODE_ENV = 'production';
    expect(clientIp(req)).toBe('203.0.113.7');
    expect(clientIp({ ip: '10.0.0.1', headers: {} })).toBe('10.0.0.1');
  });

  it('ignores the header elsewhere', () => {
    process.env.NODE_ENV = 'test';
    expect(clientIp(req)).toBe('10.0.0.1');
  });
});
