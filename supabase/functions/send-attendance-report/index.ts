import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";
import { brandedEmail } from "./email-template.ts";
import { PDFDocument, StandardFonts, rgb } from "npm:pdf-lib@1.17.1";
import { Buffer } from "node:buffer";

const cors = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type":"application/json" } });
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]!));
const dateLabel = (v: string) => { const d=new Date(v); return Number.isNaN(d.getTime())?"To be announced":d.toLocaleDateString("en-IN",{day:"2-digit",month:"long",year:"numeric",timeZone:"Asia/Kolkata"}); };
const timeLabel = (v: string) => { const d=new Date(v); return Number.isNaN(d.getTime())?"To be announced":d.toLocaleTimeString("en-IN",{hour:"numeric",minute:"2-digit",timeZone:"Asia/Kolkata"}); };
const stampLabel = (v?: string|null) => { if(!v)return "Not recorded"; const d=new Date(v); return Number.isNaN(d.getTime())?"Not recorded":d.toLocaleString("en-IN",{day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",timeZone:"Asia/Kolkata"}); };
const safePdf = (v: unknown) => String(v ?? "").replace(/[^\x20-\x7E\xA0-\xFF]/g,"?");
const statusLabel = (s: string) => ({present:"Present",absent:"Absent",pending:"Pending",not_attending:"Not attending"}[s]||"Pending");
const hex = (v: string) => { const n=v.replace("#",""); return rgb(parseInt(n.slice(0,2),16)/255,parseInt(n.slice(2,4),16)/255,parseInt(n.slice(4,6),16)/255); };


async function buildPersonalPdf(person:any, rows:any[], stats:any, attendanceRate:number, rangeStart:string, rangeEnd:string) {
 const pdf=await PDFDocument.create();
 pdf.setTitle("Personal Attendance Report - "+String(person.name||"Kinetic Crew Member"));
 pdf.setAuthor("KINETIC CREW");
 const regular=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const logo=await pdf.embedJpg(Uint8Array.from(atob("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
EREAEREAf/9k
"),ch=>ch.charCodeAt(0)));
 const W=595.28,H=841.89,m=42;
 const c=(v:string)=>hex(v),white=c("#FFFFFF"),ink=c("#24232B"),muted=c("#77747E"),purple=c("#42105F"),magenta=c("#B51C62"),pink=c("#F078A8"),paper=c("#F4F1F5"),soft=c("#E9E3EC");
 const fit=(v:unknown,font:any,size:number,width:number)=>{let t=safePdf(v);while(t.length>3&&font.widthOfTextAtSize(t,size)>width)t=t.slice(0,-4)+"...";return t;};
 const line=(p:any,x1:number,y1:number,x2:number,y2:number,color:any,w=1)=>p.drawLine({start:{x:x1,y:y1},end:{x:x2,y:y2},color,thickness:w});
 function header(page:any,continued=false){
  page.drawRectangle({x:0,y:0,width:W,height:H,color:paper});
  page.drawRectangle({x:0,y:H-218,width:W,height:218,color:purple});
  for(let i=-8;i<34;i++){const x=i*25;line(page,x,H-5,x+205,H-215,magenta,.65);line(page,x+205,H-5,x,H-215,pink,.45);}
  page.drawRectangle({x:28,y:H-190,width:W-56,height:140,color:ink,borderColor:magenta,borderWidth:1.6});
  const logoSize=logo.scaleToFit(112,48);page.drawImage(logo,{x:48,y:H-105,width:logoSize.width,height:logoSize.height});
  page.drawText(continued?"PERSONAL ATTENDANCE / CONTINUED":"PERSONAL ATTENDANCE REPORT",{x:48,y:H-143,size:18,font:bold,color:white});
  page.drawText("OFFICIAL MEMBER STATEMENT",{x:49,y:H-164,size:7.5,font:bold,color:c("#D9C9DD"),characterSpacing:1.2});
  page.drawRectangle({x:0,y:0,width:W,height:48,color:ink});
  page.drawText("KINETIC CREW  |  PRIVATE MEMBER RECORD",{x:42,y:20,size:7,font:bold,color:c("#E8DDEB"),characterSpacing:.5});
  page.drawText("Generated "+stampLabel(new Date().toISOString()),{x:W-190,y:20,size:6.5,font:regular,color:c("#C4BBC9")});
 }
 let page=pdf.addPage([W,H]);header(page);
 let y=H-254;
 page.drawText(fit(person.name||"Crew member",bold,17,W-2*m),{x:m,y,size:17,font:bold,color:ink});y-=20;
 page.drawText("Member: "+fit(person.email||"Verified crew account",regular,9,W-2*m),{x:m,y,size:9,font:regular,color:muted});y-=15;
 page.drawText("Reporting period: "+dateLabel(rangeStart)+" - "+dateLabel(rangeEnd),{x:m,y,size:8.5,font:regular,color:muted});y-=28;
 const decided=stats.present+stats.absent;
 const boxes=[["ATTENDANCE RATE",attendanceRate+"%"],["TOTAL EVENTS",String(stats.total)],["PRESENT",String(stats.present)],["ABSENT",String(stats.absent)]],gap=8,bw=(W-2*m-gap*3)/4;
 boxes.forEach((b,i)=>{const x=m+i*(bw+gap);page.drawRectangle({x,y:y-55,width:bw,height:62,color:ink,borderColor:i===0?magenta:c("#55515E"),borderWidth:1});page.drawText(b[0],{x:x+8,y:y-13,size:5.8,font:bold,color:c("#D5C9D9")});page.drawText(b[1],{x:x+8,y:y-39,size:17,font:bold,color:i===0?pink:white});});
 y-=83;
 page.drawText("ATTENDANCE BREAKDOWN",{x:m,y,size:9,font:bold,color:magenta,characterSpacing:1});y-=18;
 const chart=[["Present",stats.present,c("#2C9A76")],["Absent",stats.absent,c("#D45A70")],["Pending",stats.pending,c("#D2A64E")],["Not attending",stats.notAttending,c("#8B7C9B")]];
 const max=Math.max(1,...chart.map(x=>Number(x[1])||0)),barMax=365;
 chart.forEach((item,i)=>{const yy=y-i*31;page.drawText(String(item[0]).toUpperCase(),{x:m,y:yy,size:7,font:bold,color:muted});page.drawRectangle({x:m+104,y:yy-3,width:barMax,height:11,color:soft});const n=Number(item[1])||0;if(n)page.drawRectangle({x:m+104,y:yy-3,width:Math.max(3,barMax*n/max),height:11,color:item[2]});page.drawText(String(n),{x:m+482,y:yy-2,size:8,font:bold,color:ink});});
 y-=chart.length*31+16;
 page.drawText("EVENT-BY-EVENT HISTORY",{x:m,y,size:9,font:bold,color:magenta,characterSpacing:1});y-=18;
 const drawHead=()=>{page.drawRectangle({x:m,y:y-7,width:W-2*m,height:22,color:ink});page.drawText("EVENT",{x:m+8,y:y,size:7,font:bold,color:white});page.drawText("EVENT DATE",{x:m+280,y:y,size:7,font:bold,color:white});page.drawText("STATUS",{x:m+390,y:y,size:7,font:bold,color:white});page.drawText("CHECK-IN",{x:m+455,y:y,size:6.2,font:bold,color:white});y-=24;};
 drawHead();
 for(let i=0;i<rows.length;i++){
  if(y<90){page=pdf.addPage([W,H]);header(page,true);y=H-250;page.drawText("EVENT-BY-EVENT HISTORY",{x:m,y,size:9,font:bold,color:magenta,characterSpacing:1});y-=18;drawHead();}
  const r=rows[i];if(i%2===0)page.drawRectangle({x:m,y:y-7,width:W-2*m,height:24,color:soft});
  page.drawText(fit(r.event_title||"Crew event",regular,7.1,260),{x:m+8,y,size:7.1,font:regular,color:ink});
  page.drawText(fit(dateLabel(r.event_date||r.starts_at||""),regular,6.7,100),{x:m+280,y,size:6.7,font:regular,color:muted});
  const st=statusLabel(r.status);
  page.drawText(fit(st.toUpperCase(),bold,6.4,60),{x:m+390,y,size:6.4,font:bold,color:r.status==="present"?c("#247A5C"):r.status==="absent"?c("#B44C61"):muted});
  page.drawText(fit(r.marked_at?stampLabel(r.marked_at):"—",regular,5.5,70),{x:m+455,y,size:5.5,font:regular,color:muted});
  y-=24;
 }
 if(y<92){page=pdf.addPage([W,H]);header(page,true);y=H-250;}
 y-=8;page.drawRectangle({x:m,y:y-39,width:W-2*m,height:43,color:ink,borderColor:magenta,borderWidth:.8});
 page.drawText("ATTENDANCE RATE = PRESENT / (PRESENT + ABSENT)",{x:m+10,y:y-14,size:7,font:bold,color:pink});
 page.drawText("Pending and Not attending are excluded from the percentage.",{x:m+10,y:y-29,size:7,font:regular,color:white});
 return await pdf.save();
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"POST required."},405);
 try{
  const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!anon||!service)return json({error:"Supabase function secrets are incomplete."},503);
  const auth=req.headers.get("Authorization")||"",userClient=createClient(url,anon,{global:{headers:{Authorization:auth}}});
  const {data:{user},error:authError}=await userClient.auth.getUser();
  if(authError||!user)return json({error:"Sign in required."},401);
  const db=createClient(url,service);
  const {data:profile,error:profileError}=await db.from("crew_profiles").select("auth_id,role,name,email,created_at").eq("auth_id",user.id).maybeSingle();
  if(profileError||!profile)return json({error:"Crew profile not found."},403);
  const role=String(profile.role||"");
  if(!["member","admin","super_admin"].includes(role))return json({error:"Your role cannot request attendance reports."},403);

  const body=await req.json(),eventId=String(body.eventId||"").trim();
  const ownEmail=String(user.email||profile.email||"").trim().toLowerCase(),requestedEmail=String(body.toEmail||"").trim().toLowerCase();
  if(role==="member"&&requestedEmail&&requestedEmail!==ownEmail)return json({error:"Members can request only their own attendance report."},403);
  const targetEmail=role==="member"?ownEmail:(requestedEmail||ownEmail);
  if(!targetEmail||! /^\\S+@\\S+\\.\\S+$/.test(targetEmail))return json({error:"Enter a valid crew member email address."},400);
  let targetProfile:any=role==="member"?profile:null;
  if(!targetProfile||String(targetProfile.email||"").toLowerCase()!==targetEmail){
   const {data:found,error:findError}=await db.from("crew_profiles").select("auth_id,role,name,email,created_at").ilike("email",targetEmail).maybeSingle();
   if(findError)throw findError;
   targetProfile=found;
  }
  if(!targetProfile)return json({error:"No Kinetic Crew member account was found for that email address. Enter the member's registered crew email."},404);
  const targetId=String(targetProfile.auth_id||"");
  if(!targetId)return json({error:"The selected member does not have a linked crew account."},409);
  if(role==="member"&&targetId!==user.id)return json({error:"Members can request only their own attendance report."},403);
  const recipientEmail=targetEmail;
  const target={id:targetId,name:String(targetProfile.name||"Crew member"),email:targetEmail,created_at:targetProfile.created_at||null};
  const historyStartAt=String(target.created_at||"");
  const nowIso=new Date().toISOString(),nowMs=Date.now();
  const [{data:events,error:eventError},{data:registrations,error:regError},{data:attendanceRows,error:attError},{data:finalizedRows,error:finalError}]=await Promise.all([
   db.from("crew_events").select("id,title,location,starts_at").order("starts_at",{ascending:true}),
   db.from("crew_registrations").select("event_id,member_id,registered_at").eq("member_id",targetId),
   db.from("crew_attendance").select("event_id,member_id,status,marked_at").eq("member_id",targetId),
   db.from("crew_event_finalizations").select("event_id")
  ]);
  if(eventError)throw eventError;if(regError)throw regError;if(attError)throw attError;if(finalError)throw finalError;
  const eventMap=new Map((events||[]).map((e:any)=>[String(e.id),e]));
  const attendanceMap=new Map((attendanceRows||[]).map((a:any)=>[String(a.event_id),a]));
  const finalizedSet=new Set((finalizedRows||[]).map((x:any)=>String(x.event_id)));
  const rows=(registrations||[]).map((r:any)=>{
   const ev=eventMap.get(String(r.event_id));if(!ev)return null;
   const when=ev.starts_at||r.registered_at||null,eventMs=when?new Date(when).getTime():NaN,a:any=attendanceMap.get(String(r.event_id)),markedMs=a?.marked_at?new Date(a.marked_at).getTime():NaN;
   if(!Number.isFinite(eventMs)||(eventMs>nowMs&&(!Number.isFinite(markedMs)||markedMs>nowMs)))return null;
   const status=String(a?.status||(finalizedSet.has(String(r.event_id))?"absent":"pending"));
   return {member_id:targetId,event_id:String(r.event_id),event_title:String(ev.title||"Crew event"),event_date:when,status,marked_at:a?.marked_at||null};
  }).filter(Boolean).sort((x:any,y:any)=>new Date(x.event_date).getTime()-new Date(y.event_date).getTime());
  if(!rows.length)return json({error:"No attendance history was found for "+target.name+". The member must have at least one registered past event or a recorded check-in."},404);
  const event={id:"personal-history",title:"Your Kinetic Crew attendance journey",location:"All crew events",starts_at:nowIso};
  const scope="personal";
  const stats={total:rows.length,present:rows.filter((r:any)=>r.status==="present").length,absent:rows.filter((r:any)=>r.status==="absent").length,pending:rows.filter((r:any)=>r.status==="pending").length,notAttending:rows.filter((r:any)=>r.status==="not_attending").length};
  const decided=stats.present+stats.absent;
  const attendanceRate=decided?Math.round(stats.present/decided*100):0;
  const reportThrough=new Date();
  const smtpUser=Deno.env.get("SMTP_USER")||"kineticcreww@gmail.com",smtpPass=Deno.env.get("SMTP_PASS");
  if(!smtpPass)return json({error:"Gmail SMTP is not configured. Add SMTP_PASS to Supabase Edge Function secrets."},503);
  const mailer=nodemailer.createTransport({host:"smtp.gmail.com",port:465,secure:true,auth:{user:smtpUser,pass:smtpPass}});
  try{await mailer.verify();}catch(error){const detail=String(error instanceof Error?error.message:"SMTP authentication failed");console.error("attendance report SMTP verification failed:",detail);return json({error:/535|BadCredentials|Username and Password not accepted|Invalid login/i.test(detail)?"Gmail rejected SMTP authentication. Update SMTP_USER and the Google App Password in Supabase function secrets.":"Could not connect to Gmail SMTP. Check SMTP_USER and SMTP_PASS."},503);}
  const pdfBytes=await buildPersonalPdf(target,rows,stats,attendanceRate,historyStartAt||rows[0].event_date,reportThrough.toISOString());
  const subject="Your Kinetic Crew attendance report";

  const summary=[["Total events",stats.total],["Present",stats.present],["Absent",stats.absent],["Pending",stats.pending],["Not attending",stats.notAttending]];
  const bar=(label:string,value:number,color:string)=>{const width=stats.total?Math.round(value/stats.total*100):0;return "<tr><td style='padding:7px 0;color:#d4ced9;font-size:12px;width:105px'>"+label+"</td><td style='padding:7px 0'><table role='presentation' width='100%' cellspacing='0' cellpadding='0'><tr><td width='"+width+"%' style='height:9px;background:"+color+";border-radius:8px;font-size:1px;line-height:1px'>&nbsp;</td><td style='height:9px;background:#3c3945;border-radius:8px;font-size:1px;line-height:1px'>&nbsp;</td></tr></table></td><td align='right' style='padding:7px 0 7px 10px;color:#fff;font-size:12px;font-weight:bold;width:24px'>"+value+"</td></tr>";};
  const content='<p style="margin:0 0 16px;color:#e5e1e8;font-size:14px;line-height:1.65;">Hi <b>'+esc(target.name)+'</b>,</p><p style="margin:0 0 20px;color:#c2bec8;font-size:13px;line-height:1.7;">Here is your personal Kinetic Crew attendance summary from <b>'+dateLabel(historyStartAt||rows[0].event_date)+'</b> through <b>'+dateLabel(reportThrough.toISOString())+'</b>. Your detailed event-by-event statement is attached as a branded PDF.</p><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:separate;border-spacing:6px;"><tr><td width="50%" style="padding:16px;border:1px solid #5a3c64;border-radius:14px;background:#282330;"><div style="font-size:10px;color:#cbbbd3;letter-spacing:1px;">ATTENDANCE RATE</div><div style="font-size:32px;font-weight:800;color:#ffad7c;">'+attendanceRate+'%</div><div style="font-size:10px;color:#bcb4c3;">'+stats.present+' present of '+decided+' decided</div></td><td width="50%" style="padding:16px;border:1px solid #41404c;border-radius:14px;background:#24232d;"><div style="font-size:10px;color:#cbbbd3;letter-spacing:1px;">TOTAL EVENTS</div><div style="font-size:32px;font-weight:800;color:#fff;">'+stats.total+'</div><div style="font-size:10px;color:#bcb4c3;">Recorded for you</div></td></tr></table><div style="margin:18px 0 8px;padding:16px;border:1px solid #41404c;border-radius:14px;background:#24232d;"><div style="font-size:11px;color:#ffad7c;font-weight:700;letter-spacing:1px;margin-bottom:10px;">YOUR ATTENDANCE GRAPH</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;">'+bar("Present",stats.present,"#36b88a")+bar("Absent",stats.absent,"#ed667c")+bar("Pending",stats.pending,"#e5b95e")+bar("Not attending",stats.notAttending,"#9b8ba9")+'</table><div style="margin-top:12px;height:8px;background:#3c3945;border-radius:8px;overflow:hidden;"><div style="height:8px;width:'+attendanceRate+'%;background:linear-gradient(90deg,#ff9a70,#d875ba,#8b75ef);border-radius:8px;"></div></div><p style="margin:9px 0 0;color:#aaa4b2;font-size:10px;">Attendance rate = Present ÷ (Present + Absent). Pending and Not attending are excluded.</p></div><p style="margin:18px 0 0;color:#c2bec8;font-size:12px;line-height:1.65;">The attached PDF contains your personal event history and attendance breakdown. No other member records are included.</p><p style="margin:20px 0 0;color:#f4f0f5;font-size:13px;font-weight:700;">Keep moving. Keep growing.<br>KINETIC CREW</p>';
  const html=brandedEmail({eyebrow:"YOUR PERSONAL ATTENDANCE",title:"Your attendance report",subtitle:dateLabel(historyStartAt||rows[0].event_date)+" – "+dateLabel(reportThrough.toISOString()),contentHtml:content,footerNote:"Private member statement · Includes only "+target.name+"'s attendance records."});
  await mailer.sendMail({from:'"KINETIC CREW" <'+smtpUser+'>',to:recipientEmail,subject,html,attachments:[{filename:"kinetic-crew-personal-attendance.pdf",content:Buffer.from(pdfBytes),contentType:"application/pdf"}]});
  return json({ok:true,sent:1,scope:"personal",reportRows:rows.length,targetMember:target.name,summary:stats,attendanceRate,rangeStart:historyStartAt,rangeEnd:reportThrough.toISOString(),pdfAttached:true});
 }catch(error){console.error("send-attendance-report:",error);return json({error:error instanceof Error?error.message:"Attendance report email failed."},500);}
});
