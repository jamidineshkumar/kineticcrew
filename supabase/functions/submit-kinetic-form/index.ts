import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const esc=(v:unknown)=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"POST required."},405);
 try{
  const raw=await req.text();if(raw.length>5000000)return json({error:"Submission is too large."},413);
  const body=JSON.parse(raw),slug=String(body.slug||"").trim().toLowerCase(),answers=body.answers;
  if(!/^[a-z0-9]{8,16}$/.test(slug)||!answers||typeof answers!=="object"||Array.isArray(answers))return json({error:"Invalid form submission."},400);
  const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:form,error:formError}=await db.rpc("crew_forms_api",{p_action:"public_get",p_payload:{slug}});
  if(formError||!form)return json({error:"This form is unavailable or closed."},404);
  const cfg=form.settings||{};
  if(cfg.collectEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(answers._respondent_email||"").trim()))return json({error:"Enter a valid email address."},400);
  const {error:submitError}=await db.rpc("crew_forms_api",{p_action:"public_submit",p_payload:{slug,answers}});
  if(submitError)return json({error:submitError.message||"Could not save response."},400);
  const emailField=(form.fields||[]).find((q:any)=>q.type==="email"),respondent=String(answers._respondent_email||(emailField?answers[emailField.id]:"")||"").trim();
  const targets=[...new Set([String(cfg.notifyEmail||"").trim(),respondent].filter(x=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)))];
  let sent=0,mailWarning="";
  if(targets.length){const smtpUser=Deno.env.get("SMTP_USER")||"kineticcreww@gmail.com",smtpPass=Deno.env.get("SMTP_PASS");if(!smtpPass)mailWarning="Submission saved, but SMTP_PASS is not configured.";else{
   const transport=nodemailer.createTransport({host:"smtp.gmail.com",port:465,secure:true,auth:{user:smtpUser,pass:smtpPass}});
   const rows=(form.fields||[]).map((q:any)=>'<tr><td style="padding:9px;border-bottom:1px solid #ddd;color:#655c6c">'+esc(q.label)+'</td><td style="padding:9px;border-bottom:1px solid #ddd;color:#211a26">'+esc(Array.isArray(answers[q.id])?answers[q.id].map((x:any)=>x?.name||x).join(", "):(answers[q.id]?.name||answers[q.id]||"—"))+'</td></tr>').join("");
   const content='<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;padding:24px;background:#17121d;color:#f8f4fa;border-radius:16px"><div style="color:#c58bf0;letter-spacing:2px;font-weight:bold">KINETIC FORMS</div><h2>'+esc(form.title)+'</h2><p>Your form response has been received.</p><table style="width:100%;border-collapse:collapse;background:#fff;color:#222">'+rows+'</table><p style="font-size:12px;color:#bbaec5">Powered by Kinetic Crew</p></div>';
   for(const to of targets){try{await transport.sendMail({from:'"KINETIC CREW" <'+smtpUser+'>',to,subject:(cfg.emailSubject||"Form response received")+" | "+String(form.title).slice(0,100),html:content,text:"A response was submitted to "+form.title});sent++;}catch(err){console.error("Kinetic Forms email error",String(err));}}
   await transport.close();if(sent<targets.length)mailWarning="Response saved; one or more emails could not be delivered.";
  }}
  return json({ok:true,message:"Response submitted.",emailsSent:sent,mailWarning});
 }catch(err){console.error("submit-kinetic-form",err);return json({error:err instanceof Error?err.message:"Submission failed."},500);}
});