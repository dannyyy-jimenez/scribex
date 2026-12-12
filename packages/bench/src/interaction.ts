// Regenerate the demo's payload counts without bundling a tokenizer in the Worker.
import { getEncoding } from 'js-tiktoken';
import { deepStrictEqual } from 'node:assert';
import { editTrail, counts } from '../../mcp/src/edits.ts';
const enc = getEncoding('o200k_base');
const tok = (s:string) => enc.encode(s).length;
const {fullRead,answer,edits} = editTrail();
const measured = {read:tok(fullRead),answer:tok(answer),edits:edits.map(e=>[tok(e.patch),tok(e.full)])};
console.log(measured);
deepStrictEqual(measured,counts);
