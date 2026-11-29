import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";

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


const escapeHtml = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]!));

async function deliverBirthdayEmail(admin: any, member: any, today: { year: number }, name: string, wishBody: string) {
  const email = String(member.email || "").trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) return { sent: false, reason: "no_email" };
  const smtpPass = Deno.env.get("SMTP_PASS") || "";
  if (!smtpPass) {
    console.error("Birthday email skipped: SMTP_PASS is not configured.");
    return { sent: false, reason: "smtp_not_configured" };
  }
  const smtpUser = Deno.env.get("SMTP_USER") || "kineticcreww@gmail.com";
  const emailKey = "birthday_" + today.year + "_" + String(member.auth_id);
  const staleBefore = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  await admin.from("crew_email_delivery_log").delete()
    .eq("idempotency_key", emailKey).eq("recipient_email", email).eq("status", "sending").lt("created_at", staleBefore);
  const { data: claim, error: claimError } = await admin.from("crew_email_delivery_log")
    .insert({ idempotency_key: emailKey, recipient_email: email, status: "sending" })
    .select("recipient_email").maybeSingle();
  if (claimError?.code === "23505") {
    const { data: existing } = await admin.from("crew_email_delivery_log")
      .select("status").eq("idempotency_key", emailKey).eq("recipient_email", email).maybeSingle();
    return existing?.status === "sent"
      ? { sent: true, skipped: true, reason: "already_sent" }
      : { sent: false, skipped: true, reason: "already_processing" };
  }
  if (claimError) throw claimError;
  if (!claim) return { sent: false, skipped: true, reason: "claim_unavailable" };

  const safeName = escapeHtml(name);
  const safeBody = escapeHtml(wishBody).replace(/\r?\n/g, "<br>");
  const html = '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>' +
    '@keyframes float{0%,100%{transform:translateY(3px)}50%{transform:translateY(-9px)}}@keyframes shimmer{0%,100%{opacity:.45}50%{opacity:1}}@keyframes confetti{0%{transform:translateY(-12px) rotate(0);opacity:0}15%{opacity:.85}100%{transform:translateY(260px) rotate(420deg);opacity:0}}' +
    '.balloon{display:inline-block;animation:float 2.8s ease-in-out infinite}.spark{animation:shimmer 1.8s ease-in-out infinite}.confetti{position:absolute;top:-10px;width:6px;height:9px;border-radius:2px;background:#ffb58e;animation:confetti 4s linear infinite}.confetti:nth-child(2){left:18%;background:#c4a8ff;animation-delay:-1s}.confetti:nth-child(3){left:42%;background:#ffe2a4;animation-delay:-2s}.confetti:nth-child(4){left:68%;animation-delay:-.7s}.confetti:nth-child(5){left:88%;background:#c4a8ff;animation-delay:-2.5s}' +
    '@media(prefers-reduced-motion:reduce){.balloon,.spark,.confetti{animation:none!important}}' +
    '</style></head><body style="margin:0;background:#101116;color:#f5f3f6;font-family:Arial,sans-serif;padding:24px 12px">' +
    '<div style="max-width:560px;margin:auto"><div style="font-size:21px;font-weight:800;letter-spacing:2px;color:#ffad83;margin:0 0 16px;text-align:center">KINETIC CREW</div>' +
    '<div style="position:relative;overflow:hidden;background:radial-gradient(ellipse at 50% 0,#49304b 0%,#1b1c27 62%);border:1px solid #795044;border-radius:22px;padding:26px 22px;text-align:center">' +
    '<span class="confetti" style="left:7%"></span><span class="confetti"></span><span class="confetti" style="left:57%"></span><span class="confetti"></span><span class="confetti"></span>' +
    '<div style="position:relative;font-size:45px;line-height:1.5;margin:5px 0 12px"><span class="balloon">🎈</span>　🎂　<span class="balloon" style="animation-delay:-1.4s">🎈</span></div>' +
    '<div class="spark" style="color:#ffbf96;font-size:11px;letter-spacing:3px;margin-bottom:12px">✦ A SPECIAL DAY FOR YOU ✦</div>' +
    '<h1 style="font-size:29px;line-height:1.2;margin:0 0 15px;color:#fff0e8">Happy Birthday, ' + safeName + '!</h1>' +
    '<p style="font-size:15px;line-height:1.75;color:#e8dfe8;margin:0">' + safeBody + '</p>' +
    '<div style="height:1px;background:linear-gradient(90deg,transparent,#9b6b60,transparent);margin:22px 0"></div>' +
    '<div style="font-size:13px;color:#c7b7c7">May your year be filled with new moves, big wins and unforgettable memories.</div>' +
    '<p style="font-size:14px;line-height:1.6;color:#ffbd98;margin:22px 0 0">With warm wishes,<br><strong style="color:#fff0e8;letter-spacing:1px">KINETIC CREW</strong></p>' +
    '</div><p style="font-size:11px;color:#85828e;text-align:center;margin:16px 0 0">An official birthday greeting from Kinetic Crew.</p></div></body></html>';
  const mailer = nodemailer.createTransport({
    host: "smtp.gmail.com", port: 465, secure: true,
    auth: { user: smtpUser, pass: smtpPass },
  });
  try {
    await mailer.sendMail({
      from: '"KINETIC CREW" <' + smtpUser + '>',
      to: email,
      subject: "Happy Birthday, " + name + "! | Kinetic Crew",
      text: "Happy Birthday, " + name + "!\n\n" + wishBody + "\n\nWith warm wishes, Kinetic Crew.",
      html,
    });
    const { error: sentLogError } = await admin.from("crew_email_delivery_log")
      .update({ status: "sent", sent_at: new Date().toISOString() })
      .eq("idempotency_key", emailKey).eq("recipient_email", email);
    if (sentLogError) throw sentLogError;
    return { sent: true };
  } catch (error) {
    await admin.from("crew_email_delivery_log").delete()
      .eq("idempotency_key", emailKey).eq("recipient_email", email);
    console.error("Birthday email delivery failed:", email, error instanceof Error ? error.message : String(error));
    return { sent: false, reason: "delivery_failed" };
  } finally {
    mailer.close();
  }
}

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
    let publisher = admin;
    const cronSecret = req.headers.get("x-kc-cron-secret") || "";
    const isCron = cronSecret.length >= 32;
    if (isCron) {
      const { data: valid, error } = await admin.rpc("crew_validate_notification_cron_secret", { p_secret: cronSecret });
      if (error || valid !== true) return json({ error: "Scheduler authentication failed." }, 401);
      if (action !== "automatic") return json({ error: "Invalid scheduled action." }, 400);
    } else {
      const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      const incomingApiKey = req.headers.get("apikey") || "";
      if (!incomingApiKey) return json({ error: "App API key is missing. Refresh the app and sign in again." }, 401);
      publisher = createClient(supabaseUrl, incomingApiKey, { global: { headers: { Authorization: "Bearer " + token } } });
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
      .select("auth_id,name,email,date_of_birth,role,approval_status")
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
      if (claimError?.code === "23505") {
        const name = cleanName(member.name);
        const defaultBody = "The Kinetic Crew wishes " + name + " a wonderful birthday. Have an amazing year ahead!";
        const retryEmail = await deliverBirthdayEmail(admin, member, today, name, defaultBody);
        return { skipped: true, reason: "already_sent", email: retryEmail };
      }
      if (claimError) throw claimError;
      const name = cleanName(member.name);
      const title = "Happy Birthday, " + name + "!";
      const defaultBody = "The Kinetic Crew wishes " + name + " a wonderful birthday. Have an amazing year ahead!";
      const wishBody = String(message || defaultBody).replace(/[<>]/g, "").trim().slice(0, 600) || defaultBody;
      const { data: announcementId, error: announcementError } = await publisher.rpc("crew_publish_birthday_announcement", {
        p_title: title,
        p_body: wishBody,
        p_cron_secret: kind === "automatic" ? cronSecret : null,
      });
      if (announcementError || !announcementId) {
        await admin.from("crew_birthday_wishes").delete().eq("id", claim.id);
        throw announcementError || new Error("Birthday announcement could not be published.");
      }
      const announcement = { id: announcementId };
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
      const email = await deliverBirthdayEmail(admin, member, today, name, wishBody);
      return { skipped: false, announcementId: announcement.id, pushQueued: pushError ? 0 : pushRows.length, email };
    };

    if (action === "automatic") {
      // Remove birthday posts from Home after their 24-hour display window.
      // The birthday_wishes row remains as the annual audit/history record.
      const expiryCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data: expiredWishes, error: expiryQueryError } = await admin.from("crew_birthday_wishes")
        .select("announcement_id")
        .not("announcement_id", "is", null)
        .lt("created_at", expiryCutoff)
        .limit(200);
      if (expiryQueryError) throw expiryQueryError;
      const expiredIds = [...new Set((expiredWishes || []).map((item: any) => item.announcement_id).filter(Boolean))];
      if (expiredIds.length) {
        const { error: expiryDeleteError } = await admin.from("crew_announcements").delete().in("id", expiredIds);
        if (expiryDeleteError) throw expiryDeleteError;
      }
      const results = [];
      for (const member of todaysBirthdays) {
        results.push({ name: cleanName(member.name), ...(await createWish(member, "automatic")) });
      }
      return json({ ok: true, date: today, detected: todaysBirthdays.length, expiredAnnouncements: expiredIds.length, results });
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
