const managedCovers = config.url + "/storage/v1/object/public/news-covers/";
const mediaEndpoint = config.url + "/functions/v1/holonet-media";
const coverError = "Не удалось загрузить обложку. Выберите файл JPG, PNG или WebP до 10 МБ.";
function fileControls() {
  return '<label>Обложка с устройства<input id="cover-file" type="file" accept="image/jpeg,image/png,image/webp"></label>' +
    '<p class="hint">JPG, PNG или WebP до 10 МБ. При сохранении статьи обложка станет общедоступной. Вместо файла можно указать прямую ссылку.</p>' +
    '<button type="button" id="reset-cover">Стандартная обложка</button>' +
    '<p role="status" id="cover-progress"></p>';
}
async function encodeCover(file) {
  if (!file.size || file.size > 10485760 || !/^image\/(png|jpeg|webp)$/.test(file.type))
    throw Error(coverError);
  const photo = new Image(), src = URL.createObjectURL(file);
  try {
    photo.src = src;
    await photo.decode();
    const w = photo.naturalWidth, h = photo.naturalHeight;
    if (!w || !h || w*h > 50000000) throw Error(coverError);
    const scale = Math.min(1,1920/w,1440/h);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1,Math.round(w*scale));
    canvas.height = Math.max(1,Math.round(h*scale));
    canvas.getContext("2d").drawImage(photo,0,0,canvas.width,canvas.height);
    for (const quality of [0.83,0.68]) {
      const blob = await new Promise(resolve=>canvas.toBlob(resolve,"image/webp",quality));
      if (blob?.type==="image/webp" && blob.size && blob.size<=3145728) return blob;
    }
  } catch { throw Error(coverError); }
  finally { URL.revokeObjectURL(src); }
  throw Error(coverError);
}
async function mediaRequest(body,type) {
  if (!session) throw Error("Войдите повторно");
  const res = await fetch(mediaEndpoint,{
    method:"POST",body,signal:AbortSignal.timeout(25000),
    headers:{apikey:config.key,Authorization:"Bearer "+session.access_token,"Content-Type":type}
  });
  if (!res.ok) throw Error(res.status===403?"Нет доступа к обложкам":coverError);
  return res;
}
async function getCover(source) {
  try {
    const res = await fetch(source,{credentials:"omit",referrerPolicy:"no-referrer",
      redirect:"error",signal:AbortSignal.timeout(9000)});
    if (res.ok && Number(res.headers.get("content-length"))<=10485760 &&
      /^image\/(jpeg|png|webp)/.test(res.headers.get("content-type"))) return await res.blob();
  } catch { /* Some image hosts disallow cross-origin reads. */ }
  return (await mediaRequest(JSON.stringify({source}),"application/json")).blob();
}
function bindMedia(form,preview) {
  const input=form.querySelector("#cover-file"), field=form.elements.img,
    progress=form.querySelector("#cover-progress");
  let local="", standard=false;
  function clear(){
    if(local) URL.revokeObjectURL(local);
    local=""; input.value=""; progress.textContent="";
  }
  dialog.addEventListener("close",clear,{once:true});
  field.addEventListener("input",clear);
  field.addEventListener("change",clear);
  input.onchange=()=>{
    if(!input.files.length) return;
    if(local) URL.revokeObjectURL(local);
    field.value="";
    local=URL.createObjectURL(input.files[0]);
    preview(local);
    progress.textContent=input.files[0].size>10485760?coverError:"Файл выбран";
  };
  form.querySelector("#reset-cover").onclick=()=>{
    clear(); standard=true; field.value=""; preview("");
  };
  form.prepareCover=async (value,previous)=>{
    const file=input.files[0],source=value.trim();
    if(!file && !source) return !standard && previous?.startsWith("img/") ? previous.replace(/\?v=\d+$/,"?v=3") : "";
    if(!file && source.startsWith(managedCovers)) return source;
    progress.textContent="Сохраняю обложку…";
    try {
      await rpc("read");
      const blob=await encodeCover(file || await getCover(source));
      const {url}=await (await mediaRequest(blob,blob.type)).json();
      if(!url?.startsWith(managedCovers)) throw Error(coverError);
      if(!form.isConnected || !dialog.open || file!==input.files[0] || field.value.trim()!==source)
        throw Error("Обложка изменилась. Сохраните статью ещё раз.");
      clear(); field.value=url; preview();
      progress.textContent="Обложка сохранена";
      return url;
    } catch(e) {progress.textContent="";throw e;}
  };
}
