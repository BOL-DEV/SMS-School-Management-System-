import { ApiHttpError } from "../middleware/error-handler.js";

interface RateBucket {
  timestamps: number[];
  lastSeen: number;
}

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, RateBucket>();
  private opsSinceSweep = 0;

  assertAllowed(
    key: string,
    maxRequests: number,
    windowMs: number,
    message = "Too many requests. Please wait and try again.",
  ): void {
    const now = Date.now();
    const cutoff = now - windowMs;
    const bucket = this.buckets.get(key) ?? { timestamps: [], lastSeen: now };
    bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);
    bucket.lastSeen = now;

    if (bucket.timestamps.length >= maxRequests) {
      this.buckets.set(key, bucket);
      throw new ApiHttpError(429, "RATE_LIMITED", message);
    }

    bucket.timestamps.push(now);
    this.buckets.set(key, bucket);

    this.opsSinceSweep += 1;
    if (this.opsSinceSweep >= 250) {
      this.opsSinceSweep = 0;
      this.pruneStaleBuckets(cutoff);
    }
  }

  private pruneStaleBuckets(cutoff: number): void {
    for (const [key, bucket] of this.buckets.entries()) {
      if (bucket.lastSeen < cutoff && bucket.timestamps.every((ts) => ts <= cutoff)) {
        this.buckets.delete(key);
      }
    }
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }

  clearAll(): void {
    this.buckets.clear();
  }
}

export const loginRateLimiter = new SlidingWindowRateLimiter();
export const passwordChangeRateLimiter = new SlidingWindowRateLimiter();
export const reportDownloadRateLimiter = new SlidingWindowRateLimiter();
export const webhookRateLimiter = new SlidingWindowRateLimiter();
