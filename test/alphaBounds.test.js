// Runs the SHIPPED findBounds() against pixel data whose true bounds PIL computed.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
global.window = global;
eval(fs.readFileSync(path.join(ROOT, 'Web/js/core/util.js'), 'utf8'));
eval(fs.readFileSync(path.join(ROOT, 'Web/js/character/alphaBounds.js'), 'utf8'));

const cases = JSON.parse(fs.readFileSync('/tmp/ab_cases.json', 'utf8'));
let pass = 0, fail = 0;

for (const [name, c] of Object.entries(cases)) {
  const data = fs.readFileSync(`/tmp/ab_${name}.raw`);
  const got = P.alphaBounds.findBounds(data, c.w, c.h);

  // PIL bbox is (l,t,r,b) exclusive; ours is {x,y,w,h}. 'faint' has alpha 4,
  // below our threshold of 8, so the correct answer there is "nothing visible".
  let want = null;
  if (c.bbox && name !== 'faint') {
    want = { x: c.bbox[0], y: c.bbox[1], w: c.bbox[2] - c.bbox[0], h: c.bbox[3] - c.bbox[1] };
  }

  const ok = (want === null)
    ? got === null
    : got && got.x === want.x && got.y === want.y && got.w === want.w && got.h === want.h;

  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(9)} ${c.w}x${c.h}  ` +
              `got=${got ? `${got.x},${got.y} ${got.w}x${got.h}` : 'null'}  ` +
              `want=${want ? `${want.x},${want.y} ${want.w}x${want.h}` : 'null'}`);
  ok ? pass++ : fail++;
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
