(()=>{'use strict';
const db=window.kcSupabase, $=id=>document.getElementById(id);
const canvas=$('gameCanvas'),ctx=canvas.getContext('2d');
let user=null,profile=null,avatarImage=null,character='classic',running=false,raf=0,last=0,world=0,coins=0,score=0,speed=5,obstacles=[],pickups=[],groundY=340,player={x:130,y:285,w:42,h:55,vy:0,jumping:false},boardChannel=null;
const initials=n=>String(n||'KC').trim().split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase()||'KC';
function setAvatar(node,url,fallback){node.innerHTML='';if(url){const img=document.createElement('img');img.src=url;img.alt='';img.referrerPolicy='no-referrer';node.append(img);}else node.textContent=fallback||'KC';}
function drawBackground(){const g=ctx.createLinearGradient(0,0,0,420);g.addColorStop(0,'#172344');g.addColorStop(1,'#304d62');ctx.fillStyle=g;ctx.fillRect(0,0,960,420);
  for(let i=0;i<5;i++){const x=((i*250-world*.18)%1200+1200)%1200-100;ctx.fillStyle=i%2?'#263c59':'#203552';ctx.beginPath();ctx.moveTo(x,340);ctx.lineTo(x+110,190+(i%2)*40);ctx.lineTo(x+230,340);ctx.fill();}
  ctx.fillStyle='#263f43';ctx.fillRect(0,groundY,960,80);ctx.fillStyle='#65d5b3';ctx.fillRect(0,groundY,960,5);
  for(let x=-(world%70);x<960;x+=70){ctx.fillStyle='#45675d';ctx.fillRect(x,groundY+18,34,5);ctx.fillRect(x+18,groundY+42,24,4);}
  for(let i=0;i<8;i++){const x=((i*170-world*.6)%1100+1100)%1100-80;ctx.fillStyle='#f9d77b';ctx.globalAlpha=.55;ctx.fillRect(x,70+(i%3)*35,3,3);ctx.globalAlpha=1;}
}
function drawPlayer(){const bob=running&&!player.jumping?Math.sin(world*.18)*2:0,x=player.x,y=player.y+bob;
  ctx.fillStyle='#10192a';ctx.fillRect(x+6,y+35,12,20);ctx.fillRect(x+25,y+35,12,20);
  ctx.fillStyle=character==='classic'?'#ff9d62':'#69dfe7';ctx.fillRect(x+2,y+18,38,29);ctx.fillStyle='#fff';ctx.fillRect(x+7,y+22,28,23);
  ctx.fillStyle='#26334b';ctx.fillRect(x+4,y+45,16,7);ctx.fillRect(x+23,y+45,16,7);
  ctx.save();ctx.beginPath();ctx.arc(x+21,y+12,16,0,Math.PI*2);ctx.clip();
  if(character==='profile'&&avatarImage&&avatarImage.complete){ctx.drawImage(avatarImage,x+5,y-4,32,32);}else{ctx.fillStyle=character==='classic'?'#f1bd8b':'#d8b7ff';ctx.fillRect(x+5,y-4,32,32);ctx.fillStyle='#29344e';ctx.fillRect(x+12,y+6,4,4);ctx.fillRect(x+26,y+6,4,4);ctx.fillRect(x+16,y+17,10,2);}
  ctx.restore();ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.beginPath();ctx.arc(x+21,y+12,16,0,Math.PI*2);ctx.stroke();
}
function drawObstacle(o){ctx.fillStyle='#ff8a79';ctx.fillRect(o.x,o.y,o.w,o.h);ctx.fillStyle='#ffb3a3';ctx.fillRect(o.x+5,o.y+7,5,Math.max(8,o.h-12));ctx.fillStyle='#263448';ctx.fillRect(o.x+o.w-5,o.y+12,5,7);}
function drawCoin(c){ctx.fillStyle='#ffd86c';ctx.beginPath();ctx.arc(c.x,c.y,9,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#fff0ad';ctx.lineWidth=3;ctx.stroke();ctx.fillStyle='#9a682b';ctx.fillRect(c.x-1,c.y-5,2,10);}
function spawn(){if(Math.random()<.018+Math.min(world/80000,.018)){const h=32+Math.random()*28;obstacles.push({x:990,y:groundY-h,w:25+Math.random()*12,h});}if(Math.random()<.035){pickups.push({x:990,y:245-Math.random()*85});}}
function hit(a,b){return a.x+7<b.x+b.w&&a.x+a.w-7>b.x&&a.y+8<b.y+b.h&&a.y+a.h-4>b.y;}
function frame(t){if(!running)return;const dt=Math.min(32,t-last||16);last=t;world+=speed*dt/16;speed=Math.min(10,5+world/1800);spawn();
 player.vy+=.62*dt/16;player.y+=player.vy*dt/16;if(player.y+player.h>=groundY){player.y=groundY-player.h;player.vy=0;player.jumping=false;}
 obstacles.forEach(o=>o.x-=speed*dt/16);pickups.forEach(c=>c.x-=speed*dt/16);obstacles=obstacles.filter(o=>o.x>-60);pickups=pickups.filter(c=>c.x>-30);
 for(const o of obstacles){if(hit({x:player.x,y:player.y,w:player.w,h:player.h},o)){endRun();return;}}
 pickups=pickups.filter(c=>{const got=Math.hypot(c.x-(player.x+20),c.y-(player.y+25))<28;if(got)coins++;return !got;});
 score=Math.floor(world/3)+coins*25;$('distanceValue').textContent=Math.floor(world/10)+' m';$('coinValue').textContent=coins;$('scoreValue').textContent=score;
 drawBackground();pickups.forEach(drawCoin);obstacles.forEach(drawObstacle);drawPlayer();ctx.fillStyle='#fff';ctx.font='bold 13px system-ui';ctx.fillText('KC RUN',24,30);raf=requestAnimationFrame(frame);}
function jump(){if(!running)return;if(!player.jumping){player.vy=-12.5;player.jumping=true;}}
function startRun(){cancelAnimationFrame(raf);running=true;world=0;coins=0;score=0;speed=5;obstacles=[];pickups=[];player.y=groundY-player.h;player.vy=0;player.jumping=false;$('gameOverlay').hidden=true;$('distanceValue').textContent='0 m';$('coinValue').textContent='0';$('scoreValue').textContent='0';last=0;raf=requestAnimationFrame(frame);}
async function endRun(){running=false;cancelAnimationFrame(raf);drawBackground();obstacles.forEach(drawObstacle);pickups.forEach(drawCoin);drawPlayer();$('overlayTitle').textContent='Run complete!';$('overlayText').textContent='You scored '+score+' points and collected '+coins+' KC coins. Your best score is saved to the shared crew leaderboard.';$('startGame').textContent='RUN AGAIN';$('gameOverlay').hidden=false;
 try{const {data,error}=await db.rpc('crew_runner_submit_score',{p_score:score});if(error)throw error;$('syncStatus').textContent='Score synced · Personal best '+(data?.best_score??score);await loadBoard();}catch(e){$('syncStatus').textContent=e.message||'Score could not sync. Check your connection.';}}
async function loadBoard(){if(!db||!user)return;const {data,error}=await db.rpc('crew_runner_leaderboard',{p_limit:50});if(error)throw error;const rows=Array.isArray(data)?data:[];$('leaderboardList').innerHTML=rows.length?rows.map((r,i)=>'<div class="runner-board-row"><b class="runner-rank">#'+(i+1)+'</b><div class="runner-board-avatar">'+(r.avatar_url?'<img class="runner-board-avatar" src="'+String(r.avatar_url).replace(/&/g,'&amp;').replace(/"/g,'&quot;')+'" alt="">':initials(r.name))+'</div><span class="runner-board-name">'+escapeHtml(r.name||'Crew member')+'</span><b class="runner-board-score">'+Number(r.best_score||0).toLocaleString()+'</b></div>').join(''):'<div class="runner-empty">No scores yet. Be the first to run!</div>';$('syncStatus').textContent='Synced just now · '+rows.length+' players';}
function escapeHtml(v){return String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function showCharacterModal(){ $('characterModal').hidden=false;}
function setCharacter(mode){character=mode;if(mode==='profile'&&profile?.avatar_url){avatarImage=new Image();avatarImage.onload=drawIdle;avatarImage.src=profile.avatar_url;setAvatar($('characterPreview'),profile.avatar_url,'KC');$('characterName').textContent='My profile face';$('characterDescription').textContent='Using your existing crew profile photo';}else{character='classic';avatarImage=null;setAvatar($('characterPreview'),null,'★');$('characterName').textContent='Classic KC hero';$('characterDescription').textContent='Built-in KINETIC CREW character';}localStorage.setItem('kc-runner-character',character);$('characterModal').hidden=true;drawIdle();}
function drawIdle(){drawBackground();drawPlayer();}
async function init(){if(!db){$('overlayTitle').textContent='Game connection unavailable';$('overlayText').textContent='Please reopen the KINETIC CREW app and try again.';return;}
 const {data:{session}}=await db.auth.getSession();if(!session){$('overlayTitle').textContent='Sign in required';$('overlayText').textContent='Sign in to KINETIC CREW to play and sync your score.';$('startGame').disabled=true;return;}user=session.user;
 const {data:p,error}=await db.from('crew_profiles').select('auth_id,name,avatar_url,role,approval_status').eq('auth_id',user.id).maybeSingle();if(error||!p||p.approval_status!=='approved'||!['member','admin','super_admin'].includes(p.role)){ $('overlayTitle').textContent='Crew access required';$('overlayText').textContent='This game is available to approved KINETIC CREW members.';$('startGame').disabled=true;return;}profile=p;
 $('userName').textContent=p.name||'Crew Member';$('userInitials').textContent=initials(p.name);if(p.avatar_url){$('userAvatar').src=p.avatar_url;$('userAvatar').hidden=false;$('userInitials').hidden=true;setAvatar($('profileChoiceAvatar'),p.avatar_url,'KC');}
 const saved=localStorage.getItem('kc-runner-character');setCharacter(saved==='profile'&&p.avatar_url?'profile':'classic');
 $('startGame').disabled=false;await loadBoard();
 boardChannel=db.channel('crew-runner-leaderboard').on('postgres_changes',{event:'*',schema:'public',table:'crew_runner_scores'},()=>loadBoard().catch(()=>{})).subscribe(status=>{$('syncStatus').textContent=status==='SUBSCRIBED'?'Live leaderboard connected':'Connecting leaderboard…';});
}
$('startGame').addEventListener('click',startRun);$('jumpButton').addEventListener('click',jump);canvas.addEventListener('pointerdown',jump);window.addEventListener('keydown',e=>{if(e.code==='Space'||e.code==='ArrowUp'){e.preventDefault();jump();}});
$('changeCharacter').addEventListener('click',showCharacterModal);$('closeCharacterModal').addEventListener('click',()=>$('characterModal').hidden=true);$('useProfileCharacter').addEventListener('click',()=>{if(profile?.avatar_url)setCharacter('profile');else{$('characterDescription').textContent='Add a profile photo first, or use the classic hero.';}});$('useClassicCharacter').addEventListener('click',()=>setCharacter('classic'));$('refreshBoard').addEventListener('click',()=>loadBoard().catch(e=>$('syncStatus').textContent=e.message));
window.addEventListener('beforeunload',()=>{if(boardChannel)db.removeChannel(boardChannel);cancelAnimationFrame(raf);});
drawIdle();init().catch(e=>{$('overlayTitle').textContent='Could not load Crew Runner';$('overlayText').textContent=e.message||'Please try again.';});
})();