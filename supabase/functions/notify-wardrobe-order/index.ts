import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]!));
const labels: Record<string,string> = {
 placed:"Order placed", confirmed:"Order confirmed", preparing:"Your item is being prepared",
 ready_for_pickup:"Your item is ready for collection", issued:"Your item has been handed over",
 cancelled:"Your order was cancelled", returned:"Your return has been recorded",
};
function b64url(input: Uint8Array | string) {
 const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
 let binary = ""; bytes.forEach(b => binary += String.fromCharCode(b));
 return btoa(binary).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
}
function pemBytes(pem: string) {
 return Uint8Array.from(atob(pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,"")),c=>c.charCodeAt(0));
}
async function googleAccessToken() {
 const email=Deno.env.get("FCM_CLIENT_EMAIL"), keyText=Deno.env.get("FCM_PRIVATE_KEY")?.replace(/\\n/g,"\n"), projectId=Deno.env.get("FCM_PROJECT_ID");
 if(!email||!keyText||!projectId)throw new Error("Firebase push secrets are not configured.");
 const now=Math.floor(Date.now()/1000),header=b64url(JSON.stringify({alg:"RS256",typ:"JWT"}));
 const claims=b64url(JSON.stringify({iss:email,scope:"https://www.googleapis.com/auth/firebase.messaging",aud:"https://oauth2.googleapis.com/token",iat:now,exp:now+3600}));
 const unsigned=header+"."+claims;
 const key=await crypto.subtle.importKey("pkcs8",pemBytes(keyText),{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
 const sig=new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key,new TextEncoder().encode(unsigned)));
 const response=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:unsigned+"."+b64url(sig)})});
 const data=await response.json();if(!response.ok)throw new Error(data.error_description||"Firebase authentication failed.");
 return {accessToken:data.access_token as string,projectId};
}

Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"POST required."},405);
 const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
 const authHeader=req.headers.get("Authorization")||"";
 const userClient=createClient(url,anon,{global:{headers:{Authorization:authHeader}}});
 const {data:authData,error:authError}=await userClient.auth.getUser();
 if(authError||!authData.user)return json({error:"Sign in required."},401);
 const admin=createClient(url,service);
 try{
  const body=await req.json(),orderId=String(body.orderId||"");
  if(!/^[0-9a-f-]{36}$/i.test(orderId))return json({error:"A valid wardrobe order is required."},400);
  const [{data:actor,error:actorError},{data:order,error:orderError}]=await Promise.all([
   admin.from("crew_profiles").select("auth_id,role,approval_status,name").eq("auth_id",authData.user.id).maybeSingle(),
   admin.from("crew_wardrobe_orders").select("id,order_code,item_id,member_id,quantity,size,note,status,admin_note,updated_at").eq("id",orderId).maybeSingle(),
  ]);
  if(actorError)throw actorError;if(orderError)throw orderError;
  if(!actor||actor.approval_status!=="approved")return json({error:"Approved crew membership required."},403);
  if(!order)return json({error:"Wardrobe order not found."},404);
  const isAdmin=["admin","super_admin"].includes(actor.role),isOwner=String(order.member_id)===String(authData.user.id);
  if(!isAdmin&&!isOwner)return json({error:"You cannot notify another member about this order."},403);
  if(!isAdmin&&!["placed","cancelled"].includes(order.status))return json({error:"Only the order owner or an admin can send this order update."},403);
  if(!labels[order.status])return json({error:"Unsupported order status."},400);

  const [{data:member,error:memberError},{data:item,error:itemError}]=await Promise.all([
   admin.from("crew_profiles").select("auth_id,name,email").eq("auth_id",order.member_id).maybeSingle(),
   admin.from("crew_wardrobe_items").select("title,category").eq("id",order.item_id).maybeSingle(),
  ]);
  if(memberError)throw memberError;if(itemError)throw itemError;if(!member)return json({error:"Order member profile not found."},404);
  const product=String(item?.title||"Kinetic Crew wardrobe item"),appOrigin=(Deno.env.get("KC_APP_ORIGIN")||"https://kineticcrew.vercel.app").replace(/\/+$/,"");
  const appUrl=appOrigin+"/app?kc_notification_view=notifications";
  const orderFacts=order.order_code+" · "+product+" · Size "+order.size+" · Qty "+order.quantity;
  const recipients:any[]=[{...member,kind:"member",title:"Wardrobe update · "+order.order_code,body:labels[order.status]+": "+orderFacts}];
  // A new request or member cancellation also needs to reach the wardrobe team.
  if(!isAdmin&&["placed","cancelled"].includes(order.status)){
   const {data:admins,error}=await admin.from("crew_profiles").select("auth_id,name,email").eq("approval_status","approved").in("role",["admin","super_admin"]);
   if(error)throw error;
   for(const p of admins||[])recipients.push({...p,kind:"admin",title:order.status==="placed"?"New wardrobe order · "+order.order_code:"Wardrobe order cancelled · "+order.order_code,
    body:(order.status==="placed"?"New order request from ":"Member cancelled an order: ")+String(member.name||"Crew member")+" · "+orderFacts});
  }

  const emailResult={sent:0,skipped:0,failed:0,errors:[] as string[]};
  const smtpUser=Deno.env.get("SMTP_USER")||"kineticcreww@gmail.com",smtpPass=Deno.env.get("SMTP_PASS");
  if(!smtpPass)emailResult.errors.push("SMTP_PASS is not configured in Supabase Edge Function secrets.");
  else{
   const mailer=nodemailer.createTransport({host:"smtp.gmail.com",port:465,secure:true,auth:{user:smtpUser,pass:smtpPass}});
   for(const recipient of recipients){
    const email=String(recipient.email||"").trim().toLowerCase();
    if(!/^\S+@\S+\.\S+$/.test(email)){emailResult.skipped++;continue;}
    const key="wardrobe:"+order.id+":"+order.status+":"+new Date(order.updated_at).getTime();
    const stale=new Date(Date.now()-15*60*1000).toISOString();
    await admin.from("crew_email_delivery_log").delete().eq("idempotency_key",key).eq("recipient_email",email).eq("status","sending").lt("created_at",stale);
    const {data:claim,error:claimError}=await admin.from("crew_email_delivery_log").insert({idempotency_key:key,recipient_email:email,status:"sending"}).select("recipient_email").maybeSingle();
    if(claimError?.code==="23505"){emailResult.skipped++;continue;}
    if(claimError){emailResult.failed++;emailResult.errors.push(claimError.message);continue;}
    if(!claim){emailResult.skipped++;continue;}
    try{
     const content='<p style="color:#e5e1e8;font-size:15px;line-height:1.65">'+esc(recipient.body)+'</p><div style="padding:16px;border-radius:14px;background:#ffffff0b"><p><b>Order</b> · '+esc(order.order_code)+'</p><p><b>Item</b> · '+esc(product)+'</p><p><b>Size</b> · '+esc(order.size)+'</p><p><b>Quantity</b> · '+esc(order.quantity)+'</p><p><b>Status</b> · '+esc(labels[order.status])+'</p>'+(order.admin_note?'<p><b>Team note</b> · '+esc(order.admin_note)+'</p>':'')+'</div><p style="margin-top:24px"><a href="'+esc(appUrl)+'" style="display:inline-block;padding:13px 18px;border-radius:12px;background:#e9a0d0;color:#19121c;text-decoration:none;font-weight:bold">Open Kinetic Crew</a></p>';
     await mailer.sendMail({from:'"KINETIC CREW" <'+smtpUser+'>',to:email,subject:recipient.title+" | Kinetic Crew",text:recipient.body+"\n\n"+orderFacts+"\n\nOpen Kinetic Crew: "+appUrl,html:'<div style="margin:0;padding:32px 14px;background:#090910;color:#f8f5fa;font-family:Arial,sans-serif"><div style="max-width:560px;margin:auto;padding:26px;border:1px solid #ffffff24;border-radius:22px;background:linear-gradient(145deg,#24202e,#12131a)"><p style="color:#e9a1cb;font-size:10px;letter-spacing:3px;font-weight:bold">KINETIC CREW · WARDROBE</p><h1>'+esc(recipient.title)+'</h1>'+content+'<p style="margin-top:25px;color:#928a9a;font-size:11px">Move as one · Kinetic Crew</p></div></div>'});
     const {error:logError}=await admin.from("crew_email_delivery_log").update({status:"sent",sent_at:new Date().toISOString()}).eq("idempotency_key",key).eq("recipient_email",email);
     if(logError)throw logError;emailResult.sent++;
    }catch(error){
     await admin.from("crew_email_delivery_log").delete().eq("idempotency_key",key).eq("recipient_email",email);
     emailResult.failed++;emailResult.errors.push(error instanceof Error?error.message:"Email delivery failed.");
    }
   }
  }

  const pushResult={sent:0,skipped:0,failed:0,errors:[] as string[]};
  try{
   const ids=[...new Set(recipients.map(r=>String(r.auth_id)))];
   const {data:devices,error:deviceError}=await admin.from("crew_push_tokens").select("token,auth_id").in("auth_id",ids);
   if(deviceError)throw deviceError;
   const tokens=[...(devices||[])];
   if(!tokens.length)pushResult.skipped=1;
   else{
    const {accessToken,projectId}=await googleAccessToken();
    const recipientMap=new Map(recipients.map(r=>[String(r.auth_id),r]));
    for(const device of tokens){
     const recipient=recipientMap.get(String(device.auth_id));if(!recipient)continue;
     const notificationId="wardrobe-"+order.id+"-"+order.status+"-"+new Date(order.updated_at).getTime();
     const notificationUrl=new URL(appUrl);
     const response=await fetch("https://fcm.googleapis.com/v1/projects/"+projectId+"/messages:send",{method:"POST",headers:{Authorization:"Bearer "+accessToken,"Content-Type":"application/json"},body:JSON.stringify({message:{
      token:String(device.token),notification:{title:recipient.title,body:recipient.body},
      webpush:{notification:{title:recipient.title,body:recipient.body,icon:"/icon.svg",badge:"/kc-notification-badge.svg",tag:notificationId,renotify:false},fcmOptions:{link:notificationUrl.toString()}},
      android:{priority:"HIGH",notification:{channel_id:"crew_updates",sound:"default",icon:"ic_stat_notification",tag:notificationId}},
      data:{url:notificationUrl.pathname+notificationUrl.search,notificationId,notificationType:"wardrobe_order",orderId:order.id,orderCode:order.order_code,status:order.status}
     }})});
     if(response.ok)pushResult.sent++;
     else{const detail=JSON.stringify(await response.json());if(detail.includes("UNREGISTERED")||detail.includes("registration-token-not-registered")||detail.includes("INVALID_ARGUMENT"))await admin.from("crew_push_tokens").delete().eq("token",device.token);else{pushResult.failed++;pushResult.errors.push(detail.slice(0,180));}}
    }
   }
  }catch(error){pushResult.failed++;pushResult.errors.push(error instanceof Error?error.message:"Push delivery failed.");}
  return json({ok:true,orderCode:order.order_code,status:order.status,email:emailResult,push:pushResult});
 }catch(error){console.error("notify-wardrobe-order:",error);return json({error:error instanceof Error?error.message:"Wardrobe notification failed."},500);}
});
