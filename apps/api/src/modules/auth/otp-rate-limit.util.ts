export const OTP_BACKOFF_MULTIPLIERS = [1, 2, 5, 10] as const;

export function computeOtpCooldownSeconds(
  baseCooldownSeconds: number,
  sendsInLastHour: number,
): number {
  if (baseCooldownSeconds <= 0 || sendsInLastHour <= 0) {
    return 0;
  }
  const index = Math.min(sendsInLastHour - 1, OTP_BACKOFF_MULTIPLIERS.length - 1);
  return baseCooldownSeconds * OTP_BACKOFF_MULTIPLIERS[index];
}

export interface OtpPolicyInput {
  now: Date;
  latestCreatedAt: Date | null;
  sendsInLastHour: number;
  sendsInLastDay: number;
  baseCooldownSeconds: number;
  maxSendsPerHour: number;
  maxSendsPerDay: number;
}

export type OtpPolicyDecision =
  | { allowed: true }
  | {
      allowed: false;
      reason: 'DAILY_QUOTA_EXCEEDED' | 'HOURLY_QUOTA_EXCEEDED' | 'COOLDOWN_ACTIVE';
      retryAfterSeconds?: number;
    };

export function evaluateOtpIssuancePolicy(input: OtpPolicyInput): OtpPolicyDecision {
  if (input.sendsInLastDay >= input.maxSendsPerDay) {
    return { allowed: false, reason: 'DAILY_QUOTA_EXCEEDED' };
  }

  if (input.sendsInLastHour >= input.maxSendsPerHour) {
    return { allowed: false, reason: 'HOURLY_QUOTA_EXCEEDED' };
  }

  if (input.latestCreatedAt && input.baseCooldownSeconds > 0) {
    const requiredCooldownSeconds = computeOtpCooldownSeconds(
      input.baseCooldownSeconds,
      Math.max(1, input.sendsInLastHour),
    );
    const elapsedMs = input.now.getTime() - input.latestCreatedAt.getTime();
    const requiredMs = requiredCooldownSeconds * 1000;
    if (elapsedMs < requiredMs) {
      return {
        allowed: false,
        reason: 'COOLDOWN_ACTIVE',
        retryAfterSeconds: Math.ceil((requiredMs - elapsedMs) / 1000),
      };
    }
  }

  return { allowed: true };
}
