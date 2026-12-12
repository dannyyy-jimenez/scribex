// Optional asset generator. Run with Node, Playwright and Chromium available.
// The Worker serves the result directly. There is no client-side canvas cost.
const { chromium } = require('playwright');
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');

function drawLoop() {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', {alpha:false});
  if (!ctx) throw Error('2D context unavailable');
  const {sin,cos,PI,pow} = Math;
  const tau = 2*PI;
  const scale = 2;
  canvas.width = 800*scale;
  canvas.height = 700*scale;
  ctx.scale(scale,scale);
  ctx.translate(400,350);
  let seed = 92;
  const rand = () => (seed=seed*16807%2147483647)/2147483647;
  const noise = () => rand()+rand()+rand()-1.5;
  const angle = -.32;
  ctx.rotate(angle);
  ctx.globalCompositeOperation = 'lighter';
  function point(x,y,size,alpha){
    ctx.globalAlpha = Math.min(1,alpha);
    ctx.fillRect(x-size/2,y-size/2,size,size);
  }
  ctx.fillStyle = '#a796ff';
  for(let j=0;j<3600;j++){
    const x=noise()*385,y=noise()*290;
    point(x,y,.5+rand()**4*1.8,.05+rand()**3*.54);
  }
  // The ribbon turns twice around the center and folds over itself three times.
  const rows = 1540;
  for(let i=0;i<rows;i++){
    const u=i/rows*tau;
    const a=2*u, b=3*u+.6;
    const radius=179+88*cos(b);
    const cx=radius*cos(a),cy=radius*sin(a);
    const z=sin(b);
    const dx= -2*radius*sin(a)-264*sin(b)*cos(a);
    const dy= 2*radius*cos(a)-264*sin(b)*sin(a);
    const speed=Math.hypot(dx,dy);
    const nx=dy/speed,ny=-dx/speed;
    const d=.5+.5*z;
    const thickness=52+17*sin(b-1)+9*cos(4*u);
    // Cool violet in the shadows, soft lilac on the lit crests.
    const lit=.5+.5*cos(a-1.35*b+.8);
    const hue=234+33*lit+6*d;
    ctx.fillStyle='hsl('+hue+' 100% '+(55+16*lit+6*d)+'%)';
    for(let j=0;j<82;j++){
      const v=tau*j/82+u*3;
      const facing=sin(v);
      const spec=pow(.5+.5*cos(v-b-.25),5);
      const r=thickness*(1+.082*sin(v*5+u*8));
      const cross=r*cos(v), along=r*facing*.44*cos(b);
      const x=cx+nx*cross-ny*along, y=cy+ny*cross+nx*along;
      const energy=(.19+.81*d)*(.64+.36*facing);
      const size=.82+energy*.74+spec*.73;
      point(x,y,size,.055+energy*.31+spec*.22);
      if(rand()<.29){
        const spread=4+48*rand()**3;
        point(x+noise()*spread,y+noise()*spread,rand()*1.85+.38,.06+rand()**3*.62);
      }
    }
  }
  ctx.setTransform(1,0,0,1,0,0);
  ctx.globalAlpha=.72;
  ctx.filter='blur('+5*scale+'px)';
  ctx.drawImage(canvas,0,0);
  ctx.globalAlpha=.55;
  ctx.filter='blur('+20*scale+'px)';
  ctx.drawImage(canvas,0,0);
  return canvas.toDataURL('image/webp', .94);
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage();
    const url = await page.evaluate(drawLoop);
    writeFileSync(join(__dirname, '../public/loop.webp'), Buffer.from(url.split(',')[1], 'base64'));
  } finally {
    await browser.close();
  }
})();
