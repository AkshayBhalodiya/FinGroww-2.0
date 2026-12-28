/** Sends through Expo's push service. Returns tokens that are no longer registered, to be removed. */
export async function sendExpoPush(tokens: string[], title: string, body: string, post: typeof fetch = fetch): Promise<string[]> {
  if (tokens.length === 0) return [];
  const response = await post('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(tokens.map((to) => ({ to, title, body, sound: 'default' }))),
  });
  if (!response.ok) throw new Error(`Expo push failed with status ${response.status}`);
  const result = (await response.json()) as { data?: Array<{ status: string; details?: { error?: string } }> };
  return tokens.filter((_, i) => result.data?.[i]?.details?.error === 'DeviceNotRegistered');
}
