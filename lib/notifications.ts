import * as Device from "expo-device";
import Constants, { AppOwnership, ExecutionEnvironment } from "expo-constants";
import { Platform } from "react-native";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { getSupabaseClient } from "./supabase";

export function isExpoGo(): boolean {
  return (
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
    Constants.appOwnership === AppOwnership.Expo
  );
}

export async function registerForPushNotifications(): Promise<string | null> {
  if (isExpoGo()) {
    console.info(
      "Remote push notifications are unavailable in Expo Go. Use a development or standalone build."
    );
    return null;
  }

  if (Platform.OS === "web" || !Device.isDevice) {
    return null;
  }

  const Notifications = await import("expo-notifications");
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });

  const existingPermissions = await Notifications.getPermissionsAsync();
  let permissionStatus = existingPermissions.status;

  if (permissionStatus !== "granted") {
    const requestedPermissions = await Notifications.requestPermissionsAsync();
    permissionStatus = requestedPermissions.status;
  }

  if (permissionStatus !== "granted") {
    console.warn("Push notification permission was not granted.");
    return null;
  }

  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;

  if (!projectId) {
    console.warn("Missing EAS project ID. Run `eas init` before registering push notifications.");
    return null;
  }

  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("verification", {
      name: "Verification updates",
      importance: Notifications.AndroidImportance.DEFAULT,
      sound: "default",
    });
    await Notifications.setNotificationChannelAsync("interactions", {
      name: "User interactions",
      importance: Notifications.AndroidImportance.DEFAULT,
      sound: "default",
    });
  }

  const tokenResult = await Notifications.getExpoPushTokenAsync({ projectId });
  const token = tokenResult.data;
  const supabase = getSupabaseClient();
  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id;

  if (!userId) {
    return null;
  }

  const { error } = await supabase.from("push_tokens").upsert(
    {
      user_id: userId,
      expo_push_token: token,
      platform: Platform.OS,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,expo_push_token" }
  );

  if (error) {
    throw error;
  }

  return token;
}

export type InteractionNotification = {
  entity: "job_proposal" | "job_assignment" | "equipment_request";
  entityId: string;
  event:
    | "proposal_received"
    | "proposal_countered"
    | "proposal_accepted"
    | "proposal_rejected"
    | "counter_accepted"
    | "counter_declined"
    | "worker_checked_in"
    | "client_confirmed_check_in"
    | "client_cancelled_job"
    | "worker_cancelled_job"
    | "worker_requested_payment"
    | "client_sent_payment"
    | "worker_confirmed_payment"
    | "job_review_received"
    | "request_created"
    | "request_updated"
    | "request_approved"
    | "request_rejected"
    | "request_cancelled_by_requester"
    | "request_cancelled_by_owner"
    | "deposit_paid"
    | "delivery_started"
    | "handover_confirmed"
    | "delivery_confirmed"
    | "rental_returned"
    | "rental_review_received"
    | "equipment_review_received";
};

export async function notifyInteraction(notification: InteractionNotification): Promise<void> {
  try {
    const { data, error } = await getSupabaseClient().functions.invoke("notify-interaction", {
      body: notification,
    });
    if (!error && data && typeof data === "object" && "pushError" in data) {
      console.warn("In-app interaction notification was saved, but push delivery failed:", data.pushError);
    }
    if (error) {
      if (error instanceof FunctionsHttpError) {
        const response = error.context as Response;
        const responseBody = await response.clone().text();
        let details = responseBody;
        try {
          const payload: unknown = JSON.parse(responseBody);
          if (payload && typeof payload === "object" && "error" in payload) {
            details = String((payload as { error: unknown }).error);
          }
        } catch {
          // Keep the raw response body when it is not JSON.
        }
        console.warn(
          `Failed to send interaction notification (HTTP ${response.status}):`,
          details || error.message,
        );
      } else {
        console.warn("Failed to send interaction notification:", error);
      }
    }
  } catch (error) {
    console.warn("Failed to send interaction notification:", error);
  }
}
