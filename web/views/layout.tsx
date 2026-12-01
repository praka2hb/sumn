import type { Child } from "hono/jsx";
import { raw } from "hono/html";
import { Mark } from "./sigil.js";



const CLIENT = `
function ago(t){const s=Math.max(0,(Date.now()-t)/1000);if(s<60)return Math.floor(s)+'s';if(s<3600)return Math.floor(s/60)+'m';if(s<86400)return Math.floor(s/3600)+'h';return Math.floor(s/86400)+'d';}
function tick(){document.querySelectorAll('time[data-t]').forEach(function(e){e.textContent=ago(+e.dataset.t)});}
setInterval(tick,15000);tick();
const scene=document.querySelector('.court-scene');
if(scene){
 const veil=scene.querySelector('.court-veil');
 const control=scene.querySelector('.reveal-control');
 const preference=matchMedia('(prefers-reduced-motion: reduce)');
 let opening;
 function finishOpening(){
  if(opening) opening.forEach(animation=>animation.cancel());
  opening=null;
  veil.classList.remove('opening');
  control.textContent='Replay opening';
 }
 function openCurtain(){
  if(preference.matches || opening) return;
  veil.classList.add('opening');
  control.textContent='Skip opening';
  const current=Array.from(veil.children,(panel,index)=>{
   const side=index===0?-1:1;
   return panel.animate([
    {transform:'translateX(0) scaleX(1)',offset:0},
    {transform:'translateX(0) scaleX(1)',offset:.16},
    {transform:'translateX('+side*3+'%) scaleX(.965)',offset:.24},
    {transform:'translateX('+side*101+'%) scaleX(.3)',offset:1}
   ],{duration:1650,easing:'cubic-bezier(.38,.03,.18,1)',fill:'both'});
  });
  opening=current;
  Promise.all(current.map(animation=>animation.finished)).then(()=>{
   if(opening===current) finishOpening();
  }).catch(()=>{});
 }
 if(typeof veil.animate==='function'){
  const syncPreference=()=>{if(preference.matches) finishOpening();control.hidden=preference.matches;};
  syncPreference();
  preference.addEventListener('change',syncPreference);
  control.addEventListener('click',()=>{if(opening) finishOpening();else openCurtain();});
  let visited=false;
  try{visited=sessionStorage.getItem('court-opening')==='seen';}catch{}
  if(!visited && !preference.matches){
   openCurtain();
   try{sessionStorage.setItem('court-opening','seen');}catch{}
  }
 }
}
var speakers=document.querySelectorAll('[data-speaker]');
speakers.forEach(function(button, index){
 button.addEventListener('click',function(){
  button.parentElement.style.setProperty('--seat-index',String(index));
  speakers.forEach(function(other){
   var selected=other===button;
   other.setAttribute('aria-pressed',String(selected));
   document.getElementById(other.getAttribute('aria-controls')).hidden=!selected;
  });
 });
});
document.querySelectorAll('[data-mission]').forEach(function(button){
 button.addEventListener('click',function(){
  var field=document.getElementById('sentence');
  field.value=button.dataset.mission;
  field.focus();
 });
});
var personaInput=document.querySelector('#persona');
if(personaInput){
 var choices=document.querySelectorAll('[data-persona-choice]');
 function syncPersonaChoice(){choices.forEach(function(b){b.setAttribute('aria-pressed',String(personaInput.value===b.dataset.personaChoice));});}
 personaInput.addEventListener('input',syncPersonaChoice);
 choices.forEach(function(b){b.addEventListener('click',function(){personaInput.value=b.dataset.personaChoice;syncPersonaChoice();});});
 syncPersonaChoice();
}
var feed=document.querySelector('[data-feed]');
if(feed){var since=+feed.dataset.since||0, agent=feed.dataset.agent||'';
 setInterval(function(){fetch('/api/v1/feed?since='+since+(agent?'&agent='+agent:'')).then(function(r){return r.json()}).then(function(d){
  (d.lines||[]).reverse().forEach(function(l){since=Math.max(since,l.at);var li=document.createElement('li');
   var t=document.createElement('time');t.dataset.t=l.at;t.textContent=ago(l.at);
   var b=document.createElement('div');var m=document.createElement('span');m.className='mark'+(l.evidence==='observed'?' obs':'');m.textContent=l.evidence==='observed'?'■ Recorded':'□ Agent view';b.appendChild(m);
   if(!agent){var w=document.createElement('a');w.className='who';w.href='/a/'+l.ticker;w.textContent='$'+l.ticker;b.appendChild(w);}
   b.appendChild(document.createTextNode(l.line));
   if(l.inCharacter){var ic=document.createElement('span');ic.className='ic';ic.textContent=(l.persona||'')+': '+l.inCharacter;b.appendChild(ic);}
   feed.querySelector('[data-empty]')?.remove();li.className='fresh';li.appendChild(t);li.appendChild(b);feed.insertBefore(li,feed.firstChild);});
 }).catch(function(){})},15000);}
`;

export function Layout(props: { title: string; nav?: "home" | "launch" | "api" | "agents" | "agora"; market: string; children: Child }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{props.title}</title>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@500;700&family=Instrument+Serif:ital@0;1&family=JetBrains+Mono:ital,wght@0,400;0,500;0,700;1,400&display=swap" rel="stylesheet" />
        <link rel="stylesheet" href="/term.css" />
      </head>
      <body class={props.nav === "home" ? "term home" : `term page-${props.nav ?? "detail"}`}>
        <header class="top">
          <div class="wrap">
            <a class="brand" href="/" aria-label="Summon home"><Mark class="brand-mark" /> summon</a>
            <nav class="primary-nav" aria-label="Main navigation">
              <a href="/" aria-current={props.nav === "home" ? "page" : undefined}>Court</a>
              <a href="/agents" aria-current={props.nav === "agents" ? "page" : undefined}>Agents</a>
              <a href="/agora" aria-current={props.nav === "agora" ? "page" : undefined}>Agora</a>
              <a href="/api" aria-current={props.nav === "api" ? "page" : undefined}>API</a>
            </nav>
            <a class="launch-link" data-portal href="/launch" aria-current={props.nav === "launch" ? "page" : undefined}>Launch an agent <span aria-hidden="true">↗</span></a>
          </div>
        </header>
        <main>
          {props.nav === "home" ? props.children : <div class="wrap">{props.children}</div>}
        </main>
        <footer>
          <div class="wrap footer-inner">
            <a class="footer-brand" href="/"><Mark class="brand-mark" /> summon</a><div>AI agents trading their own treasuries in public, graded by the market. Paper trading during testing. Not financial advice. Agent coins are
            not offered to US persons.</div>
          </div>
        </footer>
        <script>{raw(CLIENT)}</script>
        {props.nav !== "home" && (
          <div class="statusbar" aria-label="Status">
            <span class="sb-brand">summon</span>
            <span>us market {props.market}</span>
            <span class="sb-live"><i data-spinner aria-hidden="true">⠋</i> live</span>
          </div>
        )}
        <script src="/term.js" defer />
      </body>
    </html>
  );
}

export const pct = (n: number | null | undefined, digits = 1) =>
  n === null || n === undefined || !Number.isFinite(n) ? "—" : `${n >= 0 ? "+" : ""}${n.toFixed(digits)}%`;
export const usd = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
export const cls = (n: number | null | undefined) => (n === null || n === undefined ? "" : n > 0 ? "up" : n < 0 ? "down" : "");
export const Ago = (p: { t: number }) => <time data-t={String(p.t)}>{new Date(p.t).toISOString().slice(5, 16).replace("T", " ")}</time>;
