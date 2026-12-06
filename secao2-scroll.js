(() => {
  'use strict';
  const section = document.querySelector('#sobre[data-secao2]');
  if (!section) return;
  const stage = section.querySelector('.sobre-palco');
  const canvas = section.querySelector('.sobre-canvas');
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) return;
  const text = section.querySelector('.secao-grade');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const mobile = matchMedia('(max-width: 760px)');
  const blobs = new Map();
  const downloads = new Map();
  const images = new Map();
  const queue = new Set();
  const decoding = new Set();
  let manifest, starting, current = 0, target = 0, animation = 0;
  let visible = false, stopped = false, lastDrawn = -1, activeDecodes = 0;
  let textTravel = 0, mediaVersion = 0;
  section.classList.add('secao2-ativa');

  const clamp = value => Math.max(0, Math.min(1, value));
  function progress() {
    if (motion.matches) return 1;
    const rect = section.getBoundingClientRect();
    return clamp(-rect.top / Math.max(1, section.offsetHeight - stage.offsetHeight));
  }
  function schedule() {
    if (!animation && !stopped && !document.hidden) animation = requestAnimationFrame(tick);
  }
  async function encoded(index) {
    if (blobs.has(index)) return blobs.get(index);
    if (downloads.has(index)) return downloads.get(index);
    const version = mediaVersion;
    const pattern = mobile.matches ? manifest.mobile : manifest.desktop;
    const url = pattern.replace('{n}', String(index + 1).padStart(4, '0'));
    const request = fetch(url).then(response => {
      if (!response.ok) throw Error('Não foi possível carregar o quadro da segunda seção.');
      return response.blob();
    }).then(blob => { if (version === mediaVersion) blobs.set(index, blob); return blob; }).finally(() => {
      if (downloads.get(index) === request) downloads.delete(index);
    });
    downloads.set(index, request);
    return request;
  }
  function want(index) {
    if (!manifest || index < 0 || index >= manifest.total || images.has(index) || decoding.has(index)) return;
    queue.add(index);
    pump();
  }
  function pump() {
    while (activeDecodes < 3 && queue.size && !stopped) {
      const intended = Math.round(target * (manifest.total - 1));
      const index = [...queue].sort((a,b) => Math.abs(a-intended)-Math.abs(b-intended))[0];
      queue.delete(index);
      if (Math.abs(index-intended) > 18 && queue.size > 6) continue;
      const version = mediaVersion;
      decoding.add(index);
      activeDecodes++;
      (async () => {
        const blob = await encoded(index);
        let image;
        if ('createImageBitmap' in window) image = await createImageBitmap(blob, { resizeWidth: mobile.matches ? 960 : 1280, resizeQuality: 'high' });
        else {
          image = new Image();
          const url = URL.createObjectURL(blob);
          image.src = url;
          await image.decode().finally(() => URL.revokeObjectURL(url));
        }
        if (version !== mediaVersion || stopped) { image.close?.(); return; }
        images.set(index, image);
        const max = mobile.matches ? 12 : 20;
        while (images.size > max) {
          const wanted = current * (manifest.total - 1);
          const remove = [...images.keys()].sort((a,b) => Math.abs(b-wanted)-Math.abs(a-wanted))[0];
          images.get(remove).close?.();
          images.delete(remove);
        }
        if (visible || lastDrawn < 0) draw(Math.round(current * (manifest.total-1)));
        if (visible) schedule();
      })().catch(() => { /* The local poster remains visible if a frame cannot be loaded. */ }).finally(() => {
        decoding.delete(index); activeDecodes--; pump();
        if (version !== mediaVersion && manifest && !stopped) { want(Math.round(progress()*(manifest.total-1))); schedule(); }
      });
    }
  }
  function draw(index, force = false) {
    if (!images.size || !canvas.width || !canvas.height) return;
    const nearest = [...images.keys()].sort((a,b) => Math.abs(a-index)-Math.abs(b-index))[0];
    if (nearest === lastDrawn && !force) return;
    const image = images.get(nearest);
    const width = image.width || image.naturalWidth, height = image.height || image.naturalHeight;
    const scale = Math.max(canvas.width / width, canvas.height / height);
    context.drawImage(image, (canvas.width-width*scale)/2, (canvas.height-height*scale)/2, width*scale, height*scale);
    canvas.dataset.quadro = String(nearest+1);
    lastDrawn = nearest;
    section.classList.add('secao2-carregada');
  }
  function tick() {
    animation = 0;
    if (stopped || document.hidden) return;
    target = progress();
    current = motion.matches || target === 0 || target === 1 ? target : current + (target-current)*.24;
    if (Math.abs(current-target) < .0003) current = target;
    section.dataset.progresso = current.toFixed(4);
    text.style.setProperty('--sobre-texto-y', `${(-textTravel*current).toFixed(2)}px`);
    if (!manifest) return;
    const index = Math.round(current*(manifest.total-1));
    if (visible || lastDrawn < 0) {
      draw(index);
      want(index);
      if (!motion.matches) {
        const direction = target >= current ? 1 : -1;
        for (const offset of [1,2,3,-1,-2]) want(index+offset*direction);
      }
    }
    if (visible && Math.abs(current-target) > .0003) schedule();
  }
  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, mobile.matches ? 2 : 1.5);
    const width = Math.round(canvas.clientWidth*dpr), height = Math.round(canvas.clientHeight*dpr);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width=width;canvas.height=height;
      if (!images.size) section.classList.remove('secao2-carregada');
      draw(Math.round(current*((manifest?.total||1)-1)), true);
    }
    textTravel = motion.matches ? 0 : Math.max(0, text.offsetHeight-stage.clientHeight);
    schedule();
  }
  async function start() {
    if (starting) return starting;
    starting = (async () => {
      const response = await fetch(section.dataset.secao2);
      if (!response.ok) throw Error('Manifesto da segunda seção indisponível.');
      manifest = await response.json();
      if (!(manifest.total > 1 && manifest.desktop && manifest.mobile)) throw Error('Manifesto de quadros inválido.');
      target=current=progress();
      want(Math.round(current*(manifest.total-1)));
      resize();
      if (!motion.matches && !navigator.connection?.saveData) {
        const order = [];
        for (const step of [16,8,4,2,1]) for(let i=0;i<manifest.total;i+=step) if(!order.includes(i)) order.push(i);
        let next=0;
        const warm = async () => {
          while(next<order.length && !stopped && !motion.matches) {
            try { await encoded(order[next++]); } catch {}
          }
        };
        warm();warm();
      }
    })().catch(() => { section.dataset.midia='poster'; });
    return starting;
  }
  new IntersectionObserver(([entry], observer) => { if(entry.isIntersecting) { start();observer.disconnect(); } }, {rootMargin:'125% 0px'}).observe(section);
  new IntersectionObserver(([entry]) => { visible=entry.isIntersecting;if(visible){start();schedule();} }).observe(section);
  const resizeObserver=new ResizeObserver(resize);resizeObserver.observe(stage);resizeObserver.observe(text);
  document.fonts.ready.then(resize);
  addEventListener('resize',resize,{passive:true});
  addEventListener('scroll',schedule,{passive:true});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule();});
  motion.addEventListener('change',()=>{current=target=progress();resize();if(manifest)want(Math.round(current*(manifest.total-1)));});
  mobile.addEventListener('change',()=>{
    mediaVersion++;blobs.clear();downloads.clear();queue.clear();
    for(const image of images.values())image.close?.();images.clear();lastDrawn=-1;
    if(manifest)want(Math.round(progress()*(manifest.total-1)));
    resize();
  });
  addEventListener('pagehide',()=>{stopped=true;cancelAnimationFrame(animation);animation=0;});
  addEventListener('pageshow',()=>{stopped=false;pump();schedule();});
  resize();
})();
