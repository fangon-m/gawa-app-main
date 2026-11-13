import { getSupabaseClient } from "./supabase";

export type IdentityVerificationStatus = "accepted" | "pending" | "rejected" | "unverified";

export type VerificationSummary = {
  status: IdentityVerificationStatus;
  rejectionMessage: string | null;
  reviewedAt: string | null;
  retryAvailableAt: string | null;
};

const RETRY_COOLDOWN_MS = 24 * 60 * 60 * 1000;

function normalizeStatus(value: unknown): IdentityVerificationStatus {
  const status = String(value ?? "").trim().toLowerCase();
  if (status === "accepted" || status === "approved") return "accepted";
  if (status.includes("pending")) return "pending";
  if (status === "rejected") return "rejected";
  return "unverified";
}

export function getVerificationRetryAvailableAt(reviewedAt: string | null) {
  if (!reviewedAt) return null;
  return new Date(new Date(reviewedAt).getTime() + RETRY_COOLDOWN_MS).toISOString();
}

export function isVerificationRetryAvailable(summary: VerificationSummary, now = Date.now()) {
  return summary.status === "rejected" &&
    (!summary.retryAvailableAt || new Date(summary.retryAvailableAt).getTime() <= now);
}

export async function getVerificationSummary(userId: string): Promise<VerificationSummary> {
  const { data, error } = await getSupabaseClient()
    .from("id_verifications")
    .select("status, rejection_reason, rejection_message, reviewed_at")
    .eq("user_id", userId)
    .order("reviewed_at", { ascending: false, nullsFirst: false })
    .limit(1);
  if (error) throw error;

  const record = data?.[0] as {
    status?: string | null;
    rejection_reason?: string | null;
    rejection_message?: string | null;
    reviewed_at?: string | null;
  } | undefined;
  const status = normalizeStatus(record?.status);
  const reviewedAt = status === "rejected"
    ? record?.reviewed_at ?? null
    : null;

  return {
    status,
    rejectionMessage:
      record?.rejection_reason?.trim() ||
      record?.rejection_message?.trim() ||
      null,
    reviewedAt,
    retryAvailableAt: getVerificationRetryAvailableAt(reviewedAt),
  };
}

export async function getIdentityVerificationStatus(userId: string) {
  return (await getVerificationSummary(userId)).status;
}

export async function isIdentityVerified(userId: string): Promise<boolean> {
  return (await getIdentityVerificationStatus(userId)) === "accepted";
}
