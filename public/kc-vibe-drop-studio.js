(function(){
 const templates={
  pickup:{label:"💗 Daily pickup line",title:"Someone just stole your heart… 💗",body:"Are you a beat drop? Because my heart skips every time you appear. 👀",type:"pickup"},
  challenge:{label:"⚡ Dance challenge",title:"Your feet called. They're bored. 💀",body:"Today's challenge: create an 8-count combo and switch your level halfway through. Are you in?",type:"challenge"},
  fact:{label:"💡 Music fact",title:"Daily dance & music fact 💡",body:"The speed of a song is commonly measured in beats per minute, or BPM.",type:"fact"},
  quiz:{label:"🎧 Quick music quiz",title:"3 seconds. One question. 🎧",body:"Which tempo is fastest: 60 BPM, 90 BPM or 140 BPM? Open KC Vibe Drop and prove your music instincts.",type:"quiz"}
 };
 const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 function enhance(){
  const form=document.getElementById("customAlertForm");if(!form||form.dataset.vibeEnhanced==="yes")return;form.dataset.vibeEnhanced="yes";
  const panel=document.createElement("section");panel.className="kc-vibe-studio";panel.innerHTML='<div class="kc-vibe-studio-head"><div><small>KC VIBE DROP</small><h3>Daily engagement studio</h3><p>Choose a ready-to-send idea, then edit the title and message before publishing.</p></div><span class="kc-vibe-pulse">✦</span></div><div class="kc-vibe-template-grid">'+Object.entries(templates).map(([key,item])=>'<button type="button" data-vibe-template="'+key+'"><b>'+esc(item.label)+'</b><small>Use template ↗</small></button>').join("")+'</div><div class="kc-vibe-preview" id="kcVibePreview"><small>ANDROID NOTIFICATION PREVIEW</small><b id="kcVibePreviewTitle">Your Vibe Drop preview</b><p id="kcVibePreviewBody">Choose a template to preview how it will look on a member’s phone.</p><span>KINETIC CREW · now</span></div><div class="kc-vibe-publish"><button type="button" class="primary" data-vibe-send>Send Vibe Drop ↗</button><button type="button" class="outline" data-vibe-schedule>Schedule Vibe Drop ◷</button></div><small class="kc-vibe-note">Opens the animated KC Vibe Drop experience. Uses your existing audience and scheduled-push controls.</small><p class="kc-vibe-status" id="kcVibeStatus" role="status" aria-live="polite"></p>';
  const title=form.querySelector('[name="title"]'),body=form.querySelector('[name="body"]'),audience=form.querySelector('[name="audience"]'),schedule=form.querySelector('[name="scheduledAt"]');
  form.insertBefore(panel,form.firstChild);
  const sync=()=>{document.getElementById("kcVibePreviewTitle").textContent=title.value||"Your Vibe Drop preview";document.getElementById("kcVibePreviewBody").textContent=body.value||"Your notification message will appear here.";};
  title.addEventListener("input",sync);body.addEventListener("input",sync);
  panel.addEventListener("click",async e=>{
   const preset=e.target.closest("[data-vibe-template]");
   if(preset){const item=templates[preset.dataset.vibeTemplate];title.value=item.title;body.value=item.body;title.dispatchEvent(new Event("input"));body.dispatchEvent(new Event("input"));panel.querySelectorAll("[data-vibe-template]").forEach(b=>b.classList.toggle("active",b===preset));panel.dataset.type=item.type;return;}
   const send=e.target.closest("[data-vibe-send]"),later=e.target.closest("[data-vibe-schedule]");if(!send&&!later)return;
   const btn=send||later,kind=panel.dataset.type||"pickup",url="/kc-vibe-drop.html?type="+encodeURIComponent(kind);
   if(!title.value.trim()||!body.value.trim()){document.getElementById("kcVibeStatus").textContent="Choose a template or enter a title and message first.";return;}
   if(!window.kcPush){document.getElementById("kcVibeStatus").textContent="Push notification service is still loading. Please try again.";return;}
   btn.disabled=true;const old=btn.textContent;btn.textContent=later?"Scheduling…":"Sending…";
   try{
    let result;
    if(later){const when=new Date(schedule?.value||"");if(!schedule?.value||!Number.isFinite(when.getTime())||when.getTime()<Date.now()+60000)throw Error("Choose a schedule time at least one minute in the future.");result=await window.kcPush.schedule(title.value.trim(),body.value.trim(),audience.value,{scheduledAt:when.toISOString(),url});}
    else result=await window.kcPush.send(title.value.trim(),body.value.trim(),audience.value,{url});
    if(result?.error)throw Error(result.error);
    const count=Number(result?.sent??result?.scheduled??0);document.getElementById("kcVibeStatus").textContent=(later?"Vibe Drop scheduled. ":"Vibe Drop sent. ")+(count?count+" device(s).":(result?.message||"No registered devices were found."));
   }catch(error){document.getElementById("kcVibeStatus").textContent=error.message||"Could not publish this Vibe Drop.";}
   finally{btn.disabled=false;btn.textContent=old;}
  });
  sync();
 }
 const observer=new MutationObserver(enhance);observer.observe(document.documentElement,{childList:true,subtree:true});enhance();
})();
