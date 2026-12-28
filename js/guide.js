// The unicorn that walks a new account through the main features
const UNICORN = `<svg viewBox="0 0 120 104" aria-hidden="true"><g class="all">
<path class="o" fill="#74a9e2" d="M30 60C12 50 4 62 8 74C10 82 4 88 3 91C16 94 26 84 27 74Z"/><path class="l" d="M25 63C15 61 13 70 15 77C16 82 13 86 11 88"/>
<g class="far"><rect class="o leg fore" fill="#bcd6f2" x="35" y="70" width="13" height="29"/><rect class="o leg hind" fill="#bcd6f2" x="65" y="70" width="13" height="29"/></g>
<ellipse class="o" fill="#d9e9fb" cx="52" cy="66" rx="29" ry="20"/>
<g><g class="leg hind"><path class="o" fill="#d9e9fb" d="M27 73V99H41V75"/><path class="o" fill="#f7c3d9" d="M27 92H41V99H27Z"/></g><g class="leg fore"><path class="o" fill="#d9e9fb" d="M56 75V99H70V73"/><path class="o" fill="#f7c3d9" d="M56 92H70V99H56Z"/></g></g>
<g class="head"><path class="o" fill="#74a9e2" d="M76 17C54 10 46 26 51 36C42 44 46 56 54 58C52 66 60 72 66 68L80 50Z"/><path class="l" d="M72 24C60 24 58 32 60 38M62 42C55 46 56 53 61 57"/>
<path class="o" fill="#d9e9fb" d="M66 23C62 12 68 8 75 13L79 22Z"/><path class="o" fill="#ff9cc4" d="M85 20L94 1L98 21Z"/><path class="l" d="M88 14L96 17M91 8L95 10"/>
<path class="o" fill="#d9e9fb" d="M64 40C64 26 74 17 88 17C103 17 113 28 114 41C115 55 105 62 89 62C73 62 64 54 64 40Z"/>
<path class="o" fill="#fbdcf0" d="M113 41C115 55 105 62 92 62C89 50 101 42 113 41Z"/><circle cx="106" cy="48" r="1.9" fill="#c9628f"/><path class="l" d="M99 55Q103 58 107 55"/>
<path class="l" d="M82 40Q88 45 94 39M83 42L80 43M87 43L86 46"/>
<path class="o" fill="#fbdcf0" d="M72 22C78 12 92 13 100 20C95 27 86 24 82 30C79 25 75 26 72 22Z"/>
<path fill="#8fbdf0" stroke="#17142b" stroke-width="2" stroke-linejoin="round" d="M90 21C80 11 74 17 77 25C80 31 87 27 90 23C93 28 101 30 103 24C105 16 98 12 90 21Z"/><circle cx="90" cy="22" r="2.6" fill="#8fbdf0" stroke="#17142b" stroke-width="1.6"/></g></g></svg>`;
class Guide {
  // steps: { at: () => element, say, go? }. go gets the page ready, such as switching tabs
  constructor(root, home) { // home is its picture at the top of the page, hidden while it is out
    this.root = root; this.home = home;
    this.on = false; this.x = this.y = null; this.pet = document.createElement('div'); this.pet.id = 'pet'; this.pet.innerHTML = UNICORN; this.pet.hidden = true;
    this.box = document.createElement('div'); this.box.id = 'tip'; this.box.hidden = true; this.box.innerHTML = '<p role="status"></p><div><button>dismiss</button><button class="hot">next</button></div>';
    [this.no, this.yes] = this.box.querySelectorAll('button'); this.no.onclick = () => this.back(); this.yes.onclick = () => this.step(this.i + 1);
    root.append(this.pet, this.box); addEventListener('resize', () => this.stay()); root.addEventListener('scroll', () => this.stay(), true); addEventListener('keydown', e => { if (e.key === 'Escape') this.back(); });
  }
  start(steps, from = this.home) { this.stop(); this.steps = steps; this.on = true; Object.assign(this, this.over(from)); this.root.classList.add('out'); this.put(0); this.pet.hidden = false; this.pet.getBoundingClientRect(); this.watch = setInterval(() => this.stay(), 400); this.step(0); }
  stop() { if (!this.on) return; this.on = false; clearInterval(this.watch); clearTimeout(this.walk); this.mark(null); this.pet.hidden = this.box.hidden = true; this.root.classList.remove('out'); }
  over(el) { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2 - 48, y: r.top + r.height / 2 - 42 }; }
  back() { // walks home, then becomes the picture again
    if (!this.on) return; clearTimeout(this.walk); this.mark(null); this.box.hidden = true; this.root.scrollTop = 0; this.go(this.over(this.home), () => this.stop());
  }
  go(to, then) {
    const ms = matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : Math.min(2200, 300 + Math.hypot(to.x - this.x, to.y - this.y) * 3.2); this.moving = true;
    this.pet.classList.toggle('left', to.x < this.x - 4); this.pet.classList.add('walking'); this.x = to.x; this.y = to.y; this.put(ms);
    clearTimeout(this.walk); this.walk = setTimeout(() => { this.moving = false; this.pet.classList.remove('walking'); then(); }, ms);
  }
  mark(el) { this.el?.classList.remove('guided'); this.el = el; el?.classList.add('guided'); }
  put(ms) { this.pet.style.transitionDuration = ms + 'ms'; this.pet.style.transform = `translate(${this.x}px,${this.y}px)`; }
  // Where the unicorn and its text fit: under the thing it shows, or above when there is no room
  spot() {
    const r = this.el.getBoundingClientRect(), W = 96, H = 83, w = this.box.offsetWidth || 260, h = this.box.offsetHeight || 120, all = H + h + 6, clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const y = clamp(r.bottom + 10 + all < innerHeight ? r.bottom + 10 : r.top - 10 - all, 8, Math.max(8, innerHeight - all - 8)), x = clamp(r.left + r.width / 2 - W / 2, 8, innerWidth - W - 8);
    return { x, y, bx: clamp(x + W / 2 - w / 2, 8, innerWidth - w - 8), by: y + H + 6 };
  }
  stay() { // keeps up with scrolling and cards that load
    if (!this.on || this.moving || !this.el) return; if (!this.el.offsetParent) return this.stop(); const s = this.spot(); if (s.x !== this.x || s.y !== this.y) { this.x = s.x; this.y = s.y; this.put(0); } this.box.style.transform = `translate(${s.bx}px,${s.by}px)`;
  }
  step(i) {
    if (i >= this.steps.length) return this.back(); const s = this.steps[this.i = i]; this.moving = true; s.go?.(); this.mark(null); const el = s.at();
    this.box.querySelector('p').textContent = s.say; const last = i === this.steps.length - 1; this.no.hidden = last; this.yes.textContent = last ? 'done' : 'next';
    if (!(el.closest('#corner'))) el.scrollIntoView({ block: 'center' }); this.box.hidden = false; this.box.style.visibility = 'hidden'; this.mark(el);
    this.go(this.spot(), () => { this.box.style.visibility = ''; this.stay(); });
  }
}
