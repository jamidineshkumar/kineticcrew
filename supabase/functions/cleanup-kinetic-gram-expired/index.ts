import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? (() => {
  try { const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}"); return keys.default ?? keys.service_role ?? ""; }
  catch { return ""; }
})();
const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "POST required" }, 405);
  if (!serviceKey) return json({ error: "Server storage credentials are unavailable." }, 500);
  const token = request.headers.get("x-gram-cleanup-token") ?? "";
  const { data: authorized, error: authError } = await supabase.rpc("crew_validate_gram_cleanup_token", { p_token: token });
  if (authError || authorized !== true) return json({ error: "Unauthorized" }, 401);
  const now = new Date().toISOString();
  const { data: expired, error: queryError } = await supabase.from("crew_social_stories").select("id,storage_path,music_storage_path").lte("expires_at", now).order("expires_at", { ascending: true }).limit(500);
  if (queryError) { console.error("Expired Gram media query failed:", queryError.message); return json({ error: "Could not load expired media." }, 500); }
  const rows = expired ?? [];
  if (!rows.length) return json({ expired: 0, removed: 0, at: now });
  const paths = [...new Set(rows.flatMap(row => [row.storage_path, row.music_storage_path]).filter(path => typeof path === "string" && path.length > 0))];
  if (paths.length) {
    const { error: storageError } = await supabase.storage.from("crew-gram-media").remove(paths);
    if (storageError) { console.error("Expired Gram media storage cleanup failed:", storageError.message); return json({ error: "Storage cleanup failed; metadata was retained for retry." }, 500); }
  }
  const { error: deleteError } = await supabase.from("crew_social_stories").delete().in("id", rows.map(row => row.id));
  if (deleteError) { console.error("Expired Gram metadata cleanup failed:", deleteError.message); return json({ error: "Media was removed but expired metadata cleanup failed." }, 500); }
  return json({ expired: rows.length, removed: paths.length, at: now });
});
