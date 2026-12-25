/* The White Shire • V28 (12 Dec 2026): distance and LET'S PLAN sit at the top of step one; tapping a town selects it and no longer jumps ahead; food shows in the ideas summary; sharing says what is shared; new Your day panel lists saved picks as morning and afternoon ideas, no times, with Share. Based on the live V27 code: ideas, not an itinerary. Fewer, better suggestions; food & drink as a separate choice; the Town Hub keeps the map. */
(() => {
  'use strict';
  const TOWNS = window.SHIRE_TOWNS;
  const SITE = 'https://www.thewhiteshire.co.uk';
  const $ = id => document.getElementById(id);
  const qs = selector => document.querySelectorAll(selector);
  const todayLocal = () => {
    const date = new Date(), pad = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  };
  const localDate = iso => new Date(`${iso}T12:00:00`);
  const niceDate = iso => new Intl.DateTimeFormat('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(localDate(iso));
  const escapeHTML = input => String(input ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const validURL = input => {
    try { const u=new URL(input); return ['https:','http:'].includes(u.protocol) && !u.username && !u.password ? u.href : ''; }
    catch { return ''; }
  };
  const safeCMSLink = (path,prefix) => typeof path==='string' && path.startsWith(`/${prefix}/`) && !path.includes('..') && !path.includes('//');
  // V47 (24 Dec 2026): coffee sync — active coffee shops with no town hub
  // (e.g. Eliyana, Batley) link to their coffee page, not town-directory.
  const safeDetailLink = path => safeCMSLink(path,'town-directory') || safeCMSLink(path,'independent-coffee-shops');
  const hide = (id, value) => {$(id).classList.toggle('hidden',value);};
  // Suggest optional places rather than guessing anyone's walking speed or visit duration.
  const activityLimits={short:2,half:3,full:4};
  // V29b (14 Dec 2026): one food test for every pub and café. Plurals now count
  // ("meals", "lunches", "menus"), so a pub offering "home-cooked meals" is a food pub.
  const FOOD_WORDS=/\b(restaurant|meals?|food|lunch(?:es)?|dinners?|dining|kitchen|menus?|brunch|carvery|roasts?)\b/i;
  const NO_FOOD=/\b(no food|does not serve food|food not available)\b/i;
  const textServesFood=t=>FOOD_WORDS.test(t||'')&&!NO_FOOD.test(t||'');
  const pubLimits={short:3,half:4,full:5};
  const labels={history:'History',outdoors:'Outdoors',family:'Family',walking:'Walking',shopping:'Markets',food:'Food & drink',pubs:'Pubs',entertainment:'Entertainment & events',activities:'Activities'};
  const periods={short:'A few hours',half:'Half a day',full:'Full day'};
  const responseCache=new Map();
  const CACHE_MS=15*60*1000;
  let townPicked=false; // V28: LET'S PLAN only works once a town has been chosen
  const state={town:'',step:0,interests:new Set(),duration:'half',who:'adults',date:'',free:false,foodType:'any',foodVenue:'auto',stops:[],food:[],pubs:[],more:[],removed:new Set(),userAdded:new Set(),radius:2,saved:new Set()};
  let DATA, ORIGINAL_ITEMS, ORIGINAL_EVENTS, foodOptions, entertainmentVenues;
  let liveMode=false,working=false,eventsAvailable=true;
  // V39 (23 Dec 2026): until the live listings for the chosen town have loaded
  // (or failed), nothing may claim there are no cafés or pubs. A town that only
  // exists in Wix starts with an empty saved list, so the old hint said
  // "We don't have any cafés and pubs listed yet" while they were still loading.
  let liveSettled=false,liveFailed=false;
  let activeMap=null,activeMapPins=null,mapRevision=0,linkedFoodVenue=null;
  const profile = () => TOWNS[state.town];
  const isButtercross = p => p && (/butter\s*cross/i.test(p.name||'') || /buttercross/i.test(p.detail||'') || p.id==='buttercross');
  const DAYS=[0,1,2,3,4,5,6];
  const WEEKDAYS=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
  const isValidTownKey=key=>typeof key==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key);
  const plainText=value=>String(value||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();

  function townProfileFromCMS(town){
    const region=plainText(town.region).slice(0,100)||'Yorkshire';
    const intro=plainText(town.intro).slice(0,220)||'Explore local places, independent businesses and walking routes.';
    const hubUrl=validURL(town.hubUrl)||SITE+'/yorkshire-town-hubs';
    const eventsUrl=region==='North Yorkshire'?SITE+'/whats-on-north-yorkshire':SITE+'/whats-on-in-yorkshire1';
    return {name:town.name,region,intro,hubUrl,eventsUrl,cmsId:town.id,latitude:Number.isFinite(town.latitude)?town.latitude:null,longitude:Number.isFinite(town.longitude)?town.longitude:null,
      data:{source:'Live town-directory',snapshotDate:'No saved data — live Wix check required',siteUrl:SITE,townUrl:hubUrl,items:[],events:[]},
      foodOptions:{any:[],coffee:[],pub:[],sitdown:[]},entertainmentVenues:[]};
  }
  function renderTownCards(){
    const panel=$('townOptions');
    const ordered=Object.keys(TOWNS).sort((a,b)=>TOWNS[a].name.localeCompare(TOWNS[b].name,'en-GB'));
    panel.innerHTML=ordered.map(key=>{
      const town=TOWNS[key],active=key===state.town;
      return `<button type="button" class="town-card town-choice ${active?'selected':''}" data-town="${escapeHTML(key)}" aria-pressed="${active}">
          <span class="town-card-crest" aria-hidden="true">✦</span>
          <span class="town-choice-copy"><span class="tiny-heading">${escapeHTML(town.region.toUpperCase())}</span>
          <strong class="town-choice-title">${escapeHTML(town.name)}</strong>
          <span class="town-choice-desc">${escapeHTML(town.intro)}</span></span>
          <span class="selected-check" aria-hidden="true">✓</span></button>`;
    }).join('');
    filterTownCards();
  }
  // Town search: filter the rendered town cards by name or region.
  function filterTownCards(){
    const input=$('townSearch');
    if(!input)return;
    const q=input.value.trim().toLowerCase();
    let visible=0;
    qs('[data-town]').forEach(el=>{
      const town=TOWNS[el.dataset.town];
      if(!town)return;
      const match=!q||town.name.toLowerCase().includes(q)||(town.region||'').toLowerCase().includes(q);
      el.style.display=match?'':'none';
      if(match)visible++;
    });
    const note=$('townSearchNote');
    if(q&&visible===0){note.textContent=`No towns match '${input.value.trim()}' — try another name.`;hide('townSearchNote',false);}
    else hide('townSearchNote',true);
  }
  function haversineKm(lat1,lon1,lat2,lon2){
    const r=6371,rad=Math.PI/180;
    const dLat=(lat2-lat1)*rad,dLon=(lon2-lon1)*rad;
    const a=Math.sin(dLat/2)**2+Math.cos(lat1*rad)*Math.cos(lat2*rad)*Math.sin(dLon/2)**2;
    return 2*r*Math.asin(Math.sqrt(a));
  }
  function pickNearestTown(){
    const note=$('townSearchNote');
    const fail=()=>{note.textContent="Couldn't get your location — pick a town below.";hide('townSearchNote',false);};
    if(!navigator.geolocation){fail();return;}
    navigator.geolocation.getCurrentPosition(pos=>{
      let best=null,bestD=Infinity;
      for(const [key,town] of Object.entries(TOWNS)){
        if(!Number.isFinite(town.latitude)||!Number.isFinite(town.longitude))continue;
        const d=haversineKm(pos.coords.latitude,pos.coords.longitude,town.latitude,town.longitude);
        if(d<bestD){bestD=d;best=key;}
      }
      if(!best){fail();return;}
      hide('townSearchNote',true);
      goToTown(best);
    },fail);
  }
  // V30 (14 Dec 2026): choosing a town goes straight to step two, where the
  // distance buttons and the town's name are shown.
  async function goToTown(key){
    chooseTown(key);townPicked=true;hide('townPickerNote',true);
    $('townSearch').value='';filterTownCards();
    step(1);
    if(!liveMode)await refreshCMS(state.date);
  }
  function syncRadiusButtons(){
    qs('[data-radius]').forEach(el=>{
      const active=Number(el.dataset.radius)===state.radius;
      el.classList.toggle('active',active);
      el.setAttribute('aria-pressed',String(active));
    });
  }
  // Saved picks: per town, persisted locally and shareable via the plan URL.
  function persistSaved(){
    try{localStorage.setItem('shire-planner-saved',JSON.stringify({town:state.town,ids:[...state.saved]}));}catch(e){}
  }
  function restoreSaved(q){
    state.saved.clear();
    state.pendingPicks=new Set();
    const validIds=new Set(DATA.items.map(x=>x.id));
    if(q&&q.has('picks')){
      const picks=q.get('picks').split(',').filter(Boolean);
      picks.filter(id=>validIds.has(id)).forEach(id=>state.saved.add(id));
      // A pick may only exist in the live listings, which have not loaded yet.
      // Keep it until they load instead of dropping it here.
      picks.filter(id=>!validIds.has(id)).forEach(id=>state.pendingPicks.add(id));
      if(state.saved.size){persistSaved();return;}
    }
    try{
      const parsed=JSON.parse(localStorage.getItem('shire-planner-saved')||'null');
      if(parsed&&parsed.town===state.town&&Array.isArray(parsed.ids)){
        parsed.ids.filter(id=>validIds.has(id)).forEach(id=>state.saved.add(id));
        parsed.ids.filter(id=>!validIds.has(id)).forEach(id=>state.pendingPicks.add(id));
      }
    }catch(e){}
    for(const id of state.saved)state.userAdded.add(id);
  }
  // After the live listings merge in, re-check any picks that could not be
  // validated against the bundled data. Without this, a shared link naming a
  // venue that is only in Wix (not in the saved bundle) loses the pick on open.
  function restorePendingSaved(){
    if(!state.pendingPicks||!state.pendingPicks.size)return;
    const validIds=new Set(DATA.items.map(x=>x.id));
    let changed=false;
    for(const id of [...state.pendingPicks]){
      if(validIds.has(id)){state.saved.add(id);state.pendingPicks.delete(id);changed=true;}
    }
    if(changed){persistSaved();updateMyDay();}
  }
  // V28: after a town is chosen, take the visitor back up to the distance buttons and LET'S PLAN.
  function showDistance(){
    const el=document.querySelector('.town-search-row');
    if(el)window.scrollTo({top:Math.max(0,el.getBoundingClientRect().top+window.scrollY-90),behavior:'smooth'});
  }
  // V28: Your day. Saved picks shown together as a loose day plan: morning and
  // afternoon ideas, in the order saved, with no times. Cafés sit at the end of the
  // morning; pubs and sit-down meals start the afternoon. A short visit is one list.
  function pickById(id){
    return DATA.items.find(x=>x.id===id)||state.stops.find(x=>x.id===id)||(state.food||[]).find(x=>x.id===id)||(state.pubs||[]).find(x=>x.id===id)||null;
  }
  // V32 (14 Dec 2026): Your day is one ordered list: the suggestions plus anything added.
  // Each can be moved up or down or removed. The first half is the morning, the rest the
  // afternoon (a short visit is one list). Still ideas, not a timetable: no times.
  function dayLabel(p){
    const coffee=new Set(foodOptions.coffee||[]);
    return p.type==='break'?(coffee.has(p.id)?'Coffee & a bite':(isPub(p)&&!pubFood(p)?'A pint':'Food & a pint')):(p.category||labels[(p.interests||[])[0]]||'Idea');
  }
  // V33 (14 Dec 2026): reads a listing's opening-times text for one weekday.
  // Returns {state:'open',text}, {state:'closed'}, {state:'unlisted'} or null when the text can't be read.
  // It only reports what the listing says; seasonal wording is flagged, never guessed.
  function hoursForDay(raw,weekday){
    const DAYS=['sun','mon','tue','wed','thu','fri','sat'];
    let t=String(raw||'').toLowerCase().replace(/[–—]/g,'-').replace(/\s+/g,' ');
    if(!t)return null;
    const seasonal=/\b(winter|summer|seasonal|term[- ]time|school holidays|varies|vary)\b/.test(t);
    const dayIdx=w=>DAYS.indexOf(w.slice(0,3));
    const pt='(?:\\d{1,2}(?:[:.]\\d{2})?\\s*(?:am|pm)?|12 noon|noon|midday|midnight|late)';
    const re=new RegExp([
      '(?<range>\\b(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\\.?\\s*(?:-|to)\\s*(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\\b)',
      '(?<time>'+pt+'\\s*(?:-|to)\\s*'+pt+')',
      '(?<day>\\b(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\\b)',
      '(?<all>\\b(?:daily|every day|7 days|seven days)\\b)',
      '(?<wkend>\\bweekends?\\b)',
      '(?<wkday>\\bweekdays\\b)',
      '(?<closed>\\bclosed\\b)',
      '(?<sep>;)'
    ].join('|'),'g');
    const map=new Map();let pending=[],pendingTime=null,closedMode=false,sawDay=false;
    const span=(a,b)=>{const out=[];for(let i=a;;i=(i+1)%7){out.push(i);if(i===b)break;}return out;};
    const giveDays=days=>{
      sawDay=true;
      if(closedMode){days.forEach(d=>map.set(d,'closed'));return;}
      if(pendingTime&&!pending.length){days.forEach(d=>map.set(d,pendingTime));return;}
      pending.push(...days);
    };
    for(const m of t.matchAll(re)){
      const g=m.groups;
      if(g.range){const [a,b]=g.range.split(/\s*(?:-|to)\s*/);const i=dayIdx(a.trim()),j=dayIdx(b.trim());if(i>=0&&j>=0)giveDays(span(i,j));}
      else if(g.time){
        const time=g.time.replace(/\s*(?:-|to)\s*/,'–').replace(/\s+/g,'');
        closedMode=false;
        if(pending.length){pending.forEach(d=>map.set(d,time));pending=[];pendingTime=null;}
        else pendingTime=time;
      }
      else if(g.day){const i=dayIdx(g.day);if(i>=0)giveDays([i]);}
      else if(g.all)giveDays([0,1,2,3,4,5,6]);
      else if(g.wkend)giveDays([6,0]);
      else if(g.wkday)giveDays([1,2,3,4,5]);
      else if(g.closed){
        if(pending.length){pending.forEach(d=>map.set(d,'closed'));pending=[];}
        else closedMode=true;
      }
      else if(g.sep){closedMode=false;pending=[];pendingTime=null;}
    }
    if(!sawDay&&pendingTime)[0,1,2,3,4,5,6].forEach(d=>map.set(d,pendingTime)); // "Open 9am–4pm" with no days
    if(!map.size)return null;
    const v=map.get(weekday);
    if(v==='closed')return {state:'closed',seasonal};
    if(v)return {state:'open',text:v,seasonal};
    return {state:'unlisted',seasonal};
  }
  const DAY_NAMES=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  // V33: one short line about the place's listed hours on the chosen date.
  function dayHours(p){
    const wd=localDate(state.date||todayLocal()).getDay(),name=DAY_NAMES[wd];
    const h=hoursForDay(p.hours,wd);
    if(!h)return {cls:'unknown',text:'Opening times not listed: check before you go'};
    if(h.state==='closed')return {cls:'warn',text:`⚠ Listed as closed on ${name}s`};
    if(h.state==='unlisted')return {cls:'warn',text:`⚠ ${name} isn't in its listed hours: check`};
    if(h.seasonal)return {cls:'warn',text:`⚠ Seasonal hours. Listed ${name} ${h.text}: check`};
    return {cls:'ok',text:`✓ Listed open ${name} ${h.text}`};
  }
  // V33: straight-line miles to the next place in Your day, from the map's postcode positions.
  function milesToNext(ids,k){
    const a=pinById.get(ids[k]),b=pinById.get(ids[k+1]);
    if(!a||!b)return null;
    const m=haversineKm(a[0],a[1],b[0],b[1])/1.609344;
    return m<0.1?'under 0.1 miles':`${m.toFixed(1)} miles`;
  }
  function dayGroups(){
    const picks=[...state.saved].map(pickById).filter(Boolean);
    if(state.duration==='short'||picks.length<2)return [['YOUR DAY',picks,0]];
    const half=Math.ceil(picks.length/2);
    return [['MORNING',picks.slice(0,half),0],['AFTERNOON',picks.slice(half),half]];
  }
  function renderYourDay(){
    const panel=$('yourDay');
    if(!panel)return;
    const picks=[...state.saved].map(pickById).filter(Boolean);
    hide('yourDay',!picks.length);
    if(!picks.length)return;
    const ids=picks.map(p=>p.id);
    const item=(p,n)=>{
      const hrs=dayHours(p),next=n<picks.length-1?milesToNext(ids,n):null;
      return `<li data-day-id="${escapeHTML(p.id)}"><button type="button" class="day-drag" aria-label="Drag ${escapeHTML(p.name)} to reorder, or use the arrow keys">⋮⋮</button><span class="day-num">${n+1}</span><div class="day-text"><strong>${escapeHTML(p.name)}</strong><span>${escapeHTML(dayLabel(p))}</span><span class="day-hours ${hrs.cls}">${escapeHTML(hrs.text)}</span>${next?`<span class="day-next">↓ ${escapeHTML(next)} to the next stop</span>`:''}</div>
      <div class="day-tools"><button type="button" data-day-act="remove" aria-label="Remove ${escapeHTML(p.name)}">✕</button></div></li>`;};
    $('yourDayGroups').innerHTML=dayGroups().map(([title,list,start])=>`<div class="your-day-group"><h4>${title}</h4>${list.length?`<ol>${list.map((p,k)=>item(p,start+k)).join('')}</ol>`:'<p class="your-day-empty">Nothing here yet.</p>'}</div>`).join('');
    $('yourDayTown').textContent=profile().name;
  }
  function moveInDay(id,step){
    const ids=[...state.saved],at=ids.indexOf(id),to=at+step;
    if(at<0||to<0||to>=ids.length)return;
    [ids[at],ids[to]]=[ids[to],ids[at]];
    state.saved=new Set(ids);persistSaved();updateMyDay();
  }
  // Fresh plan: the suggestions go straight into Your day (minus any the visitor removed),
  // in a sensible starting order, followed by the places the visitor added themselves.
  function fillYourDay(){
    const coffee=new Set(foodOptions.coffee||[]);
    // V35: cafés and meals only go in when Food was chosen; otherwise they wait in Add more (a pub crawl stays a pub crawl).
    const wantFood=state.interests.has('food');
    const food=wantFood?state.food:state.food.filter(p=>state.interests.has('pubs')&&isPub(p));
    const ideas=state.stops,cafes=food.filter(p=>coffee.has(p.id)),meals=[...food.filter(p=>!coffee.has(p.id)),...state.pubs];
    const half=Math.ceil(ideas.length/2);
    const suggested=state.duration==='short'?[...ideas,...cafes,...meals]:[...ideas.slice(0,half),...cafes,...meals,...ideas.slice(half)];
    const valid=new Set(DATA.items.map(x=>x.id));
    // Keep the visitor's own order for anything still in the plan, then add new suggestions.
    const suggestedIds=new Set(suggested.map(p=>p.id));
    const kept=[...state.saved].filter(id=>valid.has(id)&&(suggestedIds.has(id)||state.userAdded.has(id)));
    const order=[...kept,...suggested.map(p=>p.id).filter(id=>!state.removed.has(id)&&!kept.includes(id))];
    state.saved=new Set(order);
    persistSaved();
  }
  // V32: a picture of Your day (and a PDF of the same picture) to share or keep.
  let logoImage=null;
  function loadLogo(){
    if(logoImage)return logoImage;
    logoImage=new Promise(resolve=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>resolve(null);img.src='/assets/the-white-shire-official-logo.jpg';});
    return logoImage;
  }
  function wrapLines(ctx,text,width){
    const words=String(text||'').split(/\s+/),lines=[];let line='';
    for(const w of words){const test=line?line+' '+w:w;if(ctx.measureText(test).width>width&&line){lines.push(line);line=w;}else line=test;}
    if(line)lines.push(line);return lines;
  }
  async function drawDayPicture(){
    const W=1080,PAD=70,font="Archivo, 'Helvetica Neue', Arial, sans-serif";
    const logo=await loadLogo();
    const groups=dayGroups();
    const measure=document.createElement('canvas').getContext('2d');
    // Work out the height first, then draw.
    const rows=[];const allIds=[...state.saved].filter(id=>pickById(id));
    for(const [title,list,start] of groups){
      rows.push({kind:'head',text:title});
      list.forEach((p,k)=>{measure.font=`700 38px ${font}`;const n=start+k;rows.push({kind:'item',n:n+1,lines:wrapLines(measure,p.name,W-PAD*2-90),label:dayLabel(p),hours:dayHours(p),next:n<allIds.length-1?milesToNext(allIds,n):null});});
    }
    const logoH=logo?Math.round((W-PAD*2)*logo.height/logo.width):0;
    let H=PAD+logoH+40+70+50+40;
    for(const row of rows)H+=row.kind==='head'?80:row.lines.length*46+82+34+(row.next?30:0);
    H+=170;
    const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#111931';ctx.fillRect(0,0,W,H);
    ctx.fillStyle='#E7C332';ctx.fillRect(0,0,W,12);
    let y=PAD;
    if(logo){ctx.drawImage(logo,PAD,y,W-PAD*2,logoH);y+=logoH+40;}
    ctx.fillStyle='#E7C332';ctx.font=`800 60px ${font}`;ctx.fillText(`My day in ${profile().name}`,PAD,y+56);y+=70;
    ctx.fillStyle='#C9CFDB';ctx.font=`500 30px ${font}`;ctx.fillText(`${niceDate(state.date)} · ${periods[state.duration]} · within ${state.radius} miles`,PAD,y+36);y+=90;
    for(const row of rows){
      if(row.kind==='head'){ctx.fillStyle='#E7C332';ctx.font=`800 28px ${font}`;ctx.fillText(row.text.split('').join(String.fromCharCode(8202)),PAD,y+46);y+=80;continue;}
      const h=row.lines.length*46+64+34;
      ctx.fillStyle='#202E4B';ctx.fillRect(PAD,y,W-PAD*2,h);ctx.fillStyle='#E7C332';ctx.fillRect(PAD,y,6,h);
      ctx.fillStyle='#E7C332';ctx.beginPath();ctx.arc(PAD+48,y+40,22,0,Math.PI*2);ctx.fill();
      ctx.fillStyle='#111931';ctx.font=`800 24px ${font}`;ctx.textAlign='center';ctx.fillText(String(row.n),PAD+48,y+48);ctx.textAlign='left';
      ctx.fillStyle='#FFFFFF';ctx.font=`700 38px ${font}`;
      row.lines.forEach((t,k)=>ctx.fillText(t,PAD+90,y+52+k*46));
      ctx.fillStyle='#C9CFDB';ctx.font=`500 24px ${font}`;ctx.fillText(row.label,PAD+90,y+row.lines.length*46+44);
      ctx.fillStyle=row.hours.cls==='ok'?'#9BE29B':row.hours.cls==='warn'?'#F3CA32':'#C9CFDB';ctx.font=`600 23px ${font}`;ctx.fillText(row.hours.text,PAD+90,y+row.lines.length*46+80);
      y+=h+18;
      if(row.next){ctx.fillStyle='#C9CFDB';ctx.font=`500 22px ${font}`;ctx.fillText(`↓ ${row.next} to the next stop`,PAD+90,y+12);y+=30;}
    }
    y+=40;
    ctx.fillStyle='#C9CFDB';ctx.font=`500 26px ${font}`;ctx.fillText('Ideas, not a timetable. Distances are straight lines between postcodes.',PAD,y+30);
    ctx.fillText('Opening times are as listed: check before you travel.',PAD,y+64);y+=34;
    ctx.fillStyle='#E7C332';ctx.font=`800 30px ${font}`;ctx.fillText('thewhiteshire.co.uk',PAD,y+80);
    return canvas;
  }
  // A one-page PDF holding the picture (JPEG), written directly: no extra library.
  function pictureToPdf(canvas){
    const jpeg=atob(canvas.toDataURL('image/jpeg',0.9).split(',')[1]);
    const pw=595,ph=Math.round(595*canvas.height/canvas.width);
    const enc=new TextEncoder(),parts=[],offsets=[];let size=0;
    const add=s=>{const b=typeof s==='string'?enc.encode(s):s;parts.push(b);size+=b.length;};
    const bin=Uint8Array.from(jpeg,c=>c.charCodeAt(0));
    const content=`q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
    add('%PDF-1.4\n');
    const obj=(n,body)=>{offsets[n]=size;add(`${n} 0 obj\n`);body();add('\nendobj\n');};
    obj(1,()=>add('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2,()=>add('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'));
    obj(3,()=>add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`));
    obj(4,()=>{add(`<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bin.length} >>\nstream\n`);add(bin);add('\nendstream');});
    obj(5,()=>add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
    const xref=size;
    add(`xref\n0 6\n0000000000 65535 f \n`+[1,2,3,4,5].map(n=>String(offsets[n]).padStart(10,'0')+' 00000 n \n').join(''));
    add(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
    return new Blob(parts,{type:'application/pdf'});
  }
  // V36: anonymous use counts (event, town, date only) for the Monday summary.
  function track(event){
    try{
      const body=JSON.stringify({event,town:townPicked?(state.town||''):''});
      const url='https://www.thewhiteshire.co.uk/_functions/plannerTrack';
      if(navigator.sendBeacon)navigator.sendBeacon(url,new Blob([body],{type:'text/plain'}));
      else fetch(url,{method:'POST',body,mode:'no-cors',keepalive:true}).catch(()=>{});
    }catch(e){}
  }
  async function shareDayFile(kind){
    if(!state.saved.size){toast('Add something to your day first.');return;}
    try{
      const canvas=await drawDayPicture();
      const name=`My day in ${profile().name}`;
      const blob=kind==='pdf'?pictureToPdf(canvas):await new Promise(res=>canvas.toBlob(res,'image/png'));
      const file=new File([blob],`${name}.${kind==='pdf'?'pdf':'png'}`,{type:blob.type});
      track(kind==='pdf'?'pdf':'picture');
      if(navigator.canShare&&navigator.canShare({files:[file]})){
        try{await navigator.share({files:[file],title:name});return;}catch(e){if(e.name==='AbortError')return;}
      }
      const link=document.createElement('a');link.href=URL.createObjectURL(file);link.download=file.name;
      document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),4000);
      toast(kind==='pdf'?'Your day has been saved as a PDF.':'Your day has been saved as a picture.');
    }catch(e){console.warn('Day picture failed',e);toast('Sorry, the picture could not be made just now.');}
  }
  // V28: a short description of the shared day, used in the share text and the confirmation.
  function shareSummary(){
    const picks=[...state.saved].map(pickById).filter(Boolean);
    const names=picks.map(p=>p.name);
    if(!names.length)return `Ideas for a day out in ${profile().name} from The White Shire`;
    return `My day in ${profile().name}: ${names.join(', ')}. Ideas, not a timetable, from The White Shire`;
  }
  function updateMyDay(){
    const bar=$('myDayBar');
    if(!bar)return;
    const names=[...state.saved].map(id=>{
      const p=DATA.items.find(x=>x.id===id)||state.stops.find(x=>x.id===id)||(state.food||[]).find(x=>x.id===id)||(state.pubs||[]).find(x=>x.id===id);
      return p?p.name:null;
    }).filter(Boolean);
    $('myDayCount').textContent=`${state.saved.size} saved`;
    $('myDayNames').textContent=names.join(' · ');
    bar.classList.toggle('hidden',state.saved.size===0);
    renderYourDay();
    drawOrderLine();
  }
  function toggleSave(id){
    if(state.saved.has(id)){state.saved.delete(id);state.userAdded.delete(id);state.removed.add(id);}
    else{state.saved.add(id);state.userAdded.add(id);state.removed.delete(id);}
    persistSaved();
    const saved=state.saved.has(id);
    qs('[data-save-id]').forEach(el=>{
      if(el.dataset.saveId!==id)return;
      el.classList.toggle('saved',saved);
      el.textContent=saved?'♥ SAVED ✓':'♡ SAVE TO MY DAY';
      el.setAttribute('aria-pressed',String(saved));
      const cardEl=el.closest('.stop');
      if(cardEl)cardEl.classList.toggle('saved-pick',saved);
    });
    updateMyDay();
  }
  async function discoverTowns(){
    try{
      const response=await fetch('/api/towns',{headers:{Accept:'application/json'},signal:AbortSignal.timeout(6500)});
      if(!response.ok)throw Error('Town catalogue not available');
      const payload=await response.json();
      if(payload.mode!=='live'||!Array.isArray(payload.towns)||!payload.towns.length)throw Error('Invalid town catalogue');
      const accepted=[];
      for(const town of payload.towns){
        if(!isValidTownKey(town.key)||typeof town.name!=='string'||!town.name.trim()||!validURL(town.hubUrl))continue;
        if(!Object.hasOwn(TOWNS,town.key))TOWNS[town.key]=townProfileFromCMS(town);
        TOWNS[town.key].latitude=Number.isFinite(town.latitude)?town.latitude:null;
        TOWNS[town.key].longitude=Number.isFinite(town.longitude)?town.longitude:null;
        accepted.push(town.key);
      }
      // If a previously curated town has been removed from Wix, don't promote it as a current live town.
      // V48: never delete the town a preset visitor is already planning.
      for(const key of Object.keys(TOWNS))if(!accepted.includes(key)&&key!==state.town)delete TOWNS[key];
      if(!Object.keys(TOWNS).length)throw Error('No valid town hubs');
      $('townPickerNote').textContent='';hide('townPickerNote',true);
      return true;
    }catch(error){
      $('townPickerNote').textContent="We couldn't load the latest list of towns, so some newer towns may be missing.";hide('townPickerNote',false);
      return false;
    }finally{renderTownCards();}
  }
  function allowedDays(notes,name,category){
    const t=(notes||'').toLowerCase(),n=(name||'').toLowerCase(),cat=(category||'').toLowerCase();
    let days=DAYS.slice();
    if(cat.includes('market')&&(/every tuesday|tuesday market|each tuesday/.test(t)||/tuesday market/.test(n)))return [2];
    // Only infer restricted days when actual opening schedules are stated.
    const named=['monday','tuesday','wednesday','thursday','friday','saturday','sunday'];
    const dayIndex={sunday:0,monday:1,tuesday:2,wednesday:3,thursday:4,friday:5,saturday:6};
    const explicit=/\b(?:open|opening|trades|advertises|opening schedule|coffee house open)\s+(?:from\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\s*(?:-|–|—|to|through)\s*(monday|tuesday|wednesday|thursday|friday|saturday|sunday)/i.exec(t);
    if(explicit){
      days=[];let current=dayIndex[explicit[1]];
      for(let i=0;i<7;i++){days.push(current);if(current===dayIndex[explicit[2]])break;current=(current+1)%7;}
    }
    if(/market/.test(cat)){
      const plural=[...new Set((t.match(/\b(mondays|tuesdays|wednesdays|thursdays|fridays|saturdays|sundays)\b/g)||[]).map(d=>dayIndex[d.slice(0,-1)]))];
      // "Mon–Sat" with no Sunday opening mentioned means closed on Sundays.
      if(/\bmon(?:day)?\s*(?:-|–|—|to)\s*sat(?:urday)?\b/.test(t)&&!/\bsundays?\b/.test(t.replace(/closed (?:on )?sundays?/g,'')))days=days.filter(d=>d!==0);
      else if(plural.length&&!explicit&&!/\b(daily|every day|seven days)\b/.test(t))days=plural.sort();
    }
    for(const weekday of named){
      const closed=new RegExp('(?:closed|not open|closes|closures?)\\s+(?:on\\s+)?(?:\\b(?:mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|sundays?)\\s*(?:and|,|&)\\s*)?'+weekday+'s?\\b|'+weekday+'s?\\s*[:–-]\\s*closed','i');
      if(closed.test(t))days=days.filter(d=>d!==dayIndex[weekday]);
    }
    return days;
  }
  function cmsToPlace(row){
    const category=(row.category||'').toLowerCase(),name=row.name||'',text=((row.description||'')+' '+(row.visitorNotes||'')).toLowerCase();
    const tag=(name+' '+text).toLowerCase();
    if(category.includes('stay')||/hotel|guest house|accommodation|bed and breakfast|b&b/i.test(category))return null;
    if(/visitor information centre|advertise here/i.test(name))return null;
    // Market Hall & Vaults is one attraction; its individual traders are not extra stops.
    if(profile().name==='Scarborough'&&(/scarboroughmarkethall\.co\.uk\/traders\//i.test(row.website||'')||/inside scarborough market hall & vaults/i.test(text)||/^scarborough-market-(?!hall-and-vaults)/i.test((row.detail||'').split('/').pop()||'')))return null;
    // Repairs and other service-only listings are not things to do on a day out.
    if(/\b(cobbler|shoe.?repair|key cutting|key-cutting)\b/i.test(name+' '+(row.description||'')))return null;
    // Everyday services are useful to know about but are not ideas for a day out.
    // A bar/café called e.g. The Library Bar (Malton) is a place to visit, not a public library.
    if((/\blibrary\b/i.test(name)&&!/\b(bar|pubs?|caf[eé]s?|coffee|restaurant|inn)\b/i.test(name+' '+category))||/\bcustomer services\b/i.test(name)||/\b(convenience (?:shop|store)|pharmacy|supermarket)\b/i.test(name+' '+(row.description||'')))return null;
    // A museum closed for renovation is not an attraction; the Folly Coffee House is a separate, open venue.
    if(!/folly coffee house/i.test(name)&&/\b(?:closed for renovations|closed for renovation|closed until|temporarily closed|permanently closed|awaiting reopening)\b/i.test(tag))return null;
    if(/temporary closure notice|confirm that it has reopened|reopening unconfirmed/i.test(text))return null;
    const pub=/\bpubs?\b|\brestaurants?\b|food\s*&\s*drink/.test(category);
    const coffee=/caf[eé]s?|coffee\s*shops?|bakeries/.test(category);
    const shop=/shopping|markets?/.test(category);
    const walk=/walks?|outdoors?/.test(category);
    const heritage=/places? of interest|free places? to visit|heritage|histor/.test(category);
    const family=/family|activities/.test(category);
    const entertainment=/entertainment|theatre|live music/.test(category);
    if(!pub&&!coffee&&!shop&&!walk&&!heritage&&!family&&!entertainment)return null;
    const type=pub||coffee?'break':'activity';
    const walkingRoute=walk&&/\b(circular walk|linear walk|heritage walk|waterfalls trail|walking trail|walk route)\b/i.test(name);
    const interests=pub||coffee?['food']:[];
    if(shop)interests.push('shopping');
    // A town's market place or shopping street is a shopping area even when listed under places of interest.
    if(!shop&&/\b(market place|market square|shopping (?:centre|street)|high street|shambles)\b/i.test(name))interests.push('shopping');
    // A cycle shop listed under Walks & Outdoors is an outdoor activity, not a walk.
    if(walk)interests.push(...(/\b(cycle|bike) (?:shop|hire)\b/i.test(name+' '+(row.description||''))?['outdoors','activities']:['walking','outdoors']));
    if(heritage){
      if(/castle|museum|church|heritage|historic|kiln|monument|industrial|railway/i.test(tag))interests.push('history');
      if(/waterfall|wood|garden|park|outdoor|woodland|river|nature/i.test(tag))interests.push('outdoors');
      if(!interests.length)interests.push('history');
    }
    if(family)interests.push('family','activities');
    if(entertainment)interests.push('entertainment');
    if(/train|railway|boat|pottery|swim|mystery walk|interactive/i.test(name)&&type==='activity')interests.push('family','activities');
    if(shop&&/market/i.test(name))interests.push('family');
    const suburban=new RegExp('outside '+profile().name.toLowerCase()+'|near '+profile().name.toLowerCase()+'|outside town|nearby|a few miles|in giggleswick|in stainforth|in austwick|in ingleton','i');
    const remote=Boolean(row.townKey&&row.townKey!==state.town)||suburban.test(tag)||/\b(near settle|near skipton|near pontefract)\b/i.test(row.address||'');
    const zone=remote?'countryside':walk?'park':'centre';
    const notes=(row.visitorNotes||'').trim();
    const admission=/paid entry|ticket(?:s)? required|admission charge|charges apply|paid admission|entry fee/i.test(tag);
    const noCharge=/\bfree (?:entry|admission|to visit)\b/i.test(tag);
    const schedule=allowedDays(notes,name,category);
    const servesFood=coffee||textServesFood(row.description);
    // V36: rank fuller listings first. Opening times, an official website and a
    // proper description lift a place; a thin, unchecked listing drops back.
    const descLen=String(row.description||'').trim().length;
    const hasHours=Boolean(plainText(row.openingHours)),hasWeb=Boolean(validURL(row.website));
    let quality=(hasHours?1.5:0)+(hasWeb?1:0)+(descLen>=90?1:0);
    if(!hasHours&&!hasWeb&&descLen<70)quality-=2.5;
    return {
      id:'cms-'+row.id,name,category:row.category||'Local place',area:row.address||profile().name,zone,
      detail:row.detail,website:validURL(row.website),address:row.address||'',postcode:row.postcode||'',
      interests:[...new Set(interests)],cost:noCharge?'Free entry':admission?'Charges may apply':'Check official details',
      duration:0,weight:6,blurb:row.description||'See The White Shire listing for further information.',
      caution:notes||'Opening days and admission have not been checked for your chosen date.',
      days:schedule,type,booking:admission,unconfirmedVenue:entertainment,routeBased:walkingRoute,
      longRecorded:walkingRoute,foodKind:coffee?'coffee':pub?'pub':null,servesFood,
      hours:plainText(row.openingHours),quality,
      lat:Number.isFinite(row.lat)?row.lat:null,lng:Number.isFinite(row.lng)?row.lng:null
    };
  }
  function foodGroups(items,existing){
    const coffee=new Set(existing?.coffee||[]),pub=new Set(existing?.pub||[]),sitdown=new Set(existing?.sitdown||[]);
    const any=new Set();
    for(const item of items){
      if(item.type!=='break')continue;
      any.add(item.id);
      const cat=(item.category||'').toLowerCase();
      const cafe=item.foodKind==='coffee'||/café|cafe|coffee|bakery/.test(cat);
      const aPub=item.foodKind==='pub'||/pub|inn|bar|restaurant/.test(cat);
      // 'Pub food' only lists venues with evidence of actual meals, not drinks-only pubs.
      const meal=item.servesFood===true||textServesFood(item.blurb)||/\b(pub food|restaurant|dining|meals|food)\b/i.test(item.category||'');
      if(cafe)coffee.add(item.id);
      if(aPub&&meal)pub.add(item.id);
      if(meal||cafe)sitdown.add(item.id);
    }
    const valid=new Set(items.filter(x=>x.type==='break').map(x=>x.id));
    const keep=set=>[...set].filter(id=>valid.has(id));
    return {any:keep(any),coffee:keep(coffee),pub:keep(pub),sitdown:keep(sitdown)};
  }

  function chooseTown(key,initial=false){
    if(!Object.hasOwn(TOWNS,key))return;
    const changed=state.town!==key;
    state.town=key;
    const town=profile();
    // Never mix live records or saved events between towns.
    DATA={...town.data,items:town.data.items.filter(x=>key!=='pontefract'||!isButtercross(x)).map(x=>({...x})),events:town.data.events.map(x=>({...x}))};
    ORIGINAL_ITEMS=DATA.items.map(x=>({...x}));
    ORIGINAL_EVENTS=DATA.events.map(x=>({...x}));
    foodOptions=foodGroups(DATA.items,town.foodOptions);
    entertainmentVenues=town.entertainmentVenues;
    liveMode=false;liveSettled=false;liveFailed=false;
    state.stops=[];
    // Saved picks belong to one town only; a new town starts with none.
    if(changed&&!initial){state.saved.clear();persistSaved();updateMyDay();}
    state.foodVenue='auto';
    if(changed && !initial)state.foodType='any';
    $('foodType').value=state.foodType;
    updateFoodChoices();
    qs('[data-town]').forEach(el=>{
      const active=el.dataset.town===key;
      el.classList.toggle('selected',active);
      el.setAttribute('aria-pressed',String(active));
    });
    $('townIntro').textContent=`Explore ${town.name} — ${town.intro}`;
    $('placeNext').innerHTML=`LET'S PLAN ${escapeHTML(town.name.toUpperCase())} <span aria-hidden="true">→</span>`;
    $('townHubHeroLink').href=town.hubUrl;
    $('townHubHeroLink').innerHTML=`Explore the ${escapeHTML(town.name)} Town Hub <span aria-hidden="true">↗</span>`;
    $('planHeading').innerHTML=`A day in <em>${escapeHTML(town.name)}.</em>`;
    $('summaryTown').textContent=town.name;
    $('entertainmentTownTitle').textContent=`Entertainment venues in ${town.name}`;
    $('entertainmentVenues').setAttribute('aria-label',`Entertainment venues in ${town.name}`);
    $('townCtaName').textContent=town.name.toUpperCase();
    $('townHubResultLink').href=town.hubUrl;
    $('townHubResultLink').textContent=`EXPLORE ${town.name.toUpperCase()} ↗`;
    showFeedStatus('',true);
    if(changed&&!initial)hide('validation',true);
  }

  function step(to,scroll=true){
    state.step=to;
    hide('hero',to===2);
    hide('formFlow',to===2);
    hide('step0',to!==0);
    hide('step1',to!==1);
    // V28b: step two says which town you are planning, e.g. from a Town Hub link.
    if(to===1){
      const town=profile().name;
      $('dayHeading').innerHTML=`What would make your day in <span class="day-town">${escapeHTML(town)}</span>?`;
      $('stepTownLine').textContent=`Planning a day in ${town}.`;
      syncRadiusButtons();
    }
    hide('result',to!==2);
    qs('.step').forEach((el,i)=>{el.classList.toggle('active',i===to);el.classList.toggle('done',i<to);});
    const steps=document.querySelector('.steps');
    if(steps&&scroll)steps.scrollIntoView({behavior:'smooth',block:'start'});
  }
  function readChoiceButtons(){
    qs('[data-interest]').forEach(el=>{const selected=state.interests.has(el.dataset.interest);el.classList.toggle('active',selected);el.setAttribute('aria-pressed',String(selected));});
    qs('[data-duration]').forEach(el=>{const selected=state.duration===el.dataset.duration;el.classList.toggle('active',selected);el.setAttribute('aria-pressed',String(selected));});
  }
  function updateFoodChoices(){
    const select=$('foodVenue');
    const last=select.value;
    const type=$('foodType').value;
    select.replaceChildren(new Option('No, suggest a few for me','auto'));
    let listed=0;
    for(const id of foodOptions[type]||[]){
      const p=DATA.items.find(x=>x.id===id);
      if(p){select.add(new Option(p.name,id));listed++;}
    }
    const kind={any:'cafés and pubs',coffee:'cafés',pub:'pubs serving food',sitdown:'places for a sit-down meal'}[type]||'places to eat';
    // V49: this count is every loaded choice in and around the town. The chosen
    // date and distance narrow it down for the day, and Add more then leaves out
    // what is already in the day — say so, or the counts look like they disagree.
    const hint=$('foodHint');
    if(hint)hint.textContent=!liveSettled?`Loading ${kind} in ${profile().name}…`
      :listed?`${listed} ${kind} listed in and around ${profile().name} to choose from. Your date and distance narrow these down for your day. Pick one, or let us suggest a few.`
      :liveFailed?`We couldn't load the latest ${kind} in ${profile().name} just now. Please try again in a moment.`
      :`We don't have any ${kind} listed in and around ${profile().name} yet. Try another food choice.`;
    select.value=(foodOptions[type]||[]).includes(last)?last:'auto';
    state.foodType=type;
    state.foodVenue=select.value;
  }
  function scorePlace(p,requested){
    const matched=p.interests.filter(t=>requested.includes(t)).length;
    let score=p.weight*.35+matched*4.5+(p.quality||0);
    if(!matched)score-=4;
    if(['centre','castle','canal'].includes(p.zone))score+=1.6;
    if(state.who==='family'&&p.interests.includes('family'))score+=4.5;
    if(state.town==='pontefract'){
      if(requested.includes('walking')&&p.id==='brockadalewalk')score+=14;
      if(requested.includes('history')&&p.id==='castle')score+=5;
      if(requested.includes('history')&&p.id==='museum')score+=4;
      if(requested.includes('shopping')&&p.id==='market')score+=7;
      if(requested.includes('outdoors')&&p.id==='park')score+=3;
      if(requested.includes('activities')&&p.id==='enigma')score+=7;
      if(requested.includes('family')&&p.id==='enigma')score+=3;
      if(p.id==='cms-xscape-yorkshire'&&(requested.includes('family')||requested.includes('activities')))score+=20;
      if(p.id==='cms-junction-32'&&requested.includes('shopping'))score+=10;
    }else if(state.town==='skipton'){
      if(requested.includes('walking')&&p.id==='castlewoods')score+=7;
      if(requested.includes('walking')&&p.id==='canalwalk')score+=6;
      // The 9.23-mile GPS route is a separate choice, not a time-blocking itinerary stop.
      if(requested.includes('history')&&p.id==='castle')score+=6;
      if(requested.includes('history')&&p.id==='museum')score+=5;
      if(requested.includes('shopping')&&p.id==='market')score+=8;
      if(requested.includes('family')&&p.id==='pennine')score+=8;
      if(requested.includes('activities')&&p.id==='pottery')score+=8;
    }
    const xscape=p.id==='cms-xscape-yorkshire',junction=p.id==='cms-junction-32';
    // A selected meal should not default to a pub with no confirmed food offering.
    if(p.type==='break'){
      if(p.servesFood===true||p.foodKind==='coffee'||textServesFood(p.blurb))score+=6;
      else if(p.foodKind==='pub')score-=8;
    }
    if(state.free&&p.booking)score-=100;
    if(p.zone==='countryside'&&!xscape&&!junction&&!requested.includes('walking')&&!requested.includes('outdoors'))score-=15;
    return score;
  }
  // Recognised shopping areas: markets, market halls/places, shopping centres, arcades, outlets.
  // V29: a pub is any pub listing (food or not); cafés are never counted as pubs.
  const isPub=p=>p&&p.foodKind!=='coffee'&&(p.foodKind==='pub'||/\bpubs?\b|\binns?\b/i.test(p.category||''));
  // V29: a pub's card says PUB FOOD when its own listing mentions meals or food.
  const pubFood=p=>p.servesFood===true||textServesFood(p.blurb);
  const isShoppingArea=p=>/\b(markets?|market (?:place|square|hall|house)|shopping (?:centre|center|street|arcade)|arcade|shambles|outlet|retail park|precinct|high street)\b/i.test(p.name||'');
  const isRetailer=p=>/shopping|market/i.test(p.category||'')&&!isShoppingArea(p);
  // V35: open on the chosen day, inside the chosen distance, and not an excluded listing.
  function inReach(p,day){
    return p.days.includes(day)&&(state.town!=='pontefract'||!isButtercross(p))
      &&!(typeof p.distanceMiles==='number'&&p.distanceMiles>state.radius)
      &&!(state.town==='scarborough'&&(/\b(cobbler|shoe.?repair|key cutting|key-cutting)\b/i.test(p.name+' '+p.blurb)
        ||/scarboroughmarkethall\.co\.uk\/traders\//i.test(p.website||'')
        ||/inside scarborough market hall & vaults/i.test(p.caution||'')));
  }
  // V35: "Add more to your day" — every kind of place stays available after the day is built.
  const ADD_KINDS=[
    ['cafes','☕','Cafés',p=>p.type==='break'&&(p.foodKind==='coffee'||(foodOptions.coffee||[]).includes(p.id))],
    ['pubs','🍺','Pubs',p=>p.type==='break'&&isPub(p)],
    ['eat','🍽','Places to eat',p=>p.type==='break'&&p.foodKind!=='coffee'&&!(foodOptions.coffee||[]).includes(p.id)&&!isPub(p)],
    ['history','♜','History & heritage',p=>p.type==='activity'&&p.interests.includes('history')],
    ['outdoors','❋','Gardens & outdoors',p=>p.type==='activity'&&p.interests.includes('outdoors')],
    ['family','✧','Family',p=>p.type==='activity'&&p.interests.includes('family')],
    ['walking','⌁','Walks',p=>p.type==='activity'&&p.interests.includes('walking')],
    ['shopping','♧','Markets & shops',p=>p.type==='activity'&&p.interests.includes('shopping')],
    ['activities','◇','Something different',p=>p.type==='activity'&&p.interests.includes('activities')]
  ];
  function addCandidates(kind){
    const def=ADD_KINDS.find(k=>k[0]===kind);if(!def)return [];
    const day=localDate(state.date).getDay();
    return DATA.items.filter(p=>!state.saved.has(p.id)&&inReach(p,day)&&!p.unconfirmedVenue&&def[3](p)&&!/visitor information centre|advertise here/i.test(p.name||''))
      // V36: places with fuller details first (nearest first), then thin listings (nearest first).
      .sort((x,y)=>((x.quality||0)<0)-((y.quality||0)<0)||(typeof x.distanceMiles==='number'?x.distanceMiles:99)-(typeof y.distanceMiles==='number'?y.distanceMiles:99)||x.name.localeCompare(y.name,'en-GB'));
  }
  function renderAddMore(){
    const box=$('addMore');if(!box)return;
    // V49: these counts are more to add only — places already in your day are
    // left out, as are places outside the chosen distance or not for the date.
    const kinds=ADD_KINDS.map(k=>[k,addCandidates(k[0]).length]).filter(([,n])=>n>0);
    if(state.addKind&&!kinds.some(([k])=>k[0]===state.addKind))state.addKind='';
    const chips=kinds.map(([k,n])=>`<button type="button" class="add-chip${state.addKind===k[0]?' active':''}" data-add-kind="${k[0]}" aria-pressed="${state.addKind===k[0]}"><span aria-hidden="true">${k[1]}</span> ${escapeHTML(k[2])} <small>${n} more</small></button>`).join('');
    let list='';
    if(state.addKind){
      const all=addCandidates(state.addKind),shown=all.slice(0,state.addShowAll?all.length:8);
      list=`<ul class="add-list">${shown.map(p=>`<li><div><strong>${escapeHTML(p.name)}</strong><span>${escapeHTML(p.area||p.address||'')}${typeof p.distanceMiles==='number'?` · ${p.distanceMiles} miles from the centre`:''}</span><span class="add-hours ${dayHours(p).cls}">${escapeHTML(dayHours(p).text)}</span></div><button type="button" class="add-btn" data-add-id="${escapeHTML(p.id)}">＋ ADD</button></li>`).join('')}</ul>`+
        (all.length>shown.length?`<button type="button" class="add-more-btn" data-add-all="1">Show all ${all.length} more to add</button>`:'')+
        `<p class="add-note">These are also shown as ＋ pins on the map. Added places go to the end of your day: move them with ↑ UP.</p>`;
    }
    box.innerHTML=`<div class="add-head"><h3>ADD MORE TO YOUR DAY</h3><span>Fancy a café, another pub or something else? Counts are more to add: not in your day, for your date, within ${state.radius} miles.</span></div><div class="add-chips">${chips||`<p>Nothing more to add within ${state.radius} miles for your date. Try a wider distance.</p>`}</div>${list}`;
  }
  function makePlan(){
    const requested=[...state.interests].filter(x=>x!=='food'&&x!=='pubs');
    const day=localDate(state.date).getDay();
    const possible=DATA.items.filter(p=>inReach(p,day));
    const activities=possible.filter(p=>p.type==='activity'
      && requested.some(x=>p.interests.includes(x))
      && !(state.free&&p.booking)
      && !p.unconfirmedVenue // A venue is not a dated event or a verified activity.
      && !p.longRecorded && !p.routeBased && !(state.town==='skipton'&&p.id==='longwalk') // Complete walks are offered separately.
      // An individual shop is not a shopping idea on its own; it can still appear for another chosen interest.
      && !(isRetailer(p)&&requested.filter(x=>p.interests.includes(x)).every(x=>x==='shopping'))
      && !/visitor information centre/i.test(p.name||'')); // Same rule as for live listings: useful, but not a day-out idea.
    const chosen=[];
    const covered=new Set();
    const available=[...activities];
    const isRemote=x=>['cms-xscape-yorkshire','cms-junction-32'].includes(x.id);
    const incompatible=(p)=>{
      if(state.town==='pontefract'){
        if((p.id==='brockadale'&&chosen.some(x=>x.id==='brockadalewalk'))||(p.id==='brockadalewalk'&&chosen.some(x=>x.id==='brockadale')))return true;
        if(isRemote(p)&&chosen.some(isRemote)&&chosen.length>=activityLimits[state.duration]-1)return true;
      }
      if(state.town==='skipton'){
        if((p.id==='boat'&&chosen.some(x=>x.id==='pennine'))||(p.id==='pennine'&&chosen.some(x=>x.id==='boat')))return true;
      }
      return false;
    };
    // Match all selected interests when possible, then add good choices up to the day's
    // suggestion limit. These are OPTIONS, not a promise that everybody can do them all.
    while(chosen.length<activityLimits[state.duration]&&available.length){
      const ranked=available.filter(x=>!incompatible(x)).map(p=>{
        const uncovered=p.interests.filter(x=>requested.includes(x)&&!covered.has(x)).length;
        const overlap=chosen.filter(x=>x.zone===p.zone).length;
        const remotePenalty=p.zone==='countryside'&&chosen.some(x=>x.zone!=='countryside')?2:0;
        return {p,score:scorePlace(p,requested)+uncovered*9-overlap*1.5-remotePenalty};
      }).sort((a,b)=>b.score-a.score);
      if(!ranked.length)break;
      const p=ranked[0].p;
      chosen.push(p);
      for(const t of p.interests)if(requested.includes(t))covered.add(t);
      available.splice(available.findIndex(x=>x.id===p.id),1);
    }
    const wantFood=true; // A few cafés and pubs are always offered as optional extras.
    const permitted=foodOptions[state.foodType]||foodOptions.any;
    const avoidPottery=state.town==='skipton'&&chosen.some(p=>p.id==='pottery');
    const breaks=wantFood?possible.filter(p=>p.type==='break'&&permitted.includes(p.id)&&!(avoidPottery&&p.id==='coffeeclay')).map(p=>({...p,score:scorePlace(p,['food'])})).sort((a,b)=>b.score-a.score):[];
    // Up to three food & drink ideas: the visitor's own choice first, then the best café and the
    // best pub that serves food, so people can follow their mood rather than a single fixed stop.
    const food=[];
    const take=p=>{if(p&&!food.some(x=>x.id===p.id)&&food.length<3)food.push(p);};
    if(state.foodVenue!=='auto')take(breaks.find(p=>p.id===state.foodVenue));
    if(state.foodType==='any'){take(breaks.find(p=>(foodOptions.coffee||[]).includes(p.id)));take(breaks.find(p=>(foodOptions.pub||[]).includes(p.id)));}
    for(const p of breaks)take(p);
    state.food=food;
    // V30: every other place that fits the chosen interests, for the map, so visitors can add more.
    const shown=new Set([...chosen,...food].map(p=>p.id));
    const extraFood=state.interests.has('food')?breaks:[];
    const extraPubs=state.interests.has('pubs')?possible.filter(p=>p.type==='break'&&isPub(p)):[];
    const seenMore=new Set();
    state.more=[...available,...extraFood,...extraPubs].filter(p=>{
      if(shown.has(p.id)||seenMore.has(p.id))return false;seenMore.add(p.id);return true;});
    // V29 (14 Dec 2026): Pubs. Every active White Shire pub listing in reach can be suggested,
    // food or not. Pubs already offered under food & drink are not repeated.
    state.pubs=state.interests.has('pubs')?possible.filter(p=>p.type==='break'&&isPub(p)&&!food.some(x=>x.id===p.id))
      .map(p=>({p,score:(pubFood(p)?2:0)+(p.zone==='centre'?1:0)-(typeof p.distanceMiles==='number'?p.distanceMiles*.5:0)}))
      .sort((x,y)=>y.score-x.score).slice(0,pubLimits[state.duration]||4).map(x=>x.p):[];
    const zoneOrder={castle:0,centre:1,canal:2,park:3,countryside:4};
    chosen.sort((a,b)=>(zoneOrder[a.zone]??5)-(zoneOrder[b.zone]??5));
    return chosen;
  }
  // Venue-specific search link; never generate a route between suggestions.
  // Venue-specific map query; never generate a route between suggestions.
  function locationQuery(name,address,postcode){
    // Walks and trails: search for the starting point, not the walk's name or the notes in its address.
    if(/\b(walks?|trails?|routes?|towpath)\b/i.test(name||'')&&address){
      const finishElsewhere=/\bfinish\b/i.test(address); // the postcode then belongs to the finish, not the start
      let start=address.replace(/^\s*(?:walk\s+)?(?:start(?:s|ing)?(?:\s+(?:at|area|point))?|access and parking)\s*:?\s*/i,'');
      start=start.split(/;|\s\/\s|,\s*(?:see|finish|then)\b/i)[0].replace(/\([^)]*\)/g,'').replace(/\b(starting area|start(?:ing)? point)\b/gi,'').replace(/\s{2,}/g,' ').replace(/[\s,]+$/,'').trim();
      if(start&&start.toLowerCase()!==profile().name.toLowerCase()){
        const pc=fmtPostcode(postcode);
        const full=/^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i.test(pc);
        const hasPc=pc&&start.replace(/\s/g,'').toUpperCase().includes(pc.replace(/\s/g,'').toUpperCase());
        const town=start.includes(',')||new RegExp('\\b'+profile().name+'\\b','i').test(start)?'':profile().name;
        return [start,town,full&&!hasPc&&!finishElsewhere?pc:'','UK'].filter(Boolean).join(', ');
      }
    }
    const pc=fmtPostcode(postcode),inAddress=pc&&String(address||'').replace(/\s+/g,'').toUpperCase().includes(pc.replace(/\s+/g,''));
    return [name,address,inAddress?'':pc,profile().name,'UK'].filter(Boolean).join(', ');
  }
  function locationSearch(name,address,postcode){
    return 'https://www.google.com/maps/search/?'+new URLSearchParams({api:'1',query:locationQuery(name,address,postcode)});
  }
  // Same destination as the MAP link, opened as Google Maps directions (as the Quick Finder does).
  function directionsLink(name,address,postcode){
    return 'https://www.google.com/maps/dir/?'+new URLSearchParams({api:'1',destination:locationQuery(name,address,postcode)});
  }
  // Full address for pins and the map list: street address, town and postcode, only from the listing itself.
  // V38: postcodes are compared without spaces but always shown and searched as "WF8 1QH".
  function fmtPostcode(value){
    const pc=String(value||'').replace(/\s+/g,'').toUpperCase();
    return /^(GIR0AA|[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2})$/.test(pc)?pc.slice(0,-3)+' '+pc.slice(-3):String(value||'').trim();
  }
  function fullAddress(address,postcode){
    const town=profile().name,parts=[String(address||'').trim()].filter(Boolean);
    if(!parts.some(x=>x.toLowerCase().includes(town.toLowerCase())))parts.push(town);
    const pc=String(postcode||'').replace(/\s+/g,'').toUpperCase();
    if(pc&&!parts.join(' ').replace(/\s+/g,'').toUpperCase().includes(pc))parts.push(fmtPostcode(pc));
    return parts.join(', ');
  }
  function showFeedStatus(message,isLive){
    // Visitors only see this when the live listings could not be loaded.
    const el=$('feedStatus');el.textContent=isLive?'':message;el.classList.toggle('hidden',isLive||!message);
    el.classList.toggle('feed-live',Boolean(isLive));el.classList.toggle('feed-saved',!isLive);
    $('sourceLabel').textContent=isLive?'Wix CMS read-only feed':'Saved curated listing selection';
  }
  // Distance for live-feed items. The radius filter in makePlan only filters
  // items that HAVE a distanceMiles. Bundled items get theirs at build time;
  // live-only additions arrive without one, so they were never filtered and
  // the distance picker did nothing for them. Work it out from each item's
  // postcode via /api/postcode-pins (the same lookup the map already uses).
  // Any failure leaves distances unset and items are kept, as before.
  async function computeLiveDistances(payload){
    try{
      const centre=profile();
      if(!Number.isFinite(centre.latitude)||!Number.isFinite(centre.longitude))return;
      const byPostcode=new Map();
      for(const row of payload.items||[]){
        if(typeof row._distanceMiles==='number')continue;
        const pc=locationPostcode(row);
        if(!pc)continue;
        if(!byPostcode.has(pc))byPostcode.set(pc,[]);
        byPostcode.get(pc).push(row);
      }
      if(!byPostcode.size)return;
      // The live postcode lookup accepts at most 35 postcodes per request.
      const pins=await lookUpPins([...byPostcode.keys()]).catch(()=>[]);
      if(!pins.length)return;
      const coords=new Map(pins.filter(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lng)).map(p=>[String(p.postcode).replace(/\s+/g,'').toUpperCase(),p]));
      for(const [pc,rows] of byPostcode){
        const pin=coords.get(pc);
        if(!pin)continue;
        const miles=Math.round(haversineKm(centre.latitude,centre.longitude,pin.lat,pin.lng)/1.609344*10)/10;
        for(const row of rows)row._distanceMiles=miles;
      }
    }catch(error){/* distances stay unset; items are kept, as before */}
    // V31: a listing from a neighbouring town with no usable postcode takes that town's distance.
    for(const row of payload.items||[])if(typeof row._distanceMiles!=='number'&&typeof row.townMiles==='number'&&row.townMiles>0)row._distanceMiles=row.townMiles;
  }
  function applyCMS(payload){
    if(!payload||payload.mode!=='live'||payload.townKey!==state.town||payload.town!==profile().name||!Array.isArray(payload.items)||!Array.isArray(payload.events))throw Error('Invalid town-specific live listing response');
    const sources=new Map(payload.items.filter(x=>safeDetailLink(x.detail)&&(state.town!=='pontefract'||!isButtercross(x))).map(x=>[x.detail,x]));
    const filtered=ORIGINAL_ITEMS.filter(p=>sources.has(p.detail)).map(p=>{
      const recent=sources.get(p.detail);
      return {...p,name:recent.name||p.name,category:recent.category||p.category,
        blurb:recent.description||p.blurb,caution:recent.visitorNotes||p.caution,
        website:validURL(recent.website)||'',address:recent.address||p.address,postcode:recent.postcode||p.postcode,
        lat:Number.isFinite(recent.lat)?recent.lat:(p.lat??null),lng:Number.isFinite(recent.lng)?recent.lng:(p.lng??null),
        // Opening times: the Wix openingHours field first; saved hours only while the listing's description still states them word for word.
        hours:plainText(recent.openingHours)||(p.hours&&(recent.description||'').includes(p.hours)?p.hours:'')};
    });
    const existing=new Set(filtered.map(x=>x.detail));
    const knownNames=new Set(filtered.map(x=>x.name.toLocaleLowerCase('en-GB').trim()));
    const additions=payload.items.filter(x=>safeDetailLink(x.detail)&&!existing.has(x.detail)&&(state.town!=='pontefract'||!isButtercross(x)))
      .map(x=>{const place=cmsToPlace(x);if(place&&typeof x._distanceMiles==='number')place.distanceMiles=x._distanceMiles;return place;}).filter(x=>x&&!knownNames.has(x.name.toLocaleLowerCase('en-GB').trim()));
    const seen=new Set();
    DATA.items=[...filtered,...additions].filter(x=>{
      const n=x.name.toLocaleLowerCase('en-GB').trim();if(seen.has(n))return false;seen.add(n);return true;
    });
    // New food venues appear automatically too; no hard-coded list per town.
    foodOptions=foodGroups(DATA.items,profile().foodOptions);
    // A venue named in a shared link may only exist in the live listings, so keep it until they load.
    const remembered=state.foodVenue!=='auto'?state.foodVenue:(linkedFoodVenue||'auto');
    linkedFoodVenue=null;
    liveSettled=true;liveFailed=false;
    updateFoodChoices();
    if((foodOptions[state.foodType]||[]).includes(remembered)){
      $('foodVenue').value=remembered;state.foodVenue=remembered;
    }
    entertainmentVenues=Array.isArray(payload.entertainmentVenues)?payload.entertainmentVenues:[];
    DATA.events=payload.events.filter(x=>safeCMSLink(x.path,'what-s-on-master')&&x.date===state.date);
    eventsAvailable=payload.eventsAvailable!==false;
    DATA.snapshotDate=new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/London'}).format(new Date(payload.fetchedAt));
    liveMode=true;
    restorePendingSaved();
    const message=DATA.items.length
      ?`Live Wix records checked for ${profile().name}. ${DATA.items.length} eligible choices from current directory listings. Check individual opening arrangements.`
      :`The ${profile().name} hub is in Wix but has no eligible active day-planner listings yet.`;
    showFeedStatus(message,true);
  }
  async function refreshCMS(date){
    const key=state.town,cacheKey=`${key}|${date}|${state.radius}`;
    try{
      const saved=responseCache.get(cacheKey);
      let payload=saved&&Date.now()-saved.checkedAt<CACHE_MS?saved.payload:null;
      if(!payload){
        const response=await fetch(`/api/planner-data?${new URLSearchParams({town:key,date,radius:String(state.radius)})}`,{headers:{Accept:'application/json'}});
        if(!response.ok)throw Error('Live CMS feed unavailable');
        payload=await response.json();
        if(payload.mode!=='live'||payload.town!==profile().name)throw Error('CMS town mismatch');
        responseCache.set(cacheKey,{payload,checkedAt:Date.now()});
      }
      if(state.town!==key)throw Error('Town changed while fetching');
      await computeLiveDistances(payload);
      applyCMS(payload);
    }catch(error){
      if(state.town!==key)return;
      const town=profile();
      liveMode=false;liveSettled=true;liveFailed=true;
      DATA.items=ORIGINAL_ITEMS.map(x=>({...x}));
      DATA.events=ORIGINAL_EVENTS.map(x=>({...x}));
      eventsAvailable=false;
      entertainmentVenues=town.entertainmentVenues;
      DATA.snapshotDate=town.data.snapshotDate;
      updateFoodChoices();
      showFeedStatus(ORIGINAL_ITEMS.length?`We couldn't load the latest ${town.name} listings just now, so these ideas come from our saved list and may be out of date. Check with each venue before you go.`:`We couldn't load the latest ${town.name} listings just now. Please try again in a moment.`,false);
    }
  }
  function showNotice(){
    const countryside=state.stops.some(x=>x.zone==='countryside'),park=state.stops.some(x=>x.zone==='park');
    const note=countryside?`<strong>Getting around:</strong> Some of these ideas are outside ${escapeHTML(profile().name)} town centre. Check how you'll get there, and use each walk's published route.`:
      park?`<strong>Getting around:</strong> The park is a short walk from the historic centre. Wander over whenever suits you.`:
      `<strong>Getting around:</strong> These ideas are in or near the historic centre, so you can wander between them at your own pace.`;
    const preferred=state.foodVenue!=='auto'?DATA.items.find(x=>x.id===state.foodVenue):null;
    const included=preferred&&state.food.some(x=>x.id===preferred.id);
    const foodNotice=preferred&&!included?`<p><strong>Your chosen café or pub (${escapeHTML(preferred.name)}) could not be included for this date.</strong> Its recorded opening days or current CMS listing do not support the selection. Please choose another venue or check directly.</p>`:'';
    $('journeyNotice').innerHTML=note+foodNotice;
    hide('journeyNotice',false);
  }
  // Work only with complete public venue/event postcodes. Values from postcode service
  // are approximate postcode centroids, not exact doors, car parks or GPS walking lines.
  function locationPostcode(item){
    const source=[item.postcode,item.address,item.area,item.place,item.caution].filter(Boolean).join(' ');
    const m=source.match(/\b(?:GIR\s?0AA|[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})\b/i);
    return m?m[0].replace(/\s+/g,'').toUpperCase():'';
  }
  function markerPopup(places){
    // Every numbered pin explains its actual recommendation, not just two external links.
    return places.map(p=>{
      const target=p.detail&&(p.kind==='event'?safeCMSLink(p.detail,'what-s-on-master'):safeDetailLink(p.detail))?SITE+encodeURI(p.detail):'';
      const google=locationSearch(p.name,p.address,p.postcode);
      const heading=p.heading||(p.kind==='event'?'EVENT':p.kind==='food'?'COFFEE, FOOD & A PINT':'AN IDEA FOR YOUR DAY');
      return `<div class="map-popup-place"><span class="map-popup-type">${escapeHTML(heading)}</span>
        <strong>${escapeHTML(p.name)}</strong>
        <small>${escapeHTML(fullAddress(p.address,p.postcode))}</small>
        <small>${p.exact?'Pin marks the place itself.':'Pin marks the postcode area, not the exact entrance.'}</small>
        ${p.blurb?`<p>${escapeHTML(p.blurb)}</p>`:''}
        ${p.caution?`<small>${escapeHTML(p.caution)}</small>`:''}
        ${p.hours?`<small>Opening times: ${escapeHTML(p.hours)}</small>`:''}
        ${p.id&&p.kind!=='event'?`<button type="button" class="save-pick map-save${state.saved.has(p.id)?' saved':''}" data-save-id="${escapeHTML(p.id)}" aria-pressed="${state.saved.has(p.id)}">${state.saved.has(p.id)?'♥ SAVED ✓':'♡ SAVE TO MY DAY'}</button>`:''}
        ${p.detailAnchor?`<a href="#${escapeHTML(p.detailAnchor)}">More about this idea</a>`:''}
        ${target?`<a target="_blank" rel="noopener noreferrer" href="${escapeHTML(target)}">White Shire details ↗</a>`:''}
        <a target="_blank" rel="noopener noreferrer" href="${escapeHTML(directionsLink(p.name,p.address,p.postcode))}">Directions ↗</a>
        <a target="_blank" rel="noopener noreferrer" href="${escapeHTML(google)}">Find the actual place on Google Maps ↗</a></div>`;
    }).join('<hr>');
  }
  function renderMapPlaceList(places){
    // This index is derived from precisely the same array passed to the pin map.
    // It stays visible even when a postcode cannot be located on the map.
    const list=$('mapPlaceList');
    list.innerHTML=places.length?places.map(p=>{
      const target=p.detail&&(p.kind==='event'?safeCMSLink(p.detail,'what-s-on-master'):safeDetailLink(p.detail))?SITE+encodeURI(p.detail):'';
      const google=locationSearch(p.name,p.address,p.postcode);
      return `<li class="map-place-item" id="${escapeHTML(p.anchor)}">
        <span class="map-place-number ${p.kind==='event'?'event':''}">${escapeHTML(p.label)}</span>
        <div class="map-place-content"><strong>${escapeHTML(p.name)}</strong>
        <span class="map-place-location">${escapeHTML(fullAddress(p.address,p.postcode))}</span>
        <p>${escapeHTML(p.blurb||'More information is available on the White Shire listing.')}</p>
        <div class="map-place-links"><a href="#${escapeHTML(p.detailAnchor)}">Full information on this page</a>
          ${target?`<a href="${escapeHTML(target)}" target="_blank" rel="noopener noreferrer">White Shire details ↗</a>`:''}
          <a href="${escapeHTML(google)}" target="_blank" rel="noopener noreferrer">Find this place ↗</a>
          <a href="${escapeHTML(directionsLink(p.name,p.address,p.postcode))}" target="_blank" rel="noopener noreferrer">Directions ↗</a></div></div>
      </li>`;
    }).join(''):'<li>No suggested places for this selection.</li>';
    const stopCount=places.filter(x=>x.kind==='stop'||x.kind==='food').length;
    $('mapPlaceCount').textContent=`${stopCount} suggested stop${stopCount===1?'':'s'}${places.some(x=>x.kind==='event')?` + ${places.filter(x=>x.kind==='event').length} event${places.filter(x=>x.kind==='event').length===1?'':'s'}`:''}`;
  }
  function mapIcon(label,kind,dx=0,dy=0){
    // V37: dx/dy shift a pin by screen pixels, so places at the same spot sit side by side at every zoom.
    return L.divIcon({className:`locations-map-pin pin-${kind}`,html:`<span>${escapeHTML(label)}</span>`,iconSize:[31,31],iconAnchor:[15-dx,15-dy]});
  }
  function renderNoLocation(items,message=''){
    $('locationsWithoutPostcode').innerHTML=items.length?`<details open><summary>Not on the map: ${items.length} place${items.length===1?'':'s'} without a current postcode. Open each one in Google Maps:</summary><p>${escapeHTML(message||'These listings do not have a complete, usable postcode. Their location has not been guessed.')}</p>${items.map(p=>`<a href="${escapeHTML(locationSearch(p.name,p.address,p.postcode))}" target="_blank" rel="noopener noreferrer">${escapeHTML(p.name)} ↗</a>`).join('')}</details>`:'';
  }
  // V31: the postcode service takes at most 35 postcodes a request, so look them up in groups.
  async function lookUpPins(postcodes){
    const list=[...new Set(postcodes)].filter(Boolean),groups=[];
    // V38: nothing to look up (every place already has its exact position) is not a failure.
    if(!list.length)return [];
    for(let i=0;i<list.length;i+=35)groups.push(list.slice(i,i+35));
    const replies=await Promise.all(groups.map(group=>fetch('/api/postcode-pins',{
      method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},
      body:JSON.stringify({postcodes:group}),signal:AbortSignal.timeout(10000)
    }).then(res=>res.ok?res.json():null).catch(()=>null)));
    if(replies.every(x=>!x||!Array.isArray(x.pins)))throw Error('Postcode location lookup unavailable');
    return replies.flatMap(x=>x&&Array.isArray(x.pins)?x.pins:[]);
  }
  // V32: Your day's order drawn on the map as a dotted gold line, like planning a pub crawl.
  // It joins the pins in your chosen order; it is not walking directions.
  let orderLine=null;const pinById=new Map();
  function drawOrderLine(){
    if(!activeMap||typeof window.L==='undefined')return;
    if(orderLine){orderLine.remove();orderLine=null;}
    const points=[...state.saved].map(id=>pinById.get(id)).filter(Boolean);
    if(points.length<2)return;
    orderLine=L.polyline(points,{color:'#9b7812',weight:4,opacity:.85,dashArray:'2 10',lineCap:'round',interactive:false}).addTo(activeMap);
  }
  // V42 LCP: Leaflet CSS+JS load only when the map is first needed,
  // not render-blocking in <head>. Same library/version/integrity as before.
  let leafletPromise=null;
  function ensureLeaflet(){
    if(typeof window.L!=='undefined')return Promise.resolve(true);
    if(leafletPromise)return leafletPromise;
    leafletPromise=new Promise(resolve=>{
      const css=document.createElement('link');
      css.rel='stylesheet';css.href='https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      css.integrity='sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';css.crossOrigin='anonymous';
      document.head.append(css);
      const js=document.createElement('script');
      js.src='https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      js.integrity='sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';js.crossOrigin='anonymous';
      js.onload=()=>resolve(typeof window.L!=='undefined');
      js.onerror=()=>{leafletPromise=null;resolve(false);};
      document.head.append(js);
    });
    return leafletPromise;
  }
  async function renderLocationsMap(events,keepView=false){
    const current=++mapRevision;
    const planPicks=[...state.saved].map(pickById).filter(Boolean);
    const places=[
      ...planPicks.map((p,i)=>({id:p.id,name:p.name,address:p.address||p.area||'',postcode:locationPostcode(p),lat:p.lat,lng:p.lng,
        detail:p.detail,kind:p.type==='break'?'food':'stop',label:String(i+1),heading:`STOP ${i+1} IN YOUR DAY`,anchor:`map-stop-${i+1}`,detailAnchor:`plan-${i+1}`,
        blurb:p.blurb,hours:p.hours,caution:p.type==='break'?'Check opening and food times with the venue.':(p.booking?'Admission or booking may be required.':'')})),
      ...(state.walks||[]).map((p,i)=>({name:p.name,address:p.address||p.area||'',postcode:locationPostcode(p),
        detail:p.detail,kind:'stop',label:'✦',anchor:`map-walk-${i+1}`,detailAnchor:`walk-details-${i+1}`,
        blurb:p.blurb,caution:'Use the published route; the pin marks the postcode only.'})),
      ...events.map((e,i)=>({name:e.title,address:e.place,postcode:locationPostcode(e),detail:e.path,kind:'event',
        label:'E',anchor:`map-event-${i+1}`,detailAnchor:`event-details-${i+1}`,
        blurb:e.description,caution:'Confirm the event time and availability directly.'}))
    ];
    renderMapPlaceList(places);
    // V30: the other places that fit the chosen interests: pins only, each with a save button.
    const seenMore=new Set();
    const pool=[...(state.addKind?addCandidates(state.addKind):[]),...state.stops,...state.food,...state.pubs,...(state.more||[])].filter(p=>{if(!p||state.saved.has(p.id)||seenMore.has(p.id))return false;seenMore.add(p.id);return true;});
    const more=pool.map(p=>({id:p.id,name:p.name,address:p.address||p.area||'',postcode:locationPostcode(p),lat:p.lat,lng:p.lng,
      detail:p.detail,kind:'more',label:'+',heading:isPub(p)?'ANOTHER PUB':p.type==='break'?'MORE FOOD & DRINK':'ANOTHER IDEA',
      blurb:p.blurb,hours:p.hours,caution:p.type==='break'?'Check opening and food times with the venue.':(p.booking?'Admission or booking may be required.':'')}));
    hide('locationsMapSection',!places.length);
    if(!places.length)return;
    const own=p=>Number.isFinite(p.lat)&&Number.isFinite(p.lng);
    const linked=[...places,...more].filter(p=>p.postcode||own(p)),unlocated=places.filter(p=>!p.postcode&&!own(p));
    renderNoLocation(unlocated);
    $('locationsMapStatus').textContent='Loading the map…';
    if(typeof window.L==='undefined')await ensureLeaflet();
    if(current!==mapRevision)return;
    if(typeof window.L==='undefined'){
      $('locationsMapStatus').textContent="The map couldn't load just now. Every idea is still listed above, each with its own MAP link.";
      renderNoLocation(places,'Map library unavailable. Use these individual search links.');
      return;
    }
    if(!activeMap){
      const centre=profile();
      const hasTownCentre=Number.isFinite(centre.latitude)&&Number.isFinite(centre.longitude);
      activeMap=L.map('locationsMap',{scrollWheelZoom:false}).setView(hasTownCentre?[centre.latitude,centre.longitude]:[0,0],hasTownCentre?11:2);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
        attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom:19
      }).addTo(activeMap);
      activeMapPins=L.layerGroup().addTo(activeMap);
    }
    activeMapPins.clearLayers();
    const centre=profile();
    if(!keepView&&Number.isFinite(centre.latitude)&&Number.isFinite(centre.longitude))activeMap.setView([centre.latitude,centre.longitude],11);
    requestAnimationFrame(()=>activeMap.invalidateSize());
    if(!linked.length){
      $('locationsMapStatus').textContent='These ideas have no map positions yet. Use the MAP link on each one.';
      return;
    }
    try{
      // V37: each place gets its own pin. Its exact Wix position is used when it has one;
      // otherwise its postcode. Places that still land on the same spot are fanned out a little.
      // V38: a failed postcode lookup no longer wipes the map. Places with an exact Wix position
      // keep their pins; only the postcode-only places drop to the list below the map.
      let lookupFailed=false;
      const pins=await lookUpPins(linked.filter(p=>!own(p)).map(x=>x.postcode)).catch(()=>{lookupFailed=true;return [];});
      if(current!==mapRevision)return;
      const key=pc=>String(pc||'').replace(/\s+/g,'').toUpperCase();
      const coords=new Map(pins.filter(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lng)).map(p=>[key(p.postcode),p]));
      const ptFor=p=>own(p)?{lat:p.lat,lng:p.lng}:coords.get(key(p.postcode));
      for(const p of linked)p.exact=own(p);
      const unknown=linked.filter(p=>!ptFor(p)&&p.kind!=='more');
      renderNoLocation([...unlocated,...unknown]);
      const spots=new Map();
      for(const p of linked){
        const pt=ptFor(p);if(!pt)continue;
        const key=pt.lat.toFixed(5)+','+pt.lng.toFixed(5);
        const arr=spots.get(key)||[];arr.push(p);spots.set(key,arr);
      }
      pinById.clear();
      const bounds=[];
      for(const list of spots.values()){
        const base=ptFor(list[0]);
        // Saved stops first, so they sit on the true spot and the + pins fan round them.
        list.sort((a,b)=>(a.kind==='more')-(b.kind==='more'));
        list.forEach((p,k)=>{
          const lat=base.lat,lng=base.lng;
          let dx=0,dy=0;
          if(list.length>1&&k>0){
            const n=list.length-1,ang=2*Math.PI*(k-1)/n-Math.PI/2,r=n>6?40:30;
            dx=Math.round(r*Math.cos(ang));dy=Math.round(r*Math.sin(ang));
          }
          if(p.id)pinById.set(p.id,[lat,lng]);
          const moreOnly=p.kind==='more';
          L.marker([lat,lng],{icon:mapIcon(p.label,p.kind,dx,dy),title:p.name,zIndexOffset:moreOnly?-500:0})
            .bindPopup(markerPopup([p]),{maxWidth:300}).addTo(activeMapPins);
          bounds.push([lat,lng]);
        });
      }
      if(keepView){}
      else if(bounds.length===1)activeMap.setView(bounds[0],14);
      else if(bounds.length>1)activeMap.fitBounds(L.latLngBounds(bounds),{padding:[25,25],maxZoom:14});
      drawOrderLine();
      renderYourDay();
      renderPlanList();
      const shown=linked.filter(p=>p.kind!=='more'&&ptFor(p)).length;
      const moreShown=more.filter(p=>ptFor(p)).length;
      const shared=false;
      $('locationsMapStatus').textContent=shown?`${shown} of ${places.length} places shown. Tap a pin for details. Places at the same spot sit side by side, each with its own pin.${shared?' A pin showing two numbers (like 2·5) holds more than one stop at the same postcode.':''}${shown<places.length?' Places without a full postcode are listed just below, each with its own map link.':''}`:"These places don't have map positions yet. Use the MAP link on each one above.";
      if(lookupFailed&&shown<places.length)$('locationsMapStatus').textContent+=' Some postcode positions could not be loaded just now.';
      if(moreShown)$('locationsMapStatus').textContent+=` The + pins are ${moreShown} more place${moreShown===1?'':'s'} for your choices: tap one to save it to your day.`;
    }catch(error){
      if(current!==mapRevision)return;
      $('locationsMapStatus').textContent="The map couldn't load just now. Every idea is still listed above, each with its own MAP link.";
      renderNoLocation(places,'Postcode lookup unavailable.');
    }
  }

  async function renderPlan(){
    if(working)return;
    working=true;
    $('buildPlan').disabled=true;
    const townKey=state.town;
    try{
      showFeedStatus('',true);
      await refreshCMS(state.date);
      if(townKey!==state.town)return;
      state.stops=makePlan();
      state.addKind='';state.addShowAll=false;
      fillYourDay();
      renderResults();
      track(state.interests.has('pubs')?'pubcrawl':'build');
    }finally{working=false;$('buildPlan').disabled=false;}
  }
  // V34: the card for one place in your day.
  function planTag(p){
    const coffee=new Set(foodOptions.coffee||[]);
    if(p.type!=='break')return 'AN IDEA FOR YOUR DAY';
    if(coffee.has(p.id))return 'COFFEE & A BITE';
    return isPub(p)&&!pubFood(p)?'A PINT':'PUB FOOD & A PINT';
  }
  function planCard(p,n,total,ids){
    const detail=safeDetailLink(p.detail)?SITE+encodeURI(p.detail):'';
    const web=validURL(p.website);
    const hrs=dayHours(p),next=n<total-1?milesToNext(ids,n):null;
    const icon=p.type==='break'?(isPub(p)?'🍺':'☕'):'';
    return `<article id="plan-${n+1}" class="stop plan-card" data-stop="${escapeHTML(p.id)}" data-day-id="${escapeHTML(p.id)}">
      <div class="stop-head"><span class="stop-index">${n+1}</span><span class="stop-tag">${icon?icon+' ':''}${planTag(p)}</span><span class="stop-category">${escapeHTML(p.category)}</span></div>
      <div class="plan-move"><button type="button" data-day-act="up" aria-label="Move ${escapeHTML(p.name)} up"${n===0?' disabled':''}>↑ UP</button><button type="button" data-day-act="down" aria-label="Move ${escapeHTML(p.name)} down"${n===total-1?' disabled':''}>↓ DOWN</button><button type="button" data-day-act="remove" class="plan-remove" aria-label="Remove ${escapeHTML(p.name)}">✕ REMOVE</button></div>
      <h4>${escapeHTML(p.name)}</h4><p>${escapeHTML(p.blurb)}</p>
      <div class="stop-meta"><span>⌾ ${escapeHTML(p.area)}</span><span>${escapeHTML(p.cost)}</span></div>
      <p class="plan-hours ${hrs.cls}">${escapeHTML(hrs.text)}</p>
      <p class="stop-note">${p.unconfirmedVenue?'<strong>Venue only — no event or session confirmed on this date.</strong> ':p.booking?'<strong>Booking or charges may apply; availability has not been checked.</strong> ':p.type==='break'?'<strong>Food-serving times have not been checked.</strong> ':''}${escapeHTML(p.caution)}</p>
      <div class="stop-links">${detail?`<a href="${escapeHTML(detail)}" target="_blank" rel="noopener noreferrer">WHITE SHIRE DETAILS ↗</a>`:''}${web?`<a href="${escapeHTML(web)}" target="_blank" rel="noopener noreferrer">OFFICIAL INFORMATION ↗</a>`:''}<a href="${escapeHTML(locationSearch(p.name,p.address||p.area,p.postcode))}" target="_blank" rel="noopener noreferrer">MAP ↗</a></div>
      ${next?`<p class="plan-next">↓ ${escapeHTML(next)} to the next stop</p>`:''}
    </article>`;
  }
  function renderPlanList(){
    const picks=[...state.saved].map(pickById).filter(Boolean);
    const ids=picks.map(p=>p.id);
    let html='';
    if(!picks.length){
      html=`<article class="stop"><h4>Your day is empty</h4><p>Tap a ＋ pin on the map below to add places, or change your choices.</p></article>`;
    }else{
      for(const [title,list,start] of dayGroups()){
        html+=`<div class="plan-part">${title}</div>`+list.map((p,k)=>planCard(p,start+k,picks.length,ids)).join('');
      }
    }
    $('timeline').innerHTML=html;
    hide('timeline',false);
    document.querySelector('.timeline-title').classList.remove('hidden');
    hide('foodIdeas',true);hide('pubIdeas',true);
    hide('yourDay',!picks.length);
    renderAddMore();
  }
  // V31: draws the idea lists and the map. Also called after a place is added from the map.
  function renderResults(fromMap=false){
    {
      $('summaryDate').textContent=niceDate(state.date);
      $('summaryFeel').textContent=periods[state.duration];
      const interests=[...state.interests].map(x=>labels[x].toLowerCase()).join(', ');
      $('planSub').textContent=`${niceDate(state.date)} · ${periods[state.duration]} · ${interests||'Your chosen interests'}`;
      $('snapshotDate').textContent=DATA.snapshotDate;
      $('planIntroCopy').textContent='Pick whatever appeals, in any order, and change your mind as you go. Leave time for a browse, a coffee or a pint. Nothing here is a timetable.';
      const walkingRoutes=state.interests.has('walking')
        ?DATA.items.filter(p=>(p.longRecorded||p.routeBased||(state.town==='skipton'&&p.id==='longwalk'))&&p.days.includes(localDate(state.date).getDay())).slice(0,3):[];
      state.walks=walkingRoutes;
      // V34 (14 Dec 2026): one list on the page IS your day: the places you've picked, in your
      // order, each with move up / move down / remove. No second copy further down.
      renderPlanList();
      // Say plainly which choices had no matches, rather than rejecting the whole plan.
      const requestedActs=[...state.interests].filter(x=>x!=='food'&&x!=='pubs');
      const coveredActs=new Set(state.stops.flatMap(p=>p.interests||[]));
      if(state.interests.has('entertainment')&&entertainmentVenues.length)coveredActs.add('entertainment');
      if(state.interests.has('walking')&&walkingRoutes.length)coveredActs.add('walking');
      const missing=requestedActs.filter(x=>!coveredActs.has(x)).map(x=>labels[x].toLowerCase());
      const listNames=a=>a.length>1?a.slice(0,-1).join(', ')+' or '+a[a.length-1]:a[0];
      $('partialNote').textContent=missing.length&&(state.stops.length||state.food.length)?`We couldn't find anything for ${listNames(missing)} in ${profile().name} on this date, so here are ideas for your other choices.`:'';
      hide('partialNote',!$('partialNote').textContent);
      // Keep a substantial recorded walk available without letting an invented duration
      // consume the entire day. Never imply it is a short stroll or a Google Maps route.
      if(walkingRoutes.length){
        $('walkAlternative').innerHTML=`<div class="section-kicker">WALKS TO CONSIDER — CHOOSE WHAT SUITS YOU</div>`+walkingRoutes.map((p,i)=>{
          const detail=safeDetailLink(p.detail)?SITE+encodeURI(p.detail):'';
          const web=validURL(p.website);
          return `<div class="walk-suggestion" id="walk-details-${i+1}"><h3>${escapeHTML(p.name)}</h3><p>${escapeHTML(p.blurb)} Your walking pace is up to you. Use the published route or visitor information, not a Google Maps route between pins.</p><div class="stop-links">${detail?`<a href="${escapeHTML(detail)}" target="_blank" rel="noopener noreferrer">WHITE SHIRE WALK DETAILS ↗</a>`:''}${web?`<a href="${escapeHTML(web)}" target="_blank" rel="noopener noreferrer">PUBLISHED ROUTE OR VISITOR INFORMATION ↗</a>`:''}</div></div>`;
        }).join('');
      }
      hide('walkAlternative',!walkingRoutes.length);
      showNotice();
      updateMyDay();
      // The in-page map shows independent pins instead of a suggested route.
      hide('directionsLink',true);
      const entertainment=state.interests.has('entertainment');
      hide('datedEvents',!entertainment);
      hide('entertainmentVenues',!entertainment);
      $('entertainmentVenueItems').innerHTML=entertainmentVenues.length?entertainmentVenues.slice(0,3).map(v=>{
        const detail=safeDetailLink(v.detail)?SITE+encodeURI(v.detail):'';
        const web=validURL(v.website);
        return `<article class="dated-event"><strong>${escapeHTML(v.name)}</strong>${v.description?`<p>${escapeHTML(v.description)}</p>`:''}<div class="stop-links">${detail?`<a href="${escapeHTML(detail)}" target="_blank" rel="noopener noreferrer">WHITE SHIRE DETAILS ↗</a>`:''}${web?`<a href="${escapeHTML(web)}" target="_blank" rel="noopener noreferrer">VENUE WEBSITE ↗</a>`:''}</div></article>`;
      }).join(''):'<p>No entertainment venue suggestions are available from the current town selection.</p>';
      const events=entertainment?DATA.events.filter(e=>e.date===state.date&&safeCMSLink(e.path,'what-s-on-master')):[];
      $('eventItems').innerHTML=events.length?events.map((e,i)=>`<article id="event-details-${i+1}" class="dated-event"><strong>${escapeHTML(e.title)}</strong><span>⌾ ${escapeHTML(e.place)}</span><p>${escapeHTML(e.description)}</p><a href="${escapeHTML(SITE+encodeURI(e.path))}" target="_blank" rel="noopener noreferrer">VIEW EVENT ON THE WHITE SHIRE ↗</a></article>`).join(''):
        `<p>${eventsAvailable?'No matching events were returned for this town and date.':'The live events feed could not be checked, so no current event availability is claimed.'} Check The White Shire for latest updates.</p><p><a href="${escapeHTML(profile().eventsUrl)}" target="_blank" rel="noopener noreferrer">EXPLORE ${escapeHTML(profile().region.toUpperCase())} WHAT’S ON ↗</a></p>`;
      if(!fromMap)step(2);
      renderLocationsMap(events,fromMap).catch(error=>console.warn('Map unavailable',error));
    }
  }
  function urlForPlan(){
    const u=new URL(window.location.href);u.search='';u.hash='';
    u.searchParams.set('town',state.town);
    u.searchParams.set('interests',[...state.interests].join(','));
    u.searchParams.set('date',state.date);
    u.searchParams.set('duration',state.duration);
    u.searchParams.set('who',state.who);
    u.searchParams.set('radius',String(state.radius));
    if(state.saved.size)u.searchParams.set('picks',[...state.saved].join(','));
    if(state.free)u.searchParams.set('free','1');
    if(state.foodType!=='any')u.searchParams.set('foodType',state.foodType);
    if(state.foodVenue!=='auto')u.searchParams.set('foodVenue',state.foodVenue);
    return u.href;
  }
  function toast(message){
    const el=$('toast');el.textContent=message;el.classList.add('show');
    clearTimeout(toast._timer);toast._timer=setTimeout(()=>el.classList.remove('show'),3000);
  }
  async function init(){
    const q=new URLSearchParams(window.location.search);
    const requested=q.get('town');
    // V39: read ?town= straight away. A town already in the saved list is shown
    // at once; a Wix-only town keeps the neutral "Loading towns…" start until
    // the town list arrives. No other town is ever shown in the meantime.
    if(Object.hasOwn(TOWNS,requested))chooseTown(requested,true);
    // V48: a known preset town no longer waits for the town list; it
    // refreshes behind the visit. Only an unknown town waits for it.
    const townsPromise=discoverTowns();
    if(Object.hasOwn(TOWNS,requested))townsPromise.catch(()=>{});else await townsPromise;
    townPicked=Object.hasOwn(TOWNS,requested)||q.has('interests');
    const initial=Object.hasOwn(TOWNS,requested)?requested:(Object.hasOwn(TOWNS,'pontefract')?'pontefract':Object.keys(TOWNS)[0]);
    chooseTown(initial,true);
    restoreSaved(q);
    // No town is shown as chosen until the visitor picks one (or arrives from a Town Hub link).
    if(!Object.hasOwn(TOWNS,requested)&&!q.has('interests')){
      qs('[data-town]').forEach(el=>{el.classList.remove('selected');el.setAttribute('aria-pressed','false');});
      $('townIntro').textContent='Choose a town to see its real local places, cafés and activities.';
      $('placeNext').innerHTML='LET\'S PLAN <span aria-hidden="true">→</span>';
      $('townHubHeroLink').href=SITE+'/yorkshire-town-hubs';
      $('townHubHeroLink').innerHTML='Explore our Yorkshire Town Hubs <span aria-hidden="true">↗</span>';
    }
    if(q.has('interests'))state.interests=new Set(q.get('interests').split(',').filter(x=>Object.hasOwn(labels,x)));
    if(['short','half','full'].includes(q.get('duration')))state.duration=q.get('duration');
    const radius=Number(q.get('radius'));
    if([2,5,10].includes(radius))state.radius=radius;
    syncRadiusButtons();
    if(['adults','family','solo'].includes(q.get('who')))state.who=q.get('who');
    const date=q.get('date');
    state.date=date&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&!Number.isNaN(localDate(date).getTime())?date:todayLocal();
    state.free=q.get('free')==='1';
    state.foodType=Object.hasOwn(foodOptions,q.get('foodType'))?q.get('foodType'):'any';
    $('foodType').value=state.foodType;updateFoodChoices();
    $('foodVenue').value=(foodOptions[state.foodType]||[]).includes(q.get('foodVenue'))?q.get('foodVenue'):'auto';
    if($('foodVenue').value==='auto'&&/^cms-[\w-]+$/.test(q.get('foodVenue')||''))linkedFoodVenue=q.get('foodVenue');
    state.foodVenue=$('foodVenue').value;
    $('visitDate').value=state.date;
    $('visitDate').min=todayLocal();
    $('visitWith').value=state.who;
    $('mostlyFree').checked=state.free;
    readChoiceButtons();
    $('townOptions').addEventListener('click',event=>{const card=event.target.closest('[data-town]');if(card)goToTown(card.dataset.town);});
    $('townSearch').addEventListener('input',filterTownCards);
    $('townSearch').addEventListener('keydown',event=>{
      if(event.key!=='Enter')return;
      const first=[...qs('[data-town]')].find(el=>el.style.display!=='none');
      if(first)goToTown(first.dataset.town);
    });
    $('nearestTown').addEventListener('click',pickNearestTown);
    qs('[data-radius]').forEach(el=>el.addEventListener('click',()=>{
      const changed=state.radius!==Number(el.dataset.radius);
      state.radius=Number(el.dataset.radius);syncRadiusButtons();
      // V32: on the results page the distance can be changed at any time; the ideas refresh.
      if(changed&&state.step===2)renderPlan();
    }));
    // V30: save buttons inside map pop-ups (Leaflet stops clicks reaching the map box).
    document.addEventListener('click',event=>{
      const btn=event.target.closest('.map-save');if(!btn)return;
      event.preventDefault();
      const id=btn.dataset.saveId;
      toggleSave(id);
      // V34: a place saved from a + pin joins the end of your day; the list and map redraw.
      if(!state.saved.has(id))return;
      const p=DATA.items.find(x=>x.id===id)||pickById(id);
      if(!p)return;
      if(activeMap)activeMap.closePopup();
      renderResults(true);
      toast(`${p.name} added as stop ${state.saved.size}.`);
    },true);
    for(const containerId of ['timeline','foodItems','pubItems']){
      $(containerId).addEventListener('click',event=>{
        const btn=event.target.closest('.save-pick');
        if(btn)toggleSave(btn.dataset.saveId);
      });
    }
    // V32: sharing is a picture or a PDF of Your day, not a link.
    $('shareMyDay').addEventListener('click',()=>shareDayFile('png'));
    $('shareYourDay').addEventListener('click',()=>shareDayFile('png'));
    $('pdfYourDay').addEventListener('click',()=>shareDayFile('pdf'));
    // V33: drag the ⋮⋮ handle to reorder (touch or mouse); arrow keys on the handle also move it.
    let drag=null;
    const dayList=$('yourDayGroups');
    dayList.addEventListener('pointerdown',event=>{
      const handle=event.target.closest('.day-drag');if(!handle)return;
      event.preventDefault();
      const li=handle.closest('li[data-day-id]');
      try{handle.setPointerCapture(event.pointerId);}catch(e){}
      drag={li};li.classList.add('dragging');
    });
    dayList.addEventListener('pointermove',event=>{
      if(!drag)return;
      event.preventDefault();
      if(event.clientY<70)window.scrollBy(0,-14);else if(event.clientY>window.innerHeight-70)window.scrollBy(0,14);
      const under=document.elementFromPoint(event.clientX,event.clientY);
      const over=under&&under.closest('#yourDayGroups li[data-day-id]');
      if(!over||over===drag.li)return;
      const box=over.getBoundingClientRect();
      over.parentNode.insertBefore(drag.li,event.clientY>box.top+box.height/2?over.nextSibling:over);
    });
    const endDrag=()=>{
      if(!drag)return;
      drag.li.classList.remove('dragging');drag=null;
      state.saved=new Set([...dayList.querySelectorAll('li[data-day-id]')].map(x=>x.dataset.dayId));
      persistSaved();updateMyDay();
    };
    dayList.addEventListener('pointerup',endDrag);
    dayList.addEventListener('pointercancel',endDrag);
    dayList.addEventListener('keydown',event=>{
      const handle=event.target.closest('.day-drag');if(!handle||!['ArrowUp','ArrowDown'].includes(event.key))return;
      event.preventDefault();
      const id=handle.closest('li[data-day-id]').dataset.dayId;
      moveInDay(id,event.key==='ArrowUp'?-1:1);
      const again=dayList.querySelector(`li[data-day-id="${CSS.escape(id)}"] .day-drag`);if(again)again.focus();
    });
    $('addMore').addEventListener('click',event=>{
      const chip=event.target.closest('[data-add-kind]');
      if(chip){state.addKind=state.addKind===chip.dataset.addKind?'':chip.dataset.addKind;state.addShowAll=false;renderResults(true);
        const again=document.querySelector(`[data-add-kind="${chip.dataset.addKind}"]`);if(again)again.focus();return;}
      if(event.target.closest('[data-add-all]')){state.addShowAll=true;renderAddMore();return;}
      const add=event.target.closest('[data-add-id]');
      if(add){
        const p=pickById(add.dataset.addId);
        toggleSave(add.dataset.addId);renderResults(true);
        if(p)toast(`${p.name} added as stop ${state.saved.size}.`);
        const box=$('addMore');if(box)box.scrollIntoView({block:'nearest'});
      }
    });
    $('timeline').addEventListener('click',event=>{
      const btn=event.target.closest('[data-day-act]');if(!btn)return;
      const card=btn.closest('[data-day-id]');if(!card)return;
      const id=card.dataset.dayId,act=btn.dataset.dayAct;
      if(act==='remove')toggleSave(id);else moveInDay(id,act==='up'?-1:1);
      renderResults(true);
      const again=act==='remove'?null:document.querySelector(`#timeline [data-day-id="${CSS.escape(id)}"] [data-day-act="${act}"]`);
      if(again&&!again.disabled)again.focus();else if(again)again.closest('.plan-card').scrollIntoView({block:'center'});
      if(act==='remove')toast('Removed. It is now a ＋ pin on the map if you want it back.');
    });
    $('yourDayGroups').addEventListener('click',event=>{
      const btn=event.target.closest('[data-day-act]');if(!btn)return;
      const id=btn.closest('[data-day-id]').dataset.dayId;
      if(btn.dataset.dayAct==='remove')toggleSave(id);
      else moveInDay(id,btn.dataset.dayAct==='up'?-1:1);
    });
    $('changeTownLink').addEventListener('click',()=>{townPicked=true;step(0);showDistance();});
    $('clearMyDay').addEventListener('click',()=>{
      for(const id of state.saved)state.removed.add(id);
      state.saved.clear();state.userAdded.clear();persistSaved();
      qs('.save-pick').forEach(el=>{el.classList.remove('saved');el.textContent='♡ SAVE TO MY DAY';el.setAttribute('aria-pressed','false');});
      qs('.stop.saved-pick').forEach(el=>el.classList.remove('saved-pick'));
      updateMyDay();
    });
    qs('[data-interest]').forEach(el=>el.addEventListener('click',()=>{
      const value=el.dataset.interest;
      if(state.interests.has(value))state.interests.delete(value);else state.interests.add(value);
      readChoiceButtons();hide('validation',true);
    }));
    qs('[data-duration]').forEach(el=>el.addEventListener('click',()=>{state.duration=el.dataset.duration;readChoiceButtons();}));
    $('foodType').addEventListener('change',updateFoodChoices);
    $('foodVenue').addEventListener('change',()=>{state.foodVenue=$('foodVenue').value;});
    $('placeNext').addEventListener('click',async()=>{if(!townPicked){$('townPickerNote').textContent='Choose a town first.';hide('townPickerNote',false);$('townPickerNote').scrollIntoView({behavior:'smooth',block:'center'});return;}step(1);if(!liveMode)await refreshCMS(state.date);});
    $('dayBack').addEventListener('click',()=>step(0));
    $('buildPlan').addEventListener('click',()=>{
      if(!state.interests.size&&$('foodType').value==='any'&&$('foodVenue').value==='auto'){hide('validation',false);return;}
      state.date=$('visitDate').value||todayLocal();
      if(state.date<todayLocal()||!/^\d{4}-\d{2}-\d{2}$/.test(state.date)||Number.isNaN(localDate(state.date).getTime())){toast('Choose a valid date today or in the future.');return;}
      state.who=$('visitWith').value;
      state.free=$('mostlyFree').checked;
      renderPlan();
      history.replaceState(null,'',urlForPlan());
    });
    $('editPlan').addEventListener('click',()=>step(1));
    $('printPlan').addEventListener('click',()=>window.print());
    $('sharePlan').addEventListener('click',()=>shareDayFile('png'));
    if(q.has('interests')&&state.date>=todayLocal()&&(state.interests.size||state.foodVenue!=='auto'))renderPlan();
    else if(Object.hasOwn(TOWNS,requested)){step(1,false);refreshCMS(state.date);}
    if('serviceWorker' in navigator && location.protocol==='https:')navigator.serviceWorker.register('/sw.js').catch(()=>{});
  }
  init().then(()=>track('visit')).catch(err=>{console.error('The town planner could not start',err);$('townPickerNote').textContent='The planner could not load. Please refresh and try again.';});
})();
