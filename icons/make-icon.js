// Builds the app icon: a red flag maple leaf rising out of striped water, with
// mountain peaks and a skyline (CN Tower on the left) cut into its lower half,
// on a dark tile that matches iOS dark-mode icons.
// Run: node make-icon.js  (writes icon.svg, icon-maskable.svg and the PNGs)
const fs = require('fs');
const path = require('path');
const LEAF = "m-90 2030 45-863a95 95 0 0 0-111-98l-859 151 116-320a65 65 0 0 0-20-73l-941-762 212-99a65 65 0 0 0 34-79l-186-572 542 115a65 65 0 0 0 73-38l105-247 423 454a65 65 0 0 0 111-57l-204-1052 327 189a65 65 0 0 0 91-27l332-652 332 652a65 65 0 0 0 91 27l327-189-204 1052a65 65 0 0 0 111 57l423-454 105 247a65 65 0 0 0 73 38l542-115-186 572a65 65 0 0 0 34 79l212 99-941 762a65 65 0 0 0-20 73l116 320-859-151a95 95 0 0 0-111 98l45 863z";  // Canadian flag maple leaf, about 3720 x 4030 units

const SNOWCAPS = process.env.SNOWCAPS !== '0';  // SNOWCAPS=0 to leave them off
const LEAF_H = 800, LEAF_X = 512, LEAF_Y = 470, GROUND = 692;
const leaf = (fill) =>
  `<path d="${LEAF}" transform="translate(${LEAF_X} ${LEAF_Y}) scale(${(LEAF_H / 4030).toFixed(5)})" fill="${fill}"/>`;

// Mountains: [x, y] points from the left foot to the right foot (the feet hide behind buildings
// or outside the leaf, which clips them)
const BACK_PTS = [[340,692],[200,560],[240,512],[290,470],[330,432],[372,456],[423,402],[466,428],[512,344],[560,426],[605,398],[652,452],[696,430],[742,460],[790,484],[832,528],[690,692]];
// middle and front ranges sit lower so the back range and its snowcaps read clearly
const MID_PTS = [[330,692],[190,582],[248,544],[300,522],[350,492],[410,512],[462,468],[512,492],[562,466],[618,504],[678,490],[732,520],[790,544],[830,584],[694,692]];
const FRONT_PTS = [[337,692],[248,646],[318,588],[392,590],[456,552],[512,586],[578,540],[660,570],[722,598],[792,616],[698,692]];
const poly = pts => 'M' + pts.map(p => p.join(' ')).join(' L') + 'Z';
const BACK = poly(BACK_PTS), MID = poly(MID_PTS), FRONT = poly(FRONT_PTS);
// Snowcaps: [peak x, peak y, depth]. Each cap is a band with a ragged lower edge, clipped to the
// back range itself, so it always follows the slopes exactly.
// [peak x, peak y, depth, left valley x, right valley x]: each cap stays between its own valleys
const CAPS = [[512,344,46,466,560],[423,402,18,372,466],[605,398,18,560,652],[330,432,16,290,372],[696,430,16,652,742]];
function snow([x, y, d, l, r]) {
  return `<path d="M${l} ${y-40} H${r} V${y+d*.8} L${x+d*.55} ${y+d*.8} L${x+d*.3} ${y+d*1.1} L${x} ${y+d*.72} L${x-d*.3} ${y+d*1.05} L${x-d*.6} ${y+d*.78} L${l} ${y+d*.78}Z"/>`;
}

// Skyline cut into the leaf: [x, width, height, kind] with kind f = flat, s = stepped, p = peaked
// Buildings touch (each overlaps the next by 1px) so no red slivers show between them.
const BUILDINGS = [[214,73,96,'f'],[286,63,150,'s'],[366,40,120,'f'],[404,73,120,'f'],[476,69,200,'p'],[544,75,150,'f'],[618,73,232,'s'],[690,71,130,'f'],[760,70,92,'f']];
function buildings(g) {
  return BUILDINGS.map(([x, w, h, kind]) => {
    const y = g - h;
    if (kind === 'p') return `<path d="M${x} ${g}V${y+26}L${x+w/2} ${y}L${x+w} ${y+26}V${g}Z"/>`;
    if (kind === 's') return `<path d="M${x} ${g}V${y+28}H${x+w*.22}V${y}H${x+w*.78}V${y+28}H${x+w}V${g}Z"/>`;
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`;
  }).join('');
}
function cnTower(t, g, th) {
  const pod = g - th, mast = th * .36;
  return `<path d="M${t-20} ${g}L${t-7} ${pod}H${t+7}L${t+20} ${g}Z"/>
  <path d="M${t-30} ${pod+8}Q${t} ${pod-18} ${t+30} ${pod+8}L${t+32} ${pod+22}Q${t} ${pod+38} ${t-32} ${pod+22}Z"/>
  <rect x="${t-6}" y="${pod-mast}" width="12" height="${mast}"/>
  <ellipse cx="${t}" cy="${pod-mast}" rx="14" ry="10"/>
  <path d="M${t-4} ${pod-mast-6}L${t-2} ${pod-th*.78}H${t+2}L${t+4} ${pod-mast-6}Z"/>`;
}

// glyph = 1 for the iPhone icon; smaller for the Android "maskable" icon, whose safe zone is a circle
function svg(glyph = 1) {
  const k = glyph, off = 512 * (1 - k);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
 <defs>
  <linearGradient id="tile" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2C2C30"/><stop offset="1" stop-color="#131315"/></linearGradient>
  <linearGradient id="red" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FF5446"/><stop offset="1" stop-color="#D8261C"/></linearGradient>
  <clipPath id="leaf">${leaf('#000')}</clipPath>
  <clipPath id="back"><path d="${BACK}"/></clipPath>
  <!-- the skyline and everything below the shoreline are left out of the leaf (a mask, so no red edge shows) -->
  <mask id="cut" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024">
   <rect width="1024" height="${GROUND}" fill="#fff"/>
   <g fill="#000">${buildings(GROUND + 2)}${cnTower(356, GROUND + 2, 230)}</g>
  </mask>
 </defs>
 <rect width="1024" height="1024" fill="url(#tile)"/>
 <g transform="translate(${off} ${off + 20 * k}) scale(${k})">
  <g mask="url(#cut)">
   ${leaf('url(#red)')}
   <g clip-path="url(#leaf)">
    <!-- back range: an arch, tallest in the middle, kept clear of the leaf's edges -->
    <path d="${BACK}" fill="#B8231A"/>
    ${SNOWCAPS ? `<g clip-path="url(#back)" fill="#FF8C7F" opacity=".85">${CAPS.map(snow).join('')}</g>` : ''}
    <!-- middle and front ranges: lower and darker -->
    <path d="${MID}" fill="#A11B13"/>
    <path d="${FRONT}" fill="#86140D"/>
   </g>
  </g>
  <rect x="190" y="722" width="644" height="34" rx="17" fill="url(#red)"/>
  <rect x="300" y="792" width="424" height="30" rx="15" fill="#FF5446" opacity=".7"/>
  <rect x="410" y="858" width="204" height="26" rx="13" fill="#FF5446" opacity=".4"/>
 </g>
</svg>`;
}

const dir = __dirname;
fs.writeFileSync(path.join(dir, 'icon.svg'), svg(1));
fs.writeFileSync(path.join(dir, 'icon-maskable.svg'), svg(0.78));

(async () => {
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const shots = [['icon.svg', [180, 192, 512, 1024], 'icon'], ['icon-maskable.svg', [512], 'icon-maskable']];
  for (const [file, sizes, name] of shots) {
    const body = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const size of sizes) {
      await page.setViewportSize({ width: size, height: size });
      await page.setContent(`<style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${body}`);
      await page.screenshot({ path: path.join(dir, `${name}-${size}.png`), omitBackground: false });
    }
  }
  await browser.close();
})();
