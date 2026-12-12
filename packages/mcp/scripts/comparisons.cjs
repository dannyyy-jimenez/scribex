// Run from the repo root with tsx, Playwright and Chromium available.
const { chromium } = require('playwright');
const { writeFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { lessons, sources } = require('../src/research.ts');
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  try {
    const page = await browser.newPage();
    await page.addScriptTag({path:resolve('packages/bench/node_modules/mermaid/dist/mermaid.min.js')});
    await page.evaluate(()=>mermaid.initialize({startOnLoad:false,theme:'dark',deterministicIds:true,
      sequence:{mirrorActors:false,width:120,height:45,actorMargin:40}}));
    for (const lesson of lessons) {
      const source = sources(lesson).mermaid;
      const svg = await page.evaluate(async ({id,source})=>(await mermaid.render('comparison-'+id,source)).svg,{id:lesson.id,source});
      writeFileSync(resolve(__dirname,'../public/compare',lesson.id+'.svg'),svg);
    }
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
