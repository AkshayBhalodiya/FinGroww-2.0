/**
 * The caller's address. In production the API sits behind Cloudflare and Render's proxy, so the socket
 * address is a proxy's; Cloudflare overwrites `cf-connecting-ip` with the real caller, so it cannot be faked
 * through that path. Outside production the header is ignored.
 */
export function clientIp(req: { ip?: string; headers?: Record<string, string | string[] | undefined> }): string | undefined {
  if (process.env.NODE_ENV === 'production') {
    const header = req.headers?.['cf-connecting-ip'];
    if (typeof header === 'string' && header.trim()) return header.trim();
  }
  return req.ip;
}
