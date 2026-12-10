import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]!));

Deno.serve(async req => {
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"POST required."},405);
 const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
 const userClient=createClient(url,anon,{global:{headers:{Authorization:req.headers.get("Authorization")||""}}});
 const {data:authData,error:authError}=await userClient.auth.getUser();
 if(authError||!authData.user)return json({error:"Sign in required."},401);
 const admin=createClient(url,service);
 try{
  const body=await req.json(),orderId=String(body.orderId||"");
  if(!/^[0-9a-f-]{36}$/i.test(orderId))return json({error:"A valid wardrobe order is required."},400);
  const [{data:actor,error:actorError},{data:order,error:orderError}]=await Promise.all([
   admin.from("crew_profiles").select("auth_id,role,approval_status").eq("auth_id",authData.user.id).maybeSingle(),
   admin.from("crew_wardrobe_orders").select("id,order_code,item_id,member_id,quantity,size,status,tracking_token").eq("id",orderId).maybeSingle(),
  ]);
  if(actorError)throw actorError;if(orderError)throw orderError;
  if(!actor||actor.approval_status!=="approved"||!["admin","super_admin"].includes(actor.role))return json({error:"Only approved wardrobe admins can send the order confirmation."},403);
  if(!order)return json({error:"Wardrobe order not found."},404);
  if(order.status!=="order_confirmed")return json({error:"The one-time tracking email is sent only after order confirmation."},409);

  const [{data:member,error:memberError},{data:item,error:itemError}]=await Promise.all([
   admin.from("crew_profiles").select("auth_id,name,email").eq("auth_id",order.member_id).maybeSingle(),
   admin.from("crew_wardrobe_items").select("title,category").eq("id",order.item_id).maybeSingle(),
  ]);
  if(memberError)throw memberError;if(itemError)throw itemError;
  if(!member)return json({error:"Order member profile not found."},404);
  const email=String(member.email||"").trim().toLowerCase();
  if(!/^\S+@\S+\.\S+$/.test(email))return json({error:"The member does not have a valid email address."},400);

  const key="wardrobe-tracking:"+order.id;
  const stale=new Date(Date.now()-15*60*1000).toISOString();
  await admin.from("crew_email_delivery_log").delete().eq("idempotency_key",key).eq("recipient_email",email).eq("status","sending").lt("created_at",stale);
  const {data:claim,error:claimError}=await admin.from("crew_email_delivery_log").insert({idempotency_key:key,recipient_email:email,status:"sending"}).select("recipient_email").maybeSingle();
  if(claimError?.code==="23505")return json({ok:true,alreadySent:true,message:"The one tracking email has already been sent. No duplicate email was sent."});
  if(claimError)throw claimError;
  if(!claim)return json({ok:true,alreadySent:true,message:"Tracking email already claimed."});

  const smtpUser=Deno.env.get("SMTP_USER")||"kineticcreww@gmail.com",smtpPass=Deno.env.get("SMTP_PASS");
  if(!smtpPass){await admin.from("crew_email_delivery_log").delete().eq("idempotency_key",key).eq("recipient_email",email);return json({error:"SMTP_PASS is not configured in Supabase Edge Function secrets."},503);}
  const appOrigin=(Deno.env.get("KC_APP_ORIGIN")||"https://kineticcrew.vercel.app").replace(/\/+$/,"");
  const trackingUrl=appOrigin+"/app?wardrobe_track="+encodeURIComponent(String(order.tracking_token));
  const product=String(item?.title||"Kinetic Crew wardrobe item");
  const facts=order.order_code+" · "+product+" · Size "+order.size+" · Qty "+order.quantity;
  const subject="Your Kinetic Crew wardrobe order is confirmed · "+order.order_code;
  const mailer=nodemailer.createTransport({host:"smtp.gmail.com",port:465,secure:true,auth:{user:smtpUser,pass:smtpPass}});
  try{
   await mailer.sendMail({
    from:'"KINETIC CREW" <'+smtpUser+'>',to:email,subject,
    text:"Hi "+String(member.name||"Crew member")+",\n\nYour wardrobe order is confirmed.\n"+facts+"\n\nUse this one permanent link to follow payment confirmation, processing updates, collection and delivery:\n"+trackingUrl+"\n\nWe will not send separate emails for each status update. Open the same link any time to see the latest status.\n\nKinetic Crew",
    html:'<div style="margin:0;padding:32px 14px;background:#090910;color:#f8f5fa;font-family:Arial,sans-serif"><div style="max-width:560px;margin:auto;padding:26px;border:1px solid #ffffff24;border-radius:22px;background:linear-gradient(145deg,#24202e,#12131a)"><p style="color:#e9a1cb;font-size:10px;letter-spacing:3px;font-weight:bold">KINETIC CREW · WARDROBE</p><h1 style="font-size:25px">Your order is confirmed.</h1><p style="color:#e5e1e8;line-height:1.65">Hi '+esc(member.name||"Crew member")+', your wardrobe order has been confirmed. This is the only tracking email you will receive for this order.</p><div style="padding:16px;border-radius:14px;background:#ffffff0b;line-height:1.8"><b>Order</b> · '+esc(order.order_code)+'<br><b>Item</b> · '+esc(product)+'<br><b>Size</b> · '+esc(order.size)+'<br><b>Quantity</b> · '+esc(order.quantity)+'</div><p style="color:#d6c9dc;line-height:1.6">Use the permanent tracking link below to see payment confirmation, processing updates, collection and delivery. The page updates as the crew team publishes each step.</p><p style="margin-top:24px"><a href="'+esc(trackingUrl)+'" style="display:inline-block;padding:14px 20px;border-radius:12px;background:#e9a0d0;color:#19121c;text-decoration:none;font-weight:bold">Track your wardrobe order ↗</a></p><p style="color:#928a9a;font-size:11px;word-break:break-all">If the button does not open, copy this link:<br>'+esc(trackingUrl)+'</p><p style="margin-top:25px;color:#928a9a;font-size:11px">Move as one · Kinetic Crew</p></div></div>'
   });
  }catch(error){
   await admin.from("crew_email_delivery_log").delete().eq("idempotency_key",key).eq("recipient_email",email);
   throw error;
  }
  const {error:logError}=await admin.from("crew_email_delivery_log").update({status:"sent",sent_at:new Date().toISOString()}).eq("idempotency_key",key).eq("recipient_email",email);
  if(logError)console.error("Tracking email sent; idempotency log remains claimed to prevent duplicate email:",logError);
  return json({ok:true,sent:true,logWarning:!!logError,message:"One permanent order-tracking email sent."});
 }catch(error){console.error("notify-wardrobe-order:",error);return json({error:error instanceof Error?error.message:"Wardrobe confirmation email failed."},500);}
});
