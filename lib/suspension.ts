import { router } from "expo-router";
import { requestAccountPrompt } from "./accountPrompt";
import { getSupabaseClient } from "./supabase";

type UserSuspension = {
  is_archived: boolean | null;
  suspension_status: string | null;
  suspended_until: string | null;
  suspension_reason: string | null;
  account_status: string | null;
  deletion_scheduled_for: string | null;
};

const suspensionChecks = new Map<string, Promise<boolean>>();

export function enforceUserSuspension(userId: string): Promise<boolean> {
  const existingCheck = suspensionChecks.get(userId);
  if (existingCheck) return existingCheck;

  const check = (async () => {
    const supabase = getSupabaseClient();
    const signOutLocal = async () => {
      try {
        const { error: signOutError } = await supabase.auth.signOut({
          scope: "local",
        });
        if (signOutError) {
          console.error("Failed to sign out blocked user:", signOutError);
        }
      } catch (error) {
        console.error("Failed to sign out blocked user:", error);
      }
    };
    const signOutAndBlock = async (title: string, message: string) => {
      await signOutLocal();
      await requestAccountPrompt({ title, message, confirmLabel: "OK" });
      router.replace("/login" as never);
      return true;
    };

    try {
      const { data, error } = await supabase
        .from("users_table")
        .select(
          "is_archived, suspension_status, suspended_until, suspension_reason, account_status, deletion_scheduled_for",
        )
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
      if (suspension.account_status === "archived") {
        return signOutAndBlock(
          "Account archived",
          "This account has been archived and can no longer be accessed. Its records remain in GAWA's database.",
        );
      }
      if (suspension.is_archived === true) {
        return signOutAndBlock(
          "Account banned",
          "This account has been banned due to a violation of GAWA's terms and policies. If you believe this was a mistake, please contact support.",
        );
      }
      if (suspension.account_status === "deactivated") {
        const shouldReactivate = await requestAccountPrompt({
          title: "Account Deactivated",
          message:
            "This account is deactivated. Would you like to reactivate it?",
          confirmLabel: "Reactivate",
          cancelLabel: "Not Now",
        });
        if (!shouldReactivate) {
          await signOutLocal();
          router.replace("/login" as never);
          return true;
        }

        const { error: restoreError } = await supabase.rpc(
          "reactivate_current_account",
        );
        if (restoreError) {
          console.error("Failed to reactivate account:", restoreError);
          await requestAccountPrompt({
            title: "Could not reactivate account",
            message: "Your account could not be reactivated. Please try again.",
            confirmLabel: "OK",
          });
          await signOutLocal();
          router.replace("/login" as never);
          return true;
        }
        return false;
      }
      if (
        suspension.account_status === "deletion_pending" &&
        suspension.deletion_scheduled_for &&
        new Date(suspension.deletion_scheduled_for).getTime() > Date.now()
      ) {
        const remainingDays = Math.max(
          1,
          Math.ceil(
            (new Date(suspension.deletion_scheduled_for).getTime() -
              Date.now()) /
              (24 * 60 * 60 * 1000),
          ),
        );
        const shouldLogIn = await requestAccountPrompt({
          title: "Account archival scheduled",
          message: `This account is scheduled to be archived in ${remainingDays} days. Log in to cancel the scheduled archival.`,
          confirmLabel: "Log in",
          cancelLabel: "Not now",
        });
        if (!shouldLogIn) {
          await signOutLocal();
          router.replace("/login" as never);
          return true;
        }

        const { error: restoreError } = await supabase.rpc(
          "cancel_account_deletion",
        );
        if (restoreError) {
          throw restoreError;
        }
      }
      if (suspension.suspension_status?.trim().toLowerCase() !== "active")
        return false;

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
    () => {
      if (suspensionChecks.get(userId) === check)
        suspensionChecks.delete(userId);
    },
    () => {
      if (suspensionChecks.get(userId) === check)
        suspensionChecks.delete(userId);
    },
  );
  return check;
}
