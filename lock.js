(function () {
  const KEY = "gwg_key_v1";
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const form = document.getElementById("lockForm"), inp = document.getElementById("lockPass"),
        msg = document.getElementById("lockMsg"), lock = document.getElementById("lock"), btn = form.querySelector("button");
  let blob;
  const getBlob = async () => blob || (blob = await (await fetch("data.enc.json?t=" + Date.now(), { cache: "no-store" })).json());

  async function open(rawKey) {
    const b = await getBlob();
    const key = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["decrypt"]);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(b.iv) }, key, b64(b.ct));
    const s = document.createElement("script");
    s.textContent = new TextDecoder().decode(pt);
    document.body.appendChild(s);
    const a = document.createElement("script");
    a.src = "app.js?v=" + (b.iv.slice(0, 8).replace(/\W/g, ""));
    document.body.appendChild(a);
    lock.remove();
    document.documentElement.classList.remove("locked");
  }

  async function derive(pass) {
    const b = await getBlob();
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveBits"]);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: b64(b.salt), iterations: b.iter }, base, 256));
  }

  form.addEventListener("submit", async e => {
    e.preventDefault();
    const pass = inp.value.trim().toLowerCase().replace(/\s+/g, "-");
    if (!pass) return;
    btn.disabled = true; msg.textContent = "Unlocking…";
    try {
      const raw = await derive(pass);
      await open(raw);
      try { localStorage.setItem(KEY, btoa(String.fromCharCode(...raw))); } catch (_) {}
    } catch (err) {
      msg.textContent = "That passcode didn't work. Try again.";
      btn.disabled = false; inp.select();
    }
  });

  const saved = (() => { try { return localStorage.getItem(KEY); } catch (_) { return null; } })();
  if (saved) {
    open(b64(saved)).catch(() => { try { localStorage.removeItem(KEY); } catch (_) {} lock.hidden = false; inp.focus(); });
  } else { lock.hidden = false; inp.focus(); }
})();
