import { computeOtpCooldownSeconds, evaluateOtpIssuancePolicy } from './otp-rate-limit.util';

describe('OTP Rate Limit & Progressive Backoff Policy (Unit)', () => {
  const baseNow = new Date('2026-12-18T12:00:00.000Z');

  it('scales cooldown progressively with sendsInLastHour (1x -> 2x -> 5x -> 10x)', () => {
    expect(computeOtpCooldownSeconds(60, 0)).toBe(0);
    expect(computeOtpCooldownSeconds(60, 1)).toBe(60);
    expect(computeOtpCooldownSeconds(60, 2)).toBe(120);
    expect(computeOtpCooldownSeconds(60, 3)).toBe(300);
    expect(computeOtpCooldownSeconds(60, 4)).toBe(600);
    expect(computeOtpCooldownSeconds(60, 99)).toBe(600);
    expect(computeOtpCooldownSeconds(0, 3)).toBe(0);
  });

  it('allows initial send when no previous challenge exists', () => {
    const decision = evaluateOtpIssuancePolicy({
      now: baseNow,
      latestCreatedAt: null,
      sendsInLastHour: 0,
      sendsInLastDay: 0,
      baseCooldownSeconds: 60,
      maxSendsPerHour: 5,
      maxSendsPerDay: 10,
    });

    expect(decision).toEqual({ allowed: true });
  });

  it('blocks slow-drip resend at 61s once progressive backoff requires 120s', () => {
    const decision = evaluateOtpIssuancePolicy({
      now: baseNow,
      latestCreatedAt: new Date(baseNow.getTime() - 61_000),
      sendsInLastHour: 2,
      sendsInLastDay: 2,
      baseCooldownSeconds: 60,
      maxSendsPerHour: 5,
      maxSendsPerDay: 10,
    });

    expect(decision).toEqual({
      allowed: false,
      reason: 'COOLDOWN_ACTIVE',
      retryAfterSeconds: 59,
    });

    const allowedLater = evaluateOtpIssuancePolicy({
      now: baseNow,
      latestCreatedAt: new Date(baseNow.getTime() - 121_000),
      sendsInLastHour: 2,
      sendsInLastDay: 2,
      baseCooldownSeconds: 60,
      maxSendsPerHour: 5,
      maxSendsPerDay: 10,
    });

    expect(allowedLater).toEqual({ allowed: true });
  });

  it('blocks when hourly quota is reached even if cooldown has elapsed', () => {
    const decision = evaluateOtpIssuancePolicy({
      now: baseNow,
      latestCreatedAt: new Date(baseNow.getTime() - 20 * 60_000),
      sendsInLastHour: 5,
      sendsInLastDay: 5,
      baseCooldownSeconds: 60,
      maxSendsPerHour: 5,
      maxSendsPerDay: 10,
    });

    expect(decision).toEqual({ allowed: false, reason: 'HOURLY_QUOTA_EXCEEDED' });
  });

  it('blocks when daily quota is reached even if sendsInLastHour is zero', () => {
    const decision = evaluateOtpIssuancePolicy({
      now: baseNow,
      latestCreatedAt: new Date(baseNow.getTime() - 2 * 60 * 60_000),
      sendsInLastHour: 0,
      sendsInLastDay: 10,
      baseCooldownSeconds: 60,
      maxSendsPerHour: 5,
      maxSendsPerDay: 10,
    });

    expect(decision).toEqual({ allowed: false, reason: 'DAILY_QUOTA_EXCEEDED' });
  });
});
