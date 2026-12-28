const base = Deno.env.get("SUPABASE_URL")!;
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const bucket = "/storage/v1/object/public/news-covers/";
const site = "https://tfc-holonet.github.io/";
const cors = {
  "Access-Control-Allow-Origin":"*",
  "Access-Control-Allow-Headers":"authorization, apikey, content-type",
  "Cache-Control":"no-store"
};
const reply = (data:unknown,status=200)=>Response.json(data,{headers:cors,status});
const admin = {apikey:key,Authorization:"Bearer "+key};
async function rpc(name:string,args:unknown,Authorization=admin.Authorization){
  const res=await fetch(base+"/rest/v1/rpc/"+name,{
    method:"POST",headers:{apikey:key,Authorization,"Content-Type":"application/json"},
    body:JSON.stringify(args),signal:AbortSignal.timeout(5000)
  });
  if(!res.ok) throw Error();
  return res.json();
}
async function limited(stream:ReadableStream<Uint8Array>|null,max:number){
  if(!stream) throw Error();
  const reader=stream.getReader(), chunks:Uint8Array[]=[];
  let size=0;
  while(true){
    const {value,done}=await reader.read();
    if(done) break;
    size+=value.length;
    if(size>max){await reader.cancel();throw Error();}
    chunks.push(value);
  }
  const bytes=new Uint8Array(size);
  let i=0;
  for(const chunk of chunks){bytes.set(chunk,i);i+=chunk.length;}
  return bytes;
}
function mime(bytes:Uint8Array){
  const ascii=(n:number)=>String.fromCharCode(...bytes.slice(n,n+4));
  if(ascii(0)==="RIFF"&&ascii(8)==="WEBP"&&/^VP8[ LX]$/.test(ascii(12)))return "image/webp";
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return "image/jpeg";
  if(ascii(0)==="\x89PNG")return "image/png";
  throw Error();
}
async function save(bytes:Uint8Array){
  if(bytes.length>3145728||mime(bytes)!=="image/webp")throw Error();
  const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
  const path="editor/"+Array.from(hash,b=>b.toString(16).padStart(2,"0")).join("")+".webp";
  const res=await fetch(base+"/storage/v1/object/news-covers/"+path,{
    method:"POST",headers:{...admin,"Content-Type":"image/webp","Cache-Control":"max-age=31536000"},
    body:bytes,signal:AbortSignal.timeout(10000)
  });
  if(!res.ok && (await res.json()).error!=="Duplicate")throw Error();
  return reply({url:base+bucket+path});
}
const hosts=new Set(["cdn.discordapp.com","media.discordapp.net","wallpapercave.com",
  "upload.wikimedia.org","cdnb.artstation.com","i.imgur.com","images.unsplash.com","i.postimg.cc",
  "images.pexels.com","i.pinimg.com","lens.usercontent.google.com"]);
async function image(src:string,internal=false){
  const u=new URL(src);
  const local=(u.origin===base&&u.pathname.startsWith(bucket))||
    (u.origin+"/"===site&&/^\/img\/[0-5]\.webp$/.test(u.pathname));
  if(u.protocol!=="https:"||u.port||u.username||u.password||!(local||(!internal&&hosts.has(u.hostname))))throw Error();
  const res=await fetch(u,{redirect:"error",signal:AbortSignal.timeout(internal?4500:9000)});
  if(!res.ok)throw Error();
  const bytes=await limited(res.body,internal?3145728:10485760);
  return new Blob([bytes],{type:mime(bytes)});
}
async function send(payload:any,hook:string,check:boolean,message?:string,recover=false,inspect=false){
  if(!/^https:\/\/discord\.com\/api\/(v\d+\/)?webhooks\/\d+\/[\w.-]+$/.test(hook))throw Error();
  const findGallery=(p:any)=>p.components.flatMap((c:any)=>[c,...(c.components||[])]).find((c:any)=>c.type===12);
  let endpoint=hook+"?wait=true&with_components=true";
  if(message!==undefined){
    if(!/^\d{17,20}$/.test(message))throw Error();
    endpoint=hook+"/messages/"+message+"?with_components=true";
    const current=await fetch(endpoint,{redirect:"error",signal:AbortSignal.timeout(4000)});
    if(!current.ok)return reply({status:current.status});
    const old=await current.json();
    if(check && inspect && old.id===message){
      const media=findGallery(old)?.items?.[0]?.media;
      const link=media?.url||"";
      const flags={file:link.includes("/attachments/")&&link.includes("/cover."),count:old.attachments?.length,host:link.startsWith("https:")?new URL(link).hostname:"local",dimensions:[media?.width,media?.height]};
      if(flags.file){
        try {
          const loaded=await image(link);
          return reply({...flags,size:loaded.size});
        }catch{}
      }
      return reply(flags);
    }
    if(check && recover && old.id===message){
      const media=findGallery(old)?.items?.[0]?.media;
      const candidates=[media?.proxy_url,media?.url].filter(Boolean);
      for(const src of new Set(candidates)){
        try {
          const u=new URL(String(src));
          if(!["cdn.discordapp.com","media.discordapp.net"].includes(u.hostname)||!u.pathname.startsWith("/attachments/"))continue;
          const original=await image(u.href);
          if(original.size>3145728 || original.size<2000)continue;
          const path="recovered/"+message+"."+original.type.split("/")[1];
          const r=await fetch(base+"/storage/v1/object/news-covers/"+path,{method:"POST",headers:{...admin,"Content-Type":original.type},body:original});
          if(r.ok)return reply({recovered:path,size:original.size});
        }catch{}
      }
      return reply({found:false,candidates:candidates.length});
    }
    if(old.id!==message||old.attachments?.length||!(old.flags&32768)||findGallery(old)?.items?.[0]?.media?.url?.includes("/cover."))return reply({status:409});
    const components=JSON.parse(JSON.stringify(old.components,(k,v)=>
      ["id","proxy_url","width","height","content_type","placeholder","placeholder_version","loading_state","media_id"].includes(k)?undefined:v));
    const target=findGallery({components});
    if(!target||target.items.length!==1)return reply({status:409});
    target.items[0].media={url:findGallery(payload).items[0].media.url};
    payload={components};
  }
  const gallery=payload.components.flatMap((c:any)=>[c,...(c.components||[])]).find((c:any)=>c.type===12);
  const media=gallery.items[0].media;
  const fallback=site+"img/0.webp";
  let blob:Blob;
  try {blob=await image(media.url,true);}catch{if(message!==undefined)throw Error();blob=await image(fallback,true);}
  const filename="cover."+blob.type.split("/")[1];
  media.url="attachment://"+filename;
  payload.attachments=[{id:0,filename}];
  payload.allowed_mentions={parse:[]};
  const form=new FormData();
  form.set("payload_json",JSON.stringify(payload));
  form.set("files[0]",blob,filename);
  if(check)return reply({bytes:blob.size,type:blob.type,attachment:media.url});
  const result=await fetch(endpoint,{
    method:message===undefined?"POST":"PATCH",body:form,redirect:"error",signal:AbortSignal.timeout(6500)
  });
  const saved=result.ok?await result.json():null;
  const galleryUrl=saved?.components ? findGallery(saved)?.items?.[0]?.media?.url : "";
  const attached=Boolean(galleryUrl?.includes("/attachments/")&&galleryUrl.split("?")[0].endsWith("/"+filename)
    || saved?.attachments?.some((a:any)=>a.filename===filename&&a.size===blob.size));
  return reply({status:result.status,message:saved?.id,attached});
}
Deno.serve(async req=>{
  if(req.method==="OPTIONS")return new Response(null,{headers:cors});
  if(req.method!=="POST")return reply({},405);
  try{
    const auth=req.headers.get("authorization");
    if(auth?.startsWith("Bearer ")){
      const actor=await rpc("discord_session",{},auth);
      if(!actor||!await rpc("media_access",{actor}))return reply({message:"Нет доступа к обложкам"},403);
      if(req.headers.get("content-type")==="image/webp")return await save(await limited(req.body,3145728));
      const data=JSON.parse(new TextDecoder().decode(await limited(req.body,8192)));
      const blob=await image(data.source);
      return new Response(blob,{headers:{...cors,"Content-Type":blob.type}});
    }
    const data=JSON.parse(new TextDecoder().decode(await limited(req.body,4300000)));
    if(typeof data.proof!=="string"||data.proof.length!==72)return reply({},403);
    const delivery=!!data.card;
    const token=await rpc("media_internal",{proof:data.proof,delivery});
    if(!token)return reply({},403);
    if(delivery)return await send(data.card,token,data.check===true,data.message,data.recover===true,data.inspect===true);

    if(data.archive)return await save(Uint8Array.from(atob(data.archive),c=>c.charCodeAt(0)));
    return reply({ready:true});
  }catch{return reply({message:"Не удалось сохранить обложку. Выберите файл JPG, PNG или WebP."},400);}
});
