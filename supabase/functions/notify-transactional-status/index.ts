import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const APP_ORIGIN=(Deno.env.get("KC_APP_ORIGIN")||"https://kineticcrew.vercel.app").replace(/\/+$/,"");
function b64url(input:Uint8Array|string){const bytes=typeof input==="string"?new TextEncoder().encode(input):input;let binary="";bytes.forEach(b=>binary+=String.fromCharCode(b));return btoa(binary).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");}
function pemBytes(pem:string){return Uint8Array.from(atob(pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,"")),c=>c.charCodeAt(0));}
async function googleAccessToken(){
 const email=Deno.env.get("FCM_CLIENT_EMAIL"),privateKey=Deno.env.get("FCM_PRIVATE_KEY")?.replace(/\\n/g,"\n");
 if(!email||!privateKey)throw new Error("Firebase service-account secrets are incomplete.");
 const now=Math.floor(Date.now()/1000),header=b64url(JSON.stringify({alg:"RS256",typ:"JWT"})),claims=b64url(JSON.stringify({iss:email,scope:"https://www.googleapis.com/auth/firebase.messaging",aud:"https://oauth2.googleapis.com/token",iat:now,exp:now+3600}));
 const unsigned=header+"."+claims,key=await crypto.subtle.importKey("pkcs8",pemBytes(privateKey),{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
 const signature=new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key,new TextEncoder().encode(unsigned)));
 const response=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:unsigned+"."+b64url(signature)})});
 const data=await response.json();if(!response.ok)throw new Error(data.error_description||"Firebase authentication failed.");return data.access_token as string;
}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"POST required."},405);
 const supabaseUrl=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
 const userClient=createClient(supabaseUrl,anon,{global:{headers:{Authorization:req.headers.get("Authorization")||""}}});
 const {data:auth,error:authError}=await userClient.auth.getUser();if(authError||!auth.user)return json({error:"Sign in required."},401);
 const admin=createClient(supabaseUrl,service);
 try{
  const body=await req.json(),kind=String(body.kind||""),id=String(body.id||""),status=String(body.status||"");
  if(!["wardrobe_order","reward_gift"].includes(kind)||! /^[0-9a-f-]{36}$/i.test(id))return json({error:"Invalid order or gift notification request."},400);
  const allowed=kind==="wardrobe_order"?["order_confirmed","out_for_delivery","collect_from_admin","delivered"]:["approved","collect_from_admin","fulfilled"];
  if(!allowed.includes(status))return json({error:"This status does not send a member notification."},400);
  const [{data:actor,error:actorError},{data:entity,error:entityError}]=await Promise.all([
   admin.from("crew_profiles").select("auth_id,role,approval_status").eq("auth_id",auth.user.id).maybeSingle(),
   kind==="wardrobe_order"
    ?admin.from("crew_wardrobe_orders").select("id,order_code,member_id,status,item_id").eq("id",id).maybeSingle()
    :admin.from("crew_reward_redemptions").select("id,user_id,status,reward_id,points_cost").eq("id",id).maybeSingle()
  ]);
  if(actorError)throw actorError;if(entityError)throw entityError;
  if(!actor||actor.approval_status!=="approved"||!["admin","super_admin"].includes(actor.role))return json({error:"Approved admin access required."},403);
  if(!entity||entity.status!==status)return json({error:"The order or gift has not reached this status."},409);
  let recipientId="",title="",message="",detail="";
  if(kind==="wardrobe_order"){
   recipientId=String(entity.member_id);
   const {data:item,error}=await admin.from("crew_wardrobe_items").select("title").eq("id",entity.item_id).maybeSingle();if(error)throw error;
   detail=String(item?.title||"your wardrobe order");
   if(status==="order_confirmed"){title="Wardrobe order confirmed ✓";message="Your order "+entity.order_code+" is confirmed.";}
   if(status==="out_for_delivery"){title="Your wardrobe delivery OTP is ready";message="Your "+detail+" is out for delivery. Open My Orders in Kinetic Crew to view your OTP securely.";}
   if(status==="collect_from_admin"){title="Your order is ready to collect";message=detail+" is ready for collection from the Kinetic Crew admin. Open My Orders to view your OTP.";}
   if(status==="delivered"){title="Wardrobe order delivered";message="Your "+detail+" has been marked as delivered. Enjoy!"}
  }else{
   recipientId=String(entity.user_id);
   const {data:reward,error}=await admin.from("crew_reward_catalog").select("title,reward_type").eq("id",entity.reward_id).maybeSingle();if(error)throw error;
   if(!reward||reward.reward_type!=="gift")return json({error:"Only physical KC gifts use these notifications."},400);
   detail=String(reward.title||"your KC gift");
   if(status==="approved"){title="KC Rewards gift confirmed ✓";message=detail+" is approved. Your points have been deducted and preparation will begin.";}
   if(status==="collect_from_admin"){title="Your KC gift is ready to collect";message=detail+" is ready for collection from the Kinetic Crew admin.";}
   if(status==="fulfilled"){title="KC Rewards gift delivered";message="Your "+detail+" has been marked as delivered. Enjoy!"}
  }
  if(recipientId===auth.user.id)return json({ok:true,skipped:true,message:"No self-notification was sent."});
  const {data:devices,error:deviceError}=await admin.from("crew_push_tokens").select("token").eq("auth_id",recipientId);
  if(deviceError)throw deviceError;
  const tokens=[...new Set((devices||[]).map((d:any)=>String(d.token||"")).filter(Boolean))];
  if(!tokens.length)return json({ok:true,sent:0,message:"The member has no registered app notification device."});
  const eventKey=kind+":"+id+":"+status;
  const {error:claimError}=await admin.from("crew_transactional_push_log").insert({event_key:eventKey,recipient_auth_id:recipientId,entity_type:kind,entity_id:id,status});
  if(claimError?.code==="23505")return json({ok:true,alreadySent:true,sent:0,message:"This status notification has already been sent."});
  if(claimError)throw claimError;
  const projectId=Deno.env.get("FCM_PROJECT_ID");if(!projectId)throw new Error("FCM_PROJECT_ID secret is missing.");
  const accessToken=await googleAccessToken(),notificationId="kc-"+eventKey;
  const target=kind==="wardrobe_order"?"/?kc_notification_view=notifications&kc_open_wardrobe_orders=1":"/?kc_notification_view=notifications&kc_open_rewards=1";
  let sent=0,failed=0;const invalid:string[]=[];
  for(const token of tokens){
   const response=await fetch("https://fcm.googleapis.com/v1/projects/"+projectId+"/messages:send",{method:"POST",headers:{Authorization:"Bearer "+accessToken,"Content-Type":"application/json"},body:JSON.stringify({message:{token,notification:{title,body:message},webpush:{notification:{title,body:message,icon:"/icon.svg",badge:"/kc-notification-badge.svg",tag:notificationId,renotify:false},fcmOptions:{link:APP_ORIGIN+target}},android:{priority:"HIGH",notification:{channel_id:"crew_updates",sound:"default",icon:"ic_stat_notification",tag:notificationId}},data:{url:target,notificationId,notificationType:kind==="wardrobe_order"?"wardrobe_order_status":"reward_gift_status",entityId:id,status}}})});
   if(response.ok)sent++;else{const detail=JSON.stringify(await response.json());if(detail.includes("UNREGISTERED")||detail.includes("registration-token-not-registered")||detail.includes("INVALID_ARGUMENT"))invalid.push(token);else failed++;}
  }
  if(invalid.length)await admin.from("crew_push_tokens").delete().in("token",invalid);
  return json({ok:true,sent,failed,removed:invalid.length,message:"Status notification processed."});
 }catch(error){console.error("notify-transactional-status:",error);return json({error:error instanceof Error?error.message:"Status notification failed."},500);}
});
