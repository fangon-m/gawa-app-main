import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type LinkContactRequest = {
  type: "email" | "phone";
  value: string;
};

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authorization = request.headers.get("Authorization");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!authorization || !supabaseUrl || !serviceRoleKey) {
      throw new Error("Missing authorization or Supabase function environment variables.");
    }

    const admin = createClient(supabaseUrl, serviceRoleKey);
    const accessToken = authorization.replace(/^Bearer\s+/i, "");
    const {
      data: { user },
      error: userError,
    } = await admin.auth.getUser(accessToken);

    if (userError || !user) {
      return new Response(JSON.stringify({ error: "You must be signed in to link a contact." }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const payload = (await request.json()) as LinkContactRequest;
    const type = payload.type;
    const value = typeof payload.value === "string" ? payload.value.trim() : "";

    if (type !== "email" && type !== "phone") {
      throw new Error("Contact type must be email or phone.");
    }
    if (!value) {
      throw new Error("A contact value is required.");
    }

    const contactColumn = type;
    const { data: existingProfiles, error: profileLookupError } = await admin
      .from("users_table")
      .select("id")
      .eq(contactColumn, value)
      .neq("id", user.id)
      .limit(1);

    if (profileLookupError) throw profileLookupError;
    if ((existingProfiles ?? []).length > 0) {
      throw new Error(`This ${type} is already linked to another GAWA account.`);
    }

    const authUpdate =
      type === "email"
        ? { email: value.toLowerCase(), email_confirm: true }
        : { phone: value, phone_confirm: true };
    const { error: authUpdateError } = await admin.auth.admin.updateUserById(user.id, authUpdate);
    if (authUpdateError) throw authUpdateError;

    const { error: profileUpdateError } = await admin
      .from("users_table")
      .update({ [type]: type === "email" ? value.toLowerCase() : value })
      .eq("id", user.id);
    if (profileUpdateError) throw profileUpdateError;

    return new Response(JSON.stringify({ linked: true, type }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error(error);
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
