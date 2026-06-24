async function a(t){const e=new TextEncoder().encode(t),n=await crypto.subtle.digest("SHA-256",e);return Array.from(new Uint8Array(n)).map(r=>r.toString(16).padStart(2,"0")).join("")}export{a as s};
//# sourceMappingURL=hash-zhKnYWS9.js.map
