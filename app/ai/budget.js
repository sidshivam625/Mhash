// Cost and abuse guard for every external AI call: a daily ceiling and a per-address rate. In memory by design:
// it protects spend, it is not evidence. A restart resets it.
export class AiUnavailableError extends Error {
  constructor(reason, message = 'AI assistance is unavailable right now. The evidence is still shown without it.') {
    super(message);
    this.name = 'AiUnavailableError';
    this.reason = reason;
    this.status = reason === 'rate_limit' || reason === 'daily_limit' ? 429 : 503;
  }
}

// Fixed-window counter per key (address). Used for things that are cheap per call but abusable in bulk.
export class Window {
  constructor(max, windowMs, now = Date.now) { this.max = max; this.windowMs = windowMs; this.now = now; this.hits = new Map(); }
  take(key = '?') {
    const t = this.now(), e = this.hits.get(key);
    if (!e || e.until <= t) this.hits.set(key, { count: 1, until: t + this.windowMs });
    else if (++e.count > this.max) throw Object.assign(new Error('Too many requests. Try again later.'), { status: 429 });
    if (this.hits.size > 10000) for (const [k, v] of this.hits) if (v.until <= t) this.hits.delete(k);
  }
}

export class Budget {
  constructor({ dailyCalls, perIpPerMinute }, now = Date.now) {
    this.dailyCalls = dailyCalls; this.perIp = perIpPerMinute; this.now = now;
    this.day = Math.floor(now() / 86400e3); this.count = 0; this.ips = new Map();
  }
  take(ip = '?') {
    const t = this.now(), day = Math.floor(t / 86400e3);
    if (day !== this.day) { this.day = day; this.count = 0; }
    if (this.count >= this.dailyCalls) throw new AiUnavailableError('daily_limit', 'The daily AI limit has been reached. Try again tomorrow.');
    const recent = (this.ips.get(ip) ?? []).filter(x => t - x < 60000);
    if (recent.length >= this.perIp) throw new AiUnavailableError('rate_limit', 'Too many AI requests. Wait a minute and try again.');
    recent.push(t); this.ips.set(ip, recent); this.count++;
    if (this.ips.size > 10000) for (const [k, v] of this.ips) if (!v.some(x => t - x < 60000)) this.ips.delete(k);
  }
  get used() { return this.count; }
}
