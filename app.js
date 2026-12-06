(() => {
  'use strict';
  const S = window.SITE;
  if (!S) return;
  document.documentElement.classList.add('js');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const mobile = matchMedia('(max-width: 760px)');
  const cine = document.querySelector('.cine');
  const canvas = document.querySelector('.cine-canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  const moments = [...document.querySelectorAll('.momento')];
  const bar = document.querySelector('.cine-progresso span');
  const blobs = new Map();
  const downloads = new Map();
  const bitmaps = new Map();
  const decoding = new Map();
  const cacheLimit = mobile.matches ? 18 : 28;
  const pattern = mobile.matches ? S.frames.mobile : S.frames.desktop;
  const count = S.frames.total;
  let current = 0, target = 0, lastDrawn = -1, animation = 0, visible = true, lastMoment = -1;
  let stopped = false;

  const frameURL = i => pattern.replace('{n}', String(i + 1).padStart(4, '0'));
  async function getBlob(i) {
    if (blobs.has(i)) return blobs.get(i);
    if (downloads.has(i)) return downloads.get(i);
    const promise = fetch(frameURL(i)).then(response => {
      if (!response.ok) throw Error('Quadro indisponível');
      return response.blob();
    }).then(blob => { blobs.set(i, blob); return blob; }).finally(() => downloads.delete(i));
    downloads.set(i, promise);
    return promise;
  }
  async function decodeFrame(i) {
    if (i < 0 || i >= count || bitmaps.has(i) || decoding.has(i)) return;
    const task = (async () => {
      const blob = await getBlob(i);
      let bitmap;
      if ('createImageBitmap' in window) {
        bitmap = await createImageBitmap(blob, { resizeWidth: mobile.matches ? 960 : 1280, resizeQuality: 'high' });
      } else {
        const url = URL.createObjectURL(blob);
        bitmap = new Image();
        bitmap.src = url;
        await bitmap.decode().finally(() => URL.revokeObjectURL(url));
      }
      bitmaps.set(i, bitmap);
      while (bitmaps.size > cacheLimit) {
        const wanted = Math.round(current);
        const discard = [...bitmaps.keys()].sort((a,b) => Math.abs(b-wanted)-Math.abs(a-wanted))[0];
        const old = bitmaps.get(discard);
        old.close?.();
        bitmaps.delete(discard);
      }
      if (visible) requestRender();
    })().catch(() => { /* The static poster stays available if a frame cannot load. */ }).finally(() => decoding.delete(i));
    decoding.set(i, task);
    return task;
  }
  function draw(i, force = false) {
    if (!bitmaps.size) return;
    let best = -1, distance = Infinity;
    for (const key of bitmaps.keys()) if (Math.abs(key - i) < distance) { best = key; distance = Math.abs(key-i); }
    if (best === lastDrawn && !force) return;
    const image = bitmaps.get(best);
    const width = image.width || image.naturalWidth;
    const height = image.height || image.naturalHeight;
    const scale = Math.max(canvas.width / width, canvas.height / height);
    const w = width * scale, h = height * scale;
    ctx.drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
    lastDrawn = best;
    canvas.dataset.quadro = String(best + 1);
  }
  function progress() {
    const rect = cine.getBoundingClientRect();
    return Math.max(0, Math.min(1, -rect.top / Math.max(1, cine.offsetHeight - document.querySelector('.cine-palco').offsetHeight)));
  }
  function setMoment(p) {
    const active = motion.matches ? 0 : Math.min(2, p < .32 ? 0 : p < .68 ? 1 : 2);
    if (active === lastMoment) return;
    lastMoment = active;
    moments.forEach((el, i) => {
      el.classList.toggle('ativo', i === active);
      el.setAttribute('aria-hidden', String(i !== active));
      el.inert = i !== active;
    });
  }
  function tick() {
    animation = 0;
    if (document.hidden || !visible) return;
    target = motion.matches ? count - 1 : progress() * (count - 1);
    current = motion.matches ? target : current + (target - current) * .22;
    if (Math.abs(current-target) < .06) current = target;
    const index = Math.round(current);
    draw(index);
    setMoment(current / (count - 1));
    bar.style.transform = `scaleX(${current / (count - 1)})`;
    decodeFrame(index);
    if (!motion.matches && Math.abs(index - Math.round(target)) < 8) {
      const direction = target >= current ? 1 : -1;
      for (const offset of [1,2,3,4,-1,-2]) decodeFrame(index + offset * direction);
    }
    if (Math.abs(current-target) > .06) requestRender();
  }
  function requestRender() { if (!animation && !stopped) animation = requestAnimationFrame(tick); }
  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, mobile.matches ? 2 : 1.5);
    canvas.width = Math.round(canvas.clientWidth * dpr);
    canvas.height = Math.round(canvas.clientHeight * dpr);
    lastDrawn = -1;
    draw(Math.round(current), true);
    requestRender();
  }
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible) requestRender(); }).observe(cine);
  addEventListener('scroll', requestRender, { passive: true });
  document.addEventListener('visibilitychange', requestRender);
  motion.addEventListener('change', () => { lastMoment = -1; requestRender(); });
  addEventListener('pagehide', () => { stopped = true; cancelAnimationFrame(animation); });
  addEventListener('pageshow', () => { stopped = false; requestRender(); });
  resize();
  decodeFrame(motion.matches ? count - 1 : 0);
  if (!motion.matches && !navigator.connection?.saveData) {
    // Warm the encoded files; only nearby frames are decoded and kept in memory.
    const order = [];
    for (const step of [16,8,4,2,1]) for(let i=0;i<count;i+=step) if(!order.includes(i)) order.push(i);
    let next = 0;
    const worker = async () => { while(next < order.length && !stopped) { const i = order[next++]; try { await getBlob(i); } catch {} } };
    setTimeout(() => { worker(); worker(); worker(); }, 400);
  }

  const observer = new IntersectionObserver(entries => entries.forEach(entry => {
    if (entry.isIntersecting) { entry.target.classList.add('visto'); observer.unobserve(entry.target); }
  }), { threshold: .08 });
  document.querySelectorAll('.revelar').forEach(el => observer.observe(el));
  document.querySelectorAll('[data-ano]').forEach(el => el.textContent = new Date().getFullYear());

  const menu = document.querySelector('.menu');
  const toggle = document.querySelector('.menu-toggle');
  function closeMenu() { menu.classList.remove('aberto'); toggle.setAttribute('aria-expanded','false'); document.body.classList.remove('menu-aberto'); }
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open)); menu.classList.toggle('aberto',open); document.body.classList.toggle('menu-aberto',open);
  });
  menu.querySelectorAll('a').forEach(a => a.addEventListener('click',closeMenu));
  document.addEventListener('keydown', event => { if(event.key === 'Escape' && menu.classList.contains('aberto')) { closeMenu(); toggle.focus(); } });
  mobile.addEventListener('change',closeMenu);

  const whatsURL = `https://wa.me/${S.whatsapp.numero}?text=${encodeURIComponent(S.whatsapp.mensagem)}`;
  document.querySelectorAll('[data-whatsapp]').forEach(link => link.href = whatsURL);
  document.querySelectorAll('[data-avaliacao]').forEach(link => { const source = S.avaliacoes?.[link.dataset.avaliacao]; if(source) link.href = source; });

  const categoryImage = document.querySelector('#categoria-imagem');
  const categoryCaption = document.querySelector('#categoria-legenda');
  const categoryLink = document.querySelector('#categoria-link');
  let categoryVersion = 0;
  async function showCategory(link) {
    const category = S.categorias[link.dataset.categoria];
    const version = ++categoryVersion;
    document.querySelectorAll('[data-categoria]').forEach(el => el.classList.toggle('selecionada', el === link));
    const next = new Image(); next.src = category.imagem;
    try { await next.decode(); } catch { return; }
    if(version !== categoryVersion) return;
    categoryImage.src = category.imagem; categoryImage.alt = category.alt;
    categoryCaption.textContent = category.legenda; categoryLink.href = category.url; categoryLink.textContent = category.link;
  }
  document.querySelectorAll('[data-categoria]').forEach(link => {
    link.addEventListener('pointerenter', () => showCategory(link));
    link.addEventListener('focus', () => showCategory(link));
  });
})();
