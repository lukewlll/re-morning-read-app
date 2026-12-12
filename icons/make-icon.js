const fs = require('fs');
function rng(seed){ return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
const r = rng(4242);
const BASE = 772;
// maple leaf path (unit ~ 200 wide, centered at 0,0)
const LEAF = "m-90 2030 45-863a95 95 0 0 0-111-98l-859 151 116-320a65 65 0 0 0-20-73l-941-762 212-99a65 65 0 0 0 34-79l-186-572 542 115a65 65 0 0 0 73-38l105-247 423 454a65 65 0 0 0 111-57l-204-1052 327 189a65 65 0 0 0 91-27l332-652 332 652a65 65 0 0 0 91 27l327-189-204 1052a65 65 0 0 0 111 57l423-454 105 247a65 65 0 0 0 73 38l542-115-186 572a65 65 0 0 0 34 79l212 99-941 762a65 65 0 0 0-20 73l116 320-859-151a95 95 0 0 0-111 98l45 863z";  // Canadian flag maple leaf
function layer(color, minH, maxH, minW, maxW, windows, skip, seed){
  const rr = rng(seed); let s = '', x = -10;
  while (x < 1034) {
    const w = minW + rr()*(maxW-minW), hgt = minH + rr()*(maxH-minH);
    if (!skip.some(([a,b]) => x+w > a && x < b)) {
      const y = BASE - hgt;
      const kind = rr();
      if (kind < .18) s += `<path d="M${x} ${BASE} V${y+18} L${x+w/2} ${y} L${x+w} ${y+18} V${BASE} Z" fill="${color}"/>`;
      else if (kind < .34) s += `<rect x="${x}" y="${y+22}" width="${w}" height="${hgt-22}" fill="${color}"/><rect x="${x+w*.2}" y="${y}" width="${w*.6}" height="24" fill="${color}"/>`;
      else s += `<rect x="${x}" y="${y}" width="${w}" height="${hgt}" fill="${color}"/>`;
      if (kind > .8) s += `<rect x="${x+w/2-2}" y="${y-34}" width="4" height="34" fill="${color}"/>`;
      if (windows) for (let wy = y + 26; wy < BASE - 16; wy += 26) for (let wx = x + 10; wx < x + w - 14; wx += 18)
        if (rr() > windows) s += `<rect x="${wx.toFixed(1)}" y="${wy.toFixed(1)}" width="7" height="10" fill="#F4D7A8" opacity="${(.55+rr()*.45).toFixed(2)}"/>`;
    }
    x += w + 3 + rr()*5;
  }
  return s;
}
const far  = layer('#4C8282', 150, 250, 36, 62, 0.93, [], 11);
const mid  = layer('#33696D', 90, 200, 40, 70, 0.86, [[376,446]], 23);
const near = layer('#1F4F56', 40, 120, 44, 78, 0.72, [[370,452],[566,836]], 37);

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
 <defs>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F8EFE2"/><stop offset=".55" stop-color="#F4DFC8"/><stop offset="1" stop-color="#EDC7A6"/></linearGradient>
  <radialGradient id="glow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#F0B48F" stop-opacity=".6"/><stop offset="1" stop-color="#F0B48F" stop-opacity="0"/></radialGradient>
  <linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#B4D7CE"/><stop offset="1" stop-color="#7DB1A7"/></linearGradient>
  <linearGradient id="mback" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ADC6BB"/><stop offset="1" stop-color="#93B2A6"/></linearGradient>
 </defs>
 <rect width="1024" height="1024" fill="url(#sky)"/>
 <circle cx="752" cy="246" r="260" fill="url(#glow)"/>
 <circle cx="752" cy="246" r="104" fill="#E39C76"/>
 <path d="${LEAF}" transform="translate(752 245.5) scale(.034)" fill="#F8E2CB"/>
 <path d="M-20 660 L110 470 L180 540 L320 330 L470 520 L600 400 L680 470 L830 330 L960 500 L1044 440 L1044 800 L-20 800 Z" fill="url(#mback)"/>
 <path d="M320 330 L374 396 L352 390 L336 412 L316 386 L292 408 L268 392 Z M600 400 L644 450 L624 444 L610 462 L592 444 L576 456 L560 444 Z M830 330 L880 384 L858 378 L844 396 L826 378 L808 392 L792 378 Z M110 470 L150 524 L130 518 L114 534 L98 518 L80 526 Z" fill="#FBF6EC"/>
 <path d="M-20 680 L80 590 L190 640 L300 560 L420 640 L520 590 L620 650 L730 575 L850 650 L950 590 L1044 630 L1044 800 L-20 800 Z" fill="#7BA39B"/>
 <path d="M-20 720 C120 670 230 680 340 700 C460 722 560 672 690 690 C820 708 920 670 1044 692 L1044 800 L-20 800 Z" fill="#63958F"/>
 ${far}
 ${mid}
 <!-- CN Tower -->
 <g fill="#17424A">
  <path d="M394 ${BASE} L402 452 L418 452 L426 ${BASE} Z"/>
  <path d="M380 444 Q410 420 440 444 L446 460 Q410 478 374 460 Z"/>
  <rect x="405" y="352" width="10" height="96"/>
  <ellipse cx="410" cy="352" rx="15" ry="9"/>
  <path d="M406 344 L408 214 L412 214 L414 344 Z"/>
 </g>
 <rect x="378" y="452" width="64" height="5" fill="#F4D7A8" opacity=".9"/>
 ${near}
 <!-- Saddledome: saddle roof high at both tips, dipping in the middle, over a glass band and podium -->
 <path d="M584 ${BASE} V752 H816 V${BASE} Z" fill="#1F4F56"/>
 <path d="M590 752 V700 C650 734 752 732 810 692 V752 Z" fill="#2B6267"/>
 <g fill="#F4D7A8" opacity=".75"><path d="M606 740 C664 752 736 752 794 736 V744 C736 758 664 758 606 748 Z"/></g>
 <g stroke="#1F4F56" stroke-width="5"><path d="M624 718 L620 756 M660 727 V758 M700 729 V758 M740 727 V758 M778 716 L782 756"/></g>
 <path d="M572 676 L612 752 H598 Z M828 664 L788 752 H802 Z" fill="#1F4F56"/>
 <path d="M566 672 C640 700 760 698 834 660 C770 716 636 722 566 672 Z" fill="#EFE3D0"/>
 <path d="M566 672 C636 722 770 716 834 660 L834 672 C772 734 632 740 566 684 Z" fill="#17424A"/>
 <!-- shoreline + water -->
 <rect x="-10" y="766" width="1044" height="14" rx="7" fill="#17424A"/>
 <rect x="0" y="780" width="1024" height="244" fill="url(#water)"/>
 <g opacity=".14" fill="#17424A"><path d="M394 780 L426 780 L418 990 L402 990 Z"/><path d="M584 780 H816 V816 C760 828 640 828 584 816 Z"/></g>
 <g stroke="#FBF4E8" stroke-width="8" stroke-linecap="round" opacity=".85">
  <path d="M70 830 H200 M420 818 H560 M640 836 H760 M880 826 H970 M120 980 H250 M450 990 H590 M760 984 H880"/>
 </g>
 <!-- Lions Gate Bridge -->
 <g fill="none" stroke-linecap="round">
  <path d="M-10 880 Q110 852 238 760 M238 760 Q512 900 786 760 M786 760 Q914 852 1034 880" stroke="#D98B68" stroke-width="6"/>
  <g stroke="#D98B68" stroke-width="2.6" opacity=".9">
   ${Array.from({length:15},(_,i)=>{const x=270+i*34.5; const t=(x-238)/548; const y=760+4*140*t*(1-t)*0.5*2*0.5*2; return `<path d="M${x.toFixed(1)} ${(760+ (900-760)*2*t*(1-t)).toFixed(1)} V900"/>`;}).join('')}
   ${Array.from({length:6},(_,i)=>{const x=20+i*34; return `<path d="M${x} ${(880-(x+10)/248*120+0).toFixed(1)} V900"/>`;}).join('')}
   ${Array.from({length:6},(_,i)=>{const x=830+i*34; return `<path d="M${x} ${(760+(x-786)/248*120).toFixed(1)} V900"/>`;}).join('')}
  </g>
 </g>
 <g fill="#17424A">
  <rect x="-10" y="898" width="1044" height="13"/>
  <rect x="226" y="752" width="9" height="160"/><rect x="241" y="752" width="9" height="160"/><rect x="226" y="770" width="24" height="7"/><rect x="226" y="820" width="24" height="7"/>
  <rect x="774" y="752" width="9" height="160"/><rect x="789" y="752" width="9" height="160"/><rect x="774" y="770" width="24" height="7"/><rect x="774" y="820" width="24" height="7"/>
  <rect x="222" y="911" width="32" height="40"/><rect x="770" y="911" width="32" height="40"/>
 </g>
</svg>`;
fs.writeFileSync('icon.svg', svg);
