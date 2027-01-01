(()=>{'use strict';const old=window.kcMoreAdsAdminPage;if(!old)return;const $=s=>document.querySelector(s),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const db=()=>window.kcSupabase;let rows=[],page=1;const PAGE_SIZE=5;
const admin=()=>!!(window.KC_MORE_ADS_ADMIN?.isAdmin?.()||window.KC_MORE_ADS_ADMIN?.isSuperAdmin?.());
const toast=m=>{const t=$('#toast');if(t){t.textContent=m;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2500)}else alert(m)};
const local=v=>{if(!v)return '';let d=new Date(v),p=n=>String(n).padStart(2,'0');return isNaN(+d)?'':d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'T'+p(d.getHours())+':'+p(d.getMinutes())};
window.kcMoreAdsAdminPage=()=>{let banner=old().replace(/<section class="kc-more-ads-admin-panel"><h2 style="margin:0 0 8px">Optional in-app ads<\/h2>[\s\S]*?<\/section>/,'').replace('<header class="kc-more-ads-admin-hero"><small>ADMIN · PROMOTIONS</small><h1><em>Promotions</em></h1><p>Manage the existing promotional banner and optional in-app advertising from one place.</p></header>','');return '<section class="kc-more-ads-admin kc-promo-hub"><header class="kc-more-ads-admin-hero"><small>ADMIN · PROMOTIONS</small><h1><em>Promotions</em></h1><p>Select a section to manage.</p></header><div class="kc-promo-tiles"><button class="kc-promo-tile" data-promo="banner"><span>▧</span><b>Promotional Banner</b><small>Manage existing slides and event posters</small><i>Manage →</i></button><button class="kc-promo-tile" data-promo="ads"><span>◈</span><b>Ads</b><small>Campaigns, approvals and performance</small><i>Manage →</i></button></div><div id="promoBanner" hidden>'+banner+'</div><section id="promoAds" class="kc-more-ads-admin-panel" hidden><div class="kc-ads-head"><div><small>CAMPAIGN CONTROL</small><h2>Ads Manager</h2><p>External and Kinetic Crew campaigns · free launch · admin approval</p></div><button class="secondary" data-promo-back>← Promotions</button></div><div id="adsSummary" class="kc-ads-summary"></div><details class="kc-ads-section"><summary>Campaign settings</summary><div class="kc-ads-switches"><label><input id="adsOn" type="checkbox"> Enable advertising</label><label><input id="adsMore" type="checkbox"> More page banner</label><label><input id="adsEvents" type="checkbox"> Events carousel</label><label><input id="adsAppOpen" type="checkbox"> Full-screen ad (creative only)</label><small>Shows only the uploaded image or video edge-to-edge, with a single close (×) button. No sponsor label, text, caption, CTA or footer.</small><button id="adsSettings">Save settings</button></div></details><details class="kc-ads-section"><summary>Create campaign</summary><form id="adsForm" class="kc-ads-form"><input name="id" type="hidden"><input name="url" type="hidden"><input name="type" type="hidden"><div class="kc-ads-grid"><label>Advertiser type<select name="kind"><option value="internal">Kinetic Crew</option><option value="external">External business / brand</option></select></label><label>Business / brand<input name="brand" required maxlength="120"></label><label>Contact email<input name="email" type="email"></label><label>Campaign title<input name="title" required maxlength="100"></label><label>Format<select name="format"><option value="native">Native sponsored card</option><option value="banner">Dedicated banner ad</option></select></label><fieldset class="kc-ads-placement"><legend>Show campaign in</legend><label><input type="checkbox" name="placements" value="more"> More page banner</label><label><input type="checkbox" name="placements" value="events"> Events carousel</label><label><input type="checkbox" name="placements" value="app_open"> Full-screen ad (image/video + × only)</label></fieldset></div><label>Caption<textarea name="caption" maxlength="260" rows="2"></textarea></label><label>Image / video creative<input name="media" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif,video/mp4,video/webm" required></label><div id="adsPreview" hidden></div><label>Click destination (HTTPS)<input name="destination" type="url" placeholder="https://example.com"></label><div class="kc-ads-grid"><label>Start<input name="start" type="datetime-local"></label><label>End<input name="end" type="datetime-local"></label><label>Rotation seconds<input name="rotation" type="number" min="5" max="120" value="12"></label><label>Max displays per user per day<input name="cap" type="number" min="1" max="20" value="3"></label></div><button id="adsSubmit" type="submit">Save campaign for approval</button><small id="adsStatus"></small></form></details><div class="kc-ads-request-link"><b>External advertiser request form</b><a href="ads-request.html" target="_blank">Open form ↗</a></div><h3>Campaigns & approvals</h3><div id="adsList">Loading…</div><div id="adsPagination" class="kc-ads-pagination" aria-label="Campaign pages"></div></section></section>'};
function renderPagination(){const el=$('#adsPagination');if(!el)return;const pages=Math.max(1,Math.ceil(rows.length/PAGE_SIZE));page=Math.min(page,pages);el.innerHTML=pages>1?'<button type="button" class="secondary" data-ads-page="prev" '+(page===1?'disabled':'')+'>Previous</button><span>Page '+page+' of '+pages+'</span><button type="button" class="secondary" data-ads-page="next" '+(page===pages?'disabled':'')+'>Next</button>':'';}
async function load(){let root=$('#adsList');if(!root||!admin())return;try{let [a,s]=await Promise.all([db().rpc('crew_ads_admin_get'),db().rpc('crew_more_ads_admin_get')]);if(a.error)throw a.error;rows=a.data.items||[];page=Math.min(page,Math.max(1,Math.ceil(rows.length/PAGE_SIZE)));let st=s.data?.settings||{};$('#adsOn').checked=st.ads_enabled===true;$('#adsMore').checked=st.show_on_more===true;$('#adsEvents').checked=st.show_on_events===true;$('#adsAppOpen').checked=st.show_on_app_open===true;let c={pending:0,approved:0,rejected:0,paused:0};rows.forEach(x=>c[x.status]=(c[x.status]||0)+1);$('#adsSummary').innerHTML='<span>'+rows.length+' campaigns</span><span>'+c.pending+' pending</span><span>'+c.approved+' approved</span><span>'+rows.reduce((n,x)=>n+Number(x.impressions||0),0)+' impressions</span><span>'+rows.reduce((n,x)=>n+Number(x.clicks||0),0)+' clicks</span>';root.innerHTML=rows.length?rows.slice((page-1)*PAGE_SIZE,page*PAGE_SIZE).map(x=>'<article class="kc-ads-row"><button type="button" class="kc-ads-delete" data-delete-ad="'+x.id+'" aria-label="Delete '+esc(x.title)+'" title="Delete campaign">×</button><div><div class="kc-ads-row-heading">'+(x.advertiser_logo_url?'<img class="kc-ads-brand-logo" src="'+esc(x.advertiser_logo_url)+'" alt="'+esc(x.advertiser_name)+' logo" loading="lazy">':'')+'<div><b>'+esc(x.title)+'</b> <em>'+esc(x.status.toUpperCase())+'</em><small>'+esc(x.advertiser_name)+' · '+esc(x.ad_format)+' · '+esc((x.placements||[x.placement]).join(', '))+'</small></div></div><small>'+Number(x.impressions||0)+' impressions · '+Number(x.clicks||0)+' clicks</small><p>'+esc(x.caption||'')+'</p></div><div class="kc-ads-actions">'+(x.status==='pending'?'<button data-review="approved" data-id="'+x.id+'">Approve</button><button data-review="rejected" data-id="'+x.id+'" class="secondary">Reject</button>':'<button data-review="'+(x.status==='approved'?'paused':'approved')+'" data-id="'+x.id+'">'+(x.status==='approved'?'Pause':'Resume')+'</button>')+'<button class="secondary" data-share-ad="'+x.id+'">Share card</button><button class="secondary" data-edit="'+x.id+'">Edit</button></div></article>').join(''):'<p>No campaigns yet.</p>';renderPagination();}catch(e){root.textContent='Could not load campaigns: '+e.message}}
async function upload(f){let ext=(f.name.split('.').pop()||'').toLowerCase(),video=(f.type||'').startsWith('video/');if(video&&!['video/mp4','video/webm'].includes(f.type))throw Error('Use MP4 or WebM video.');if(!video&&!['image/jpeg','image/png','image/webp','image/gif','image/avif'].includes(f.type))throw Error('Choose a JPG, PNG, WebP, GIF, AVIF, MP4 or WebM file.');if(f.size>100*1024*1024)throw Error('Maximum file size is 100 MB.');let uid=globalThis.crypto?.randomUUID?.()||('kc-'+Date.now()+'-'+Math.random().toString(36).slice(2)),clean=f.name.replace(/[^a-z0-9._-]/gi,'-').slice(-90),path='campaigns/'+Date.now()+'-'+uid+'-'+clean;let r=await db().storage.from('kc-more-ads').upload(path,f,{upsert:false,contentType:f.type});if(r.error)throw Error('Creative upload failed: '+r.error.message);let publicUrl=db().storage.from('kc-more-ads').getPublicUrl(path)?.data?.publicUrl;if(!publicUrl)throw Error('The creative uploaded, but its public URL could not be created.');return {url:publicUrl,type:video?'video':'image',path,bucket:'kc-more-ads'};}

async function shareCampaignCard(campaign,button){
 button.disabled=true;
 try{
  const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=1920;
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Image sharing is not supported in this browser.');
  const round=(x,y,w,h,r)=>{ctx.beginPath();ctx.roundRect(x,y,w,h,r);};
  const loadImage=async url=>{if(!url)return null;try{const img=new Image();img.crossOrigin='anonymous';img.src=url;await img.decode();return img;}catch(_){return null;}};
  const cover=(img,x,y,w,h)=>{if(!img)return;const scale=Math.max(w/img.width,h/img.height),dw=img.width*scale,dh=img.height*scale;ctx.drawImage(img,x+(w-dw)/2,y+(h-dh)/2,dw,dh);};
  const contain=(img,x,y,w,h)=>{if(!img)return;const scale=Math.min(w/img.width,h/img.height),dw=img.width*scale,dh=img.height*scale;ctx.drawImage(img,x+(w-dw)/2,y+(h-dh)/2,dw,dh);};
  const bg=ctx.createLinearGradient(0,0,1080,1920);bg.addColorStop(0,'#11121b');bg.addColorStop(.48,'#211827');bg.addColorStop(1,'#07191c');ctx.fillStyle=bg;ctx.fillRect(0,0,1080,1920);
  const glow=ctx.createRadialGradient(900,170,10,900,170,700);glow.addColorStop(0,'rgba(239,65,151,.34)');glow.addColorStop(1,'rgba(239,65,151,0)');ctx.fillStyle=glow;ctx.fillRect(250,0,830,950);
  const glow2=ctx.createRadialGradient(100,1500,10,100,1500,650);glow2.addColorStop(0,'rgba(38,205,213,.24)');glow2.addColorStop(1,'rgba(38,205,213,0)');ctx.fillStyle=glow2;ctx.fillRect(0,900,700,1020);
  ctx.strokeStyle='rgba(255,255,255,.18)';ctx.lineWidth=2;round(26,26,1028,1868,42);ctx.stroke();
  const brand=String(campaign.advertiser_name||campaign.brand_name||'Featured brand');
  const title=String(campaign.title||'Campaign');
  const caption=String(campaign.caption||'Discover this promotion.');
  const destination=String(campaign.destination_url||'').trim();
  if(destination&&!/^https?:\/\//i.test(destination))throw Error('The campaign website link must start with https:// or http://.');
  const media=await loadImage(campaign.media_url||campaign.image_url||campaign.cover_url);
  const brandLogo=await loadImage(campaign.advertiser_logo_url);
  const kcLogo=await loadImage(window.KC_SHARE_CARD_LOGO_URL||window.KC_BRAND_LOGO_URL||'/kinetic-crew-logo.svg');
  const wrap=(value,width,font,max)=>{ctx.font=font;const words=String(value||'').split(/\s+/),lines=[];let line='';for(const word of words){const test=line?line+' '+word:word;if(ctx.measureText(test).width>width&&line){lines.push(line);line=word;}else line=test;}if(line)lines.push(line);return lines.slice(0,max);};
  // Portrait-first header: advertiser identity is prominent, KC remains secondary.
  ctx.fillStyle='rgba(255,255,255,.09)';round(70,78,430,56,28);ctx.fill();
  ctx.fillStyle='#f5b4d1';ctx.font='800 21px Arial';ctx.fillText('OFFICIAL BRAND PROMOTION',96,115);
  if(brandLogo){ctx.save();round(76,174,116,116,26);ctx.clip();contain(brandLogo,76,174,116,116);ctx.restore();}
  ctx.fillStyle='#c5c2ce';ctx.font='700 20px Arial';ctx.fillText('PRESENTED BY',brandLogo?218:78,211);
  ctx.fillStyle='#fff';ctx.font='800 48px Arial';const brandLines=wrap(brand,brandLogo?780:920,'800 48px Arial',2);brandLines.forEach((line,i)=>ctx.fillText(line,brandLogo?218:78,272+i*56));
  // Tall visual window. Fill with a soft crop, then place the original artwork fully visible above it.
  const px=68,py=370,pw=944,ph=700;
  ctx.save();round(px,py,pw,ph,34);ctx.clip();
  if(media){
   ctx.save();ctx.filter='blur(30px) brightness(.48) saturate(1.15)';cover(media,px-32,py-32,pw+64,ph+64);ctx.restore();
   ctx.fillStyle='rgba(8,9,16,.18)';ctx.fillRect(px,py,pw,ph);
   contain(media,px+24,py+22,pw-48,ph-44);
  }else{
   const mg=ctx.createLinearGradient(px,py,px+pw,py+ph);mg.addColorStop(0,'#302034');mg.addColorStop(.55,'#18343a');mg.addColorStop(1,'#151722');ctx.fillStyle=mg;ctx.fillRect(px,py,pw,ph);
   ctx.fillStyle='#fff';ctx.font='800 38px Arial';ctx.fillText('FEATURED BRAND',px+48,py+ph/2);
  }
  ctx.restore();ctx.strokeStyle='rgba(255,255,255,.23)';ctx.lineWidth=2;round(px,py,pw,ph,34);ctx.stroke();
  // Campaign copy is given its own generous portrait section.
  let y=1120;ctx.fillStyle='#fff';ctx.font='800 58px Arial';
  const titleLines=wrap(title,920,'800 58px Arial',3);titleLines.forEach(line=>{ctx.fillText(line,78,y);y+=72;});
  y+=18;ctx.fillStyle='#e0dce6';ctx.font='400 31px Arial';
  wrap(caption,920,'400 31px Arial',3).forEach(line=>{ctx.fillText(line,80,y);y+=47;});
  // Explicit Link-sticker instruction avoids implying that a PNG itself is clickable.
  const ctaY=1530;
  ctx.fillStyle='rgba(246,126,177,.18)';round(76,ctaY,928,126,32);ctx.fill();
  ctx.strokeStyle='rgba(255,176,208,.62)';round(76,ctaY,928,126,32);ctx.stroke();
  ctx.fillStyle='#ffb5d3';ctx.font='800 29px Arial';ctx.fillText('ADD INSTAGRAM LINK STICKER  ↗',112,ctaY+52);
  ctx.fillStyle='#fff';ctx.font='600 22px Arial';ctx.fillText(destination?new URL(destination).hostname:'Visit advertiser website',112,ctaY+91);
  ctx.strokeStyle='rgba(255,255,255,.16)';ctx.beginPath();ctx.moveTo(78,1780);ctx.lineTo(1002,1780);ctx.stroke();
  ctx.fillStyle='rgba(255,255,255,.64)';ctx.font='700 18px Arial';ctx.fillText('PROMOTED ON KINETIC CREW',78,1830);
  if(kcLogo){ctx.globalAlpha=.72;contain(kcLogo,900,1790,94,72);ctx.globalAlpha=1;}else{ctx.fillStyle='#f06aa8';ctx.font='900 28px Arial';ctx.fillText('KC',950,1832);}
  const blob=await new Promise((resolve,reject)=>canvas.toBlob(v=>v?resolve(v):reject(Error('Could not create the portrait story card.')),'image/png'));
  const file=new File([blob],(brand.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'brand')+'-kinetic-crew-story-1080x1920.png',{type:'image/png'});
  const message=brand+' — '+title+'\n'+caption+'\n'+destination+'\nPromoted on Kinetic Crew.';
  if(destination){try{await navigator.clipboard?.writeText(destination);}catch(_){}}
  if(navigator.share&&navigator.canShare?.({files:[file]})){
   await navigator.share({files:[file],title:brand+' · '+title,text:message});
   if(destination)toast('Portrait story shared. Website URL copied — add Instagram’s Link sticker and paste it to make the story tappable.');
  }else{
   const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=file.name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),15000);
   toast(destination?'Portrait story downloaded. Website URL copied — add Instagram’s Link sticker and paste it.':'Portrait story downloaded.');
  }
 }catch(error){if(error?.name!=='AbortError')toast(error?.message||'Could not create the portrait story card.');}
 finally{button.disabled=false;}
}
async function removeCampaignMediaIfUnused(mediaUrl,excludeCampaignId){
 if(!mediaUrl)return;
 let parsed;try{parsed=new URL(mediaUrl,location.origin);}catch(_){return;}
 const match=parsed.pathname.match(/^\/storage\/v1\/object\/public\/([^/]+)\/(.+)$/);if(!match)return;
 const bucket=match[1],path=decodeURIComponent(match[2]);if(!['kc-more-ads','kc-ad-requests'].includes(bucket))return;
 try{
  let q=db().from('crew_ad_campaigns').select('id').eq('media_url',mediaUrl);
  if(excludeCampaignId)q=q.neq('id',excludeCampaignId);
  const campaigns=await q.limit(1);if(campaigns.error||campaigns.data?.length)return;
  if(bucket==='kc-more-ads'){const more=await db().from('crew_more_ads').select('id').eq('media_url',mediaUrl).limit(1);if(more.error||more.data?.length)return;}
  const removed=await db().storage.from(bucket).remove([path]);if(removed.error)console.warn('[KC Ads] Old campaign media cleanup failed',removed.error);
 }catch(error){console.warn('[KC Ads] Media cleanup skipped to protect referenced files',error);}
}
let savingCampaign=false;
async function saveCampaign(form){
 if(!form||savingCampaign)return;
 if(typeof form.reportValidity==='function'&&!form.reportValidity())return;
 const button=$('#adsSubmit'),status=$('#adsStatus');if(!button||!status)return;
 savingCampaign=true;button.disabled=true;button.textContent='Saving…';status.textContent='Preparing campaign…';
 let uploaded=null,persisted=false,previousMediaUrl='';
 try{
  const val=n=>(form.elements.namedItem(n)?.value||'').trim(),media=form.elements.namedItem('media')?.files?.[0],existingUrl=val('url');let url=existingUrl,type=val('type');
  const editingId=val('id');previousMediaUrl=editingId?(rows.find(x=>String(x.id)===String(editingId))?.media_url||''):'';const placements=[...form.querySelectorAll('input[name="placements"]:checked')].map(x=>x.value);if(!placements.length)throw Error('Select at least one placement: More page, Events carousel or App-open popup.');
  if(media){status.textContent='Uploading creative…';uploaded=await upload(media);url=uploaded.url;type=uploaded.type;}
  if(!url)throw Error('Select an image or video creative before saving.');
  const iso=n=>val(n)?new Date(val(n)).toISOString():null;
  status.textContent='Saving campaign details…';
  const result=await db().rpc('crew_ads_admin_save_v2',{p_id:val('id')||null,p_advertiser_type:val('kind'),p_advertiser_name:val('brand'),p_advertiser_email:val('email')||null,p_title:val('title'),p_caption:val('caption'),p_media_type:type,p_media_url:url,p_destination_url:val('destination')||null,p_ad_format:val('format'),p_placements:placements,p_starts_at:iso('start'),p_ends_at:iso('end'),p_rotation_seconds:Number(val('rotation')||12),p_frequency_cap:Number(val('cap')||3)});
  if(result.error)throw result.error;
  if(result.data?.ok!==true||!result.data?.id)throw Error(result.data?.message||'The server did not confirm that the campaign was saved.');
  persisted=true;
  if(uploaded&&previousMediaUrl&&previousMediaUrl!==url)await removeCampaignMediaIfUnused(previousMediaUrl,result.data.id);
  form.reset();form.elements.namedItem('id').value='';form.elements.namedItem('url').value='';form.elements.namedItem('type').value='';form.elements.namedItem('media').required=true;
  await load();
  status.textContent='Campaign saved successfully and is PENDING approval. Approve it below to make it appear in the selected placement.';
  toast('Campaign saved · awaiting approval');
 }catch(error){if(uploaded?.path&&!persisted){try{await db().storage.from(uploaded.bucket).remove([uploaded.path]);}catch(cleanupError){console.warn('[KC Ads] Temporary creative cleanup failed',cleanupError);}}const message=error?.message||'Could not save campaign.';status.textContent='Save failed: '+message;toast('Ad save failed: '+message);console.error('[KC Ads] Campaign save failed',error);}
 finally{savingCampaign=false;button.disabled=false;button.textContent='Save campaign for approval';}
}
document.addEventListener('click',async e=>{const pageButton=e.target.closest('[data-ads-page]');if(pageButton){page=pageButton.dataset.adsPage==='next'?Math.min(page+1,Math.ceil(rows.length/PAGE_SIZE)):Math.max(1,page-1);load();return;}const deleteButton=e.target.closest('[data-delete-ad]');if(deleteButton){const campaign=rows.find(x=>String(x.id)===String(deleteButton.dataset.deleteAd));if(!campaign)return;const confirmDelete=window.kcConfirmDialog?await window.kcConfirmDialog({title:'Delete this ad campaign?',message:'This campaign and its approval record will be permanently removed. This cannot be undone.',confirmText:'Delete campaign',danger:true}):false;if(!confirmDelete)return;deleteButton.disabled=true;try{const result=await db().rpc('crew_ads_admin_delete',{p_id:campaign.id});if(result.error)throw result.error;if(result.data?.ok!==true)throw Error(result.data?.message||'The server did not confirm deletion.');toast('Campaign deleted');await removeCampaignMediaIfUnused(campaign.media_url,campaign.id);await load();}catch(error){toast(error.message||'Could not delete campaign.');deleteButton.disabled=false;}return;}const saveButton=e.target.closest('#adsSubmit');if(saveButton){e.preventDefault();e.stopPropagation();saveCampaign($('#adsForm'));return;}let t=e.target.closest('[data-promo]');if(t){$('#promoBanner').hidden=t.dataset.promo!=='banner';$('#promoAds').hidden=t.dataset.promo!=='ads';if(t.dataset.promo==='banner')window.loadKcMoreAdsAdmin?.();else load();return}if(e.target.closest('[data-promo-back]')){$('#promoBanner').hidden=true;$('#promoAds').hidden=true;return}let b=e.target.closest('[data-review]');if(b){b.disabled=true;try{let r=await db().rpc('crew_ads_admin_review',{p_id:b.dataset.id,p_decision:b.dataset.review,p_note:''});if(r.error)throw r.error;toast('Campaign '+b.dataset.review);load()}catch(x){toast(x.message);b.disabled=false}return}let share=e.target.closest('[data-share-ad]');if(share){const campaign=rows.find(x=>String(x.id)===String(share.dataset.shareAd));if(campaign)await shareCampaignCard(campaign,share);return;}let ed=e.target.closest('[data-edit]');if(ed){e.preventDefault();e.stopPropagation();let a=rows.find(x=>String(x.id)===String(ed.dataset.edit)),f=$('#adsForm');if(!a)return;const formSection=f.closest('details');if(formSection)formSection.open=true;const submit=$('#adsSubmit');if(submit)submit.textContent='Update campaign';$('#adsStatus').textContent='Editing '+a.title+'. Update the fields and save your changes.';for(let [n,k] of Object.entries({id:'id',kind:'advertiser_type',brand:'advertiser_name',email:'advertiser_email',title:'title',caption:'caption',format:'ad_format',destination:'destination_url',rotation:'rotation_seconds',cap:'frequency_cap'}))f.elements.namedItem(n).value=a[k]??'';f.querySelectorAll('input[name="placements"]').forEach(x=>x.checked=(a.placements||[]).includes(x.value));f.elements.namedItem('url').value=a.media_url;f.elements.namedItem('type').value=a.media_type;f.elements.namedItem('start').value=local(a.starts_at);f.elements.namedItem('end').value=local(a.ends_at);f.elements.namedItem('media').required=false;f.scrollIntoView({behavior:'smooth',block:'start'});setTimeout(()=>f.elements.namedItem('brand')?.focus({preventScroll:true}),250);return}if(e.target.closest('#adsSettings')){let b=$('#adsSettings');b.disabled=true;try{let r=await db().rpc('crew_app_ads_settings_save_v2',{p_ads_enabled:$('#adsOn').checked,p_show_on_more:$('#adsMore').checked,p_show_on_events:$('#adsEvents').checked,p_show_on_app_open:$('#adsAppOpen').checked});if(r.error)throw r.error;toast('Ad settings saved');window.dispatchEvent(new Event('kc:app-ads-refresh'));window.dispatchEvent(new Event('kc:more-ads-refresh'))}catch(x){toast(x.message)}finally{b.disabled=false}}});
document.addEventListener('submit',e=>{if(e.target?.id!=='adsForm')return;e.preventDefault();saveCampaign(e.target);},true);
document.addEventListener('change',e=>{if(e.target.matches('#adsForm [name="media"]')){let f=e.target.files[0],p=$('#adsPreview');if(!f)return;let u=URL.createObjectURL(f);p.innerHTML=f.type.startsWith('video/')?'<video controls muted playsinline src="'+u+'"></video>':'<img alt="Preview" src="'+u+'">';p.hidden=false}});
window.loadKcAdsManager=load;
})();