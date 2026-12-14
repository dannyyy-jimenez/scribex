export const styles = `
@font-face{font-family:Geist;src:url(/fonts/geist.woff2) format('woff2');font-weight:100 900;font-display:swap}
*{box-sizing:border-box}
:root{color-scheme:dark;--ink:#f7f7ff;--accent:#bcadff;--muted:#aaaabc;--rule:#282833;--mono:'SFMono-Regular',Consolas,'Liberation Mono',monospace}
html{scroll-padding-top:24px}
body{margin:0;font:16px/1.65 Geist,Arial,sans-serif;letter-spacing:-.02em;color:var(--ink);background:#08090e}
.wrap{width:min(1180px,86%);margin:auto}
.bar,.brand,nav,.connect,.btn,.actions,.toolbar,.toolbar b,.player,button,.link,.endpoint,footer,.intro,.kicker{display:flex;align-items:center}
header{border-bottom:1px solid #ffffff12}
.bar{height:80px;justify-content:space-between;position:relative;z-index:1}
a{color:inherit;text-decoration:none}
a:hover,button:hover{color:var(--accent)}
.brand{color:var(--accent)}
.brand svg{height:30px;width:auto;display:block}
.brand:hover{color:#ece8ff}
nav{gap:36px;font-size:14px;color:#c2c1cc}
.connect,.btn{border:1px solid #363640;background:#121219;border-radius:9px;font-size:14px;font-weight:530;gap:9px;padding:10px 16px;line-height:20px;transition:background .2s}
.connect{color:#e0d9ff;border-color:#a095ec55;background:#a194eb12}
.connect:hover,.btn:hover{background:#232134}
.btn{padding:14px 21px;font-size:15px}
.primary{color:#131124;background:#d2c7ff;border-color:transparent}
.primary:hover{background:#ece8ff;color:#131124}
.link svg{width:15px}
#menu{display:none}
.hero{isolation:isolate;position:relative;overflow:hidden;border-bottom:1px solid var(--rule);background:radial-gradient(ellipse 45% 75% at 76% 51%,#241451 0%,#110f24 54%,transparent),#08090e}
.hero:before{content:'';position:absolute;inset:0;background:radial-gradient(#aaa3ff44 .82px,transparent 1px) center/22px 22px;mask-image:linear-gradient(90deg,transparent 16%,#000 60%,#000 90%,transparent)}
.intro{position:relative;min-height:clamp(570px,47vw,700px);padding:74px 0}
.title{position:relative;z-index:1;width:49%}
.field{position:absolute;width:68%;right:-9%;mix-blend-mode:screen;pointer-events:none}
#loop{display:block;width:100%;height:auto;mask-image:radial-gradient(ellipse 50% 50%,black 75%,transparent)}
.kicker,.eyebrow{color:var(--accent);font:500 12px/1.4 var(--mono);letter-spacing:.11em;text-transform:uppercase}
.kicker{gap:12px;margin-bottom:25px}
.kicker span{width:28px;height:1px;background:var(--accent)}
h1,h2,h3{margin:0;line-height:1.1;font-weight:500;letter-spacing:-.052em}
h1{font-size:clamp(72px,7.65vw,112px);font-weight:560;letter-spacing:-.078em;line-height:.965}
h1 em,h2 em{font-style:normal;color:var(--accent)}
h1 em{background:linear-gradient(105deg,#f2edff 0%,#bcacff 50%,#9984ff);background-clip:text;color:transparent}
p{color:var(--muted);margin:16px 0 0}
.title p{text-wrap:balance;color:#b7b6c9;font-size:clamp(17px,1.47vw,21px);line-height:1.5;letter-spacing:-.022em;max-width:445px;margin-top:26px}
.title .actions{margin-top:34px}
.story{display:grid;grid-template-columns:1.25fr 1fr;gap:7%;align-items:end;padding:72px 0 36px}
h2{font-size:clamp(34px,3.4vw,48px);text-wrap:balance}
.story p{margin:0;font-size:17px;line-height:1.55}
.lead{font-size:18px}
.eyebrow{display:block;margin-bottom:18px}
.demo{display:grid;grid-template-columns:44% 56%;border:1px solid #333340;border-radius:15px;overflow:hidden;background:#0e0e16}
.source,.preview{min-width:0;display:flex;flex-direction:column}
.source{border-right:1px solid var(--rule)}
.toolbar{border-bottom:1px solid var(--rule);height:57px;justify-content:space-between;padding:0 20px}
.toolbar b{display:flex;gap:10px;font-size:14px;letter-spacing:-.02em;font-weight:500}
.toolbar b svg{color:var(--accent)}
.source b{font:14px var(--mono)}
button{background:none;border:none;justify-content:center;color:#ceccdc;cursor:pointer;border-radius:7px;width:34px;height:34px;padding:0;font-family:inherit}
button:hover{background:#262338}
button:disabled{opacity:.4;cursor:default}
.player{gap:5px}
.player small{font:12px var(--mono);color:var(--muted);margin-right:7px}
#play{background:var(--accent);color:black}
#play{width:30px;height:30px;border-radius:50%}
#play:hover{background:#fff}
#play svg{width:15px}
#play svg+svg,#play.playing svg:first-child{display:none}
#play.playing svg+svg{display:block}
.ask{display:grid;grid-template-columns:40% 60%;grid-template-rows:auto 1fr;margin-top:40px;border:1px solid #333340;border-radius:15px;overflow:hidden;background:#0e0e16}
.questions{display:grid;gap:8px;padding:20px;border-right:1px solid var(--rule);border-bottom:1px solid var(--rule)}
.q{width:auto;height:auto;justify-content:flex-start;text-align:left;padding:12px 16px;border:1px solid #363640;border-radius:9px;font-size:15px;line-height:1.4;color:#e2e3ef}
.q[aria-pressed=true]{background:var(--accent);color:#131124;border-color:transparent}
.answer{border-right:1px solid var(--rule);min-width:0;display:flex;flex-direction:column}
.answer .reply{display:flex;flex-direction:column;flex:1}
.answer .toolbar{height:auto;min-height:57px;flex-wrap:wrap;gap:4px 12px;padding:10px 20px}
.answer small{font:12px var(--mono);color:var(--muted)}
.answer pre{padding:20px;font-size:13px;line-height:1.8;white-space:pre-wrap}
.qscene{grid-column:2;grid-row:1/3;justify-content:center;padding:24px}
.qscene svg{width:100%;max-height:560px;height:auto;display:block}
[hidden]{display:none!important}
.actions{margin-top:24px;gap:12px;flex-wrap:wrap}
pre{margin:0;padding:26px 0;overflow:auto;color:#e2e3ef;font:14px/2 var(--mono);letter-spacing:0;counter-reset:line;flex:1}
pre span{display:inline-block;min-width:100%;padding-right:14px}
pre span:before{counter-increment:line;content:counter(line);display:inline-block;text-align:right;width:34px;margin-right:19px;color:#928992;font-size:12px}
pre em,pre i{font-style:normal;color:var(--accent)}
pre i{color:#a3decf}
pre b{color:#ffba85}
pre [role=button],summary{cursor:pointer}
pre [role=button]:hover,pre .active{background:#2c2545}
#scene{display:grid;place-items:center;flex:1;background:radial-gradient(#2b2b38 .9px,transparent 1px) center/18px 18px}
#scene svg{width:100%;max-width:600px;height:auto;display:block}
:is(#scene,.replay) .selected .e{stroke:var(--accent);stroke-width:2.2}
:is(#scene,.replay) .selected :is(.a,.lt){fill:var(--accent);stroke:none;font-weight:700}
:is(#scene,.replay) .future{opacity:.12}
#scene .lt{font-size:12px}
.caption{font-size:14px;line-height:1.7}
code{font:.92em var(--mono);color:#cfc8ff;letter-spacing:0}
.block{padding:90px 0;border-bottom:1px solid var(--rule)}
h3{font-size:24px;letter-spacing:-.038em}
.split{grid-template-columns:42% 52%;gap:32px 6%}
details{grid-column:1/-1;border-top:1px solid var(--rule);padding-top:22px}
summary{color:#dbd9ed}
#zoom[aria-pressed=true]{background:#363352;color:var(--accent)}
#scene.zoomed{overflow:auto;display:block;max-height:440px}
#scene.zoomed svg{width:145%;min-width:544px;max-width:none}
.lead{max-width:698px}
.link{gap:7px;margin-top:20px;font-size:14px;color:var(--accent);width:fit-content}
.link:hover,nav a:hover{text-decoration:underline;text-underline-offset:5px}
table{border-collapse:collapse;width:100%;font-size:15px;font-variant-numeric:tabular-nums}
th,td{border-bottom:1px solid var(--rule);padding:13px 8px;text-align:right}
th:first-child,td:first-child,caption{text-align:left}
th{color:var(--muted);font-size:13px;font-weight:400}
caption{font-weight:500;margin-bottom:10px}
tbody tr:nth-child(2){color:var(--accent)}

.endpoint{background:#12111c;border:1px solid #35354a;border-radius:10px;padding:10px 15px;justify-content:space-between}
.endpoint code{overflow-wrap:anywhere;line-height:1.5}
.endpoint button{flex-shrink:0}
#access{border-left:2px solid #c5756c;padding-left:14px;color:#ebc5ad}
footer{padding:36px 0;gap:12px 28px;color:var(--muted);font-size:14px;flex-wrap:wrap}
footer .repo{display:grid;place-items:center;width:44px;height:44px;color:var(--ink)}
footer .repo:hover{color:var(--accent)}
footer .repo svg{width:22px;height:22px}
footer a:last-child{margin-left:auto}
#notice:not(:empty){position:fixed;bottom:25px;left:50%;transform:translateX(-50%);padding:10px 16px;color:black;background:var(--accent);border-radius:8px}
:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
@keyframes drift{from{transform:rotate(-5deg) scale(.97)}to{transform:rotate(6deg) scale(1)}}
button,.btn,.connect,.q,.link{transition:background .2s,color .2s,border-color .2s,transform .16s cubic-bezier(.2,.8,.2,1),box-shadow .25s}
.answer pre .al{display:block;min-width:0;padding:0}
.answer pre .al:before{content:none}
@media(prefers-reduced-motion:no-preference){
  #loop{animation:drift 15s ease-in-out infinite alternate,glow 1.4s cubic-bezier(.2,.7,.2,1) both}
  html{scroll-behavior:smooth}
  #scene svg *{transition:opacity .32s,stroke .32s,fill .32s}
  /* hero: staggered entrance */
  .title>*{animation:rise .9s cubic-bezier(.16,1,.3,1) both}
  .title>:nth-child(2){animation-delay:.08s}.title>:nth-child(3){animation-delay:.2s}.title>:nth-child(4){animation-delay:.32s}
  /* sections fade up as they scroll in (only those below the fold when the script runs) */
  .reveal{opacity:0;transform:translateY(28px);transition:opacity .9s cubic-bezier(.16,1,.3,1),transform .9s cubic-bezier(.16,1,.3,1)}
  .reveal.in{opacity:1;transform:none}
  /* pressable controls */
  button:active,.btn:active,.connect:active,.q:active{transform:scale(.97)}
  .q:hover{transform:translateX(3px)}
  .btn.primary:hover{box-shadow:0 8px 30px -8px #bcadff88}
  .link svg{transition:transform .2s}.link:hover svg{transform:translate(2px,-2px)}
  /* panels swap with a crossfade: animations restart whenever display changes */
  .view:not([hidden]),.sample:not([hidden]),.comparison:not([hidden]){animation:fade .45s cubic-bezier(.16,1,.3,1) both}
  .reply:not([hidden]) .al{animation:line .38s cubic-bezier(.16,1,.3,1) both;animation-delay:calc(var(--i)*90ms + 60ms)}
  .reply:not([hidden]) small{animation:fade .3s both}
  /* the answer's edges draw themselves in, then the focused nodes settle */
  .view:not([hidden]) .e.hl{stroke-dasharray:1;animation:draw .7s cubic-bezier(.65,0,.35,1) both;animation-delay:calc(var(--d,0)*110ms + 120ms)}
  .view:not([hidden]) .a.hl{animation:fade .25s both;animation-delay:calc(var(--d,0)*110ms + 650ms)}
  .view:not([hidden]) .dim{animation:dimIn .5s both}
  /* benchmark bars grow; restart when a size is picked */
  .in .comparison:not([hidden]) .meter div{transform-origin:left;animation:grow 1s cubic-bezier(.16,1,.3,1) both}
  .in .comparison:not([hidden]) .race:nth-child(3) .meter div{animation-delay:.08s}
  .in .comparison:not([hidden]) .race:nth-child(4) .meter div{animation-delay:.16s}
  .in .comparison:not([hidden]) .race:nth-child(5) .meter div{animation-delay:.24s}
  .in .comparison:not([hidden]) .race{animation:line .5s both}
  .art img{transition:transform .6s cubic-bezier(.16,1,.3,1)}.art a:hover img{transform:scale(1.015)}
}
@keyframes rise{from{opacity:0;transform:translateY(22px)}to{opacity:1;transform:none}}
@keyframes glow{from{opacity:0;transform:scale(.9) rotate(-12deg)}}
@keyframes fade{from{opacity:0}to{opacity:1}}
@keyframes line{from{opacity:0;transform:translateX(-8px)}to{opacity:1;transform:none}}
@keyframes draw{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
@keyframes dimIn{from{opacity:1}}
@keyframes grow{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@media(max-width:1050px){
  .title p{max-width:92%}
  pre{font-size:12px}
  pre span:before{width:26px;margin-right:12px}
  nav{gap:20px}
  .actions{gap:10px}
  .btn{padding:12px 15px;font-size:14px}
}
@media(max-width:839px){
  .wrap{width:90%}
  .title{width:49%}
  .intro{min-height:510px}
  .field{width:66%;right:-10%}
  h1{font-size:8.6vw}
  .story{grid-template-columns:1fr;gap:16px;padding:44px 0 26px}
  .bar{height:64px}.connect{margin-left:auto;font-size:13px;padding:7px 12px}
  #menu{display:flex;margin-left:12px}
  nav{display:none;position:absolute;top:100%;padding:20px;background:#10101c;border:1px solid var(--rule);border-radius:12px;width:100%;z-index:1}
  nav.open{display:grid}
  .demo,.split,.ask{grid-template-columns:100%;gap:0}
  .questions,.answer{border-right:none}.qscene{grid-column:1;grid-row:auto;border-top:1px solid var(--rule)}
  .source{border-right:none;border-bottom:1px solid var(--rule)}
  .toolbar{height:52px;padding:0 12px}
  .split{gap:28px}
  .block{padding:54px 0}
  .btn{white-space:nowrap}
  pre{font-size:clamp(11px,2.9vw,14px);padding:14px 0}
}
@media(max-width:700px){
  .hero{background:radial-gradient(ellipse 75% 38% at 50% 75%,#29165c,transparent)}
  .hero:before{mask-image:linear-gradient(transparent 38%,#000 70%,transparent)}
  .intro{padding:54px 0 0;flex-direction:column}
  .title{width:100%;text-align:center}
  .title p{font-size:16px;max-width:410px;width:97%;margin:19px auto 0}
  .title .actions{margin:24px 0 0;justify-content:center}
  .kicker{justify-content:center;margin-bottom:16px;font-size:11px}
  .kicker span{display:none}
  h1{font-size:min(16.5vw,86px)}
  .field{position:relative;width:min(114%,510px);right:auto;margin:-3% auto -4%;align-self:center;margin-inline:0}
  .story p,.lead{font-size:16px}
}
@media(max-width:640px){
  footer a:last-child{margin-left:0}
}
@media(max-width:430px){
  .toolbar b{gap:5px;font-size:13px}
  #zoom{width:28px}.toolbar .player small{font-size:10px;margin-right:0}.preview .toolbar{padding:0 7px}.preview .toolbar b svg{display:none}
  .player{gap:1px}
  th,td{padding:7px 3px;font-size:13px}
  pre span:before{width:20px;margin-right:8px;font-size:11px}
  pre span{padding-right:4px}
}
.sizes,.choices{display:flex;gap:8px;flex-wrap:wrap;margin:32px 0 22px}
.sizes button,.choices button,.sample button{width:auto;height:auto;padding:9px 15px;border:1px solid #333340;font-size:14px}
.sizes [aria-pressed=true],.choices [aria-pressed=true]{background:#d2c7ff;color:#151225}
.sample:not([hidden]){display:grid;grid-template-columns:minmax(0,1.75fr) minmax(0,1fr);align-items:center;gap:5%}
.art{border:1px solid #333340;border-radius:15px;background:#10111c;overflow:hidden}
.art a{display:grid;place-items:center;background:#09090b;min-height:350px}
.art img{display:block;width:100%;height:auto;max-height:470px;object-fit:contain}
.sample details{margin-top:26px}
.sample pre{font-size:13px;max-height:250px;line-height:1.65;margin:14px 0;padding:12px;background:#10111c}
#benchmarks table{margin-top:20px}
#benchmarks tbody tr{color:var(--ink)}
#benchmarks tbody tr:first-child{color:var(--accent)}
@media(max-width:839px){
  .sample:not([hidden]){grid-template-columns:100%;gap:24px}
  .choices button{padding:8px 10px;font-size:13px}
  .art a{min-height:200px}
  #benchmarks>*{min-width:0;overflow:auto}
  #benchmarks table{font-size:13px}
}

.structure{grid-column:1/-1;border-bottom:1px solid var(--rule);padding-bottom:48px;margin-bottom:18px}
.comparison:not([hidden]){display:grid;grid-template-columns:32% 62%;gap:6%;align-items:center;background:radial-gradient(ellipse at 0 0,#221d41,transparent 66%),#10111b;padding:clamp(20px,3vw,44px);border:1px solid #38324f;border-radius:16px}
.comparison strong{display:block;font-size:clamp(60px,6vw,88px);letter-spacing:-.075em;font-weight:550;line-height:1.1;margin-bottom:8px;color:#d3c6ff}
.comparison p{font-size:15px}
.race{display:grid;grid-template-columns:40% 20% 16% 24%;text-align:right;font-size:15px;font-variant-numeric:tabular-nums}
.race span:first-child{text-align:left}
.race:first-child{color:#aaaabc;font-size:13px}
.race+.race{margin-top:18px}
.race:nth-child(2){color:#d3c6ff;font-weight:600}
.meter{grid-column:1/-1;margin-top:7px;height:9px;background:#262535;border-radius:3px}
.meter div{height:100%;border-radius:inherit;background:#797b9b}
.race:nth-child(2) .meter div{background:#b9a3ff}
@media(max-width:839px){
 .comparison:not([hidden]){grid-template-columns:100%;gap:26px;padding:16px}
 .sizes button{padding:8px;font-size:12px}
 .race,.race:first-child{font-size:12px}
 .sizes{gap:5px}
}

.lesson{border:1px solid #353544;border-radius:16px;background:#0e0e17;overflow:hidden;max-width:100%;min-width:0}
.brief{padding:22px 26px}
.brief h3{font-size:clamp(20px,2vw,26px);letter-spacing:-.035em}
.brief code{display:block;color:#d4caff;margin-top:12px}
.pair,.inputs,.rationale{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
.pair{border-block:1px solid var(--rule)}
.pair>div+div{border-left:1px solid #353544;background:radial-gradient(ellipse at top,#201b38,transparent 80%)}
.pair .toolbar{height:54px}
.pair small{color:var(--muted)}
.board{display:grid;place-items:center;padding:10px;min-height:clamp(290px,30vw,416px)}
.board>svg,.board>img{display:block;width:100%;height:auto;max-height:470px}
.replay .lt{font-size:14px;fill:#d8d7e7}
.replay .e{stroke:#9a9aab}.replay .a{fill:#9a9aab}
.replay .lb{fill:#131320;stroke:#131320;stroke-width:7px}
.replay .selected .lb{fill:#33275a;stroke:#33275a}
.key{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:12px;padding:12px 20px;font-size:13px;border-bottom:1px solid var(--rule)}
.key small{color:var(--muted)}
.key span:before{content:"";display:inline-block;background:var(--swatch);height:9px;width:9px;border-radius:3px;margin-right:6px}
.lesson.gray :is(.replay,.key){filter:grayscale(1)}
.coded>.toolbar{height:54px;border-bottom:1px solid var(--rule)}
.coded .board{display:block;place-items:normal;overflow-x:auto;padding:16px 20px;max-width:100%;min-width:0}.coded .board>svg{max-height:none;min-width:760px}
.inputs.one{grid-template-columns:minmax(0,1fr)}
.inputs.three{grid-template-columns:repeat(3,minmax(0,1fr))}
.planned .states{display:flex;gap:6px;flex-wrap:wrap}
.lesson.planned .states button{width:auto;white-space:nowrap;height:32px;padding:0 12px;border:1px solid #353544;border-radius:8px;background:#151520;color:var(--muted);font:inherit;font-size:13px;cursor:pointer}
.lesson.planned .states button[aria-pressed=true]{color:#dfd8ff;background:#302752;border-color:#907be1}
.planned .board>svg{min-width:640px}
@media(max-width:480px){
 .planned>.toolbar,.planned .design>.toolbar{height:auto;flex-wrap:wrap;align-items:flex-start;gap:8px;padding:10px 12px}
 .planned .toolbar b{flex:1 1 100%;min-width:0;white-space:normal}
 .planned .board{overflow-x:auto;max-width:100%;min-width:0}
 .planned .board>svg{min-width:0;width:100%;height:auto}
}
.planned .reply{margin:0;padding:14px 24px;border-top:1px solid var(--rule);font:12.5px/1.6 var(--mono);color:#d4d4d8;white-space:pre-wrap}
.planned .reply.refused{color:#ffb4a8}
.checkpoints{display:flex;flex-wrap:wrap;gap:14px 22px;padding:16px 24px;border-top:1px solid var(--rule)}
.checkpoints .wave{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.checkpoints .wave>span{font:11px/1 var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin-right:2px}
.lesson.planned .checkpoints button{width:auto;height:auto;display:grid;gap:3px;text-align:left;padding:9px 13px;border:1px solid #353544;border-radius:10px;background:#151520;color:var(--ink);font:inherit;cursor:pointer}
.lesson.planned .checkpoints button small{color:var(--muted);font-size:12px}
.lesson.planned .checkpoints button[aria-pressed=true]{background:#302752;border-color:#907be1}
.design{border-top:1px solid var(--rule)}
.design .scrub .ctx{color:#5f5f70}
.planned .opens{cursor:pointer}
.planned .opens:hover>rect,.planned .picked>rect{stroke:var(--accent);stroke-width:2.5}
.refuses{list-style:none;padding:0;margin:20px 0 0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.refuses li{border:1px solid var(--rule);border-radius:12px;padding:14px 16px;display:grid;gap:6px;font-size:14px}
.refuses b{color:var(--ink)}.refuses span{color:var(--muted)}
.refuses code{font:12px/1.55 var(--mono);color:#ffb4a8;white-space:normal}
@media(max-width:1050px){.refuses{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:839px){.checkpoints{padding:14px}.refuses,.inputs.three{grid-template-columns:minmax(0,1fr)}.planned>.toolbar{height:auto;flex-wrap:wrap;gap:10px;padding:12px 14px}}
.coded [data-contract].future{opacity:.4}
.coded [data-contract] .ct-hl{transition:opacity .32s}
.coded [data-contract].selected .ct-hl{opacity:1;fill:#251f45}
.coded [data-contract].selected .ct-t{fill:var(--accent)}
#lesson-color.gray .replay .n{fill:#18181b;stroke:#71717a}
.lesson.covered :is(.pair,.scrub,details){display:none}
.lesson [data-play]{background:var(--accent);color:#120e20;width:95px;gap:7px;font-weight:600}
.lesson [data-play] svg{width:14px}
.lesson [data-play]:not(.playing) svg+svg,.lesson .playing svg:first-child{display:none}
.scrub,.scrub>div,.exercise{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.scrub{justify-content:space-between;border-bottom:1px solid var(--rule);padding:12px 24px}
.scrub output{font:13px/1.6 var(--mono);color:#dad2ff}
.exercise{padding:18px 24px;gap:10px}
.exercise button,.scrub button{border:1px solid #39374d;font-size:14px}
.exercise button{width:auto;height:auto;padding:9px 15px}
.exercise :is(.cover,.mono){margin-right:auto}
.lesson [aria-pressed=true]{color:#dfd8ff;background:#302752;border-color:#907be1}
.verdict:not(:empty){padding:0 24px 22px;color:#ddd5ff}
.rationale{border-top:1px solid var(--rule);background:#13131f;gap:32px;padding:20px 24px}
.rationale small{color:var(--accent);font:12px var(--mono);text-transform:uppercase;letter-spacing:.08em}
.rationale p{margin:6px 0 0;font-size:15px;color:#c5c4d5}
.lesson details{padding:15px 24px;font-size:14px}
.inputs{margin-top:20px;gap:20px}
.inputs pre{font-size:12px;padding:12px 0}
@media(prefers-reduced-motion:no-preference){
 .replay .lb,.replay [data-step],.replay .e,.replay .lt,.replay .a{transition:opacity .32s,stroke .32s,fill .32s}
 .lesson:not([hidden]){animation:fade .3s ease both}
}
@media(max-width:980px){nav{gap:13px}}
@media(max-width:760px){
 .pair,.inputs,.rationale{grid-template-columns:minmax(0,1fr)}
 .pair>div+div{border-left:none;border-top:1px solid #353544}
 .board{min-height:0;padding:4px}
 .key{justify-content:flex-start;font-size:12px}
 .replay svg{width:108%;max-width:none}
 .replay{overflow:hidden}
 .board>img,.board>svg{max-height:315px}
 .pair .toolbar{height:46px}
 .brief,.rationale,.exercise,.lesson details,.scrub{padding:14px}
 .rationale{gap:18px}
 .scrub{gap:10px}
 .exercise button{font-size:13px;padding:8px}
 .scrub output{font-size:11px}
}


nav{gap:clamp(12px,1.9vw,30px)}
@media(min-width:840px) and (max-width:1020px){nav{gap:10px;font-size:12px}.bar .connect{padding:8px}.brand svg{height:23px}}
.rationale{border-top:none;border-bottom:1px solid var(--rule)}
.rationale>div+div{border-left:1px solid #373349;padding-left:26px}
.experiment,.edit-actions,.cost>div:first-child{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.experiment{padding:0 24px 18px;color:#b9aaff;font:13px/1.5 var(--mono)}
.experiment button,.edit-actions button{width:auto;height:auto;border:1px solid #564887;padding:9px 15px;font:500 14px Geist,Arial,sans-serif;background:#26203d;color:#e2d9ff}
.experiment button:hover,.edit-actions button:hover{background:#403663}
#lesson-pace .future{opacity:0}
#lesson-pace.without .future,#lesson-signal .future,#lesson-route .future,#lesson-color .future{opacity:1}
#lesson-signal.without .selected .e{stroke:#71717a;stroke-width:1.25}
#lesson-signal.without .selected .a{fill:#71717a}
#lesson-signal.without .selected .lt{fill:#d8d7e7;font-weight:400}
#lesson-signal.without .selected .lb{fill:#131320;stroke:#131320}
#lesson-route .endpoint-on .n{stroke:#c3aeff;stroke-width:2.5;fill:#302752}
#lesson-route .endpoint-on .t{fill:#e9e1ff}
#lesson-intent.without .cue-state{color:#ffb2a9}
#lesson-intent.without .selected .lb{fill:#642c38;stroke:#642c38}
#lesson-intent.without .selected .lt{fill:#ffe0dc}
#lesson-color .replay .r-api{fill:#183c6a}
#lesson-color .replay .r-storage{fill:#343b4e}
.lesson.covered :is(.rationale,.brief){display:none}
.rebuild{width:100%;border-bottom:1px solid var(--rule);padding-bottom:14px}
.rebuild p{margin:0 0 10px}
.rebuild button{display:inline-flex;margin:4px}
.rebuild output{display:block;color:var(--accent);margin-top:8px}
.workbench{display:grid;grid-template-columns:1fr 1fr;background:#10101a;border-radius:16px;border:1px solid #383548;overflow:hidden}
.workbench>div{min-width:0}
.changes{padding:clamp(16px,2vw,32px);border-right:1px solid var(--rule)}
.changes small{color:var(--accent);font:13px var(--mono)}
.changes h3{margin:14px 0 22px}
.changes pre{font:13px/1.8 var(--mono);padding:16px;background:#090910;border-radius:10px;border:1px solid var(--rule);white-space:pre-wrap;overflow-wrap:anywhere}
.changes p,.changes details{font-size:14px}
.changes details{margin-top:18px;padding-top:14px}
.changes details pre{margin-top:12px}
.cost{margin:18px 0;font-size:14px}
.cost b{font:13px var(--mono)}
.cost:first-of-type .meter>div{background:#bfadff}
.cost:first-of-type{color:#d5c9ff}
.edit-actions{justify-content:flex-start;margin-top:26px}
.edit-actions .apply{background:#cbbaff;color:#171129}
.edit-actions .apply:hover{background:#e7dfff}
.edit-actions [hidden]{display:none}
.versions{background:radial-gradient(#302d40 .9px,transparent 1px) center/19px 19px}
.versions .toolbar{background:#151522;font-size:14px}
.versions svg{display:block;width:100%;height:auto;max-height:475px;margin:auto}
.versions .hl{stroke:#cebaff;stroke-width:2.5px}
.tokenfacts{display:grid;grid-template-columns:repeat(3,1fr);gap:30px;margin:34px 0}
.tokenfacts strong{display:block;color:var(--accent);font-size:clamp(32px,3vw,46px);letter-spacing:-.055em;font-weight:550}
.tokenfacts p{font-size:15px;margin-top:8px}
@media(prefers-reduced-motion:no-preference){.versions>div:not([hidden]) .hl{animation:fade .35s ease both}}
@media(max-width:760px){
 .workbench,.tokenfacts{grid-template-columns:100%}
 .tokenfacts{gap:14px}
 .experiment{padding:0 14px 14px}
 .changes{border-right:none;border-bottom:1px solid var(--rule)}
 .rationale>div+div{border:none;padding:0}
 .changes pre{font-size:12px}
 .edit-actions button{padding:9px 12px}
}
.hgrid{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;margin-top:36px}
.hcard{border:1px solid var(--rule);border-radius:14px;padding:24px;background:#0d0d15;display:flex;flex-direction:column}
.hcard h3{font-size:19px;margin:0}.hcard p{font-size:15px;margin-top:10px}
.hcard pre{margin:auto 0 0;padding-top:18px;font:12px/1.75 var(--mono);color:#d5d3e6;white-space:pre-wrap;overflow-wrap:anywhere}
.hcard pre .c{color:#8c8aa3;text-decoration:none}
.hcard pre{border-top:1px solid var(--rule);margin-top:20px}
.igrid{display:grid;grid-template-columns:repeat(4,1fr);gap:28px;margin-top:30px}
.igrid>div{border-top:1px solid var(--accent);padding-top:16px}.igrid h3{font-size:18px;margin:0}.igrid p{font-size:15px;margin-top:8px}
.layoutbench{margin-top:110px}
.engines{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;margin-top:34px}
.engines figure{margin:0;border:1px solid var(--rule);border-radius:14px;overflow:hidden;background:#0d0d15}
.engines figure.ours{border-color:#5b5294}
.engines .frame{background:#fafafa;height:380px;padding:14px;box-sizing:border-box}
.engines img{width:100%;height:100%;object-fit:contain;display:block}
.engines figcaption{padding:16px 18px;display:grid;gap:4px;font-size:14px;color:var(--muted)}
.engines figcaption b{color:var(--ink);font-size:17px;font-weight:550}.engines figure.ours b{color:var(--accent)}
.engines figcaption span{display:flex;justify-content:space-between}.engines figcaption strong{color:var(--ink);font-weight:500;font-variant-numeric:tabular-nums}
.engines figcaption small{font-size:13px;margin-top:4px}
.sizeline{display:grid;grid-template-columns:repeat(3,1fr);gap:30px;margin-top:40px}
.sizeline>div{font-size:15px;color:var(--muted)}
.sizeline strong{display:block;color:var(--accent);font-size:clamp(32px,3vw,46px);letter-spacing:-.055em;font-weight:550}
.sizeline>div+div strong{color:var(--ink)}
.setup{margin-top:16px;border:1px solid var(--rule);border-radius:10px;overflow:hidden}
.setup .toolbar{height:auto;min-height:44px;padding:6px 8px 6px 15px;font-size:13px}
.setup pre{margin:0;padding:14px 15px;font:12.5px/1.7 var(--mono);white-space:pre-wrap;overflow-wrap:anywhere;background:#090910}
@media(max-width:960px){.hgrid,.engines{grid-template-columns:100%}.igrid{grid-template-columns:repeat(2,1fr)}.engines .frame{height:340px}}
@media(max-width:560px){.igrid,.sizeline{grid-template-columns:100%}.sizeline{gap:14px}}
`;
