import { getSupabaseClient } from "./supabase";

export type IdentityVerificationStatus = "accepted" | "pending" | "rejected" | "unverified";

export async function getIdentityVerificationStatus(
  userId: string,
): Promise<IdentityVerificationStatus> {
  const { data, error } = await getSupabaseClient()
    .from("id_verifications")
    .select("status")
    .eq("user_id", userId);
  if (error) throw error;

  const statuses = (data ?? []).map((record) => String(record.status ?? "").trim().toLowerCase());
  if (statuses.some((status) => status === "accepted" || status === "approved")) return "accepted";
  if (statuses.some((status) => status.includes("pending"))) return "pending";
  if (statuses.includes("rejected")) return "rejected";
  return "unverified";
}

export async function isIdentityVerified(userId: string): Promise<boolean> {
  return (await getIdentityVerificationStatus(userId)) === "accepted";
}
