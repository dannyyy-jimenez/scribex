import { THEMES } from '@scribex/render-svg';
import { strict as assert } from 'node:assert';

function luminance(hex: string) {
  const [r,g,b] = hex.slice(1).match(/../g)!.map(pair => {
    const c = parseInt(pair,16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return .2126*r + .7152*g + .0722*b;
}
function ratio(fg: string, bg: string) {
  const a = luminance(fg), b = luminance(bg);
  return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
}
const theme = THEMES.light;
console.log('# Default light palette\n\nContrast ratios on solid participant fills. The final column compares each border to white.\n');
console.log('| Role | Fill | Border | Title | Previous description | Description | Border on white |\n|---|---|---|---:|---:|---:|---:|');
for (const [name,{fill,stroke}] of Object.entries(theme.roles)) {
  const values = [ratio(theme.text,fill),ratio('#71717A',fill),ratio(theme.sub,fill),ratio(stroke,theme.bg)];
  assert(values[0]>=4.5 && values[2]>=4.5);
  console.log('| '+[name,fill,stroke,...values.map(x=>x.toFixed(2))].join(' | ')+' |');
}
console.log('\nRatios use WCAG relative luminance. Low contrast borders need redundant labels or shape cues. These checks cover participant text on opaque fills only. They do not establish full accessibility or measure comprehension.');
