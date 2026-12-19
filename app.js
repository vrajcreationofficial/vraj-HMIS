/**
 * Vraj Creation – Supplier & Indent Management System
 * Complete Vanilla JavaScript Frontend
 */
(function () {
  "use strict";

  const CFG = window.VRAJ_CONFIG || {};
  const FRONTEND_BUILD="supplier-v2-issuer-signature-14";
  const API_URL = CFG.API_URL || "";
  

  // sessionStorage is isolated by top-level tab; localStorage is shared by all tabs.
  // Never restore the legacy shared token: it may belong to the other dashboard.
  const TAB_SESSION_KEY="vc_tab_session_v6";
  function readTabSession(){
    try{
      const r=JSON.parse(sessionStorage.getItem(TAB_SESSION_KEY)||"null");
      return r&&r.api===API_URL&&typeof r.token==="string"&&r.token&&typeof r.userId==="string"&&r.userId&&["admin","supplier"].includes(r.role)?r:null;
    }catch{return null;}
  }
  function saveTabSession(token,user){
    try{
      if(token&&user)sessionStorage.setItem(TAB_SESSION_KEY,JSON.stringify({token,userId:user.userId,role:user.role,api:API_URL}));
      else sessionStorage.removeItem(TAB_SESSION_KEY);
      return true;
    }catch{return false;}
  }
  // Clear only the obsolete shared key; existing V5 tabs must be updated and sign in once.
  try{localStorage.removeItem("vc_session_token");}catch{}
  try{sessionStorage.removeItem("vc_session_token");}catch{}
  const initialSession=readTabSession();
  const state = {
    user: null,
    token: initialSession?.token||"",
    identity: initialSession?{userId:initialSession.userId,role:initialSession.role}:null,
    activePage: "dashboard",
    indents: [],
    suppliers: [],
    admins: [],
    notifications: [],
    logs: [],
    selectedIndentIds: new Set(),
    bulkArticles: [],
    isSubmitting: false,
    apiOnline: false,
    searchDebounce: null
  };

  // ---------- Utility Helpers ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  const amountFormatter=new Intl.NumberFormat(CFG.CURRENCY_LOCALE||"en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
  const dateFormatter=new Intl.DateTimeFormat("en-IN",{timeZone:CFG.TIMEZONE||"Asia/Kolkata",day:"2-digit",month:"short",year:"numeric"});
  function formatINR(val) {
    const num = Number(val) || 0;
    return (CFG.CURRENCY_SYMBOL || "₹") + amountFormatter.format(num);
  }

  function formatDate(iso) {
    if (!iso) return "-";
    try {
      const d = new Date(iso);
      if (isNaN(d.getTime())) return esc(iso);
      return dateFormatter.format(d);
    } catch { return esc(iso); }
  }

  function statusClass(status) {
    const s = String(status || "").toLowerCase();
    if (s.includes("completed") || s === "approved") return "st-green";
    if (s.includes("reject") || s.includes("removed")) return "st-red";
    if (s.includes("pending") || s.includes("correction")) return "st-amber";
    if (s.includes("paint") || s.includes("pack")) return "st-gold";
    if (s.includes("assigned") || s.includes("progress") || s.includes("submitted")) return "st-blue";
    return "st-gray";
  }

  function toast(message, type = "success", duration = 3800) {
    const container = $("#toast-container");
    const icons = { success: "ri-checkbox-circle-fill", error: "ri-error-warning-fill", warning: "ri-alert-fill", info: "ri-information-fill" };
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.innerHTML = `<i class="${icons[type] || icons.info}"></i><div>${esc(message)}</div>`;
    container.appendChild(el);
    setTimeout(() => { el.style.opacity = "0"; setTimeout(() => el.remove(), 220); }, duration);
  }

  let modalCleanup=null;
  function disposeModal(){const cleanup=modalCleanup;modalCleanup=null;if(cleanup)cleanup();}
  function openModal(title, bodyHtml, footerHtml = "", large = false) {
    disposeModal();
    $("#modal-close-btn").onclick = closeModal;
    $("#modal-title").textContent = title;
    $("#modal-body").innerHTML = bodyHtml;
    $("#modal-footer").innerHTML = footerHtml;
    $("#modal-dialog").classList.toggle("modal-lg", Boolean(large));
    $("#modal-root").classList.remove("hidden");
  }

  function closeModal() {
    disposeModal();
    $("#modal-root").classList.add("hidden");
    $("#modal-body").innerHTML = "";
    $("#modal-footer").innerHTML = "";
  }

  function confirmDialog(message, onConfirm, confirmLabel = "Confirm", danger = false) {
    openModal(
      "Please Confirm",
      `<p style="margin:0;font-size:14px;">${esc(message)}</p>`,
      `<button type="button" class="btn btn-ghost" id="cf-cancel">Cancel</button>
       <button type="button" class="btn ${danger ? "btn-danger" : "btn-primary"}" id="cf-ok">${esc(confirmLabel)}</button>`
    );
    $("#cf-cancel").onclick = closeModal;
    $("#cf-ok").onclick = () => { closeModal(); onConfirm(); };
  }

  function openLightbox(src, caption = "") {
    if (!src) return;
    $("#lightbox-img").src = src;
    $("#lightbox-caption").textContent = caption;
    $("#lightbox-overlay").classList.remove("hidden");
  }

  // Compress image to WebP/JPEG data URL
  function compressImageFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith("image/")) return reject(new Error("Invalid image file."));
      const maxMB = CFG.MAX_FILE_SIZE_MB || 5;
      if (file.size > maxMB * 1024 * 1024) return reject(new Error(`File exceeds ${maxMB} MB limit.`));
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Failed to read file."));
      reader.onload = (e) => {
        const img = new Image();
        img.onerror = () => reject(new Error("Invalid image data."));
        img.onload = () => {
          const maxW = Math.min(CFG.MAX_IMAGE_WIDTH || 1100,1100);
          let w = img.width, h = img.height;
          if (Math.max(w,h) > maxW) { const ratio = maxW / Math.max(w,h); w = Math.max(1,Math.round(w*ratio)); h = Math.max(1,Math.round(h*ratio)); }
          const canvas = document.createElement("canvas");
          canvas.width = w; canvas.height = h;
          canvas.getContext("2d").drawImage(img, 0, 0, w, h);
          let dataUrl = canvas.toDataURL("image/webp", Math.min(CFG.MAX_IMAGE_QUALITY || 0.74,0.74));
          if (!dataUrl.startsWith("data:image/webp")) {
            dataUrl = canvas.toDataURL("image/jpeg", Math.min(CFG.MAX_IMAGE_QUALITY || 0.74,0.74));
          }
          resolve(dataUrl);
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // ---------- API Layer (CORS-friendly, NO no-cors) ----------
  async function apiHealth() {
    const pill = $("#api-status-pill");
    const txt = $("#api-status-text");
    try {
      if (!API_URL || !API_URL.endsWith("/exec")) { txt.textContent = "Backend setup required"; pill.className = "api-status-pill offline"; return null; }
      const res = await fetch(`${API_URL}?action=health&_t=${Date.now()}`, { method: "GET", redirect: "follow", signal:AbortSignal.timeout(12000) });
      const data = await res.json();
      if (data && data.success && data.configured && data.version === CFG.API_VERSION) {
        state.apiOnline = true;
        pill.className = "api-status-pill online";
        txt.textContent = data.build===FRONTEND_BUILD ? "Server Connected" : "Update backend (old build)";
        pill.title="Frontend: "+FRONTEND_BUILD+" | Backend: "+(data.build||data.version||"unknown");
        return data;
      }
      throw new Error(data.message || "Unhealthy");
    } catch (err) {
      state.apiOnline = false;
      pill.className = "api-status-pill offline";
      txt.textContent = "Backend unavailable / update required";
      return null;
    }
  }

  const readCache=new Map(), readPending=new Map(), photoCache=new Map(), photoPending=new Map();
  let cacheEpoch=0, photoQueue=[], photoTimer=null, photoBatches=0, photoBytes=0, notifTimer=null, notifBusy=false, unreadCount=0, lastNotifAt=0;
  const cacheable=new Set(["getDashboard","getIndents","getAssignableSuppliers","getUsers","getIndentDetails","dailyReport","monthlyReport"]);
  function invalidateReads(){cacheEpoch++;readCache.clear();readPending.clear();}
  function cacheKey(action,payload){return action+":"+JSON.stringify(action==="getIndents"&&!payload.includeRemoved?{}:payload);}
  function primePortal(portal){
    if(!portal)return;
    const put=(action,payload,data)=>readCache.set(cacheKey(action,payload),{value:data,until:Date.now()+15000});
    if(portal.dashboard)put("getDashboard",{},{success:true,data:portal.dashboard});
    if(portal.assignableSuppliers)put("getAssignableSuppliers",{},{success:true,data:portal.assignableSuppliers,pendingCount:portal.pendingSupplierCount});
    if(portal.indents)put("getIndents",{},{success:true,data:portal.indents});
    setUnreadCount(portal.unreadCount);lastNotifAt=Date.now();
  }
  async function apiPost(action,payload={}){
    const cache=cacheable.has(action), key=cacheKey(action,payload), epoch=cacheEpoch;
    const old=cache&&readCache.get(key);
    if(old&&old.until>Date.now())return old.value;
    if(cache&&readPending.has(key))return readPending.get(key);
    const task=apiRaw(action,payload).then(r=>{
      if(r.success&&cache&&epoch===cacheEpoch){readCache.set(key,{value:r,until:Date.now()+15000});while(readCache.size>48)readCache.delete(readCache.keys().next().value);}
      if(r.success&&!/^(get|dailyReport|monthlyReport|validateSession|health|testConnection|markNotificationsRead)/.test(action))invalidateReads();
      return r;
    }).finally(()=>{if(readPending.get(key)===task)readPending.delete(key);});
    if(cache)readPending.set(key,task);
    return task;
  }
  function photoData(payload,urgent=false){
    const key=state.token+":"+JSON.stringify([payload.indentId||"",payload.fileId||""]), token=state.token;
    const cached=photoCache.get(key);
    if(cached){photoCache.delete(key);if(cached.until>Date.now()){photoCache.set(key,cached);return Promise.resolve(cached.src);}photoBytes-=cached.src.length;}
    if(photoPending.has(key)){
      if(urgent){const i=photoQueue.findIndex(x=>x.key===key);if(i>0)photoQueue.unshift(photoQueue.splice(i,1)[0]);}
      return photoPending.get(key);
    }
    const task=new Promise((resolve,reject)=>{
      const item={key,token,payload,resolve,reject};
      if(urgent)photoQueue.unshift(item);else photoQueue.push(item);
      schedulePhotos();
    }).finally(()=>{if(photoPending.get(key)===task)photoPending.delete(key);});
    photoPending.set(key,task);return task;
  }
  function schedulePhotos(){
    if(!photoTimer&&photoBatches<2&&photoQueue.length)photoTimer=setTimeout(flushPhotos,8);
  }
  async function flushPhotos(){
    photoTimer=null;
    if(photoBatches>=2)return;
    const batch=photoQueue.splice(0,3), token=state.token;
    if(!batch.length)return;
    const valid=batch.filter(x=>x.token===token&&token);
    batch.filter(x=>!valid.includes(x)).forEach(x=>x.reject(new Error("Session changed")));
    if(!valid.length){schedulePhotos();return;}
    photoBatches++;schedulePhotos();
    try{
      const result=await apiPost("getPhotos",{items:valid.map(x=>x.payload)});
      if(state.token!==token)throw new Error("Session changed");
      await Promise.all(valid.map(async(x,i)=>{
        try{
          let r=result.data?.[i];
          if(!r?.success&&String(r?.message||"").includes("Batch size limit"))r=await apiPost("getPhoto",x.payload);
          if(state.token!==token)throw new Error("Session changed");
          const src=r?.data?.dataUrl;
          if(!r?.success||typeof src!=="string"||!/^data:image\/(jpeg|png|webp);base64,/.test(src))throw new Error(r?.message||"Photo unavailable");
          // Keep memory bounded and private to the authenticated session.
          if(src.length<3000000){
            photoCache.set(x.key,{src,until:Date.now()+60000});photoBytes+=src.length;
            while(photoCache.size>48||photoBytes>16000000){const k=photoCache.keys().next().value;photoBytes-=photoCache.get(k).src.length;photoCache.delete(k);}
          }
          x.resolve(src);
        }catch(e){x.reject(e);}
      }));
    }catch(e){valid.forEach(x=>x.reject(e));}finally{photoBatches--;schedulePhotos();}
  }
  function setUnreadCount(n){
    unreadCount=Math.max(0,Number(n)||0);
    for(const id of ["#notif-badge","#sidebar-notif-badge"]){const el=$(id);if(el){el.textContent=unreadCount>99?"99+":String(unreadCount);el.classList.toggle("hidden",!unreadCount);el.setAttribute("aria-label",unreadCount+" unread notifications");}}
  }
  async function refreshUnreadCount(){
    if(!state.user||notifBusy||document.hidden||Date.now()-lastNotifAt<15000)return;
    notifBusy=true;const token=state.token;
    try{const r=await apiPost("getNotificationCount");if(state.token===token){if(unreadCount!==Number(r.data.unreadCount))invalidateReads();setUnreadCount(r.data.unreadCount);lastNotifAt=Date.now();}}catch{}finally{notifBusy=false;}
  }
  async function apiRaw(action, payload = {}) {
    const requestToken=state.token;
    const url = API_URL;
    if (!url || !url.endsWith("/exec")) throw new Error("Set the deployed Google Apps Script /exec URL in config.js.");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CFG.REQUEST_TIMEOUT_MS || 30000);
    try {
      const res = await fetch(url, {
        method: "POST",
        redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action, token: requestToken, payload }),
        signal: controller.signal
      });
      const text = await res.text();
      clearTimeout(timer);
      let data;
      try { data = JSON.parse(text); } catch { throw new Error("Invalid JSON response from server."); }
      if (!data.success && data.code === "AUTH_REQUIRED" && state.token===requestToken) {
        clearSession();
        showAuthView();
      }
      if(action!=="login" && requestToken!==state.token)throw new Error("Session changed.");
      if (!data.success && /^(get|dailyReport|monthlyReport)/.test(action)) throw new Error(data.message || "Unable to load data.");
      return data;
    } catch (err) {
      clearTimeout(timer);
      throw new Error(err.name === "AbortError" ? "Request timed out. Please try again." : (err.message || "Google Sheets Connection Failed"));
    }
  }

  function clearSession() {
    state.user = null;
    state.token = "";state.navigating=false;state.nextPage=null;
    state.identity=null;saveTabSession("",null);lastNotifAt=0;
    invalidateReads();photoCache.clear();photoBytes=0;photoPending.clear();
    photoQueue.splice(0).forEach(x=>x.reject(new Error("Session changed")));
    clearInterval(notifTimer);notifTimer=null;setUnreadCount(0);
    $("#session-retry")?.remove();
    state.indents = []; state.suppliers = []; state.admins = []; state.notifications = []; state.logs = []; state.selectedIndentIds.clear();
    $("#page-content").replaceChildren(); $("#print-area").replaceChildren(); closeModal(); $("#lightbox-overlay").classList.add("hidden"); $("#lightbox-img").removeAttribute("src");
  }

  // ---------- Auth Views & Registration ----------
  function showAuthView() {
    $("#app-shell").classList.add("hidden");
    $("#auth-view").classList.remove("hidden");
  }

  function showAppShell(portal) {
    $("#session-retry")?.remove();
    $("#auth-view").classList.add("hidden");
    $("#app-shell").classList.remove("hidden");
    $("#topbar-user-name").textContent = state.user.fullName || state.user.name || "User";
    $("#topbar-user-role").textContent = state.user.role === "admin" ? (state.user.designation || "Admin") : (state.user.category || "Supplier");
    $("#sidebar-role-badge").textContent = state.user.role === "admin" ? "Admin Console" : (state.user.category || "Supplier Portal");
    const initials = (state.user.fullName || "VC").split(" ").map(p => p[0]).join("").slice(0, 2).toUpperCase();
    $("#topbar-avatar").textContent = initials;
    buildSidebar();
    primePortal(portal);
    const token=state.token;
    navigate("dashboard").then(()=>{
      if(state.token!==token)return;
      const avatarId=state.user?.profilePhotoFileId;
      if(avatarId){const avatarLoad=()=>{if(state.token!==token||state.user?.profilePhotoFileId!==avatarId||document.hidden)return;void photoData({fileId:avatarId}).then(src=>{if(state.token===token&&state.user?.profilePhotoFileId===avatarId)showOwnAvatar(src);}).catch(()=>{});};if(typeof requestIdleCallback==="function")requestIdleCallback(avatarLoad,{timeout:1800});else setTimeout(avatarLoad,500);}
      if(state.user?.role!=="admin")return;
      const warm=()=>{if(state.token===token&&state.user?.role==="admin"&&!document.hidden)void apiPost("getIndents",{}).catch(()=>{});};
      if(typeof requestIdleCallback==="function")requestIdleCallback(warm,{timeout:1200});else setTimeout(warm,250);
    });
    clearInterval(notifTimer);notifTimer=setInterval(refreshUnreadCount,45000);
    if(!portal)void refreshUnreadCount();
  }

  function isValidEmail(value){
    if(typeof value!=="string"||value.length>254)return false;
    const parts=value.split("@");
    if(parts.length!==2||!parts[0]||parts[0].length>64||parts[0].startsWith(".")||parts[0].endsWith(".")||parts[0].includes(".."))return false;
    if(!/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(parts[0]))return false;
    const labels=parts[1].split(".");
    return labels.length>=2&&labels.every(x=>x.length<=63&&/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(x))&&/^(?:[a-z]{2,63}|xn--[a-z0-9-]+)$/i.test(labels[labels.length-1]);
  }
  function validateEmailField(input,show=true){
    const valid=isValidEmail(input.value.trim());
    input.setCustomValidity(valid?"":"Please enter a valid email address.");
    input.setAttribute("aria-invalid",String(!valid));
    if(!valid&&show){input.reportValidity();toast("Please enter a valid email address.","error");input.focus();}
    return valid;
  }
  function bindEmailValidation(input){
    input.addEventListener("input",()=>{input.setCustomValidity("");input.removeAttribute("aria-invalid");});
    input.addEventListener("blur",()=>{if(input.value.trim())validateEmailField(input,false);});
  }

  // Password reset is public; the OTP and proof token never enter browser storage.
  function openForgotPasswordModal(){
    let email=$("#login-email").value.trim(),requestId="",grant="",sendAt=0,step=0;
    let timer=null;
    const stopTimer=()=>{if(timer){clearInterval(timer);timer=null;}};
    function render(){
      stopTimer();
      const fields=step===0?
        `<p class="reset-note">Enter the email address registered with your account.</p><div class="form-group"><label for="reset-email">Email address</label><input id="reset-email" type="email" autocomplete="email" maxlength="254" required value="${esc(email)}"></div>`:
        step===1?
        `<p class="reset-note">If this email is registered and eligible, an OTP has been sent to <strong>${esc(email)}</strong>. Check your inbox and spam folder. The code expires in 10 minutes.</p><div class="form-group"><label for="reset-otp">6-digit verification code</label><input id="reset-otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" placeholder="000000" required></div><button type="button" class="auth-link" id="reset-resend">Resend OTP</button>`:
        `<p class="reset-note">Email verified. Create a new password (8–128 characters).</p><div class="form-group"><label for="reset-new">New password</label><input type="password" id="reset-new" autocomplete="new-password" minlength="8" maxlength="128" required></div><div class="form-group"><label for="reset-confirm">Confirm new password</label><input type="password" id="reset-confirm" autocomplete="new-password" minlength="8" maxlength="128" required></div>`;
      const label=["Send OTP","Verify OTP","Reset password"][step];
      openModal(["Forgot password","Verify email OTP","Set new password"][step],
        `<div class="reset-steps" aria-label="Step ${step+1} of 3"><span class="${step===0?"current":""}">Email</span><span class="${step===1?"current":""}">OTP</span><span class="${step===2?"current":""}">New password</span></div><form id="reset-form" novalidate>${fields}<div id="reset-error" role="alert" class="reset-error"></div></form>`,
        `<button type="button" class="btn btn-ghost" id="reset-back">${step?"Start over":"Cancel"}</button><button type="submit" form="reset-form" class="btn btn-primary" id="reset-next">${label}</button>`);
      const form=$("#reset-form"),btn=$("#reset-next"),errEl=$("#reset-error");
      const active=()=>form.isConnected&&!$("#modal-root").classList.contains("hidden");
      const error=message=>{if(active())errEl.textContent=message;};
      $("#reset-back").onclick=()=>{stopTimer();if(step===0){closeModal();return;}step=0;requestId="";grant="";render();};
      $("#modal-close-btn").onclick=()=>{stopTimer();requestId="";grant="";closeModal();};
      if(step===0){bindEmailValidation($("#reset-email"));$("#reset-email").focus();}
      if(step===1){
        const resend=$("#reset-resend");
        const tick=()=>{if(!active()){stopTimer();return;}const left=Math.max(0,Math.ceil((sendAt+60000-Date.now())/1000));resend.disabled=left>0;resend.textContent=left?"Resend OTP in "+left+"s":"Resend OTP";};
        tick();timer=setInterval(tick,1000);
        resend.onclick=async()=>{
          if(resend.disabled||btn.disabled)return;resend.disabled=true;btn.disabled=true;errEl.textContent="";
          try{const r=await apiPost("requestPasswordReset",{email});if(!active())return;if(!r.success)throw new Error(r.message);requestId=r.data.requestId;sendAt=Date.now();$("#reset-otp").value="";toast(r.message,"success");}
          catch(e){error(e.message);}finally{if(active()){btn.disabled=false;tick();}}
        };
        $("#reset-otp").focus();
      }
      if(step===2)$("#reset-new").focus();
      form.onsubmit=async e=>{
        e.preventDefault();if(btn.disabled)return;errEl.textContent="";
        const stage=step;let payload,action;
        if(stage===0){
          const inp=$("#reset-email");if(!validateEmailField(inp,false)){error("Please enter a valid email address.");inp.focus();return;}
          email=inp.value.trim().toLowerCase();action="requestPasswordReset";payload={email};
        }else if(stage===1){
          const otp=$("#reset-otp").value.trim();if(!/^\d{6}$/.test(otp)){error("Please enter the 6-digit OTP.");return;}
          action="verifyResetOtp";payload={email,requestId,otp};
        }else{
          const newPassword=$("#reset-new").value,confirm=$("#reset-confirm").value;
          if(newPassword.length<8||newPassword.length>128||!newPassword.trim()){error("Password must be 8–128 characters.");return;}
          if(newPassword!==confirm){error("Passwords do not match.");return;}
          action="resetPassword";payload={email,requestId,resetToken:grant,newPassword};
        }
        btn.disabled=true;btn.textContent="Please wait…";
        try{
          const r=await apiPost(action,payload);if(!active())return;
          if(!r.success)throw new Error(r.message||"Please try again.");
          if(stage===0){requestId=r.data.requestId;sendAt=Date.now();step=1;render();}
          else if(stage===1){grant=r.data.resetToken;step=2;render();}
          else{
            grant="";requestId="";stopTimer();clearSession();closeModal();showAuthView();
            $("#login-email").value=email;$("#login-password").value="";$("#login-password").focus();
            toast(r.message||"Password reset successful. Sign in again.","success",5000);
          }
        }catch(e){error(e.message);}finally{if(active()){btn.disabled=false;btn.textContent=label;}}
      };
    }
    render();
  }

  // Dedicated profile photo selector: native live video, mobile camera, or an independent gallery input.
  const validProfilePhoto=src=>typeof src==="string"&&/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(src)&&src.length<=2800000;
  function profilePhotoPickerMarkup(id){
    return `<div class="camera-box profile-photo-picker" id="${id}-picker">
      <video id="${id}-video" class="camera-video hidden" autoplay muted playsinline></video>
      <img id="${id}-preview" class="camera-preview-img hidden" alt="Selected profile photo">
      <div class="photo-picker-placeholder" id="${id}-placeholder"><i class="ri-user-line"></i><span>Take or select a photo</span></div>
      <div class="camera-actions">
        <button type="button" id="${id}-open-cam" class="btn btn-outline btn-sm"><i class="ri-camera-line"></i> Open Camera</button>
        <button type="button" id="${id}-capture" class="btn btn-primary btn-sm hidden" disabled><i class="ri-camera-lens-line"></i> Capture Photo</button>
        <button type="button" id="${id}-cancel-cam" class="btn btn-ghost btn-sm hidden">Stop Camera</button>
        <button type="button" id="${id}-mobile-btn" class="btn btn-outline btn-sm"><i class="ri-camera-line"></i> Mobile Camera</button>
        <button type="button" id="${id}-gallery-btn" class="btn btn-gold-outline btn-sm"><i class="ri-image-add-line"></i> Gallery / File</button>
        <input type="file" id="${id}-mobile-file" accept="image/*" capture="user" hidden>
        <input type="file" id="${id}-gallery-file" accept="image/*" hidden>
      </div>
      <p class="photo-picker-status" id="${id}-status" role="status" aria-live="polite">Use camera or select a photo from your device.</p>
    </div>`;
  }
  function encodeProfileImage(source,width,height){
    if(!width||!height)throw new Error("Photo not ready. Please retry.");
    const scale=Math.min(1,960/Math.max(width,height)),canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
    const ctx=canvas.getContext("2d");if(!ctx)throw new Error("Image processing unavailable.");
    ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(source,0,0,canvas.width,canvas.height);
    let data=canvas.toDataURL("image/webp",0.76);
    if(!data.startsWith("data:image/webp"))data=canvas.toDataURL("image/jpeg",0.76);
    if(!validProfilePhoto(data))throw new Error("Unable to prepare photo. Choose another image.");
    return data;
  }
  async function readProfileImage(file){
    if(!file||file.size===0)throw new Error("Choose a photo first.");
    if(file.type&&!file.type.startsWith("image/"))throw new Error("Choose an image file.");
    if(file.size>20*1024*1024)throw new Error("Choose a photo under 20 MB.");
    const url=URL.createObjectURL(file);
    try{
      const img=new Image();
      await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(new Error("This image format cannot be opened. Choose JPEG, PNG or WebP."));img.src=url;});
      return encodeProfileImage(img,img.naturalWidth,img.naturalHeight);
    }finally{URL.revokeObjectURL(url);}
  }
  function bindProfilePhotoPicker(id,submit,onChange){
    const get=key=>$("#"+id+"-"+key);
    const root=get("picker"),video=get("video"),preview=get("preview"),placeholder=get("placeholder"),status=get("status"),
      capture=get("capture"),stop=get("cancel-cam"),open=get("open-cam"),mobile=get("mobile-file"),gallery=get("gallery-file");
    let stream=null,revision=0,closed=false,busy=false,locked=false,photo="";
    const active=()=>!closed&&root.isConnected;
    const sync=()=>{if(active())submit.disabled=locked||busy||!photo;};
    const setLocked=value=>{locked=Boolean(value);if(!active())return;for(const el of [open,capture,stop,get("mobile-btn"),get("gallery-btn"),mobile,gallery])el.disabled=locked;if(!locked){capture.disabled=!stream||video.readyState<2;open.disabled=!!stream;}sync();};
    const message=(text,error=false)=>{if(active()){status.textContent=text;status.classList.toggle("photo-picker-error",error);}};
    const stopStream=()=>{if(stream){stream.getTracks().forEach(track=>track.stop());stream=null;}video.srcObject=null;video.classList.add("hidden");capture.classList.add("hidden");stop.classList.add("hidden");capture.disabled=true;open.disabled=false;};
    const setPhoto=data=>{photo=data;preview.src=data;preview.classList.remove("hidden");placeholder.classList.add("hidden");message("Photo ready. You can replace it or continue.");onChange?.(data);};
    const restore=()=>{preview.classList.toggle("hidden",!photo);placeholder.classList.toggle("hidden",!!photo);};
    const cancelCamera=()=>{revision++;stopStream();busy=false;restore();sync();message(photo?"Photo ready.":"Camera closed. Choose a photo.");};
    stop.onclick=cancelCamera;
    open.onclick=async()=>{
      if(locked)return;const n=++revision;stopStream();busy=true;sync();
      if(!navigator.mediaDevices?.getUserMedia){busy=false;sync();message("Live camera unavailable here. Use Mobile Camera or Gallery / File.",true);return;}
      preview.classList.add("hidden");placeholder.classList.add("hidden");open.disabled=true;stop.classList.remove("hidden");message("Allow camera access…");
      try{
        const next=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"user"},width:{ideal:960},height:{ideal:960}},audio:false});
        if(!active()||n!==revision){next.getTracks().forEach(t=>t.stop());return;}
        stream=next;video.srcObject=stream;video.muted=true;video.classList.remove("hidden");capture.classList.remove("hidden");
        const ready=()=>{if(active()&&n===revision&&video.readyState>=2&&video.videoWidth&&video.videoHeight){capture.disabled=false;message("Camera ready. Capture your photo.");}};
        video.onloadeddata=ready;video.oncanplay=ready;
        await video.play();ready();
      }catch(e){if(active()&&n===revision){stopStream();busy=false;restore();sync();message("Camera unavailable or permission denied. Use Mobile Camera or Gallery / File.",true);}}
    };
    capture.onclick=()=>{
      if(locked)return;
      if(!active()||!stream||video.readyState<2||!video.videoWidth||!video.videoHeight){message("Wait for the camera preview before capturing.",true);return;}
      try{const data=encodeProfileImage(video,video.videoWidth,video.videoHeight);revision++;stopStream();setPhoto(data);busy=false;sync();}
      catch(e){message(e.message,true);}
    };
    const choose=async input=>{
      const file=input.files?.[0];input.value="";if(!file||locked)return;
      const n=++revision;stopStream();restore();busy=true;sync();message("Preparing photo…");
      try{const data=await readProfileImage(file);if(active()&&n===revision)setPhoto(data);}
      catch(e){if(active()&&n===revision)message(e.message,true);}
      finally{if(active()&&n===revision){busy=false;sync();}}
    };
    get("mobile-btn").onclick=()=>mobile.click();
    get("gallery-btn").onclick=()=>gallery.click();
    mobile.onchange=()=>choose(mobile);gallery.onchange=()=>choose(gallery);
    const cleanup=()=>{closed=true;revision++;stopStream();};
    modalCleanup=cleanup;
    sync();
    return {get photo(){return photo;},get busy(){return busy||locked;},cleanup,sync,setLocked,root};
  }

  function openAdminRegistrationModal() {
    const body = `
      <form id="admin-reg-form" novalidate>
        <div class="form-grid">
          <div class="form-group"><label>Full Name <span class="req">*</span></label><input type="text" id="ar-name" required /></div>
          <div class="form-group"><label>Email Address <span class="req">*</span></label><input type="email" id="ar-email" required /></div>
          <div class="form-group"><label>Mobile Number <span class="req">*</span></label><input type="tel" id="ar-mobile" required /></div>
          <div class="form-group"><label>Designation <span class="req">*</span></label><input type="text" id="ar-designation" placeholder="e.g. Production Manager" required /></div>
          <div class="form-group col-span-2"><label>Address <span class="req">*</span></label><textarea id="ar-address" required></textarea></div>
          <div class="form-group"><label>Password <span class="req">*</span></label><input type="password" id="ar-pw" minlength="8" required /></div>
          <div class="form-group"><label>Confirm Password <span class="req">*</span></label><input type="password" id="ar-cpw" minlength="8" required /></div>
          <div class="form-group col-span-2">
            <label>Profile Photo <span class="req">*</span></label>
            ${profilePhotoPickerMarkup("ar")}
          </div>
        </div>
        <p style="font-size:12px;color:var(--text-muted);margin:6px 0 0;">New Admin accounts remain pending until approved by an authorized administrator (or the Google Sheet owner for the first Admin).</p>
      </form>`;

    const footer = `
      <button type="button" class="btn btn-ghost" id="ar-cancel">Cancel</button>
      <button type="button" class="btn btn-primary" id="ar-submit"><i class="ri-user-add-line"></i> Submit Registration</button>`;

    openModal("Register as Admin", body, footer, true);
    bindEmailValidation($("#ar-email"));

    const btn=$("#ar-submit"),picker=bindProfilePhotoPicker("ar",btn);
    $("#ar-cancel").onclick=closeModal;
    $("#admin-reg-form").onsubmit=e=>{e.preventDefault();if(!btn.disabled)btn.click();};
    $("#ar-submit").onclick = async () => {
      const fullName = $("#ar-name").value.trim();
      const email = $("#ar-email").value.trim();
      const mobile = $("#ar-mobile").value.trim();
      const designation = $("#ar-designation").value.trim();
      const address = $("#ar-address").value.trim();
      const password = $("#ar-pw").value;
      const confirmPassword = $("#ar-cpw").value;
      if(!validateEmailField($("#ar-email")))return;
      if (!fullName || !email || !mobile || !designation || !address || !password) return toast("Please fill all required fields.", "error");
      if (password !== confirmPassword) return toast("Passwords do not match.", "error");
      if (password.length < 8) return toast("Password must be at least 8 characters.", "error");
      if (picker.busy||!picker.photo) return toast("Please capture or select a profile photo.", "error");
      const btn = $("#ar-submit");
      picker.setLocked(true);
      try {
        const res = await apiPost("registerAdmin", { fullName, email, mobile, designation, address, password, photoDataUrl: picker.photo });
        if (res.success) {
          if(picker.root.isConnected)closeModal();
          toast(res.message || "Registration Successful! Awaiting approval.", "success", 5000);
        } else {
          toast(res.message || "Registration failed.", "error");
        }
      } catch (err) { toast(err.message, "error"); }
      finally { picker.setLocked(false); }
    };
  }

  function openSupplierRegistrationModal() {
    const cats = (CFG.SUPPLIER_CATEGORIES || []).map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
    const body = `
      <form id="sup-reg-form" novalidate>
        <div class="form-grid">
          <div class="form-group"><label>Full Name <span class="req">*</span></label><input type="text" id="sr-name" required /></div>
          <div class="form-group"><label>Business / Firm Name <span class="req">*</span></label><input type="text" id="sr-business" required /></div>
          <div class="form-group"><label>Email Address <span class="req">*</span></label><input type="email" id="sr-email" required /></div>
          <div class="form-group"><label>Mobile &amp; WhatsApp Number <span class="req">*</span></label><input type="tel" id="sr-whatsapp" placeholder="e.g. 9198XXXXXXXX" required /></div>
          <div class="form-group"><label>Supplier Category <span class="req">*</span></label><select id="sr-cat" required>${cats}</select></div>
          <div class="form-group"><label>GST Number (Optional)</label><input type="text" id="sr-gst" placeholder="Optional" /></div>
          <div class="form-group col-span-2"><label>Business Address <span class="req">*</span></label><textarea id="sr-address" required></textarea></div>
          <div class="form-group"><label>Password <span class="req">*</span></label><input type="password" id="sr-pw" minlength="8" required /></div>
          <div class="form-group"><label>Confirm Password <span class="req">*</span></label><input type="password" id="sr-cpw" minlength="8" required /></div>
          <div class="form-group col-span-2">
            <label class="checkbox-row">
              <input type="checkbox" id="sr-consent" />
              <span>I consent to receive automated WhatsApp Business notifications for assigned indents and status updates.</span>
            </label>
          </div>
        </div>
      </form>`;

    const footer = `
      <button type="button" class="btn btn-ghost" onclick="document.getElementById('modal-close-btn').click()">Cancel</button>
      <button type="button" class="btn btn-primary" id="sr-submit"><i class="ri-store-2-line"></i> Register Supplier</button>`;

    openModal("Register as Supplier", body, footer, true);
    bindEmailValidation($("#sr-email"));

    $("#sr-submit").onclick = async () => {
      const payload = {
        fullName: $("#sr-name").value.trim(),
        businessName: $("#sr-business").value.trim(),
        email: $("#sr-email").value.trim(),
        whatsapp: $("#sr-whatsapp").value.trim(),
        category: $("#sr-cat").value,
        gstNumber: $("#sr-gst").value.trim(),
        address: $("#sr-address").value.trim(),
        password: $("#sr-pw").value,
        whatsappConsent: $("#sr-consent").checked
      };
      if(!validateEmailField($("#sr-email")))return;
      if (!payload.fullName || !payload.businessName || !payload.email || !payload.whatsapp || !payload.address || !payload.password) {
        return toast("Please fill all required fields.", "error");
      }
      if (payload.password !== $("#sr-cpw").value) return toast("Passwords do not match.", "error");
      if (payload.password.length < 8) return toast("Password must be at least 8 characters.", "error");
      const btn = $("#sr-submit");
      btn.disabled = true;
      try {
        const res = await apiPost("registerSupplier", payload);
        if (res.success) {
          closeModal();
          toast(res.message || "Registration Successful! Awaiting Admin approval.", "success", 5000);
          if(res.data?.emailStatus==="sent")toast("Registration details sent to your email.","success",5000);
          else if(res.data?.emailStatus==="failed")toast("Registration saved, but the email could not be sent. You can sign in after approval.","warning",7000);
        } else toast(res.message || "Registration failed.", "error");
      } catch (err) { toast(err.message, "error"); }
      finally { btn.disabled = false; }
    };
  }

  // ---------- Sidebar Navigation ----------
  function getNavItems() {
    if (state.user.role === "admin") {
      return [
        { id: "dashboard", icon: "ri-dashboard-3-line", label: "Dashboard" },
        { id: "create-indent", icon: "ri-file-add-line", label: "Create Indent" },
        { id: "all-indents", icon: "ri-file-list-3-line", label: "All Indents" },
        { id: "pending-approvals", icon: "ri-checkbox-multiple-line", label: "Pending Approvals" },
        { id: "suppliers", icon: "ri-store-2-line", label: "Suppliers" },
        { id: "admin-users", icon: "ri-shield-user-line", label: "Admin Users" },
        { id: "daily-reports", icon: "ri-calendar-check-line", label: "Daily Reports" },
        { id: "monthly-reports", icon: "ri-bar-chart-box-line", label: "Monthly Reports" },
        { id: "notifications", icon: "ri-notification-3-line", label: "Notifications" },
        { id: "activity-history", icon: "ri-history-line", label: "Activity History" },
        { id: "profile", icon: "ri-user-3-line", label: "Profile" },
        { id: "settings", icon: "ri-settings-3-line", label: "Settings" }
      ];
    }
    return [
      { id: "dashboard", icon: "ri-dashboard-3-line", label: "My Indents" },
      { id: "notifications", icon: "ri-notification-3-line", label: "Notifications" },
      { id: "profile", icon: "ri-user-3-line", label: "Profile" }
    ];
  }

  function buildSidebar() {
    const nav = $("#sidebar-nav");
    nav.innerHTML = getNavItems().map(item => `
      <button type="button" class="nav-item" data-page="${item.id}">
        <i class="${item.icon}"></i>
        <span>${esc(item.label)}</span>${item.id==="notifications"?'<span id="sidebar-notif-badge" class="sidebar-notif-count hidden" aria-live="polite">0</span>':""}
      </button>
    `).join("");
    $$(".nav-item", nav).forEach(btn => {
      btn.onclick = () => {
        navigate(btn.dataset.page);
        $("#sidebar").classList.remove("open");
        $("#sidebar-backdrop").classList.add("hidden");
      };
    });
  }

  async function navigate(pageId) {
    clearTimeout(state.searchDebounce);
    if(!state.user)return;
    if(state.navigating){state.nextPage=pageId;return;}
    state.navigating = true;
    const navToken=state.token;
    state.activePage = pageId;
    $$("#sidebar-nav .nav-item").forEach(b => b.classList.toggle("active", b.dataset.page === pageId));
    const item = getNavItems().find(i => i.id === pageId);
    $("#page-title").textContent = item ? item.label : "Dashboard";
    const content = $("#page-content");
    const paintDelay=["daily-reports","monthly-reports","profile","settings"].includes(pageId)?null:setTimeout(()=>{if(state.token===navToken&&state.navigating&&state.activePage===pageId)content.innerHTML=`<div class="card" role="status"><div class="skeleton" style="width:40%;margin-bottom:12px;"></div><div class="skeleton" style="width:100%;height:90px;"></div></div>`;},80);

    try {
      if (state.user.role === "admin") {
        if (pageId === "dashboard") await renderAdminDashboard();
        else if (pageId === "create-indent") await renderCreateIndent();
        else if (pageId === "all-indents") await renderAllIndents();
        else if (pageId === "pending-approvals") await renderAllIndents("Pending");
        else if (pageId === "suppliers") await renderSuppliersPage();
        else if (pageId === "admin-users") await renderAdminsPage();
        else if (pageId === "daily-reports") await renderDailyReports();
        else if (pageId === "monthly-reports") await renderMonthlyReports();
        else if (pageId === "notifications") await renderNotifications();
        else if (pageId === "activity-history") await renderActivityLogs();
        else if (pageId === "profile") renderProfile();
        else if (pageId === "settings") await renderSettings();
      } else {
        if (pageId === "dashboard") await renderSupplierDashboard();
        else if (pageId === "notifications") await renderNotifications();
        else if (pageId === "profile") renderProfile();
      }
    } catch (err) {
      if(state.token!==navToken)return;
      content.innerHTML = `<div class="card empty-state"><i class="ri-error-warning-line"></i><p>${esc(err.message)}</p><button class="btn btn-primary btn-sm" onclick="location.reload()">Retry</button></div>`;
    } finally {
      clearTimeout(paintDelay);
      if(state.token===navToken){
        state.navigating=false;
        const next=state.nextPage;state.nextPage=null;
        if(next&&next!==pageId)void navigate(next);
      }
    }
  }

  // ---------- Admin Dashboard ----------
  async function renderAdminDashboard() {
    const res = await apiPost("getDashboard");
    const d = (res && res.data) || {};
    const s = d.stats || {};
    const recent = d.recentIndents || [];

    const statsList = [
      { label: "Total Indents", val: s.totalIndents || 0, icon: "ri-file-list-3-line", cls: "" },
      { label: "Today's Indents", val: s.todayIndents || 0, icon: "ri-calendar-todo-line", cls: "blue" },
      { label: "Monthly Indents", val: s.monthlyIndents || 0, icon: "ri-calendar-2-line", cls: "blue" },
      { label: "Assigned Indents", val: s.assignedIndents || 0, icon: "ri-user-received-2-line", cls: "" },
      { label: "Work in Progress", val: s.inProgress || 0, icon: "ri-loader-2-line", cls: "blue" },
      { label: "Pending Approvals", val: s.pendingApprovals || 0, icon: "ri-time-line", cls: "" },
      { label: "Approved Indents", val: s.approvedIndents || 0, icon: "ri-checkbox-circle-line", cls: "green" },
      { label: "Rejected Indents", val: s.rejectedIndents || 0, icon: "ri-close-circle-line", cls: "red" },
      { label: "Completed Indents", val: s.completedIndents || 0, icon: "ri-award-line", cls: "green" },
      { label: "Total Suppliers", val: s.totalSuppliers || 0, icon: "ri-store-2-line", cls: "" },
      { label: "Production Qty", val: s.totalQuantity || 0, icon: "ri-stack-line", cls: "blue" },
      { label: "Today's Amount", val: formatINR(s.todayAmount || 0), icon: "ri-money-rupee-circle-line", cls: "green" },
      { label: "Monthly Amount", val: formatINR(s.monthlyAmount || 0), icon: "ri-wallet-3-line", cls: "green" }
    ];

    const maxPipe = Math.max(1, s.totalIndents || 1);
    const pipe = [
      { label: "Assigned / WIP", val: (s.assignedIndents || 0) + (s.inProgress || 0) },
      { label: "Pending Approval", val: s.pendingApprovals || 0 },
      { label: "Approved", val: s.approvedIndents || 0 },
      { label: "Rejected", val: s.rejectedIndents || 0 },
      { label: "Completed", val: s.completedIndents || 0 }
    ];

    $("#page-content").innerHTML = `
      <div class="quick-actions">
        <button class="btn btn-primary" id="qa-create"><i class="ri-add-circle-line"></i> Create Indent</button>
        <button class="btn btn-outline" id="qa-approvals"><i class="ri-checkbox-multiple-line"></i> Pending Approvals</button>
        <button class="btn btn-gold-outline" id="qa-daily"><i class="ri-calendar-check-line"></i> Daily Reports</button>
        <button class="btn btn-ghost" id="qa-suppliers"><i class="ri-store-2-line"></i> Manage Suppliers</button>
      </div>

      <div class="stats-grid">
        ${statsList.map(st => `
          <div class="stat-card">
            <div>
              <div class="stat-label">${esc(st.label)}</div>
              <div class="stat-value">${esc(st.val)}</div>
            </div>
            <div class="stat-icon ${st.cls}"><i class="${st.icon}"></i></div>
          </div>
        `).join("")}
      </div>

      <div class="card">
        <div class="card-header"><h3 class="card-title"><i class="ri-flow-chart"></i> Production Pipeline</h3></div>
        <div class="bar-chart">
          ${pipe.map(p => `
            <div class="bar-row">
              <span>${esc(p.label)}</span>
              <div class="bar-track"><div class="bar-fill" style="width:${Math.round((p.val / maxPipe) * 100)}%"></div></div>
              <span class="bar-val">${p.val}</span>
            </div>
          `).join("")}
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title"><i class="ri-history-line"></i> Recent Indents</h3>
          <button class="btn btn-sm btn-ghost" id="qa-view-all">View All</button>
        </div>
        ${renderIndentsTable(recent, false)}
      </div>
    `;

    $("#qa-create").onclick = () => navigate("create-indent");
    $("#qa-approvals").onclick = () => navigate("pending-approvals");
    $("#qa-daily").onclick = () => navigate("daily-reports");
    $("#qa-suppliers").onclick = () => navigate("suppliers");
    $("#qa-view-all").onclick = () => navigate("all-indents");
    bindIndentRowEvents();
  }

  // ---------- Create Indent (Single & Bulk) ----------
  async function renderCreateIndent() {
    const supRes = await apiPost("getAssignableSuppliers");
    state.suppliers = (supRes.data || []).filter(u => u.status === "Active");
    state.bulkArticles = [];

    const cats = (CFG.SUPPLIER_CATEGORIES || []).map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("");

    $("#page-content").innerHTML = `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title"><i class="ri-file-add-line"></i> Create Production Indent</h3>
          <div style="display:flex;gap:8px;">
            <button type="button" class="btn btn-sm btn-gold-outline" id="btn-add-bulk-item"><i class="ri-add-line"></i> Add Another Article (Bulk)</button>
          </div>
        </div>

        <form id="create-indent-form" novalidate>
          <div class="form-grid" style="margin-bottom:14px;">
            <div class="form-group">
              <label>Supplier Category <span class="req">*</span></label>
              <select id="ci-category" required><option value="">-- Select Category --</option>${cats}</select>
            </div>
            <div class="form-group">
              <label>Registered Supplier <span class="req">*</span></label>
              <select id="ci-supplier" required><option value="">-- Select Supplier --</option></select><small id="ci-supplier-note" class="field-note"></small>
            </div>
          </div>

          <div id="ci-articles-container"></div>

          <div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:flex-end;margin-top:16px;">
            <button type="button" class="btn btn-ghost" id="ci-reset">Reset</button>
            <button type="submit" class="btn btn-primary" id="ci-submit"><i class="ri-send-plane-line"></i> Create Indent(s)</button>
          </div>
        </form>
      </div>
    `;

    const updateSupplierDropdown = () => {
      const cat = $("#ci-category").value;
      const filtered = state.suppliers.filter(s => !cat || s.category === cat);
      $("#ci-supplier").innerHTML = `<option value="">-- Select Supplier --</option>` +
        filtered.map(s => `<option value="${esc(s.userId)}">${esc(s.fullName||s.businessName)}${s.businessName&&s.businessName!==s.fullName?" — "+esc(s.businessName):""} (${esc(s.category)})</option>`).join("");
      $("#ci-supplier-note").textContent=filtered.length?"":(supRes.pendingCount?"No approved suppliers in this selection. Approve pending suppliers on the Suppliers page.":"No active suppliers in this selection.");
    };
    $("#ci-category").onchange = updateSupplierDropdown;
    $("#ci-supplier").onchange=()=>{const selected=state.suppliers.find(s=>s.userId===$("#ci-supplier").value);if(selected)$("#ci-category").value=selected.category;};
    updateSupplierDropdown();

    const addArticleRow = () => {
      const idx = Date.now() + Math.floor(Math.random() * 1000);
      const card = document.createElement("div");
      card.className = "bulk-item-card";
      card.dataset.idx = idx;
      card.innerHTML = `
        <div class="bulk-item-head">
          <strong>Article Item</strong>
          <button type="button" class="btn btn-sm btn-danger remove-art-btn"><i class="ri-delete-bin-line"></i> Remove</button>
        </div>
        <div class="form-grid">
          <div class="form-group col-span-2">
            <label>Article Name <span class="req">*</span></label>
            <input type="text" class="art-name" placeholder="e.g. Carved Wooden Wall Frame" required />
          </div>
          <div class="form-group col-span-2">
            <label>Reference Photo (Camera or File) <span class="req">*</span></label>
            <div class="file-upload-box">
              <input type="file" class="art-photo" accept="image/*" capture="environment" required />
              <img class="upload-preview hidden" alt="Reference preview" />
            </div>
          </div>
          <div class="form-group">
            <label>Size (L × B × H in Inches) <span class="req">*</span></label>
            <div class="form-grid-3">
              <input type="number" step="0.01" min="0.01" class="art-l" placeholder="Length" required />
              <input type="number" step="0.01" min="0.01" class="art-b" placeholder="Breadth" required />
              <input type="number" step="0.01" min="0.01" class="art-h" placeholder="Height" required />
            </div>
          </div>
          <div class="form-group">
            <label>Quantity &amp; Rate per Piece (₹) <span class="req">*</span></label>
            <div class="form-grid">
              <input type="number" step="1" min="1" class="art-qty" placeholder="Quantity" required />
              <input type="number" step="0.01" min="0" class="art-rate" placeholder="Rate / Pc" required />
            </div>
          </div>
          <div class="form-group col-span-2">
            <div class="total-highlight">
              <span>Total Amount (Auto-Calculated)</span>
              <span class="art-total">₹0.00</span>
            </div>
          </div>
          <div class="form-group col-span-2">
            <label>Production Instructions / Description</label>
            <textarea class="art-desc" placeholder="Specify finish, wood/resin/iron quality, special instructions..."></textarea>
          </div>
        </div>
      `;
      $("#ci-articles-container").appendChild(card);

      card.querySelector(".remove-art-btn").onclick = () => {
        if ($$(".bulk-item-card").length <= 1) return toast("At least one article is required.", "warning");
        card.remove();
      };

      const calcTotal = () => {
        const q = parseFloat(card.querySelector(".art-qty").value) || 0;
        const r = parseFloat(card.querySelector(".art-rate").value) || 0;
        card.querySelector(".art-total").textContent = formatINR(q * r);
      };
      card.querySelector(".art-qty").oninput = calcTotal;
      card.querySelector(".art-rate").oninput = calcTotal;

      card.querySelector(".art-photo").onchange = async (e) => {
        const file = e.target.files[0], img=card.querySelector(".upload-preview");
        const seq=String(Number(card.dataset.photoSeq||0)+1);card.dataset.photoSeq=seq;
        card.dataset.photoDataUrl="";img.classList.add("hidden");img.removeAttribute("src");
        if (!file) return;
        try {
          const dataUrl = await compressImageFile(file);
          if(!card.isConnected || card.dataset.photoSeq!==seq) return;
          card.dataset.photoDataUrl = dataUrl;
          img.src = dataUrl;
          img.classList.remove("hidden");
          img.onclick = () => openLightbox(dataUrl, "Reference Photo");
        } catch (err) { if(card.dataset.photoSeq===seq){toast(err.message, "error"); e.target.value = ""; } }
      };
    };

    addArticleRow();
    $("#btn-add-bulk-item").onclick = addArticleRow;
    $("#ci-reset").onclick = () => renderCreateIndent();

    $("#create-indent-form").onsubmit = async (e) => {
      e.preventDefault();
      if (state.isSubmitting) return;
      const supplierCategory = $("#ci-category").value;
      const supplierId = $("#ci-supplier").value;
      if (!supplierCategory || !supplierId) return toast("Please select supplier category and registered supplier.", "error");

      const cards = $$(".bulk-item-card");
      const items = [];
      for (const c of cards) {
        const articleName = c.querySelector(".art-name").value.trim();
        const length = parseFloat(c.querySelector(".art-l").value);
        const breadth = parseFloat(c.querySelector(".art-b").value);
        const height = parseFloat(c.querySelector(".art-h").value);
        const quantity = parseFloat(c.querySelector(".art-qty").value);
        const rate = parseFloat(c.querySelector(".art-rate").value);
        const instructions = c.querySelector(".art-desc").value.trim();
        const photoDataUrl = c.dataset.photoDataUrl || "";
        if (!articleName) return toast("Please Enter Article Name", "error");
        if (!photoDataUrl) return toast("Please Upload Reference Photo", "error");
        if (!(length > 0 && breadth > 0 && height > 0)) return toast("Invalid Dimensions", "error");
        if (!(Number.isInteger(quantity) && quantity > 0 && Number.isFinite(rate) && rate >= 0)) return toast("Invalid Quantity or Rate", "error");
        items.push({ articleName, length, breadth, height, quantity, rate, instructions, photoDataUrl });
      }

      state.isSubmitting = true;
      const btn = $("#ci-submit");
      btn.disabled = true;
      try {
        const action = items.length > 1 ? "createBulkIndents" : "createIndent";
        const payload = items.length > 1 ? { supplierCategory, supplierId, items } : { supplierCategory, supplierId, ...items[0] };
        const res = await apiPost(action, payload);
        if (res.success) {
          toast(res.message || "Indent Created Successfully", "success");
          await navigate("all-indents");
          if(items.length===1 && res.data?.indentId) await openIndentDetailModal(res.data.indentId);
        } else {
          toast(res.message || "Failed to create indent.", "error");
        }
      } catch (err) { toast(err.message, "error"); }
      finally { state.isSubmitting = false; btn.disabled = false; }
    };
  }

  // ---------- All Indents / Pending Approvals ----------
  // Product reference thumbnail on both admin lists and supplier cards.
  let referenceObserver=null, referenceQueue=[], referenceActive=0;
  const referencePhotoTile=(ind)=>`<button type="button" class="reference-thumb" data-ref-indent="${esc(ind.indentId)}" data-ref-file="${esc(ind.referencePhotoFileId||"")}" data-ref-title="${esc(ind.articleName||"Product")}" title="View product reference" aria-label="View reference photo for ${esc(ind.articleName)}">
    <img hidden decoding="async" alt="${esc(ind.articleName||"Product reference")}" /><span><i class="ri-image-line"></i><small>${ind.referencePhotoFileId ? "Loading" : "No photo"}</small></span>
  </button>`;
  function bindReferencePhotos() {
    if(referenceObserver) referenceObserver.disconnect();
    referenceQueue=[];
    const thumbs=$$(".reference-thumb",$("#page-content"));
    const pump=()=>{
      while(referenceActive<6 && referenceQueue.length){
        const btn=referenceQueue.shift();
        if(!btn.isConnected || !state.user || btn.dataset.loading==="true")continue;
        referenceActive++;btn.dataset.loading="true";
        const token=state.token, img=btn.querySelector("img"),placeholder=btn.querySelector("span");
        (async()=>{
          try{
            const src=await photoData({indentId:btn.dataset.refIndent,fileId:btn.dataset.refFile});
            if(!btn.isConnected || state.token!==token)return;
            if(typeof src!=="string" || !/^data:image\/(jpeg|png|webp);base64,/.test(src))throw new Error("Invalid image response");
            img.src=src;await img.decode();
            if(!btn.isConnected || state.token!==token)return;
            img.hidden=false;placeholder.hidden=true;
            btn.onclick=()=>openLightbox(img.src,btn.dataset.refTitle+" — reference photo");
          }catch(e){
            if(btn.isConnected && state.token===token){placeholder.querySelector("small").textContent="Retry"; btn.title=e.message;btn.onclick=()=>{referenceQueue.push(btn);pump();};}
          }finally{referenceActive--;btn.dataset.loading="false";pump();}
        })();
      }
    };
    const queue=btn=>{referenceQueue.push(btn);pump();};
    referenceObserver=typeof IntersectionObserver==="function"?new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting){referenceObserver.unobserve(e.target);queue(e.target);}}),{rootMargin:"100px"}):null;
    thumbs.forEach(btn=>{
      if(!btn.dataset.refFile){btn.onclick=()=>openIndentDetailModal(btn.dataset.refIndent);return;}
      btn.onclick=async()=>{
        const token=state.token;
        btn.setAttribute("aria-busy","true");
        try{const src=await photoData({indentId:btn.dataset.refIndent,fileId:btn.dataset.refFile},true);if(state.token===token&&btn.isConnected)openLightbox(src,btn.dataset.refTitle+" — reference photo");}
        catch(e){if(state.token===token&&btn.isConnected)toast(e.message,"warning");}
        finally{btn.removeAttribute("aria-busy");}
      };
      if(referenceObserver) referenceObserver.observe(btn);else queue(btn);
    });
  }
  function renderIndentsTable(list, selectable = true) {
    if (!list || !list.length) {
      return `<div class="empty-state"><i class="ri-inbox-2-line"></i><p>No indents found.</p></div>`;
    }
    return `
      <div class="table-wrap" tabindex="0" role="region" aria-label="Scrollable table">
        <table>
          <thead>
            <tr>
              ${selectable ? `<th><input type="checkbox" id="chk-select-all" aria-label="Select all" /></th>` : ""}
              <th>Indent ID</th>
              <th>Article</th>
              <th>Supplier</th>
              <th>Size (In)</th>
              <th>Qty</th>
              <th>Amount</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${list.map(ind => `
              <tr>
                ${selectable ? `<td><input type="checkbox" class="row-chk" data-id="${esc(ind.indentId)}" ${state.selectedIndentIds.has(ind.indentId) ? "checked" : ""} /></td>` : ""}
                <td><strong>${esc(ind.indentId)}</strong><br><small style="color:var(--text-muted)">${formatDate(ind.createdAt)}</small></td>
                <td><div class="article-reference-cell">${referencePhotoTile(ind)}<strong>${esc(ind.articleName)}</strong></div></td>
                <td>${esc(ind.supplierBusinessName || ind.supplierName)}<br><small style="color:var(--text-muted)">${esc(ind.supplierCategory)}</small></td>
                <td>${esc(ind.length)}×${esc(ind.breadth)}×${esc(ind.height)}</td>
                <td>${esc(ind.quantity)}</td>
                <td><strong>${formatINR(ind.totalAmount)}</strong></td>
                <td><span class="status-badge ${statusClass(ind.status)}">${esc(ind.status)}</span></td>
                <td>
                  <div class="actions-cell">
                    <button class="btn btn-sm btn-outline act-view" data-id="${esc(ind.indentId)}" title="View Details"><i class="ri-eye-line"></i></button>
                    <button class="btn btn-sm btn-ghost act-print" data-id="${esc(ind.indentId)}" title="Print / PDF"><i class="ri-printer-line"></i></button>
                    ${state.user.role === "admin" ? `<button class="btn btn-sm btn-danger act-remove" data-id="${esc(ind.indentId)}" title="Remove"><i class="ri-delete-bin-line"></i></button>` : ""}
                  </div>
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>`;
  }

  async function renderAllIndents(presetFilter = "") {
    const res = await apiPost("getIndents", { includeRemoved: false });
    state.indents = res.data || [];
    state.selectedIndentIds.clear();

    const applyFilter = () => {
      const q = ($("#f-search")?.value || "").toLowerCase();
      const st = $("#f-status")?.value || "";
      const cat = $("#f-cat")?.value || "";
      const filtered = state.indents.filter(i => {
        if (st === "Pending" && !["Pending Admin Approval","Submitted for Approval","Painting Approval Pending","Final Approval Pending"].includes(i.status)) return false;
        if (st && st !== "Pending" && i.status !== st) return false;
        if (cat && i.supplierCategory !== cat) return false;
        if (q && !(String(i.indentId).toLowerCase().includes(q) || String(i.articleName).toLowerCase().includes(q) || String(i.supplierBusinessName).toLowerCase().includes(q))) return false;
        return true;
      });
      $("#indents-table-host").innerHTML = renderIndentsTable(filtered, true);
      bindIndentRowEvents();
    };

    $("#page-content").innerHTML = `
      <div class="card">
        <div class="toolbar">
          <input type="text" id="f-search" placeholder="Search ID, article, supplier..." />
          <select id="f-cat"><option value="">All Categories</option>${(CFG.SUPPLIER_CATEGORIES || []).map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}</select>
          <select id="f-status">
            <option value="">All Statuses</option>
            <option value="Pending" ${presetFilter === "Pending" ? "selected" : ""}>All Pending Approvals</option>
            ${(CFG.WORKFLOW_STATUSES || []).filter(s => s !== "Removed").map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join("")}
          </select>
        </div>
        <div class="toolbar">
          <button class="btn btn-sm btn-ghost" id="btn-sel-clear">Clear Selection</button>
          <button class="btn btn-sm btn-outline" id="btn-bulk-print"><i class="ri-printer-line"></i> Bulk Print / PDF</button>
          <button class="btn btn-sm btn-danger" id="btn-bulk-remove"><i class="ri-delete-bin-line"></i> Bulk Remove</button>
        </div>
        <div id="indents-table-host"></div>
      </div>`;

    $("#f-search").oninput = () => { clearTimeout(state.searchDebounce); state.searchDebounce = setTimeout(applyFilter, 120); };
    $("#f-cat").onchange = applyFilter;
    $("#f-status").onchange = applyFilter;
    $("#btn-sel-clear").onclick = () => { state.selectedIndentIds.clear(); applyFilter(); };
    $("#btn-bulk-print").onclick = () => {
      const ids = Array.from(state.selectedIndentIds);
      const list = state.indents.filter(i => ids.includes(i.indentId));
      if (!list.length) return toast("No indents selected.", "warning");
      printIndentBills(list);
    };
    $("#btn-bulk-remove").onclick = () => {
      const ids = Array.from(state.selectedIndentIds);
      if (!ids.length) return toast("Select at least one indent to remove.", "warning");
      confirmDialog(`Are you sure you want to remove ${ids.length} selected indent(s)?`, async () => {
        let removed = 0;
        for (const id of ids) { const r = await apiPost("removeIndent", { indentId: id }); if(r.success) removed++; else toast(r.message,"warning"); }
        toast(removed+" of "+ids.length+" indents removed.", removed===ids.length?"success":"warning");
        renderAllIndents(presetFilter);
      }, "Remove", true);
    };
    applyFilter();
  }

  function bindIndentRowEvents() {
    bindReferencePhotos();
    const selAll = $("#chk-select-all");
    if (selAll) {
      selAll.onchange = () => {
        $$(".row-chk").forEach(cb => {
          cb.checked = selAll.checked;
          if (cb.checked) state.selectedIndentIds.add(cb.dataset.id);
          else state.selectedIndentIds.delete(cb.dataset.id);
        });
      };
    }
    $$(".row-chk").forEach(cb => {
      cb.onchange = () => {
        if (cb.checked) state.selectedIndentIds.add(cb.dataset.id);
        else state.selectedIndentIds.delete(cb.dataset.id);
      };
    });
    $$(".act-view").forEach(b => b.onclick = () => openIndentDetailModal(b.dataset.id));
    $$(".act-print").forEach(b => b.onclick = async () => {
      const res = await apiPost("getIndentDetails", { indentId: b.dataset.id, photoMode:"ids" });
      if (res.success && res.data) printIndentBills([res.data.indent]);
    });
    $$(".act-remove").forEach(b => b.onclick = () => {
      confirmDialog("Are you sure you want to remove this indent?", async () => {
        const res = await apiPost("removeIndent", { indentId: b.dataset.id });
        if (res.success) { toast("Indent removed.", "success"); navigate(state.activePage); }
        else toast(res.message, "error");
      }, "Remove", true);
    });
  }

  async function openIndentDetailModal(indentId) {
    const token=state.token;
    openModal("Indent "+indentId,'<div class="empty-state" id="indent-detail-loading" role="status">Loading indent…</div>','',true);
    const loading=$("#indent-detail-loading");
    let res;
    try{res=await apiPost("getIndentDetails",{indentId,photoMode:"ids"});}
    catch(e){if(state.token===token&&loading?.isConnected){loading.textContent=e.message;}return;}
    if(state.token!==token||!loading?.isConnected)return;
    if(!res.success||!res.data){loading.textContent=res.message||"Unable to load indent.";return;}
    const ind = res.data.indent;
    const subs = res.data.submissions || [];
    const reviewable = ["Pending Admin Approval","Submitted for Approval","Painting Approval Pending","Final Approval Pending"].includes(ind.status);
    const forwardable = ind.status === "Approved" && ind.supplierCategory !== "Packer";
    // Render every photo slot, even when the database has no saved file.
    // Never use a private Google Drive link directly as an image src.
    const embeddedPhotos=new Map();
    const photoButton = (id,label,src="") => {
      if(id && typeof src==="string" && /^data:image\/(jpeg|png|webp);base64,/.test(src)) embeddedPhotos.set(String(id),src);
      return `<figure class="production-photo">
      <button type="button" class="private-photo photo-preview-button" data-file="${esc(id||"")}" data-label="${esc(label)}" ${id ? "" : "disabled"}>
        <img decoding="async" alt="${esc(label)}" hidden />
        <span class="photo-placeholder"><i class="ri-image-line" aria-hidden="true"></i><span>${id ? "Loading photo..." : "No photo saved"}</span></span>
      </button>
      <figcaption>${esc(label)}</figcaption>
    </figure>`;
    };

    const subsHtml = subs.length ? subs.map(s => `
      <div class="bulk-item-card" style="margin-top:10px;">
        <strong>Stage: ${esc(s.stage || "Production")}</strong> — <span class="status-badge ${statusClass(s.reviewStatus)}">${esc(s.reviewStatus || "Pending")}</span>
        <p style="font-size:12px;margin:4px 0;">Actual Size: ${esc(s.actualLength || "-")}×${esc(s.actualBreadth || "-")}×${esc(s.actualHeight || "-")} In | ${esc(s.description || "")}</p>
        ${s.rejectionReason ? `<p style="color:var(--danger);font-size:12px;"><strong>Rejection Reason:</strong> ${esc(s.rejectionReason)}</p>` : ""}
        <div class="photo-grid-4">
          ${["front","back","left","right"].map(k => photoButton(s[k+"PhotoFileId"],k.charAt(0).toUpperCase()+k.slice(1)+" view",s[k+"Photo"])).join("")}
        </div>
      </div>`).join("") : `<p style="color:var(--text-muted);font-size:12.5px;">No submissions yet.</p>`;

    const body = `
      <div class="form-grid">
        <div><strong>Indent ID:</strong> ${esc(ind.indentId)}<br><strong>Status:</strong> <span class="status-badge ${statusClass(ind.status)}">${esc(ind.status)}</span></div>
        <div><strong>Created:</strong> ${formatDate(ind.createdAt)}<br><strong>By Admin:</strong> ${esc(ind.adminName)}</div>
        <div><strong>Article:</strong> ${esc(ind.articleName)}<br><strong>Size:</strong> ${esc(ind.length)}×${esc(ind.breadth)}×${esc(ind.height)} In</div>
        <div><strong>Qty:</strong> ${esc(ind.quantity)} | <strong>Rate:</strong> ${formatINR(ind.rate)}<br><strong>Total:</strong> ${formatINR(ind.totalAmount)}</div>
        <div class="col-span-2"><strong>Supplier:</strong> ${esc(ind.supplierBusinessName || ind.supplierName)} (${esc(ind.supplierCategory)})</div>
        <div class="col-span-2"><strong>Instructions:</strong> ${esc(ind.instructions || "-")}</div>
        <div class="col-span-2 reference-photo-wrap">${photoButton(ind.referencePhotoFileId,"Reference product photo",ind.referencePhoto)}
          ${state.user.role==="admin" ? `<div id="restore-reference" style="margin-top:8px" ${ind.referencePhotoFileId ? "hidden" : ""}><button class="btn btn-sm btn-outline" type="button" id="restore-reference-btn"><i class="ri-upload-2-line"></i> Restore product photo</button><input type="file" id="restore-reference-file" accept="image/png,image/jpeg,image/webp" hidden><small style="display:block;margin-top:5px;color:var(--text-muted);">Upload the original reference image if it is missing.</small></div>` : ""}
        </div>
      </div>
      <hr style="border:none;border-top:1px solid var(--border);margin:14px 0;" />
      <h4>Production Submissions &amp; Photos</h4>
      ${subsHtml}
    `;

    const isAdmin = state.user.role === "admin";
    const footer = isAdmin ? `
      <button class="btn btn-sm btn-ghost" id="md-print"><i class="ri-printer-line"></i> PDF / Print</button>
      <button class="btn btn-sm btn-success" id="md-whatsapp"><i class="ri-whatsapp-line"></i> Share on WhatsApp</button>
      <button class="btn btn-sm btn-warning" id="md-reject"><i class="ri-close-circle-line"></i> Reject / Return</button>
      <button class="btn btn-sm btn-success" id="md-approve"><i class="ri-checkbox-circle-line"></i> Approve</button>
      <button class="btn btn-sm btn-primary" id="md-forward"><i class="ri-share-forward-line"></i> Assign Next</button>
    ` : `<button class="btn btn-sm btn-outline" id="md-print"><i class="ri-printer-line"></i> PDF / Print</button><button class="btn btn-sm btn-ghost" onclick="document.getElementById('modal-close-btn').click()">Close</button>`;

    openModal(`Indent ${ind.indentId}`, body, footer, true);
    $("#md-print").onclick=()=>printIndentBills([ind]);
    // Load visible references and submissions in a small queue; avoid many
    // simultaneous Apps Script requests and preserve authorized Drive access.
    const photoButtons=$$(".private-photo",$("#modal-body")).filter(btn=>btn.dataset.file);
    const loadPhoto=async(btn)=>{
      if(!btn.isConnected || !state.user) return;
      const placeholder=btn.querySelector(".photo-placeholder"), status=placeholder.querySelector("span"), img=btn.querySelector("img");
      if(btn.dataset.loading==="true") return;
      btn.dataset.loading="true"; btn.disabled=true;
      placeholder.hidden=false; img.hidden=true; status.textContent="Loading photo...";
      try {
        let src=embeddedPhotos.get(btn.dataset.file);
        if(!src) src=await photoData({indentId:ind.indentId,fileId:btn.dataset.file},true);
        if(!btn.isConnected || !state.user) return;
        if(typeof src!=="string" || !/^data:image\/(jpeg|png|webp);base64,/.test(src)) throw new Error("Invalid photo response");
        img.src=src;
        await img.decode();
        if(!btn.isConnected || !state.user) return;
        img.hidden=false; placeholder.hidden=true; btn.title="Click to enlarge";
        if(btn.dataset.label==="Reference product photo" && $("#restore-reference")) $("#restore-reference").hidden=true;
        btn.onclick=()=>openLightbox(img.src,btn.dataset.label);
      } catch(err) {
        if(!btn.isConnected || !state.user) return;
        status.textContent="Photo unavailable — retry";
        if(btn.dataset.label==="Reference product photo" && $("#restore-reference")) $("#restore-reference").hidden=false;
        btn.title=err.message;
        btn.onclick=()=>loadPhoto(btn);
      } finally {btn.dataset.loading="false";btn.disabled=false;}
    };
    let nextPhoto=0;
    const worker=async()=>{while(nextPhoto<photoButtons.length){const btn=photoButtons[nextPhoto++];if(!btn.isConnected)break;await loadPhoto(btn);}};
    void Promise.all(Array.from({length:Math.min(5,photoButtons.length)},()=>worker()));

    if (isAdmin) {
      const input=$("#restore-reference-file"),restore=$("#restore-reference-btn");
      if(input && restore) {
        restore.onclick=()=>input.click();
        input.onchange=async()=>{
          const file=input.files[0]; if(!file)return;
          if(!window.confirm("Restore the original product reference photo for "+ind.indentId+"? This does not change approval status.")){input.value="";return;}
          restore.disabled=true;restore.textContent="Uploading...";
          try {
            const photoDataUrl=await compressImageFile(file);
            const result=await apiPost("restoreReferencePhoto",{indentId:ind.indentId,photoDataUrl});
            if(!result.success) throw new Error(result.message);
            toast(result.message);await openIndentDetailModal(ind.indentId);
          } catch(e){toast(e.message,"error");} finally {if(restore.isConnected){restore.disabled=false;restore.textContent="Restore product photo";input.value="";}}
        };
      }
      $("#md-approve").hidden = !reviewable; $("#md-reject").hidden = !reviewable; $("#md-forward").hidden = !forwardable;
      $("#md-whatsapp").onclick=()=>shareIndentWhatsApp(ind,$("#md-whatsapp"));
      $("#md-approve").onclick = () => confirmDialog("Are you sure you want to approve this indent?", async () => {
        const r = await apiPost("approveSubmission", { indentId: ind.indentId });
        if (r.success) { toast("Indent Approved Successfully", "success"); closeModal(); navigate(state.activePage); }
        else toast(r.message, "error");
      }, "Approve");
      $("#md-reject").onclick = () => {
        openModal("Reject / Return for Correction", `<div class="form-group"><label>Reason <span class="req">*</span></label><textarea id="rej-reason" placeholder="Explain what needs correction..."></textarea></div>`,
          `<button class="btn btn-ghost" onclick="document.getElementById('modal-close-btn').click()">Cancel</button><button class="btn btn-danger" id="rej-confirm">Submit Rejection</button>`);
        $("#rej-confirm").onclick = async () => {
          const reason = $("#rej-reason").value.trim();
          if (!reason) return toast("Rejection reason is required.", "error");
          const r = await apiPost("rejectSubmission", { indentId: ind.indentId, reason });
          if (r.success) { toast("Indent returned to supplier.", "warning"); closeModal(); navigate(state.activePage); }
          else toast(r.message, "error");
        };
      };
      $("#md-forward").onclick = async () => {
        const sr = await apiPost("getAssignableSuppliers");
        const opts = (sr.data || []).filter(u => u.status === "Active" && (ind.supplierCategory === "Painter" ? u.category === "Packer" : ["Painter","Packer"].includes(u.category))).map(u => `<option value="${esc(u.userId)}">${esc(u.businessName || u.fullName)} (${esc(u.category)})</option>`).join("");
        openModal("Assign Next Supplier / Stage",
          `<div class="form-group"><label>Select Next Supplier</label><select id="nx-sup">${opts}</select></div>
`,
          `<button class="btn btn-ghost" onclick="document.getElementById('modal-close-btn').click()">Cancel</button><button class="btn btn-primary" id="nx-go">Assign</button>`);
        $("#nx-go").onclick = async () => {
          const r = await apiPost("assignNextSupplier", { indentId: ind.indentId, nextSupplierId: $("#nx-sup").value, nextStage: (sr.data || []).find(u=>u.userId === $("#nx-sup").value)?.category || "" });
          if (r.success) { toast("Indent Forwarded Successfully", "success"); closeModal(); navigate(state.activePage); }
          else toast(r.message, "error");
        };
      };
    }
  }

  // ---------- Supplier / Painter / Packer Dashboard ----------
  async function renderSupplierDashboard() {
    const res = await apiPost("getIndents", {});
    const list = res.data || [];
    const cat = state.user.category || "";
    const isPainter = cat === "Painter";
    const isPacker = cat === "Packer";

    $("#page-content").innerHTML = `
      <div class="card">
        <div class="card-header"><h3 class="card-title"><i class="ri-task-line"></i> Assigned ${esc(cat)} Work (${list.length})</h3></div>
        ${list.length ? list.map(ind => `
          <div class="bulk-item-card">
            <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
              <div class="article-reference-cell">${referencePhotoTile(ind)}<div><strong>${esc(ind.articleName)}</strong><br><small>${esc(ind.indentId)}</small></div></div>
              <span class="status-badge ${statusClass(ind.status)}">${esc(ind.status)}</span>
            </div>
            <p style="font-size:12.5px;margin:4px 0;">Required Size: <strong>${esc(ind.length)}×${esc(ind.breadth)}×${esc(ind.height)} In</strong> | Qty: <strong>${esc(ind.quantity)}</strong> | Assigned: ${formatDate(ind.createdAt)}</p>
            <p style="font-size:12.5px;color:var(--text-muted);margin:4px 0;">Instructions: ${esc(ind.instructions || "-")}</p>
            ${ind.rejectionReason ? `<p style="color:var(--danger);font-size:12.5px;font-weight:600;">Correction Needed: ${esc(ind.rejectionReason)}</p>` : ""}
            <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;">
              <button class="btn btn-sm btn-outline act-view" data-id="${esc(ind.indentId)}"><i class="ri-eye-line"></i> View Details</button>
              ${["Assigned","Painter Assigned","Packing Assigned"].includes(ind.status) ? `<button class="btn btn-sm btn-outline act-start-work" data-id="${esc(ind.indentId)}">Start Work</button>` : ""}
              ${["Assigned","Work in Progress","Correction Required","Rejected","Painter Assigned","Painting in Progress","Packing Assigned","Packing in Progress"].includes(ind.status) ? `<button class="btn btn-sm btn-primary act-submit-work" data-id="${esc(ind.indentId)}" data-painter="${isPainter}" data-packer="${isPacker}"><i class="ri-camera-line"></i> Submit Completed Work</button>` : ""}
            </div>
          </div>
        `).join("") : `<div class="empty-state"><i class="ri-inbox-line"></i><p>No indents currently assigned to you.</p></div>`}
      </div>`;

    bindReferencePhotos();
    $$(".act-view").forEach(b => b.onclick = () => openIndentDetailModal(b.dataset.id));
    $$(".act-start-work").forEach(b => b.onclick = async () => {
      b.disabled=true;
      try { const r=await apiPost("startWork",{indentId:b.dataset.id}); if(!r.success) throw new Error(r.message); toast(r.message); await renderSupplierDashboard(); }
      catch(e) {toast(e.message,"error");} finally {b.disabled=false;}
    });
    $$(".act-submit-work").forEach(b => b.onclick = () => openSupplierSubmitModal(b.dataset.id, b.dataset.painter === "true", b.dataset.packer === "true",list.find(i=>i.indentId===b.dataset.id)));
  }

  function openSupplierSubmitModal(indentId, isPainter, isPacker, indent) {
    const photos = { front: "", back: "", left: "", right: "" };
    const body = `
      <form id="sup-submit-form" novalidate>
        <div class="work-reference"><strong>Original product reference — ${esc(indent?.articleName||indentId)}</strong><button type="button" class="work-reference-photo" id="ss-ref"><img id="ss-ref-img" alt="Original product reference" hidden><span id="ss-ref-status">Loading product reference...</span></button></div>
        ${(!isPainter && !isPacker) ? `
          <div class="form-group">
            <label>Actual Size (L × B × H in Inches) <span class="req">*</span></label>
            <div class="form-grid-3">
              <input type="number" step="0.01" min="0.01" id="ss-l" placeholder="Actual L" required />
              <input type="number" step="0.01" min="0.01" id="ss-b" placeholder="Actual B" required />
              <input type="number" step="0.01" min="0.01" id="ss-h" placeholder="Actual H" required />
            </div>
          </div>` : ""}
        <label style="display:block;font-size:12.5px;font-weight:600;margin-bottom:6px;">Upload All Four Mandatory Photos <span class="req">*</span></label>
        <div class="photo-grid-4">
          ${["front", "back", "left", "right"].map(k => `
            <div class="photo-slot">
              <strong style="font-size:12px;text-transform:capitalize;">${k} View *</strong>
              <input type="file" class="ss-photo" data-key="${k}" accept="image/*" capture="environment" style="margin-top:6px;font-size:11.5px;" required />
              <img class="upload-preview hidden" id="prev-${k}" alt="${k} view" />
            </div>`).join("")}
        </div>
        <div class="form-group" style="margin-top:12px;">
          <label>${isPacker ? "Packing Description" : "Work Description"} ${(isPainter || isPacker) ? `<span class="req">*</span>` : "(Optional)"}</label>
          <textarea id="ss-desc" placeholder="Enter work notes..."></textarea>
        </div>
      </form>`;

    openModal(`Submit Work – ${indentId}`, body,
      `<button class="btn btn-ghost" onclick="document.getElementById('modal-close-btn').click()">Cancel</button>
       <button class="btn btn-primary" id="ss-send"><i class="ri-upload-cloud-2-line"></i> Submit for Admin Approval</button>`, true);

    const ref=$("#ss-ref"),refImg=$("#ss-ref-img"),refStatus=$("#ss-ref-status");
    const loadReference=async()=>{
      if(!indent?.referencePhotoFileId){refStatus.textContent="No reference photo saved";return;}
      refStatus.textContent="Loading product reference...";
      try{
        const src=await photoData({indentId,fileId:indent.referencePhotoFileId});
        if(!ref.isConnected)return;
        refImg.src=src;await refImg.decode();
        if(!ref.isConnected)return;
        refImg.hidden=false;refStatus.hidden=true;
        ref.onclick=()=>openLightbox(refImg.src,"Original product reference");
      }catch(e){if(ref.isConnected){refStatus.textContent="Photo unavailable — click to retry";ref.onclick=loadReference;}}
    };
    void loadReference();
    $$(".ss-photo").forEach(inp => {
      inp.onchange = async (e) => {
        const file = e.target.files[0], key=inp.dataset.key, img=$(`#prev-${key}`);
        const seq=String(Number(inp.dataset.seq||0)+1);inp.dataset.seq=seq;
        photos[key]=""; img.classList.add("hidden");img.removeAttribute("src");
        if (!file) return;
        try {
          const dataUrl = await compressImageFile(file);
          if(!inp.isConnected || inp.dataset.seq!==seq)return;
          photos[key] = dataUrl;
          img.src = dataUrl; img.classList.remove("hidden");
          img.onclick=()=>openLightbox(dataUrl,key+" view");
        } catch (err) { if(inp.dataset.seq===seq){toast(err.message, "error");inp.value="";} }
      };
    });

    $("#ss-send").onclick = async () => {
      if (!photos.front || !photos.back || !photos.left || !photos.right) return toast("Please Upload All Four Photos", "error");
      const description = $("#ss-desc").value.trim();
      if ((isPainter || isPacker) && !description) return toast("Work description is required.", "error");
      const payload = {
        indentId,
        frontPhoto: photos.front, backPhoto: photos.back, leftPhoto: photos.left, rightPhoto: photos.right,
        description,
        actualLength: (!isPainter && !isPacker) ? parseFloat($("#ss-l").value) : "",
        actualBreadth: (!isPainter && !isPacker) ? parseFloat($("#ss-b").value) : "",
        actualHeight: (!isPainter && !isPacker) ? parseFloat($("#ss-h").value) : ""
      };
      if (!isPainter && !isPacker && ![payload.actualLength,payload.actualBreadth,payload.actualHeight].every(v=>Number.isFinite(v)&&v>0)) return toast("Enter valid actual dimensions.","error");
      const btn = $("#ss-send"); btn.disabled = true;
      try {
        const res = await apiPost("submitFourPhotos", payload);
        if (res.success) { toast("Four photos submitted successfully", "success"); closeModal(); await renderSupplierDashboard(); await openIndentDetailModal(indentId); }
        else toast(res.message, "error");
      } catch (err) { toast(err.message, "error"); }
      finally { btn.disabled = false; }
    };
  }

  // ---------- Users Management (Suppliers & Admins) ----------
  async function renderUsersPage(role) {
    const res = await apiPost("getUsers", { role });
    const list = res.data || [];
    $("#page-content").innerHTML = `
      <div class="card">
        <div class="card-header"><h3 class="card-title"><i class="ri-team-line"></i> ${role === "admin" ? "Admin Users" : "Registered Suppliers"} (${list.length})</h3></div>
        <div class="toolbar"><input id="user-search" placeholder="Search name, email, category..." /><select id="user-status-filter"><option value="">All statuses</option><option>Pending</option><option>Active</option><option>Disabled</option></select></div>
        <div class="table-wrap" tabindex="0" role="region" aria-label="Scrollable table">
          <table>
            <thead><tr><th>Name</th><th>Email</th><th>${role === "admin" ? "Designation" : "Category"}</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              ${list.map(u => `
                <tr data-user-status="${esc(u.status)}">
                  <td><strong>${esc(u.fullName)}</strong>${u.businessName ? `<br><small>${esc(u.businessName)}</small>` : ""}</td>
                  <td>${esc(u.email)}</td>
                  <td>${esc(role === "admin" ? u.designation : u.category)}</td>
                  <td><span class="status-badge ${u.status === "Active" ? "st-green" : u.status === "Pending" ? "st-amber" : "st-red"}">${esc(u.status)}</span></td>
                  <td class="actions-cell">
                    ${role==="supplier"?`<button class="btn btn-sm btn-outline u-whatsapp" data-id="${esc(u.userId)}"><i class="ri-whatsapp-line"></i> WhatsApp</button>`:""}
                    ${u.status !== "Active" ? `<button class="btn btn-sm btn-success u-approve" data-id="${esc(u.userId)}">Approve</button>` : ""}
                    ${u.status === "Active" && u.userId !== state.user.userId ? `<button class="btn btn-sm btn-danger u-disable" data-id="${esc(u.userId)}">Deactivate</button>` : ""}
                  </td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>`;

    const filterUsers=()=>{const q=$("#user-search").value.toLowerCase(),st=$("#user-status-filter").value;$$("tr[data-user-status]").forEach(tr=>tr.hidden=!(tr.textContent.toLowerCase().includes(q)&&(!st||tr.dataset.userStatus===st)));};
    $("#user-search").oninput=filterUsers;$("#user-status-filter").onchange=filterUsers;
    $$(".u-whatsapp").forEach(b=>b.onclick=()=>{const u=list.find(x=>x.userId===b.dataset.id);if(u)openManualWhatsAppShare(u,supplierWhatsAppMessage(u));});
    $$(".u-approve").forEach(b => b.onclick = async () => {
      const r = await apiPost("approveAccount", { userId: b.dataset.id });
      if (r.success) { toast("Account approved.", "success"); renderUsersPage(role); } else toast(r.message, "error");
    });
    $$(".u-disable").forEach(b => b.onclick = () => confirmDialog("Deactivate this account?", async () => {
      const r = await apiPost("deactivateAccount", { userId: b.dataset.id });
      if (r.success) { toast("Account deactivated.", "warning"); renderUsersPage(role); } else toast(r.message, "error");
    }, "Deactivate", true));
  }
  const renderSuppliersPage = () => renderUsersPage("supplier");
  const renderAdminsPage = () => renderUsersPage("admin");

  // ---------- Manual WhatsApp sharing (no API, no automatic send) ----------
  function whatsappNumber(value){
    const raw=String(value||"").trim();
    if(!raw||!/^[+0-9 ()-]+$/.test(raw))return "";
    let digits=raw.replace(/\D/g,"");
    if(raw.startsWith("00"))digits=digits.slice(2);
    else if(!raw.startsWith("+")&&/^0[6-9]\d{9}$/.test(digits))digits="91"+digits.slice(1);
    else if(!raw.startsWith("+")&&digits.length===10){if(!/^[6-9]\d{9}$/.test(digits))return "";digits="91"+digits;}
    if(/^91\d{10}$/.test(digits)&&!/^91[6-9]\d{9}$/.test(digits))return "";
    return /^[1-9]\d{7,14}$/.test(digits)?digits:"";
  }
  function whatsappChatUrl(number,message){
    if(!/^[1-9]\d{7,14}$/.test(number))return "";
    return "https://wa.me/"+number+"?text="+encodeURIComponent(message);
  }
  async function getWhatsAppSupplier(userId){
    const r=await apiPost("getUsers",{role:"supplier"});
    const supplier=(r.data||[]).find(u=>u.userId===userId&&u.role==="supplier");
    if(!supplier)throw new Error("Supplier account not found.");
    return supplier;
  }
  function openManualWhatsAppShare(supplier,message,attachment=null){
    if(state.user?.role!=="admin")return;
    const token=state.token,number=whatsappNumber(supplier.whatsapp||supplier.mobile),
      name=supplier.fullName||supplier.name||supplier.businessName||"Supplier",
      consent=String(supplier.whatsappConsent).toLowerCase()==="true";
    let file=null,native=false,nativeText=false;
    const isPdf=attachment?.blob?.type==="application/pdf";
    const fileLabel=isPdf?"PDF":"file";
    if(attachment){try{
      file=new File([attachment.blob],attachment.name,{type:attachment.blob.type});
      native=typeof navigator.share==="function"&&typeof navigator.canShare==="function"&&navigator.canShare({files:[file]});
      nativeText=native&&navigator.canShare({files:[file],text:message});
    }catch{}}
    openModal(attachment?"Share message & "+fileLabel+" on WhatsApp":"Share message on WhatsApp",
      `<div class="form-group"><label>Recipient</label><strong>${esc(name)}</strong><br><small>${number?"+"+esc(number):"No valid registered WhatsApp number"}</small></div>
      <div class="form-group"><label for="wa-message">Message</label><textarea id="wa-message" rows="7" style="width:100%;">${esc(message)}</textarea></div>
      ${attachment?`<div class="bulk-item-card"><strong><i class="ri-file-download-line"></i> ${esc(attachment.name)}</strong> · ${Math.max(1,Math.ceil(attachment.blob.size/1024))} KB
      <p style="margin:8px 0 0;">${native?nativeText?"Use Share message &amp; file. Choose WhatsApp, verify the recipient and check the message/caption before sending. If the message is missing, use Copy message.":"Your browser can share the file. Copy the message first, then choose WhatsApp and paste it as the caption or message.":"Download the file and copy the message. Open WhatsApp separately, attach the downloaded file, paste the message and press Send."}</p>
      ${native?'<p class="report-note" style="margin-bottom:0;">If WhatsApp is not available in the share menu, download the file and copy the message, then open WhatsApp separately.</p>':""}
      </div>`:""}
      ${!consent?`<label class="checkbox-row" style="margin:12px 0;"><input id="wa-consent" type="checkbox"><span>I confirm this supplier has agreed to receive WhatsApp updates.</span></label>`:""}
      <p class="report-note" id="wa-share-status" role="status">Nothing is sent automatically. Check the recipient and press Send in WhatsApp.</p>`,
      `<button type="button" class="btn btn-ghost" id="wa-copy">Copy message</button>
      ${attachment?`<button type="button" class="btn btn-outline" id="wa-download"><i class="ri-download-line"></i> Download ${fileLabel}</button>`:""}
      ${!attachment?`<a class="btn btn-success" id="wa-chat" target="_blank" rel="noopener noreferrer"><i class="ri-whatsapp-line"></i> Open WhatsApp chat</a>`:""}
      ${native?`<button type="button" class="btn btn-success" id="wa-native"><i class="ri-share-line"></i> ${nativeText?"Share message &amp; "+fileLabel:"Share "+fileLabel}</button>`:""}`);
    const msg=$("#wa-message"),status=$("#wa-share-status"),chat=$("#wa-chat"),nativeBtn=$("#wa-native"),download=$("#wa-download"),copy=$("#wa-copy");
    const allowed=()=>state.token===token&&state.user?.role==="admin"&&(consent||$("#wa-consent")?.checked);
    const update=()=>{
      const ready=allowed()&&Boolean(number)&&Boolean(msg.value.trim());
      if(chat){
        if(ready){chat.href=whatsappChatUrl(number,msg.value);chat.removeAttribute("aria-disabled");}
        else{chat.removeAttribute("href");chat.setAttribute("aria-disabled","true");}
      }
      if(nativeBtn)nativeBtn.disabled=!ready;
      if(download)download.disabled=!allowed();
      copy.disabled=!allowed();
    };
    msg.oninput=update;if($("#wa-consent"))$("#wa-consent").onchange=update;update();
    if(chat)chat.onclick=e=>{
      update();
      if(!chat.hasAttribute("href")){e.preventDefault();status.textContent="Confirm permission and check the supplier's registered WhatsApp number.";}
    };
    copy.onclick=async()=>{if(!allowed())return;try{await navigator.clipboard.writeText(msg.value);status.textContent="Message copied. Paste it in the selected supplier's chat or file caption.";}catch{msg.focus();msg.select();status.textContent="Message selected. Copy it manually."; }};
    if(download)download.onclick=()=>{if(!allowed())return;downloadPdfBlob(attachment.blob,attachment.name);status.textContent="Download started: "+attachment.name+". Attach it in the supplier chat.";};
    if(nativeBtn)nativeBtn.onclick=async()=>{
      if(!allowed()||!number||!msg.value.trim())return;
      try{
        // Fresh user click. Share actual File, never a text-only share fallback.
        const withText={files:[file],text:msg.value},fileOnly={files:[file]};
        const data=navigator.canShare(withText)?withText:navigator.canShare(fileOnly)?fileOnly:null;
        if(!data)throw new Error("File sharing not supported.");
        await navigator.share(data);
        if(status.isConnected)status.textContent="File handed to your device. Confirm the "+fileLabel+" and message in WhatsApp; if the message is missing, copy and paste it.";
      }catch(e){if(status.isConnected)status.textContent=e?.name==="AbortError"?"Sharing canceled. Nothing was marked sent.":"File sharing unavailable. Download the file, copy the message, and open WhatsApp separately to send them.";}
    };
  }
  function supplierWhatsAppMessage(u){
    const status=u.status==="Active"?"Your supplier account has been approved. You can now sign in to the Vraj Creation supplier dashboard.":u.status==="Pending"?"Your supplier registration has been received and is awaiting admin approval.":"Your supplier account status is "+String(u.status||"updated")+". Please contact Vraj Creation if you have questions.";
    return "*VRAJ CREATION*\n\nDear "+(u.fullName||"Supplier")+",\n\n"+status+"\n\nRegards,\nVraj Creation Team";
  }
  function indentWhatsAppMessage(ind,u){
    return "*VRAJ CREATION*\n\nDear "+(u.fullName||ind.supplierName||"Supplier")+",\n\nProduction indent update\nIndent: "+ind.indentId+"\nArticle: "+ind.articleName+"\nStatus: "+ind.status+"\nSize: "+[ind.length,ind.breadth,ind.height].join(" × ")+" in\nQuantity: "+ind.quantity+"\nRate: "+formatINR(ind.rate)+" / Pc\nAmount: "+formatINR(ind.totalAmount)+(ind.instructions?"\nInstructions: "+ind.instructions:"")+(ind.rejectionReason?"\nRejection reason: "+ind.rejectionReason:"")+"\n\nPlease check your supplier dashboard.\nVraj Creation Team";
  }
  async function shareIndentWhatsApp(ind,btn){
    const token=state.token;btn.disabled=true;const label=btn.innerHTML;btn.textContent="Preparing…";
    try{
      const u=await getWhatsAppSupplier(ind.supplierId);
      if(state.token!==token||!btn.isConnected)return;
      let attachment=null;
      if(ind.referencePhotoFileId)try{
        const src=await photoData({indentId:ind.indentId,fileId:ind.referencePhotoFileId}),m=src.match(/^data:image\/(jpeg|png|webp);base64,(.+)$/);
        if(m){const type=m[1];attachment={blob:new Blob([bytesFrom64(m[2])],{type:"image/"+type}),name:ind.indentId+"-product."+(type==="jpeg"?"jpg":type)};}
      }catch{}
      if(state.token!==token||!btn.isConnected)return;
      if(ind.referencePhotoFileId&&!attachment)toast("Reference photo unavailable. Share the message or retry the photo.","warning");
      openManualWhatsAppShare(u,indentWhatsAppMessage(ind,u),attachment);
    }catch(e){if(state.token===token)toast(e.message,"error");}
    finally{if(btn.isConnected){btn.disabled=false;btn.innerHTML=label;}}
  }

  // ---------- Daily & Monthly Reports ----------
  const reportTitle=kind=>kind==="daily"?"Daily Production Report":"Monthly Production Report";
  const supplierLabel=u=>[u?.name,u?.businessName&&u.businessName!==u.name?u.businessName:""].filter(Boolean).join(" — ");
  const reportSuppliers=(row)=>row.reportSuppliers||[];
  function reportSupplierText(row,recipient){
    if(recipient)return supplierLabel(recipient);
    const actual=reportSuppliers(row).filter(u=>u.submitted);
    const current=reportSuppliers(row).find(u=>u.userId===row.supplierId);
    return actual.length?actual.map(supplierLabel).join("; "):(supplierLabel(current)||row.supplierName||row.supplierBusinessName||"-");
  }
  function reportPeriodPayload(kind,value){if(kind==="daily")return {date:value};const [year,month]=value.split("-");return {year:Number(year),month:Number(month)};}
  async function renderDailyReports(){return renderProductionReports("daily");}
  async function renderMonthlyReports(){return renderProductionReports("monthly");}
  async function renderProductionReports(kind){
    const dateParts=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:CFG.TIMEZONE||"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date()).map(x=>[x.type,x.value]));
    const today=dateParts.year+"-"+dateParts.month+"-"+dateParts.day;
    $("#page-content").innerHTML=`<div class="card"><div class="card-header"><h3 class="card-title">${reportTitle(kind)}</h3></div>
      <div class="toolbar report-toolbar"><input type="${kind==="daily"?"date":"month"}" id="report-period" value="${kind==="daily"?today:today.slice(0,7)}">
      <button class="btn btn-primary" id="report-load"><i class="ri-search-line"></i> Load Report</button>
      <select id="report-supplier"><option value="">All suppliers</option></select>
      <button class="btn btn-outline" id="report-print" disabled><i class="ri-printer-line"></i> Print</button>
      <button class="btn btn-outline" id="report-download" disabled><i class="ri-file-pdf-2-line"></i> Download PDF</button>
      <button class="btn btn-primary" id="report-send" disabled><i class="ri-send-plane-line"></i> Send PDF to Supplier</button>
      <button class="btn btn-success" id="report-whatsapp" disabled><i class="ri-whatsapp-line"></i> Share Message &amp; PDF on WhatsApp</button></div>
      <div id="report-host"></div></div>`;
    const host=$("#report-host"),select=$("#report-supplier"),period=$("#report-period"),loadBtn=$("#report-load");
    const token=state.token;
    let rows=[],currentPeriod="",suppliers=new Map(),busy=false,seq=0;
    const active=()=>host.isConnected&&state.token===token;
    const filtered=()=>select.value?rows.filter(r=>reportSuppliers(r).some(u=>u.userId===select.value)):rows;
    const controls=()=>{
      if(!active())return;
      const valid=currentPeriod===period.value&&filtered().length>0&&!busy;
      $("#report-print").disabled=!valid;$("#report-download").disabled=!valid;
      $("#report-send").disabled=!valid||!select.value||!suppliers.get(select.value)?.active;
      $("#report-whatsapp").disabled=$("#report-send").disabled;
      select.disabled=busy;loadBtn.disabled=busy;period.disabled=busy;
    };
    function render(){
      const list=filtered(),recipient=suppliers.get(select.value);
      host.innerHTML=`<p class="report-note">Period: <strong>${esc(currentPeriod)}</strong> · Date is indent creation date. Quantity and rate are from the original indent.</p>
        ${list.length?`<div class="table-wrap" tabindex="0" role="region" aria-label="Scrollable table"><table class="report-grid"><thead><tr><th>Date / Indent No.</th><th>Product Photo</th><th>Article Name</th><th>Supplier / Work submitted by</th><th>Qty</th><th>Rate / Pc</th><th>Total</th><th>Status</th></tr></thead><tbody>${list.map(r=>`<tr><td>${formatDate(r.createdAt)}<br><small>${esc(r.indentId)}</small></td><td>${referencePhotoTile(r)}</td><td><strong>${esc(r.articleName)}</strong></td><td>${esc(reportSupplierText(r,recipient))}${!recipient&&reportSuppliers(r).some(u=>u.submitted)?`<small class="report-assigned">Current: ${esc(r.supplierName||r.supplierBusinessName||"-")}</small>`:""}</td><td>${esc(r.quantity)}</td><td>${formatINR(r.rate)}</td><td><strong>${formatINR(r.totalAmount)}</strong></td><td><span class="status-badge ${statusClass(r.status)}">${esc(r.status)}</span></td></tr>`).join("")}</tbody></table></div>`:`<div class="empty-state"><i class="ri-file-list-line"></i><p>No indents for this period.</p></div>`}`;
      bindReferencePhotos();controls();
    }
    async function load(){
      const value=period.value;
      if(!value)return toast("Select a report period.","error");
      const n=++seq;busy=true;controls();host.innerHTML='<div class="empty-state">Loading report…</div>';
      try{
        const res=await apiPost(kind==="daily"?"dailyReport":"monthlyReport",reportPeriodPayload(kind,value));
        if(!active()||n!==seq)return;
        rows=res.data?.indents||[];currentPeriod=value;suppliers=new Map();
        rows.forEach(r=>reportSuppliers(r).forEach(u=>suppliers.set(u.userId,u)));
        select.innerHTML='<option value="">All suppliers</option>'+[...suppliers.values()].sort((a,b)=>supplierLabel(a).localeCompare(supplierLabel(b))).map(u=>`<option value="${esc(u.userId)}">${esc(supplierLabel(u))}${u.active?"":" (inactive)"}</option>`).join("");
        render();
      }catch(e){if(active()){rows=[];currentPeriod="";host.innerHTML=`<div class="empty-state">${esc(e.message)}</div>`;}}
      finally{if(active()&&n===seq){busy=false;controls();}}
    }
    async function output(action){
      if(busy||!active()||currentPeriod!==period.value)return;
      const list=filtered().slice(),recipient=suppliers.get(select.value);
      if(!list.length)return;
      if(list.length>200)return toast("Please filter to a smaller report (maximum 200 indents per PDF).","warning");
      if((action==="send"||action==="whatsapp")&&!recipient?.active)return toast("Select an active supplier.","warning");
      busy=true;controls();
      const button=$("#report-"+action),old=button.innerHTML;button.textContent="Preparing PDF…";
      try{
        const result=await buildProductionReportPdf(kind,currentPeriod,list,recipient);
        if(!active())return;
        const filename="Vraj-"+kind+"-report-"+currentPeriod+".pdf";
        if(result.missing)toast(result.missing+" product photo(s) unavailable. PDF marks them as unavailable.","warning");
        if(action==="print"){
          $("#print-area").innerHTML=result.pages.map(src=>`<img class="report-print-page" src="${src}" alt="Report page">`).join("");
          await Promise.all($$("#print-area img").map(img=>img.decode()));if(active())window.print();
        }else if(action==="download")downloadPdfBlob(result.blob,filename);
        else if(action==="whatsapp"){
          const u=await getWhatsAppSupplier(recipient.userId);
          if(!active())return;
          if(u.status!=="Active")throw new Error("Supplier is not active.");
          const message="*VRAJ CREATION*\n\nDear "+(u.fullName||recipient.name||"Supplier")+",\n\nYour "+reportTitle(kind)+" for "+currentPeriod+" is ready. Please find the PDF attached.\n\nRegards,\nVraj Creation Team";
          openManualWhatsAppShare(u,message,{blob:result.blob,name:filename});
        }else{
          const pdfBase64=await blobBase64(result.blob);
          if(!active())return;
          const r=await apiPost("sendReportPdf",{kind,...reportPeriodPayload(kind,currentPeriod),supplierId:recipient.userId,indentIds:list.map(i=>i.indentId),pdfBase64});
          if(!r.success)throw new Error(r.message);
          toast(r.message,"success");
        }
      }catch(e){if(active())toast(e.message,"error");}
      finally{if(active()){busy=false;button.innerHTML=old;controls();}}
    }
    loadBtn.onclick=load;period.onchange=controls;select.onchange=render;
    $("#report-print").onclick=()=>output("print");$("#report-download").onclick=()=>output("download");
    $("#report-whatsapp").onclick=()=>output("whatsapp");
    $("#report-send").onclick=()=>{const u=suppliers.get(select.value);if(u?.active)confirmDialog("Send this period's PDF to "+supplierLabel(u)+" only?",()=>output("send"),"Send PDF");};
    await load();
  }
  // A4 raster PDF, using original private image bytes rendered by the browser.
  // No CDN dependency; same page design for print, download and supplier attachment.
  // PDF canvases must only draw origin-clean raster images.
  // The approved Vraj brand logo is embedded for reliable, origin-clean printing.
  const REPORT_LOGO_FALLBACK="data:image/webp;base64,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";
  const REPORT_RASTER_DATA=/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/i;
  async function readImage(src){
    if(typeof src!=="string"||!src)throw new Error("Image unavailable.");
    let data=src;
    if(!REPORT_RASTER_DATA.test(data)){
      // Fetch with real CORS permission, then decode a local raster data URL.
      // Never draw the original remote URL or an opaque no-cors response.
      const url=new URL(src,document.baseURI);
      if(!["https:","http:"].includes(url.protocol))throw new Error("Image path not exportable.");
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
      try{
        const response=await fetch(url.href,{mode:"cors",credentials:"same-origin",signal:controller.signal});
        if(!response.ok||response.type==="opaque")throw new Error("Image cannot be exported.");
        const blob=await response.blob();
        if(!/^image\/(jpeg|png|webp)$/i.test(blob.type)||blob.size>5*1024*1024)throw new Error("Invalid report image.");
        data="data:"+blob.type+";base64,"+await blobBase64(blob);
      }finally{clearTimeout(timer);}
    }
    if(!REPORT_RASTER_DATA.test(data))throw new Error("Invalid report image.");
    const image=await new Promise((resolve,reject)=>{
      const im=new Image();
      im.onload=()=>resolve(im);
      im.onerror=()=>reject(new Error("Image unavailable."));
      im.src=data;
    });
    // Verify origin cleanliness on an isolated canvas BEFORE the report canvas
    // is touched. An inaccessible image cannot poison the whole PDF page.
    const probe=document.createElement("canvas");probe.width=1;probe.height=1;
    const ctx=probe.getContext("2d");
    if(!ctx)throw new Error("Canvas unavailable.");
    ctx.drawImage(image,0,0,1,1);
    ctx.getImageData(0,0,1,1);
    return image;
  }
  function blobBase64(blob){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(",")[1]);reader.onerror=()=>reject(new Error("PDF encoding failed"));reader.readAsDataURL(blob);});}
  function bytesFrom64(s){return Uint8Array.from(atob(s),c=>c.charCodeAt(0));}
  function downloadPdfBlob(blob,name){
    const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;a.style.display="none";document.body.appendChild(a);try{a.click();}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
  }
  function jpegPagesPdf(pages){
    const encoder=new TextEncoder(),chunks=[],offsets=[0];let offset=0;
    const put=x=>{const b=typeof x==="string"?encoder.encode(x):x;chunks.push(b);offset+=b.length;};
    const obj=(id,body)=>{offsets[id]=offset;put(id+" 0 obj\n");put(body);put("\nendobj\n");};
    put("%PDF-1.4\n");
    obj(1,"<< /Type /Catalog /Pages 2 0 R >>");
    obj(2,"<< /Type /Pages /Count "+pages.length+" /Kids ["+pages.map((_,i)=>(3+i*3)+" 0 R").join(" ")+"] >>");
    pages.forEach((page,i)=>{
      const id=3+i*3,bytes=bytesFrom64(page.split(",")[1]);
      obj(id,"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 "+(id+1)+" 0 R >> >> /Contents "+(id+2)+" 0 R >>");
      offsets[id+1]=offset;put((id+1)+" 0 obj\n<< /Type /XObject /Subtype /Image /Width 1240 /Height 1754 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+bytes.length+" >>\nstream\n");put(bytes);put("\nendstream\nendobj\n");
      const content="q\n595.28 0 0 841.89 0 0 cm\n/Im0 Do\nQ\n";
      obj(id+2,"<< /Length "+encoder.encode(content).length+" >>\nstream\n"+content+"endstream");
    });
    const xref=offset;put("xref\n0 "+offsets.length+"\n0000000000 65535 f \n");
    for(let i=1;i<offsets.length;i++)put(String(offsets[i]).padStart(10,"0")+" 00000 n \n");
    put("trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n");
    return new Blob(chunks,{type:"application/pdf"});
  }
  async function buildProductionReportPdf(kind,period,rows,recipient){
    const token=state.token,admin=state.user?.fullName||state.user?.name||"Vraj Creation",designation=String(state.user?.designation||"").trim(),pages=[],pageSize=6;let missing=0;
    const logo=await readImage(REPORT_LOGO_FALLBACK).catch(()=>readImage(CFG.LOGO_PATH));
    let signature=null;
    try{const r=await apiPost("getAdminSignature");if(r.data?.dataUrl)signature=await readImage(r.data.dataUrl);}catch{}
    const green="#174B38",gold="#B18A46",ink="#20352B",line="#d7d5cc",cream="#F7F5EF";
    for(let start=0;start<rows.length;start+=pageSize){
      if(state.token!==token)throw new Error("Session changed.");
      const chunk=rows.slice(start,start+pageSize);
      const photos=await Promise.all(chunk.map(async r=>{
        if(!r.referencePhotoFileId){missing++;return null;}
        try{return await readImage(await photoData({indentId:r.indentId,fileId:r.referencePhotoFileId}));}catch{missing++;return null;}
      }));
      if(state.token!==token)throw new Error("Session changed.");
      const canvas=document.createElement("canvas");canvas.width=1240;canvas.height=1754;const ctx=canvas.getContext("2d");
      ctx.fillStyle="#fff";ctx.fillRect(0,0,1240,1754);
      const text=(v,x,y,size=22,color=ink,bold=false,align="left")=>{ctx.font=(bold?"700 ":"400 ")+size+"px Arial, sans-serif";ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline="top";ctx.fillText(String(v??""),x,y);};
      const box=(x,y,w,h,fill="#fff")=>{ctx.fillStyle=fill;ctx.fillRect(x,y,w,h);ctx.strokeStyle=line;ctx.lineWidth=1.5;ctx.strokeRect(x,y,w,h);};
      const fit=(im,x,y,w,h)=>{const k=Math.min(w/im.width,h/im.height);ctx.drawImage(im,x+(w-im.width*k)/2,y+(h-im.height*k)/2,im.width*k,im.height*k);};
      const wrap=(value,x,y,w,max,size=20,bold=false,color=ink,align="left")=>{
        ctx.font=(bold?"700 ":"400 ")+size+"px Arial, sans-serif";const chars=Array.from(String(value||"-"));let current="",lines=[];
        for(const c of chars){if(current&&ctx.measureText(current+c).width>w){lines.push(current);current=c;}else current+=c;}if(current)lines.push(current);
        if(lines.length>max){lines=lines.slice(0,max);let last=lines[max-1];while(last&&ctx.measureText(last+"…").width>w)last=last.slice(0,-1);lines[max-1]=last+"…";}
        lines.forEach((v,i)=>text(v,x,y+i*(size+5),size,color,bold,align));
      };
      fit(logo,60,30,118,118);
      text("VRAJ CREATION",1180,48,40,green,true,"right");text(reportTitle(kind).toUpperCase(),1180,101,23,gold,true,"right");
      ctx.fillStyle=green;ctx.fillRect(60,156,1120,4);
      box(60,180,1120,117);
      const widths=[166,150,250,222,76,128,128],heads=["Date / Indent","Photo","Article name","Supplier","Qty","Rate / Pc","Amount"];
      let x=60;heads.forEach((h,i)=>{box(x,316,widths[i],48,cream);x+=widths[i];});
      chunk.forEach((r,i)=>{
        const y=364+i*181;let xx=60;
        widths.forEach(w=>{box(xx,y,w,181);xx+=w;});
      });
      // Centre watermark on every A4 page. Draw before text and photos to keep them clear.
      ctx.save();ctx.globalAlpha=0.12;fit(logo,230,487,780,780);ctx.restore();
      text("REPORT PERIOD: "+period,80,193,24,green,true);
      wrap(recipient?"Supplier: "+supplierLabel(recipient):"All suppliers",80,229,1080,2,20);
      x=60;heads.forEach((h,i)=>{text(h,x+8,329,18,green,true);x+=widths[i];});
      chunk.forEach((r,i)=>{
        const y=364+i*181;
        wrap(formatDate(r.createdAt),68,y+12,widths[0]-16,2,20,true);wrap(r.indentId,68,y+66,widths[0]-16,3,18);
        const photo=photos[i];if(photo)fit(photo,60+widths[0]+6,y+8,widths[1]-12,165);else wrap("Photo unavailable",60+widths[0]+10,y+62,widths[1]-20,3,18);
        const ax=60+widths[0]+widths[1]+8;wrap(r.articleName,ax,y+12,widths[2]-16,4,22,true);wrap(r.status,ax,y+129,widths[2]-16,2,16,false,green);
        wrap(reportSupplierText(r,recipient),ax+widths[2],y+12,widths[3]-16,6,20);
        let rx=ax+widths[2]+widths[3];wrap(r.quantity,rx,y+12,widths[4]-16,4,19,true);rx+=widths[4];wrap(formatINR(r.rate),rx,y+12,widths[5]-16,4,18);rx+=widths[5];wrap(formatINR(r.totalAmount),rx,y+12,widths[6]-16,4,18,true);
      });
      text("All amounts in INR. Quantity and rate as recorded on original indent.",60,1474,18);text("Not a tax invoice or payment statement.",60,1503,18);
      if(signature)fit(signature,895,1473,245,84);
      ctx.strokeStyle=green;ctx.beginPath();ctx.moveTo(865,1574);ctx.lineTo(1180,1574);ctx.stroke();
      wrap(admin,1022,1583,300,2,20,true,green,"center");
      if(designation)wrap(designation,1022,1632,300,2,17,false,ink,"center");
      ctx.fillStyle=line;ctx.fillRect(60,1675,1120,2);
      text("Vraj Creation • Production report",60,1690,18);text("Page "+(Math.floor(start/pageSize)+1)+" / "+Math.ceil(rows.length/pageSize),1180,1690,18,ink,false,"right");
      try{pages.push(canvas.toDataURL("image/jpeg",0.82));}
      catch(e){
        if(e?.name==="SecurityError"||/tainted canvas/i.test(e?.message||""))throw new Error("PDF image export blocked by the browser. Please reload and try again.");
        throw e;
      }
    }
    const blob=jpegPagesPdf(pages);
    if(blob.size>8*1024*1024)throw new Error("PDF exceeds 8 MB. Select a smaller report.");
    return {blob,pages,missing};
  }

  // ---------- Notifications, Logs, Profile, Settings ----------
  async function renderNotifications() {
    const res = await apiPost("getNotifications");
    const list = res.data || [], token=state.token;
    setUnreadCount(res.unreadCount);
    const unread=n=>String(n.isRead).toLowerCase()!=="true";
    $("#page-content").innerHTML = `<div class="card"><div class="card-header"><h3 class="card-title"><i class="ri-notification-3-line"></i> Notifications</h3><button id="mark-all-read" class="btn btn-sm btn-outline" ${res.unreadCount?"":"disabled"}>Mark all as read</button></div>
      ${list.length ? list.map(n => `<div class="bulk-item-card notification-row ${unread(n)?"unread-notification":""}"><strong>${unread(n)?'<span class="unread-dot"></span>':""}${esc(n.title || "Notification")}</strong> <small style="color:var(--text-muted)">${formatDate(n.createdAt)}</small><p style="margin:4px 0 0;font-size:13px;">${esc(n.message)}</p>${n.channel==="report-pdf"?`<button type="button" class="btn btn-sm btn-outline report-notification-download" data-notification="${esc(n.notificationId)}"><i class="ri-file-pdf-2-line"></i> Download report PDF</button>`:""}</div>`).join("") : `<div class="empty-state"><i class="ri-notification-off-line"></i><p>No notifications yet.</p></div>`}</div>`;
    async function mark(all){
      const ids=list.filter(unread).map(n=>n.notificationId);
      if(!all&&!ids.length)return;
      try{
        const r=await apiPost("markNotificationsRead",all?{all:true}:{ids});
        if(!r.success)throw new Error(r.message);
        if(state.token!==token)return;
        setUnreadCount(r.data.unreadCount);
        if(state.activePage==="notifications"){$$(".notification-row").forEach(el=>el.classList.remove("unread-notification"));$$(".unread-dot").forEach(el=>el.remove());const btn=$("#mark-all-read");if(btn)btn.disabled=!r.data.unreadCount;}
      }catch(e){toast(e.message,"warning");}
    }
    $$(".report-notification-download").forEach(btn=>btn.onclick=async()=>{
      btn.disabled=true;const original=btn.innerHTML;btn.textContent="Downloading…";
      try{const r=await apiPost("getReportPdf",{notificationId:btn.dataset.notification});if(state.token!==token)return;
        const bytes=bytesFrom64(r.data.pdfBase64);downloadPdfBlob(new Blob([bytes],{type:"application/pdf"}),r.data.filename);
      }catch(e){toast(e.message,"error");}finally{btn.disabled=false;btn.innerHTML=original;}
    });
    $("#mark-all-read").onclick=()=>mark(true);
    await mark(false);
  }

  async function renderActivityLogs() {
    const res = await apiPost("getActivityLogs");
    const list = res.data || [];
    $("#page-content").innerHTML = `<div class="card"><div class="card-header"><h3 class="card-title"><i class="ri-history-line"></i> Activity History</h3></div>
      <div class="table-wrap" tabindex="0" role="region" aria-label="Scrollable table"><table><thead><tr><th>Time</th><th>User</th><th>Action</th><th>Details</th></tr></thead><tbody>
      ${list.map(l => `<tr><td>${formatDate(l.timestamp)}</td><td>${esc(l.userEmail || "-")}</td><td><strong>${esc(l.action)}</strong></td><td>${esc(l.details)}</td></tr>`).join("")}
      </tbody></table></div></div>`;
  }

  function showOwnAvatar(src){
    if(!validProfilePhoto(src))return;
    const avatar=$("#topbar-avatar");if(!avatar)return;
    const img=document.createElement("img");img.src=src;img.alt="Your profile photo";avatar.replaceChildren(img);
  }
  function setProfilePhotoPreview(src){
    const img=$("#my-profile-img"),placeholder=$("#my-profile-placeholder"),view=$("#profile-photo");
    if(!img||!placeholder||!view)return;
    img.onerror=()=>{img.hidden=true;placeholder.hidden=false;placeholder.textContent="Photo unavailable. You can update it.";view.disabled=true;};
    if(src)img.src=src;else img.removeAttribute("src");img.hidden=!src;placeholder.hidden=!!src;view.disabled=!src;
    if(src){view.onclick=()=>openLightbox(src,"Profile photo");showOwnAvatar(src);}
  }
  function loadMyProfilePhoto(){
    const u=state.user,token=state.token,id=u?.profilePhotoFileId;
    const img=$("#my-profile-img"),placeholder=$("#my-profile-placeholder");
    if(!id||!img||!placeholder)return;
    placeholder.textContent="Loading photo…";
    photoData({fileId:id},true).then(src=>{if(state.token===token&&state.user?.profilePhotoFileId===id&&img.isConnected)setProfilePhotoPreview(src);})
      .catch(()=>{if(state.token===token&&state.user?.profilePhotoFileId===id&&img.isConnected)placeholder.textContent="Photo unavailable. You can update it.";});
  }
  function openProfilePhotoEditor(){
    const token=state.token,userId=state.user?.userId;if(!userId)return;
    openModal("Edit Profile Photo",profilePhotoPickerMarkup("pp"),'<button type="button" class="btn btn-ghost" id="pp-cancel">Cancel</button><button type="button" class="btn btn-primary" id="pp-save">Save Photo</button>');
    const save=$("#pp-save"),picker=bindProfilePhotoPicker("pp",save);
    $("#pp-cancel").onclick=closeModal;
    save.onclick=async()=>{
      if(!picker.photo||picker.busy||state.token!==token)return;
      picker.setLocked(true);const src=picker.photo;save.textContent="Saving…";
      try{
        const result=await apiPost("updateProfilePhoto",{photoDataUrl:src});
        if(!result.success||!result.data?.profilePhotoFileId)throw new Error(result.message||"Profile photo could not be saved.");
        if(state.token!==token||state.user?.userId!==userId)return;
        state.user.profilePhotoFileId=result.data.profilePhotoFileId;
        setProfilePhotoPreview(src);showOwnAvatar(src);
        if(picker.root.isConnected)closeModal();
        toast(result.message||"Profile photo updated.");
      }catch(e){if(state.token===token&&picker.root.isConnected)toast(e.message,"error");}
      finally{save.textContent="Save Photo";picker.setLocked(false);}
    };
  }
  function renderProfile() {
    const u = state.user;
    $("#page-content").innerHTML = `<div class="card"><h3 class="card-title" style="margin-bottom:12px;"><i class="ri-user-3-line"></i> My Profile</h3>
      <div class="my-profile-picture"><div class="my-profile-image"><img id="my-profile-img" alt="Your profile photo" hidden><span id="my-profile-placeholder">No profile photo</span></div>
        <div class="my-profile-photo-actions"><button type="button" class="btn btn-outline" id="profile-photo" disabled>View Photo</button><button type="button" class="btn btn-primary" id="profile-edit-photo"><i class="ri-camera-line"></i> Edit Profile Photo</button></div></div>
      <div class="form-grid">
        <div><strong>Name:</strong> ${esc(u.fullName)}</div>
        <div><strong>Email:</strong> ${esc(u.email)}</div>
        <div><strong>Role:</strong> ${esc(u.role)}</div>
        <div><strong>${u.role === "admin" ? "Designation" : "Category"}:</strong> ${esc(u.designation || u.category || "-")}</div>
        <div><strong>Mobile / WhatsApp:</strong> ${esc(u.mobile || u.whatsapp || "-")}</div>
        <div><strong>Status:</strong> <span class="status-badge st-green">${esc(u.status)}</span></div>
      </div><div class="toolbar" style="margin-top:18px;"><button class="btn btn-outline" id="profile-password"><i class="ri-lock-line"></i> Change Password</button></div></div>`;
    if(u.role==="admin") {
      $("#page-content").insertAdjacentHTML("beforeend",`
        <section class="card signature-card">
          <div class="card-header"><h3 class="card-title"><i class="ri-quill-pen-line"></i> Admin signature</h3></div>
          <p class="signature-note">Upload your own signature image. It will appear on PDF/print copies of indents issued by you. This is a printed signature image, not a digital certificate.</p>
          <div class="signature-preview"><img id="signature-preview-img" alt="Your saved signature" hidden><span id="signature-preview-status">Loading signature...</span></div>
          <div class="toolbar signature-tools">
            <label class="btn btn-outline" for="signature-file"><i class="ri-upload-2-line"></i> Select signature image</label>
            <input type="file" id="signature-file" accept="image/png,image/jpeg,image/webp">
            <button class="btn btn-primary" id="signature-save" disabled>Save signature</button>
            <button class="btn btn-ghost" id="signature-remove" disabled>Remove signature</button>
          </div>
        </section>`);
      const preview=$("#signature-preview-img"),status=$("#signature-preview-status"),file=$("#signature-file"),save=$("#signature-save"),remove=$("#signature-remove");
      let candidate="",configured=false,preparing=false;
      const display=(src,msg)=>{preview.hidden=!src; status.hidden=!!src; status.textContent=msg||"No signature saved.";if(src) preview.src=src;else preview.removeAttribute("src");};
      const refresh=async()=>{try{const r=await apiPost("getAdminSignature");if(!preview.isConnected || preparing || candidate)return;configured=!!r.data.configured;display(r.data.dataUrl||"","No signature saved.");remove.disabled=!configured;}
        catch(e){if(preview.isConnected){display("","Could not load signature.");toast(e.message,"error");}}};
      void refresh();
      file.onchange=async()=>{candidate="";save.disabled=true;if(!file.files[0])return;preparing=true;try{candidate=await compressImageFile(file.files[0]);if(!preview.isConnected)return;display(candidate,"");save.disabled=false;}catch(e){toast(e.message,"error");}finally{preparing=false;}};
      save.onclick=async()=>{if(!candidate)return;save.disabled=true;remove.disabled=true;try{const r=await apiPost("saveAdminSignature",{dataUrl:candidate});if(!r.success)throw new Error(r.message);configured=true;candidate="";file.value="";remove.disabled=false;toast(r.message);}catch(e){toast(e.message,"error");save.disabled=false;remove.disabled=!configured;}};
      remove.onclick=async()=>{remove.disabled=true;save.disabled=true;try{const r=await apiPost("removeAdminSignature");if(!r.success)throw new Error(r.message);configured=false;candidate="";file.value="";display("","No signature saved.");toast(r.message);}catch(e){toast(e.message,"error");remove.disabled=!configured;save.disabled=!candidate;}};
    }
    $("#profile-edit-photo").onclick=openProfilePhotoEditor;loadMyProfilePhoto();
    $("#profile-password").onclick=()=>{
      openModal("Change password",'<div class="form-group"><label>Current Password</label><input type="password" id="pw-current" autocomplete="current-password"></div><div class="form-group"><label>New Password (minimum 8 characters)</label><input type="password" id="pw-new" autocomplete="new-password"></div><div class="form-group"><label>Confirm New Password</label><input type="password" id="pw-confirm" autocomplete="new-password"></div>','<button class="btn btn-primary" id="pw-save">Update Password</button>');
      $("#pw-save").onclick=async()=>{const currentPassword=$("#pw-current").value,newPassword=$("#pw-new").value;
        if(newPassword.length<8 || newPassword!==$("#pw-confirm").value) return toast("Check new password and confirmation.","error");
        const btn=$("#pw-save");btn.disabled=true;try {const r=await apiPost("changePassword",{currentPassword,newPassword});if(!r.success)throw new Error(r.message);clearSession();showAuthView();toast(r.message);}catch(e){toast(e.message,"error");}finally{btn.disabled=false;}
      };
    };
  }

  async function renderSettings() {
    $("#page-content").innerHTML = `<div class="card"><h3 class="card-title" style="margin-bottom:12px;"><i class="ri-settings-3-line"></i> System Settings</h3>
      <p style="font-size:13px;color:var(--text-muted);">API Endpoint: <code>${esc(API_URL)}</code></p>
      <p style="font-size:13px;color:var(--text-muted);">Time Zone: <strong>${esc(CFG.TIMEZONE)}</strong></p>
      <button class="btn btn-outline btn-sm" id="btn-test-db"><i class="ri-database-2-line"></i> Test Google Sheets Connection</button></div>`;
    $("#btn-test-db").onclick = async () => {
      const r = await apiPost("testConnection");
      toast(r.success ? "Google Sheets Connected Successfully" : (r.message || "Connection failed"), r.success ? "success" : "error");
    };
  }

  // ---------- A4 PDF / Print Indent Bill ----------
  async function printReport(title,host) {
    const fragment=host.cloneNode(true);
    fragment.querySelectorAll("button,input").forEach(el=>el.remove());
    const table=fragment.querySelector("table");
    if(table) Array.from(table.rows).forEach(row=>row.deleteCell(-1));
    $("#print-area").innerHTML=`<div class="report-paper branded-print-page"><img class="print-watermark" src="${REPORT_LOGO_FALLBACK}" alt="" aria-hidden="true"><div class="pdf-header"><img src="${REPORT_LOGO_FALLBACK}" class="pdf-logo" alt="Vraj Creation"><h1>Vraj Creation</h1></div><h2>${esc(title)}</h2>${fragment.innerHTML}</div>`;
    await Promise.allSettled($$("#print-area img").map(img=>img.decode()));
    window.print();
  }
  async function printIndentBills(indents) {
    if(!indents.length||state.printing||!["admin","supplier"].includes(state.user?.role))return;
    state.printing=true;
    const printingUser=state.user.userId,printingToken=state.token;
    const active=()=>state.token===printingToken&&state.user?.userId===printingUser;
    try{
      // Server resolves the original issuer from each authorized indent ID.
      // Never use the current viewer's signature for an indent created by another admin.
      const ids=[...new Set(indents.map(i=>i.indentId))],authorized=[],signatureMap=new Map();
      let unavailable=false;
      for(let offset=0;offset<ids.length;offset+=5){
        const batch=ids.slice(offset,offset+5);
        const r=await apiPost("getIndentSignatures",{indentIds:batch});
        if(!active())return;
        if(!r.success||!Array.isArray(r.data?.indents)||!Array.isArray(r.data?.signatures)||r.data.indents.length!==batch.length||batch.some(id=>!r.data.indents.some(i=>i.indentId===id)))throw new Error(r.message||"Could not verify indent signatures.");
        // Keep original print order, using up-to-date authorized indent metadata.
        batch.forEach(id=>authorized.push(r.data.indents.find(i=>i.indentId===id)));
        r.data.signatures.forEach(sig=>{
          if(sig.unavailable)unavailable=true;
          if(typeof sig.dataUrl==="string"&&/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(sig.dataUrl))r.data.indents.filter(i=>i.adminId===sig.adminId).forEach(i=>signatureMap.set(i.indentId,sig.dataUrl));
        });
      }
      if(!active())return;
      if(unavailable)toast("One or more saved signatures could not be loaded. Their signature lines will be blank.","warning");
      const issuerName=ind=>String(ind.adminName||"Vraj Creation").trim();
      const issuerDesignation=ind=>String(ind.adminDesignation||"").trim();
      const signature=ind=>signatureMap.get(ind.indentId)||"";
      indents=authorized;
      const html = indents.map(ind => `
      <div class="a4-page branded-print-page">
        <img class="print-watermark" src="${REPORT_LOGO_FALLBACK}" alt="" aria-hidden="true" />
        <div class="pdf-header">
          <img src="${REPORT_LOGO_FALLBACK}" class="pdf-logo" alt="Vraj Creation" />
          <div class="pdf-heading">
            <h1>VRAJ CREATION</h1>
            <p>PRODUCTION INDENT / JOB WORK ORDER</p>
          </div>
        </div>
        <div class="pdf-meta-grid">
          <div class="pdf-box">
            <h4>Indent Information</h4>
            <p><strong>Indent No:</strong> ${esc(ind.indentId)}</p>
            <p><strong>Date:</strong> ${formatDate(ind.createdAt)}</p>
            <p><strong>Status:</strong> ${esc(ind.status)}</p>
            <p><strong>Authorized Admin:</strong> ${esc(ind.adminName)}</p>
          </div>
          <div class="pdf-box">
            <h4>Supplier Details</h4>
            <p><strong>${esc(ind.supplierBusinessName || ind.supplierName)}</strong></p>
            <p>Category: ${esc(ind.supplierCategory)}</p>
            <p>WhatsApp: ${esc(ind.supplierWhatsapp || "-")}</p>
            <p>Address: ${esc(ind.supplierAddress || "-")}</p>
          </div>
        </div>
        <table class="pdf-table">
          <thead><tr><th>Article Name</th><th>Size (L × B × H In)</th><th>Qty</th><th>Rate / Pc</th><th>Total Amount</th></tr></thead>
          <tbody>
            <tr>
              <td>${esc(ind.articleName)}</td>
              <td>${esc(ind.length)} × ${esc(ind.breadth)} × ${esc(ind.height)}</td>
              <td>${esc(ind.quantity)}</td>
              <td>${formatINR(ind.rate)}</td>
              <td><strong>${formatINR(ind.totalAmount)}</strong></td>
            </tr>
          </tbody>
        </table>
        <div class="pdf-box" style="margin-top:10px;">
          <h4>Production Description / Instructions</h4>
          <p>${esc(ind.instructions || "Standard production quality as approved by Vraj Creation.")}</p>
        </div>
        <div class="pdf-signature-row">
          <div class="pdf-signature">
            ${signature(ind) ? `<img class="pdf-signature-image" src="${esc(signature(ind))}" alt="Admin signature" />` : '<div class="pdf-signature-space"></div>'}
            <div class="pdf-signature-line"></div>
            <strong style="max-width:100%;overflow-wrap:anywhere;">${esc(issuerName(ind))}</strong>
            ${issuerDesignation(ind)?`<span style="max-width:100%;overflow-wrap:anywhere;">${esc(issuerDesignation(ind))}</span>`:""}
          </div>
        </div>
        <div class="pdf-footer">
          Computer-generated production indent. This is not a tax invoice.
        </div>
      </div>
    `).join("");
      $("#print-area").innerHTML = html;
      await Promise.allSettled($$("#print-area img").map(img=>img.decode()));
      if(active())window.print();
    } catch(e){if(active())toast(e.message||"Could not load indent signatures.","error");} finally {state.printing=false;}
  }

  window._vcLightbox = openLightbox;
  window.addEventListener("afterprint",()=>$("#print-area").replaceChildren());

  // ---------- Event Bindings & Bootstrap ----------
  function initEvents() {
    $("#modal-close-btn").onclick = closeModal;
    window.addEventListener("pagehide",()=>{if(modalCleanup)closeModal();});
    $("#lightbox-close-btn").onclick = () => $("#lightbox-overlay").classList.add("hidden");
    $("#lightbox-overlay").onclick = (e) => { if (e.target.id === "lightbox-overlay") $("#lightbox-overlay").classList.add("hidden"); };
    $("#open-admin-reg-btn").onclick = openAdminRegistrationModal;
    $("#open-supplier-reg-btn").onclick = openSupplierRegistrationModal;
    $("#forgot-password-btn").onclick = openForgotPasswordModal;
    bindEmailValidation($("#login-email"));

    $$(".toggle-pw").forEach(btn => {
      btn.onclick = () => {
        const inp = $(`#${btn.dataset.target}`);
        const isPw = inp.type === "password";
        inp.type = isPw ? "text" : "password";
        btn.innerHTML = `<i class="${isPw ? "ri-eye-off-line" : "ri-eye-line"}"></i>`;
      };
    });

    window.addEventListener("unhandledrejection", e => { e.preventDefault(); toast(e.reason?.message || "Request failed. Please retry.", "error"); });
    $("#login-form").onsubmit = async (e) => {
      e.preventDefault();
      if($("#login-submit-btn").disabled)return;
      const email = $("#login-email").value.trim();
      const password = $("#login-password").value;
      if (!email || !password) return toast("Please enter email and password.", "error");
      if(!validateEmailField($("#login-email")))return;
      const btn = $("#login-submit-btn");
      btn.disabled = true;
      const original = btn.innerHTML; btn.textContent = "Signing in…";
      try {
        const res = await apiPost("login", { email, password, withPortal:true });
        if (res.success && res.data && res.data.token) {
          clearSession();
          state.token = res.data.token;
          state.user = res.data.user;
          state.identity={userId:state.user.userId,role:state.user.role};
          if(!saveTabSession(state.token,state.user))toast("Browser session storage unavailable. Refresh will require sign-in.","warning");
          $("#login-password").value = "";
          toast("Login Successful", "success");
          showAppShell(res.data.portal);
        } else {
          toast(res.message || "Invalid Email or Password", "error");
        }
      } catch (err) {
        toast(err.message || "Server connection failed.", "error");
      } finally { btn.disabled = false; btn.innerHTML = original; }
    };

    const narrow=window.matchMedia("(max-width:1100px)");
    const setDrawer=open=>{
      $("#sidebar").classList.toggle("open",open);
      $("#sidebar-backdrop").classList.toggle("hidden",!open);
      $("#sidebar-toggle-btn").setAttribute("aria-expanded",String(open));
    };
    const syncSidebar=()=>{
      setDrawer(false);
      $("#sidebar-toggle-btn").setAttribute("aria-expanded",String(!narrow.matches&&!$("#app-shell").classList.contains("sidebar-collapsed")));
    };
    $("#sidebar-toggle-btn").onclick=()=>{
      if(narrow.matches)setDrawer(!$("#sidebar").classList.contains("open"));
      else{
        const closed=$("#app-shell").classList.toggle("sidebar-collapsed");
        $("#sidebar-toggle-btn").setAttribute("aria-expanded",String(!closed));
      }
    };
    $("#sidebar-close-btn").onclick=()=>setDrawer(false);
    $("#sidebar-backdrop").onclick=()=>setDrawer(false);
    narrow.addEventListener("change",syncSidebar);syncSidebar();
    $("#sidebar-nav").addEventListener("click",()=>{if(narrow.matches)setDrawer(false);});
    document.addEventListener("keydown",e=>{if(e.key==="Escape"&&narrow.matches)setDrawer(false);});
    $("#topbar-notif-btn").onclick = () => navigate("notifications");
    document.addEventListener("visibilitychange",refreshUnreadCount);window.addEventListener("focus",refreshUnreadCount);
    $("#topbar-profile-btn").onclick = () => navigate("profile");

    $("#sidebar-logout-btn").onclick = () => confirmDialog("Are you sure you want to log out?", async () => {
      let revoked = false;
      try { const r=await apiPost("logout"); revoked=r.success || r.code==="AUTH_REQUIRED"; } catch {}
      clearSession();
      showAuthView();
      toast(revoked?"Logged out successfully.":"Signed out locally. Server session could not be revoked; it expires automatically.",""+(revoked?"success":"warning"));
    }, "Logout");
  }

  async function restoreSession(){
    const token=state.token;
    if(!token){showAuthView();return;}
    try{
      const res=await apiPost("getPortalBootstrap");
      if(state.token!==token)return;
      if(!res.success||!res.data?.user)throw new Error(res.message||"Session check failed");
      const user=res.data.user;
      if(!state.identity||user.userId!==state.identity.userId||user.role!==state.identity.role){
        clearSession();showAuthView();toast("Session account mismatch. Please sign in again.","warning");return;
      }
      state.user=user;saveTabSession(token,user);showAppShell(res.data.portal);
    }catch(e){
      if(state.token!==token)return; // Only backend AUTH_REQUIRED clears it.
      showAuthView();
      let retry=$("#session-retry");
      if(!retry){retry=document.createElement("button");retry.type="button";retry.id="session-retry";retry.className="btn btn-outline";retry.textContent="Reconnect saved session";$("#login-form").after(retry);}
      retry.onclick=async()=>{retry.disabled=true;try{await restoreSession();}finally{retry.disabled=false;}};
      toast("Session saved. Could not reconnect to the server. Retry.","warning");
    }
  }
  async function bootstrap() {
    try {
      // If a host has not copied the renamed asset, use the same embedded new logo.
      $$(".loader-logo,.auth-logo,.sidebar-logo").forEach(img=>{
        const fallback=()=>{img.onerror=null;img.src=REPORT_LOGO_FALLBACK;};
        img.onerror=fallback;if(img.complete&&!img.naturalWidth)fallback();
      });
      initEvents();
      if(state.token)await restoreSession();
      else{showAuthView();void apiHealth();}
      $("#app-loader").classList.add("hidden");
    } catch(err) {
      $("#app-loader").classList.add("hidden");
      $("#fatal-error-message").textContent=err.message;
      $("#fatal-error").classList.remove("hidden");
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bootstrap);
  else bootstrap();
})();