import { ConfigService } from '@nestjs/config';
import { OtpMailer } from './otp-mailer';

const mailer = (appEnv: string) => new OtpMailer({ get: () => appEnv } as unknown as ConfigService);

describe('OtpMailer', () => {
  const env = { ...process.env };
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    process.env.BREVO_API_KEY = 'key-1';
    process.env.EMAIL_FROM = 'codes@example.com';
    fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, status: 201 } as Response);
  });
  afterEach(() => {
    process.env = { ...env };
    jest.restoreAllMocks();
  });

  it('posts the code to the email service', async () => {
    expect(await mailer('production').send('a@example.com', '123456', 'REGISTER')).toBe(true);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init.headers['api-key']).toBe('key-1');
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ sender: { email: 'codes@example.com' }, to: [{ email: 'a@example.com' }] });
    expect(body.textContent).toContain('123456');
  });

  it('reports failure when the service rejects or cannot be reached', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 401 } as Response);
    expect(await mailer('production').send('a@example.com', '123456', 'REGISTER')).toBe(false);
    fetchMock.mockRejectedValue(new Error('offline'));
    expect(await mailer('production').send('a@example.com', '123456', 'REGISTER')).toBe(false);
  });

  it('works without a key only in local development, where the code is logged', async () => {
    delete process.env.BREVO_API_KEY;
    expect(mailer('production').available()).toBe(false);
    expect(mailer('local').available()).toBe(true);
    expect(await mailer('local').send('a@example.com', '123456', 'REGISTER')).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
