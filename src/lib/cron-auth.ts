/** True when the request carries "Authorization: Bearer $CRON_SECRET". */
export function hasCronSecret(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  return Boolean(secret) && req.headers.get("authorization") === `Bearer ${secret}`;
}
