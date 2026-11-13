import { Alert } from "react-native";
import { router } from "expo-router";
import { getSupabaseClient } from "./supabase";

type UserSuspension = {
  is_archived: boolean | null;
  suspension_status: string | null;
  suspended_until: string | null;
  suspension_reason: string | null;
};

const suspensionChecks = new Map<string, Promise<boolean>>();

export function enforceUserSuspension(userId: string): Promise<boolean> {
  const existingCheck = suspensionChecks.get(userId);
  if (existingCheck) return existingCheck;

  const check = (async () => {
    const supabase = getSupabaseClient();
    const signOutAndBlock = async (title: string, message: string) => {
      try {
        const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });
        if (signOutError) console.error("Failed to sign out blocked user:", signOutError);
      } catch (error) {
        console.error("Failed to sign out blocked user:", error);
      }
      Alert.alert(title, message);
      router.replace("/login" as never);
      return true;
    };

    try {
      const { data, error } = await supabase
        .from("users_table")
        .select("is_archived, suspension_status, suspended_until, suspension_reason")
        .eq("id", userId)
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        return signOutAndBlock(
          "Unable to verify account",
          "Your account status could not be verified. You have been signed out. Please try again.",
        );
      }

      const suspension = data as UserSuspension;
      if (suspension.is_archived === true) {
        return signOutAndBlock(
          "Account banned",
          "This account has been banned due to a violation of GAWA's terms and policies. If you believe this was a mistake, please contact support.",
        );
      }
      if (suspension.suspension_status?.trim().toLowerCase() !== "active") return false;

      const messageParts = [
        `Your account is suspended.\n\nReason: ${suspension.suspension_reason || "Not provided."}`,
      ];
      if (suspension.suspended_until) {
        const suspensionUntil = new Date(suspension.suspended_until);
        const untilText = Number.isNaN(suspensionUntil.getTime())
          ? suspension.suspended_until
          : suspensionUntil.toLocaleString();
        messageParts.push(`Suspended until: ${untilText}`);
      }

      return signOutAndBlock("Account suspended", messageParts.join("\n\n"));
    } catch (error) {
      console.error("Could not verify account suspension status:", error);
      return signOutAndBlock(
        "Unable to verify account",
        "Your account status could not be verified. You have been signed out. Please try again.",
      );
    }
  })();

  suspensionChecks.set(userId, check);
  void check.then(
    () => { if (suspensionChecks.get(userId) === check) suspensionChecks.delete(userId); },
    () => { if (suspensionChecks.get(userId) === check) suspensionChecks.delete(userId); },
  );
  return check;
}
