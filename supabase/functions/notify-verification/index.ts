import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type WebhookPayload = {
  type: "INSERT" | "UPDATE";
  record: {
    user_id: string;
    status: string | null;
  };
  old_record?: {
    status: string | null;
  };
};

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const payload = (await request.json()) as WebhookPayload;
    const newStatus = payload.record.status?.trim().toLowerCase();
    const oldStatus = payload.old_record?.status?.trim().toLowerCase();

    if (newStatus !== "accepted" || oldStatus === "accepted") {
      return new Response(JSON.stringify({ skipped: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error("Missing Supabase function environment variables.");
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const notificationTitle = "Verification approved";
    const notificationBody = "Your identity verification has been approved.";
    const { data: notification, error: notificationError } = await supabase
      .from("notifications")
      .insert({
        recipient_id: payload.record.user_id,
        event_type: "verification_approved",
        title: notificationTitle,
        body: notificationBody,
        entity_type: "verification",
        data: { verificationStatus: "accepted" },
      })
      .select("notification_id")
      .single();
    if (notificationError) throw notificationError;

    const { data: tokens, error: tokenError } = await supabase
      .from("push_tokens")
      .select("expo_push_token")
      .eq("user_id", payload.record.user_id);

    if (tokenError) throw tokenError;

    const messages = (tokens ?? []).map(({ expo_push_token }) => ({
      to: expo_push_token,
      sound: "default",
      title: notificationTitle,
      body: notificationBody,
      data: { verificationStatus: "accepted", notificationId: notification.notification_id },
      channelId: "verification",
    }));

    if (messages.length > 0) {
      const expoResponse = await fetch("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(messages),
      });

      if (!expoResponse.ok) {
        throw new Error(`Expo push request failed with status ${expoResponse.status}.`);
      }
    }

    return new Response(JSON.stringify({ sent: messages.length }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error(error);
    return new Response(JSON.stringify({ error: String(error) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
