import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type NotificationRequest = {
  entity: "job_proposal" | "job_assignment" | "equipment_request";
  entityId: string;
  event: string;
};

type EventDefinition = {
  actor: "client" | "worker" | "requester" | "owner" | "either";
  title: string;
  body: string;
};

const eventDefinitions: Record<string, Record<string, EventDefinition>> = {
  job_proposal: {
    proposal_received: { actor: "worker", title: "New job proposal", body: "A worker submitted a proposal for your job." },
    proposal_countered: { actor: "client", title: "Counter-offer received", body: "The client sent a counter-offer for your proposal." },
    proposal_accepted: { actor: "client", title: "Proposal accepted", body: "The client accepted your proposal." },
    proposal_rejected: { actor: "client", title: "Proposal declined", body: "The client declined your proposal." },
    counter_accepted: { actor: "worker", title: "Counter-offer accepted", body: "The worker accepted your counter-offer." },
    counter_declined: { actor: "worker", title: "Counter-offer declined", body: "The worker declined your counter-offer." },
  },
  job_assignment: {
    worker_checked_in: { actor: "worker", title: "Worker checked in", body: "Your worker has checked in for the job." },
    client_confirmed_check_in: { actor: "client", title: "Check-in confirmed", body: "The client confirmed your job check-in." },
    client_cancelled_job: { actor: "client", title: "Job cancelled", body: "The client cancelled your job assignment." },
    worker_cancelled_job: { actor: "worker", title: "Job cancelled", body: "The worker cancelled the job assignment." },
    worker_requested_payment: { actor: "worker", title: "Payment requested", body: "Your worker requested payment for the job." },
    client_sent_payment: { actor: "client", title: "Payment sent", body: "The client sent payment for your job." },
    worker_confirmed_payment: { actor: "worker", title: "Payment confirmed", body: "The worker confirmed receiving payment." },
    job_review_received: { actor: "either", title: "You received a review", body: "A client or worker left you a job review." },
  },
  equipment_request: {
    request_created: { actor: "requester", title: "New equipment request", body: "A renter requested your equipment." },
    request_updated: { actor: "requester", title: "Equipment request updated", body: "The renter updated their dates or delivery details." },
    request_approved: { actor: "owner", title: "Rental request approved", body: "The equipment owner approved your request." },
    request_rejected: { actor: "owner", title: "Rental request declined", body: "The equipment owner declined your request." },
    request_cancelled_by_requester: { actor: "requester", title: "Rental request cancelled", body: "The renter cancelled their equipment request." },
    request_cancelled_by_owner: { actor: "owner", title: "Rental cancelled", body: "The equipment owner cancelled your rental." },
    deposit_paid: { actor: "requester", title: "Security deposit paid", body: "The renter paid the equipment security deposit." },
    delivery_started: { actor: "owner", title: "Equipment on the way", body: "The equipment owner has started delivery." },
    handover_confirmed: { actor: "owner", title: "Equipment handover confirmed", body: "The equipment owner confirmed the handover." },
    delivery_confirmed: { actor: "requester", title: "Delivery confirmed", body: "The renter confirmed receiving the equipment." },
    rental_returned: { actor: "owner", title: "Equipment returned", body: "The equipment owner marked the rental as returned." },
    rental_review_received: { actor: "either", title: "You received a review", body: "The renter or equipment owner left you a rental review." },
    equipment_review_received: { actor: "requester", title: "New equipment review", body: "A renter left a review for your equipment." },
  },
};

function getParticipantIds(
  entity: NotificationRequest["entity"],
  row: Record<string, unknown>,
): { clientId: string; workerId: string } | { requesterId: string; ownerId: string } {
  if (entity === "job_proposal") {
    throw new Error("Proposal participants must be loaded with the job post.");
  }

  if (entity === "job_assignment") {
    return {
      clientId: String(row.client_id),
      workerId: String(row.worker_id),
    };
  }

  return {
    requesterId: String(row.requester_id),
    ownerId: String(row.owner_id),
  };
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    if (request.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed." }), {
        status: 405,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const authorization = request.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Authentication is required." }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const payload = (await request.json()) as NotificationRequest;
    if (
      !payload.entityId
      || !Object.hasOwn(eventDefinitions, payload.entity)
      || !eventDefinitions[payload.entity]?.[payload.event]
    ) {
      return new Response(JSON.stringify({ error: "Unsupported notification event." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error("Missing Supabase function environment variables.");
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const accessToken = authorization.slice("Bearer ".length);
    const { data: { user }, error: authError } = await supabase.auth.getUser(accessToken);
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Invalid authentication token." }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const table = payload.entity === "job_proposal"
      ? "job_proposals"
      : payload.entity === "job_assignment"
        ? "job_assignments"
        : "equipment_requests";
    const idColumn = payload.entity === "job_proposal"
      ? "proposal_id"
      : payload.entity === "job_assignment"
        ? "assignment_id"
        : "request_id";
    const { data: row, error: rowError } = await supabase
      .from(table)
      .select("*")
      .eq(idColumn, payload.entityId)
      .maybeSingle();
    if (rowError) throw rowError;
    if (!row) {
      return new Response(JSON.stringify({ error: "Notification source was not found." }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let actorRole: EventDefinition["actor"];
    let recipientId: string;

    if (payload.entity === "job_proposal") {
      const { data: post, error: postError } = await supabase
        .from("job_posts")
        .select("client_id")
        .eq("job_post_id", row.job_post_id)
        .maybeSingle();
      if (postError) throw postError;
      if (!post) throw new Error("The job post for this proposal could not be found.");

      const participants = { client: String(post.client_id), worker: String(row.proposer_id) };
      actorRole = user.id === participants.client ? "client" : user.id === participants.worker ? "worker" : "either";
      recipientId = actorRole === "client" ? participants.worker : participants.client;
    } else {
      const participants = getParticipantIds(payload.entity, row);
      if (payload.entity === "job_assignment") {
        const pair = participants as { clientId: string; workerId: string };
        actorRole = user.id === pair.clientId ? "client" : user.id === pair.workerId ? "worker" : "either";
        recipientId = actorRole === "client" ? pair.workerId : pair.clientId;
      } else {
        const pair = participants as { requesterId: string; ownerId: string };
        actorRole = user.id === pair.requesterId ? "requester" : user.id === pair.ownerId ? "owner" : "either";
        recipientId = actorRole === "requester" ? pair.ownerId : pair.requesterId;
      }
    }

    const definition = eventDefinitions[payload.entity][payload.event];
    if (actorRole === "either" || (definition.actor !== "either" && actorRole !== definition.actor)) {
      return new Response(JSON.stringify({ error: "This user cannot send this notification." }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (payload.event.endsWith("_review_received")) {
      const reviewQuery = payload.entity === "job_assignment"
        ? supabase.from("reviews").select("reviewer_id")
          .eq("assignment_id", payload.entityId)
          .eq("reviewer_id", user.id)
          .eq("reviewee_id", recipientId)
        : payload.event === "equipment_review_received"
          ? supabase.from("equipment_reviews").select("reviewer_id")
            .eq("rental_request_id", payload.entityId)
            .eq("reviewer_id", user.id)
          : supabase.from("reviews").select("reviewer_id")
            .eq("equipment_rental_request_id", payload.entityId)
            .eq("reviewer_id", user.id)
            .eq("reviewee_id", recipientId);
      const { data: review, error: reviewError } = await reviewQuery.maybeSingle();
      if (reviewError) throw reviewError;
      if (!review) {
        return new Response(JSON.stringify({ error: "The review notification has no matching review." }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const notificationData = {
      entity: payload.entity,
      entityId: payload.entityId,
      event: payload.event,
    };
    const { data: notification, error: notificationError } = await supabase
      .from("notifications")
      .insert({
        recipient_id: recipientId,
        actor_id: user.id,
        event_type: payload.event,
        title: definition.title,
        body: definition.body,
        entity_type: payload.entity,
        entity_id: payload.entityId,
        data: notificationData,
      })
      .select("notification_id")
      .single();
    if (notificationError) throw notificationError;

    let sent = 0;
    let pushError: string | null = null;
    try {
      const { data: tokens, error: tokenError } = await supabase
        .from("push_tokens")
        .select("expo_push_token")
        .eq("user_id", recipientId);
      if (tokenError) throw tokenError;

      const messages = (tokens ?? []).map(({ expo_push_token }) => ({
        to: expo_push_token,
        sound: "default",
        channelId: "interactions",
        title: definition.title,
        body: definition.body,
        data: { ...notificationData, notificationId: notification.notification_id },
      }));

      for (let index = 0; index < messages.length; index += 100) {
        const expoResponse = await fetch("https://exp.host/--/api/v2/push/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(messages.slice(index, index + 100)),
        });
        if (!expoResponse.ok) {
          throw new Error(`Expo push request failed with status ${expoResponse.status}.`);
        }
        const expoResult = await expoResponse.json() as {
          data?: { status?: string; message?: string }[];
        };
        const failedTickets = (expoResult.data ?? []).filter((ticket) => ticket.status === "error");
        if (failedTickets.length > 0) {
          throw new Error(`Expo rejected ${failedTickets.length} interaction notification(s): ${
            failedTickets.map((ticket) => ticket.message ?? "Unknown push error").join("; ")
          }`);
        }
        sent += messages.slice(index, index + 100).length;
      }
    } catch (error) {
      pushError = error instanceof Error ? error.message : String(error);
      console.warn("In-app interaction notification was saved, but push delivery failed:", pushError);
    }

    return new Response(JSON.stringify({
      notificationId: notification.notification_id,
      sent,
      ...(pushError ? { pushError } : {}),
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Failed to deliver interaction notification:", error);
    return new Response(JSON.stringify({ error: String(error) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
