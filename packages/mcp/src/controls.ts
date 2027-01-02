// Served as an external script under the landing page's same-origin CSP.
export const controls = `
const byId = id => document.getElementById(id);
const menu = byId('menu');
const turns = document.querySelectorAll('[data-turn]');
function revision(i){
  for(const frame of document.querySelectorAll('[data-revision]')) frame.hidden=Number(frame.dataset.revision)!==i;
}
for(const turn of turns){
  const i=Number(turn.dataset.turn);
  const panel=document.querySelector('[data-payload="'+i+'"]');
  const apply=panel.querySelector('.apply'), stale=panel.querySelector('.stale'), status=panel.querySelector('[role=status]');
  const hint=status?.textContent;
  function display(changed){
    revision(Math.max(0,i-1)+Number(changed));
    if(!apply) return;
    apply.textContent=changed?'Undo in demo':'Apply patch';
    stale.hidden=!changed;
    status.textContent=changed?status.dataset.applied:hint;
  }
  turn.onclick=()=>{
    for(const b of turns) b.setAttribute('aria-pressed',String(b===turn));
    for(const el of document.querySelectorAll('[data-payload]')) el.hidden=el!==panel;
    display(false);
  };
  if(apply){
    apply.onclick=()=>display(stale.hidden);
    stale.onclick=()=>{ status.textContent=status.dataset.conflict; };
  }
}
const nav = byId('nav');
function toggle(open) {
  nav.classList.toggle('open',open);
  menu.setAttribute('aria-expanded',String(open));
}
menu.onclick = () => toggle(!nav.classList.contains('open'));
nav.onclick = () => toggle(false);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && nav.classList.contains('open')) {
    toggle(false);
    menu.focus();
  }
});
for (const q of document.querySelectorAll('[data-ask]')) {
  q.onclick = () => {
    const id = q.dataset.ask;
    for (const b of document.querySelectorAll('[data-ask]')) b.setAttribute('aria-pressed', String(b === q));
    for (const r of document.querySelectorAll('[data-reply]')) r.hidden = r.dataset.reply !== id;
    for (const v of document.querySelectorAll('[data-qview]')) v.hidden = v.dataset.qview !== id;
  };
}
let timeout;
function copiedLabel(button) {
  if (button.dataset.copied) return button.dataset.copied;
  const key = button.dataset.copy || '';
  if (key === 'cc') return 'Command copied';
  if (key === 'cfg') return 'Config copied';
  if (key === 'address') return 'MCP URL copied';
  if (key === 'source' || key.startsWith('src-')) return 'Source copied';
  return 'Copied';
}
for (const button of document.querySelectorAll('[data-copy]')) {
  button.onclick = async () => {
    const target = byId(button.dataset.copy);
    const notice = byId('notice');
    try {
      await navigator.clipboard.writeText(target.textContent);
      notice.textContent = copiedLabel(button);
    } catch {
      const range = document.createRange();
      range.selectNodeContents(target);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      notice.textContent = 'Selected. Press Ctrl+C or ⌘C to copy.';
    }
    clearTimeout(timeout);
    timeout = setTimeout(() => { notice.textContent = ''; },2500);
  };
}
const scene = byId('scene');
const zoom = byId('zoom');
zoom.onclick = () => {
  const enlarged = scene.classList.toggle('zoomed');
  zoom.setAttribute('aria-pressed',String(enlarged));
  scene.scrollLeft = (scene.scrollWidth - scene.clientWidth) / 2;
};
let stopActive = () => {};
function player(root, board, play, back, next, lines, status, initial=0, changed=()=>{}) {
  const parts = board.querySelectorAll('[data-step]');
  let current = 0, timer, opening = true;
  function show(step) {
    current = step;
    changed(step);
    const caption = lines[step-1]?.dataset.caption;
    status.textContent = step ? step+' / '+lines.length+(caption?' · '+caption:'') : 'Overview';
    back.disabled = !step;
    for (const part of parts) {
      const pos = Number(part.dataset.step);
      part.classList.toggle('future',step>0 && pos>step);
      part.classList.toggle('selected',pos===step);
    }
    lines.forEach((line,i)=>{
      line.classList.toggle('active',i+1===step);
      line.setAttribute('aria-pressed',String(i+1===step));
    });
  }
  function pause() {
    clearInterval(timer);
    timer = undefined;
    play.classList.remove('playing');
    play.setAttribute('aria-label','Play sequence');
    if(play.lastElementChild.tagName==='SPAN') play.lastElementChild.textContent='Replay';
  }
  function seek(n) {
    stopActive();
    opening=false;
    show(Math.max(0,n) % (lines.length+1));
  }
  function togglePlayback() {
    if(timer) return pause();
    stopActive();
    stopActive = pause;
    if(current===lines.length || opening) show(0);
    opening=false;
    show(current+1);
    if(current===lines.length) return;
    play.classList.add('playing');
    play.setAttribute('aria-label','Pause sequence');
    if(play.lastElementChild.tagName==='SPAN') play.lastElementChild.textContent='Pause';
    timer = setInterval(()=>{
      show(current+1);
      if(current===lines.length) pause();
    },1800);
  }
  lines.forEach((line,i)=>{
    line.onclick = () => seek(i+1);
    if(line.tagName==='BUTTON') return;
    line.tabIndex=0;
    line.setAttribute('role','button');
    line.onkeydown = e => {
      if (e.key===' ' || e.key==='Enter') { e.preventDefault(); line.click(); }
    };
  });
  back.onclick = () => seek(current-1);
  next.onclick = () => seek(current+1);
  play.onclick = togglePlayback;
  root.onkeydown = e => {
    if(e.altKey || e.ctrlKey || e.metaKey || e.target.closest('details')) return;
    if (e.key==='ArrowRight') seek(current+1);
    else if (e.key==='ArrowLeft') seek(current-1);
    else if (e.target===board && e.key===' ') togglePlayback();
    else return;
    e.preventDefault();
  };
  show(initial);
}
player(byId('syntax'),scene,byId('play'),byId('back'),byId('next'),
  [...document.querySelectorAll('#source span')].filter(line=>line.querySelector('b')),byId('position'));
const agents=document.querySelectorAll('[data-agent]');
for(const b of agents) b.onclick=()=>{
  for(const o of agents) o.setAttribute('aria-pressed',String(o===b));
  for(const x of document.querySelectorAll('[data-exchange]')) x.hidden=x.dataset.exchange!==b.dataset.agent;
};
const coded=byId('lesson-code');
if(coded){
  const q=sel=>coded.querySelector(sel);
  player(coded,q('.replay'),q('[data-play]'),q('[data-prev]'),q('[data-next]'),[...coded.querySelectorAll('[data-caption]')],q('.scrub output'));
}
const plans=document.querySelectorAll('[data-plan]');
for(const b of plans) b.onclick=()=>{
  for(const o of plans) o.setAttribute('aria-pressed',String(o===b));
  for(const st of document.querySelectorAll('[data-plan-state]')) st.hidden=st.dataset.planState!==b.dataset.plan;
};
// each plan (the spec and every task) has its own step player; a checkpoint button or a task in the plan map opens it
const designs=document.querySelectorAll('[data-design]');
for(const d of designs){
  const q=sel=>d.querySelector(sel);
  player(d,q('.replay'),q('[data-play]'),q('[data-prev]'),q('[data-next]'),[...d.querySelectorAll('[data-caption]')],q('.scrub output'));
}
const openers=document.querySelectorAll('[data-open]');
function openPlan(key,scroll){
  const target=document.querySelector('[data-design="'+key+'"]');
  if(!target) return;
  stopActive();
  for(const d of designs) d.hidden=d!==target;
  for(const o of openers) o.setAttribute('aria-pressed',String(o.dataset.open===key));
  for(const n of document.querySelectorAll('#lesson-plan .plan-state [data-part]')) n.classList.toggle('picked',n.dataset.part===key);
  if(scroll && target.getBoundingClientRect().top>innerHeight*.6) target.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
}
for(const o of openers) o.onclick=()=>openPlan(o.dataset.open,false);
for(const n of document.querySelectorAll('#lesson-plan .plan-state [data-part]')){
  if(!document.querySelector('[data-design="'+n.dataset.part+'"]')) continue;
  n.classList.add('opens');
  n.onclick=()=>openPlan(n.dataset.part,true);
}
document.addEventListener('visibilitychange',()=>{ if(document.hidden) stopActive(); });
const sizes = document.querySelectorAll('[data-size]');
for(const size of sizes) size.onclick = () => {
  for(const button of sizes){
    button.setAttribute('aria-pressed',String(button === size));
    byId('system-'+button.dataset.size).hidden = button !== size;
  }
};
const choices = document.querySelectorAll('[data-view]');
for(const choice of choices) choice.onclick = () => {
  for(const button of choices){
    const active = button === choice;
    button.setAttribute('aria-pressed',String(active));
    byId('sample-'+button.dataset.view).hidden = !active;
  }
};
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
// Count the headline number up from zero each time a benchmark panel appears.
function count(panel) {
  const el = panel && panel.querySelector('strong');
  if (!el || still || !/^[0-9]/.test(el.dataset.end ?? el.textContent)) return;
  const text = el.dataset.end ??= el.textContent, num = text.match(/^[0-9.]+/)[0];
  const end = parseFloat(num), unit = text.slice(num.length), places = (num.split('.')[1] ?? '').length;
  const t0 = performance.now();
  const tick = now => {
    const k = Math.min(1,(now-t0)/900), eased = 1-Math.pow(1-k,3);
    el.textContent = (end*eased).toFixed(places)+unit;
    if (k<1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
for (const size of document.querySelectorAll('[data-size]')) size.addEventListener('click', () => count(byId('system-'+size.dataset.size)));
// Reveal sections below the fold as they scroll in; anything already on screen stays put.
if (!still && 'IntersectionObserver' in window) {
  const io = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) {
      e.target.classList.add('in');
      io.unobserve(e.target);
      if (e.target.id === 'benchmarks') count(e.target.querySelector('.comparison:not([hidden])'));
    }
  }, { rootMargin: '0px 0px -12% 0px' });
  for (const el of document.querySelectorAll('main .story, main .demo, main .block')) {
    if (el.getBoundingClientRect().top > innerHeight) { el.classList.add('reveal'); io.observe(el); }
    else el.classList.add('in');
  }
} else for (const el of document.querySelectorAll('main .block')) el.classList.add('in');
`;
