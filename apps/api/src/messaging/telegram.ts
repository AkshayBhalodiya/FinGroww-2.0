/** Minimal Telegram Bot API client. The token never appears in thrown messages. */
export class TelegramBot {
  constructor(
    private readonly token: string,
    private readonly post: typeof fetch = fetch,
  ) {}

  private async call<T>(method: string, payload: object): Promise<T> {
    const response = await this.post(`https://api.telegram.org/bot${this.token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = (await response.json()) as { ok: boolean; result: T; description?: string };
    if (!body.ok) throw new Error(`Telegram ${method} failed: ${body.description ?? response.status}`);
    return body.result;
  }

  async username(): Promise<string> {
    return (await this.call<{ username: string }>('getMe', {})).username;
  }

  async send(chatId: string, text: string): Promise<void> {
    await this.call('sendMessage', { chat_id: chatId, text });
  }

  updates(offset: number) {
    return this.call<Array<{ update_id: number; message?: { text?: string; chat: { id: number } } }>>('getUpdates', { offset, timeout: 0 });
  }
}
