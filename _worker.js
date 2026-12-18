/*
 * THE WHITE SHIRE - AUTODISCOVERING YORKSHIRE DAY PLANNER (V25 TEST — PIN MAP)
 * Read-only Wix CMS adapter for Cloudflare Pages advanced mode (_worker.js).
 * The list of towns is fetched from town-hubs: adding a new Wix town does not
 * require adding an ID or uploading another copy of this file.
 * WIX_API_KEY must be configured as a Cloudflare secret; do not expose it in JS.
 */
const WIX_ENDPOINT = 'https://www.wixapis.com/data/v2/items/query';
const SITE_ID = '74aafc6c-8fd2-4f61-bdb8-2f77dfd1f37a';
const SITE = 'https://www.thewhiteshire.co.uk';
const PAGE_SIZE = 100;
const HEADERS = {'Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff'};

const json = (value,status=200,headers={}) => new Response(JSON.stringify(value),{status,headers:{...HEADERS,'Cache-Control':'no-store',...headers}});
const str = (value,max=250)=>typeof value==='string'?value.trim().slice(0,max):'';
const text = (value,max=400)=>str(value,max*2).replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').slice(0,max);
// 4 Dec 2026: a long description is shortened at the end of a sentence (or a whole word), never mid-word.
function sentenceText(value,max){
  const full=text(value,max*4);
  if(full.length<=max)return full;
  const cut=full.slice(0,max);
  const stop=Math.max(cut.lastIndexOf('. '),cut.lastIndexOf('! '),cut.lastIndexOf('? '));
  return stop>max*0.5?cut.slice(0,stop+1):cut.replace(/\s+\S*$/,'')+'…';
}
const safeSlug = slug => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && slug.length <= 120;
function safePath(value,prefix){
  const p=str(value,400);
  return p.startsWith('/'+prefix+'/')&&/^\/[a-z0-9%/._~!$&'()*+,;=\-]+$/i.test(p)&&!p.includes('//')&&!p.includes('..')?p:'';
}
function safeExternal(value){
  try{const u=new URL(str(value,1000));return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password?u.href:'';}
  catch{return '';}
}
const datestr = value => {const raw=value&&typeof value==='object'?value.$date:value;const val=str(raw,60);return val&&!Number.isNaN(Date.parse(val))?val:'';};
function londonDate(value){
  const d=new Date(value);if(Number.isNaN(d.getTime()))return '';
  const p=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);
  const get=key=>p.find(x=>x.type===key)?.value||'';
  return `${get('year')}-${get('month')}-${get('day')}`;
}
function validDate(val){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(val))return false;
  const d=new Date(val+'T12:00:00Z');if(Number.isNaN(d.getTime())||d.toISOString().slice(0,10)!==val)return false;
  const today=londonDate(new Date());
  const delta=(d.getTime()-new Date(today+'T12:00:00Z').getTime())/86400000;
  return delta>=0&&delta<=366;
}
// V38 (18 Dec 2026): NO ROW CAP. The owner's rule is no fixed row limits on any Wix read
// (a 3,000-row cap broke the Quick Finder on 18 Dec). Each query is read to its reported
// total, 1,000 rows per call (Wix's maximum, so fewer Cloudflare sub-requests), in a fixed
// _id order so pages never skip or repeat rows. The only stop is 20,000 rows: the whole
// Wix database limit, which one query can never reach. maxPages is ignored (kept so the
// existing calls do not change).
const WIX_PAGE=1000;
const WIX_DATABASE_LIMIT=20000;
async function wixQuery(env,collection,filter=null,maxPages=20){
  const found=[];
  for(let page=0;page*WIX_PAGE<WIX_DATABASE_LIMIT;page++){
    const query={sort:[{fieldName:'_id',order:'ASC'}],paging:{limit:WIX_PAGE,offset:page*WIX_PAGE}};
    if(filter)query.filter=filter;
    const res=await fetch(WIX_ENDPOINT,{
      method:'POST',headers:{'Content-Type':'application/json','Authorization':env.WIX_API_KEY,'wix-site-id':env.WIX_SITE_ID||SITE_ID},
      body:JSON.stringify({dataCollectionId:collection,query,returnTotalCount:true}),
      signal:AbortSignal.timeout(9500)
    });
    if(!res.ok)throw Error('Wix CMS query HTTP '+res.status);
    const body=await res.json();
    if(!Array.isArray(body.dataItems))throw Error('Unexpected Wix CMS query response');
    found.push(...body.dataItems);
    const total=Number(body.pagingMetadata?.total);
    // A short page before the reported total is an incomplete read, not the end.
    if(body.dataItems.length<WIX_PAGE&&Number.isFinite(total)&&found.length<total)throw Error('Wix CMS incomplete page for '+collection);
    if(body.dataItems.length<WIX_PAGE||found.length>=(Number.isFinite(total)?total:Infinity))return found;
  }
  throw Error('Wix CMS query passed the whole database limit');
}
function hub(row){
  const d=row?.data||{},slug=str(d.slug,120).toLowerCase(),name=str(d.name,110);
  const path=safePath(d['link-town-hubs-name'],'town-hubs')||(safeSlug(slug)?'/town-hubs/'+slug:'');
  if(!safeSlug(slug)||!name||!row?.id||!path)return null;
  return {key:slug,id:str(row.id,80),name,region:str(d.region,100),intro:text(d.shortDescription||d.overview,220),hubUrl:SITE+path,latitude:Number.isFinite(d.latitude)?d.latitude:null,longitude:Number.isFinite(d.longitude)?d.longitude:null};
}
async function townCatalog(env,ctx){
  const req=new Request('https://internal.white-shire.local/api/towns');
  const cache=typeof caches!=='undefined'?caches.default:null;
  const cached=cache?await cache.match(req):null;
  if(cached){const result=await cached.json();if(Array.isArray(result.towns))return result.towns;}
  const records=await wixQuery(env,'town-hubs',null,20);
  const seen=new Set();const towns=[];
  for(const r of records){const t=hub(r);if(!t||seen.has(t.key))continue;seen.add(t.key);towns.push(t);}
  towns.sort((a,b)=>a.name.localeCompare(b.name,'en-GB'));
  if(!towns.length)throw Error('No valid town-hubs found');
  if(cache&&ctx?.waitUntil){
    const response=json({mode:'live',fetchedAt:new Date().toISOString(),towns},200,{'Cache-Control':'public,max-age=0,s-maxage=900'});
    ctx.waitUntil(cache.put(req,response));
  }
  return towns;
}
// V31 (14 Dec 2026): miles between two points, for the planner's LOOK WITHIN distance.
function milesBetween(aLat,aLng,bLat,bLng){
  const rad=Math.PI/180,dLat=(bLat-aLat)*rad,dLng=(bLng-aLng)*rad;
  const h=Math.sin(dLat/2)**2+Math.cos(aLat*rad)*Math.cos(bLat*rad)*Math.sin(dLng/2)**2;
  return 2*3958.8*Math.asin(Math.sqrt(h));
}
// V37: a listing's own map position from Wix, when it is a sensible Yorkshire-area point.
function ukPoint(lat,lng){
  const a=Number(lat),b=Number(lng);
  return Number.isFinite(a)&&Number.isFinite(b)&&a>53&&a<55&&b>-3&&b<0.5?{lat:Math.round(a*1e6)/1e6,lng:Math.round(b*1e6)/1e6}:{};
}
function listing(row,town){
  const d=row?.data||{};
  const slug=str(d.listingSlug,150);
  const path=safePath(d['link-town-directory-townId'],'town-directory')||(safeSlug(slug)?'/town-directory/'+slug:'');
  if(d.status!=='ACTIVE'||d.townId!==town.id||!path||/advertise\s+here/i.test(d.name||''))return null;
  if(town.key==='pontefract'&&(/butter\s*cross/i.test(d.name||'')||/buttercross/i.test(path)))return null;
  const name=str(d.name||d.title,140);if(!name)return null;
  return {townKey:town.key,townName:town.name,townMiles:typeof town.miles==='number'?town.miles:0,id:str(row.id||d._id,80),detail:path,name,category:str(d.category,100),description:sentenceText(d.description,600),openingHours:text(d.openingHours,300),visitorNotes:text(d.visitorInformationText,600),website:safeExternal(d.website),address:str(d.address,200),postcode:str(d.postcode,18),onlineCheckStatus:str(d.onlineCheckStatus,40),...ukPoint(d.latitude,d.longitude)};
}
function event(row,selectedDate,town){
  const d=row?.data||{};
  if(d.active!==true||!str(d.location,450).toLowerCase().includes(town.name.toLowerCase()))return null;
  const first=datestr(d.startDate),last=datestr(d.endDate)||first;
  if(!first||!last||londonDate(first)>selectedDate||londonDate(last)<selectedDate)return null;
  const path=safePath(d['link-what-s-on-master-title'],'what-s-on-master');
  const name=str(d.title,180),place=str(d.location,180);
  if(!path||!name||!place)return null;
  return {title:name,date:selectedDate,place,path,postcode:str(d.postcode,18),description:text(d.description||d.eventDetails,300)};
}
async function handleTowns(env,ctx){
  if(!env.WIX_API_KEY)return json({mode:'not_configured',message:'The read-only Wix connection has not been configured.'},503);
  try{return json({mode:'live',towns:await townCatalog(env,ctx)});}catch(err){
    console.warn('Town catalog unavailable',String(err).slice(0,160));
    return json({mode:'temporarily_unavailable',message:'Town hub catalogue is temporarily unavailable.'},503);
  }
}
async function handlePlan(request,env,ctx){
  const url=new URL(request.url),key=(url.searchParams.get('town')||'pontefract').toLowerCase();
  if(!safeSlug(key))return json({mode:'error',message:'Invalid town.'},400);
  const day=url.searchParams.get('date')||londonDate(new Date());
  if(!validDate(day))return json({mode:'error',message:'Choose a valid date within the next year.'},400);
  if(!env.WIX_API_KEY)return json({mode:'not_configured',message:'Read-only Wix connection has not been configured.'},503);
  try{
    const towns=await townCatalog(env,ctx);
    const town=towns.find(t=>t.key===key);
    if(!town)return json({mode:'error',message:'Town is not in the Wix town-hubs collection.'},404);
    const cache=typeof caches!=='undefined'?caches.default:null;
    // V31: LOOK WITHIN reaches listings from neighbouring towns, not just this town's own.
    const radius=[2,5,10].includes(Number(url.searchParams.get('radius')))?Number(url.searchParams.get('radius')):2;
    const hasCentre=t=>Number.isFinite(t.latitude)&&Number.isFinite(t.longitude);
    const nearby=towns.map(t=>({...t,miles:t.id===town.id?0:(hasCentre(t)&&hasCentre(town)?Math.round(milesBetween(town.latitude,town.longitude,t.latitude,t.longitude)*10)/10:null)}))
      .filter(t=>t.id===town.id||(t.miles!==null&&t.miles<=radius+3));
    const byId=new Map(nearby.map(t=>[t.id,t]));
    const cacheRequest=new Request(`https://internal.white-shire.local/api/planner-data?town=${key}&date=${day}&radius=${radius}`);
    const cached=cache?await cache.match(cacheRequest):null;if(cached)return cached;
    const [raw,eventsReply]=await Promise.all([
      wixQuery(env,'town-directory',nearby.length>1?{townId:{$in:[...byId.keys()]},status:'ACTIVE'}:{townId:town.id,status:'ACTIVE'},30),
      wixQuery(env,'WhatsOnMaster',{active:true,location:{$contains:town.name}},10)
        .then(rows=>({available:true,rows})).catch(()=>({available:false,rows:[]}))
    ]);
    const items=raw.map(row=>{const own=byId.get(row?.data?.townId);return own?listing(row,own):null;}).filter(Boolean);
    const events=eventsReply.rows.map(row=>event(row,day,town)).filter(Boolean);
    const entertainmentVenues=items.filter(x=>x.townKey===key&&x.category.toLowerCase()==='entertainment')
      .map(x=>({name:x.name,detail:x.detail,website:x.website,description:x.description}));
    const payload={mode:'live',town:town.name,townKey:key,date:day,radius,nearbyTowns:nearby.filter(t=>t.id!==town.id).map(t=>t.name),fetchedAt:new Date().toISOString(),site:SITE,items,events,
      eventsAvailable:eventsReply.available,entertainmentVenues};
    const answer=json(payload,200,{'Cache-Control':'public,max-age=0,s-maxage=900'});
    if(cache&&ctx?.waitUntil)ctx.waitUntil(cache.put(cacheRequest,answer.clone()));
    return answer;
  }catch(err){
    console.warn('Planner data temporarily unavailable',String(err).slice(0,170));
    return json({mode:'temporarily_unavailable',message:'Live town listings could not be retrieved. Please check again.'},503);
  }
}
// Public UK postcode centroids, not building-accurate geocoding. Never invent a venue position.
// POST input is tightly limited and contains public venue postcodes only (no visitor location).
function normalPostcode(value){
  const s=str(value,16).toUpperCase().replace(/\s+/g,'');
  return /^(GIR0AA|[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2})$/.test(s)?s:'';
}
async function handlePostcodePins(request,ctx){
  let incoming;
  try{incoming=await request.json();}catch{return json({error:'Invalid JSON.'},400);}
  if(!Array.isArray(incoming?.postcodes)||incoming.postcodes.length>35)return json({error:'Maximum 35 public venue postcodes per request.'},400);
  const postcodes=[...new Set(incoming.postcodes.map(normalPostcode).filter(Boolean))].sort();
  if(!postcodes.length)return json({pins:[],note:'No complete venue postcodes were supplied.'});
  const cache=typeof caches!=='undefined'?caches.default:null;
  const cacheRequest=new Request('https://internal.white-shire.local/api/postcode-pins?postcodes='+postcodes.join(','));
  const cached=cache?await cache.match(cacheRequest):null;
  if(cached)return cached;
  try{
    const api=await fetch('https://api.postcodes.io/postcodes?filter=postcode,latitude,longitude',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({postcodes}),signal:AbortSignal.timeout(8000)
    });
    if(!api.ok)throw Error('Postcode lookup service HTTP '+api.status);
    const body=await api.json();
    if(body?.status!==200||!Array.isArray(body.result))throw Error('Unexpected postcode lookup response');
    const pins=body.result.map(item=>{
      const postcode=normalPostcode(item?.query);
      const lat=item?.result?.latitude,lng=item?.result?.longitude;
      return postcode&&Number.isFinite(lat)&&Number.isFinite(lng)&&lat>49&&lat<61&&lng>-9&&lng<3?{postcode,lat,lng}:null;
    }).filter(Boolean);
    const result=json({pins,precision:'Postcode centroid — approximate position, not the venue entrance.'},200,{'Cache-Control':'public,max-age=0,s-maxage=86400'});
    if(cache&&ctx?.waitUntil)ctx.waitUntil(cache.put(cacheRequest,result.clone()));
    return result;
  }catch(err){console.warn('Postcode pins unavailable',String(err).slice(0,160));return json({error:'Map postcode lookup temporarily unavailable.'},503);}
}
export default {
  async fetch(request,env,ctx){
    const path=new URL(request.url).pathname;
    if(path==='/api/postcode-pins'){
      if(request.method!=='POST')return json({error:'Method not allowed'},405,{'Allow':'POST'});
      return handlePostcodePins(request,ctx);
    }
    if(path==='/api/towns'||path==='/api/planner-data'){
      if(request.method!=='GET')return json({mode:'error',message:'Method not allowed'},405,{'Allow':'GET'});
      return path==='/api/towns'?handleTowns(env,ctx):handlePlan(request,env,ctx);
    }
    return env.ASSETS.fetch(request);
  }
};
