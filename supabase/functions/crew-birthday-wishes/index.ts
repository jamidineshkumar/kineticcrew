import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-kc-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json" },
});
function readKey(primary: string, legacy: string) {
  const raw = Deno.env.get(primary);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (typeof parsed === "string") return parsed;
      if (parsed && typeof parsed === "object") return parsed.default || Object.values(parsed).find(v => typeof v === "string") || "";
    } catch { return raw; }
  }
  return Deno.env.get(legacy) || "";
}
const APP_ORIGIN = (Deno.env.get("KC_APP_ORIGIN") || "https://kineticcrew.vercel.app").replace(/\/+$/, "");
const TZ = "Asia/Kolkata";
const dateParts = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const value = (key: string) => parts.find(part => part.type === key)?.value || "";
  return { year: Number(value("year")), month: value("month"), day: value("day") };
};
const cleanName = (value: unknown) => String(value || "Crew member").replace(/[<>]/g, "").trim().slice(0, 100) || "Crew member";

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST required." }, 405);
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = readKey("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY") || "";
  if (!supabaseUrl || !serviceKey) return json({ error: "Supabase server credentials are not configured." }, 500);
  const admin = createClient(supabaseUrl, serviceKey);
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");
    let actorId: string | null = null;
    const cronSecret = req.headers.get("x-kc-cron-secret") || "";
    const isCron = cronSecret.length >= 32;
    if (isCron) {
      const { data: valid, error } = await admin.rpc("crew_validate_notification_cron_secret", { p_secret: cronSecret });
      if (error || valid !== true) return json({ error: "Scheduler authentication failed." }, 401);
      if (action !== "automatic") return json({ error: "Invalid scheduled action." }, 400);
    } else {
      const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      if (!token) return json({ error: "Sign in as an Admin or Super Admin." }, 401);
      const { data: authData, error: authError } = await admin.auth.getUser(token);
      if (authError || !authData.user) return json({ error: "Your session is invalid. Sign in again." }, 401);
      actorId = authData.user.id;
      const { data: actor, error: actorError } = await admin.from("crew_profiles")
        .select("auth_id,role,approval_status").eq("auth_id", actorId).maybeSingle();
      if (actorError) throw actorError;
      if (!actor || actor.approval_status !== "approved" || !["admin", "super_admin"].includes(actor.role)) {
        return json({ error: "Only approved Admins and Super Admins can manage birthday wishes." }, 403);
      }
      if (!["list", "manual"].includes(action)) return json({ error: "Invalid action." }, 400);
    }

    const { data: members, error: membersError } = await admin.from("crew_profiles")
      .select("auth_id,name,date_of_birth,role,approval_status")
      .eq("approval_status", "approved")
      .neq("role", "audition_participant")
      .order("name", { ascending: true });
    if (membersError) throw membersError;
    const today = dateParts();
    const todaysBirthdays = (members || []).filter(member => {
      if (!member.date_of_birth) return false;
      const [, month, day] = String(member.date_of_birth).split("-");
      return month === today.month && day === today.day;
    });

    if (action === "list") return json({
      ok: true, year: today.year, today: todaysBirthdays,
      members: (members || []).map(({ auth_id, name, date_of_birth }) => ({ auth_id, name, date_of_birth })),
    });

    const createWish = async (member: any, kind: "automatic" | "manual", message = "", sentBy: string | null = null) => {
      const memberId = String(member.auth_id);
      const { data: claim, error: claimError } = await admin.from("crew_birthday_wishes")
        .insert({ member_auth_id: memberId, birthday_year: today.year, wish_kind: kind, sent_by: sentBy })
        .select("id").maybeSingle();
      if (claimError?.code === "23505") return { skipped: true, reason: "already_sent" };
      if (claimError) throw claimError;
      const name = cleanName(member.name);
      const title = "Happy Birthday, " + name + "!";
      const defaultBody = "The Kinetic Crew wishes " + name + " a wonderful birthday. Have an amazing year ahead!";
      const wishBody = String(message || defaultBody).replace(/[<>]/g, "").trim().slice(0, 600) || defaultBody;
      const { data: announcement, error: announcementError } = await admin.from("crew_announcements")
        .insert({ title, body: wishBody, audience: "all", author_id: "Kinetic Crew" })
        .select("id").single();
      if (announcementError) {
        await admin.from("crew_birthday_wishes").delete().eq("id", claim.id);
        throw announcementError;
      }
      await admin.from("crew_birthday_wishes").update({ announcement_id: announcement.id }).eq("id", claim.id);
      const pushRows = (members || []).map((recipient: any) => ({
        recipient_auth_id: recipient.auth_id,
        source_type: "announcement",
        source_id: announcement.id,
        notification_key: "birthday_" + today.year + "_" + memberId,
        title: "Birthday today 🎂",
        body: "It's " + name + "'s birthday! Send your wishes.",
        scheduled_at: new Date().toISOString(),
        status: "pending",
        attempts: 0,
        destination_url: APP_ORIGIN + "/?kc_notification_view=notifications",
      }));
      const { error: pushError } = await admin.from("crew_scheduled_pushes")
        .upsert(pushRows, { onConflict: "recipient_auth_id,source_type,source_id,notification_key", ignoreDuplicates: true });
      if (pushError) console.error("Birthday wish saved but push queue failed:", pushError.message);
      return { skipped: false, announcementId: announcement.id, pushQueued: pushError ? 0 : pushRows.length };
    };

    if (action === "automatic") {
      const results = [];
      for (const member of todaysBirthdays) {
        results.push({ name: cleanName(member.name), ...(await createWish(member, "automatic")) });
      }
      return json({ ok: true, date: today, detected: todaysBirthdays.length, results });
    }

    const memberAuthId = String(body.memberAuthId || "");
    const member = (members || []).find(item => String(item.auth_id) === memberAuthId);
    if (!member) return json({ error: "Select an approved crew member." }, 404);
    const result = await createWish(member, "manual", String(body.message || ""), actorId);
    if (result.skipped) return json({ error: "A manual birthday wish has already been sent for this member this year." }, 409);
    return json({ ok: true, name: cleanName(member.name), ...result });
  } catch (error) {
    console.error("crew-birthday-wishes:", error);
    return json({ error: error instanceof Error ? error.message : "Birthday wish request failed." }, 500);
  }
});
