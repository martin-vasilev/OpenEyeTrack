/**
 * Shared participant-facing instructions. No images, fonts or camera stream
 * are requested by this guide; the host controls when to connect the camera.
 */
export function calibrationPreparationMarkup(): string {
  const illustration = (body: string) =>
    '<svg viewBox="0 0 200 140" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" fill="none" stroke-linecap="round" stroke-linejoin="round">' + body + '</svg>';
  const cards = [
    {
      title:"Light your face",
      text:"Face a soft, even light source in front of you.",
      image:illustration(`<g stroke="#ad761b" stroke-width="2">
<circle cx="29" cy="45" r="12" fill="#ffe5a0"/>
<path d="M29 22v6m0 34v6M6 45h6m34 0h6M13 29l4 4m24 24 4 4M13 61l4-4m24-24 4-4"/>
<path d="M55 29L91 38m-9-9 9 9-12 3 M55 50H91m-9-6 9 6-9 6 M55 71L91 63m-11-2 11 2-8 9"/>
</g>
<g stroke="#24374b" stroke-width="1.8">
<path d="M89 130Q91 111 116 104L116 91H140V104Q164 110 170 130Z" fill="#b9d4e1"/>
<path d="M127 20C106 20 96 36 96 53L93 60Q90 65 97 67L99 77Q104 96 123 99Q144 97 154 76Q160 60 157 43Q152 20 127 20Z" fill="#f7dfbf"/>
<path d="M96 48Q94 23 118 18Q149 11 157 37L157 51Q145 44 140 32Q118 44 96 48Z" fill="#42566a"/>
<path d="M100 48Q104 45 109 48M118 48Q125 44 132 48"/>
<path d="M100 55Q104 50 110 54Q105 59 100 55Z M117 54Q125 48 133 54Q125 61 117 54Z" fill="#ffffff"/>
<ellipse cx="104" cy="54.5" rx="1.9" ry="2.4" fill="#24374b" stroke="none"/>
<ellipse cx="122" cy="54.5" rx="2.4" ry="3" fill="#24374b" stroke="none"/>
<path d="M114 54L108 66Q111 70 117 67 M108 80Q116 84 125 79"/>
<path d="M145 57Q156 51 155 63Q154 73 146 72" fill="#f7dfbf"/>
</g><circle cx="181" cy="17" r="11" fill="#d9f2e8"/><path d="M175 17l4 4 8-9" stroke="#087f72" stroke-width="3"/>`)
    },
    {
      title:"Avoid backlighting",
      text:"Do not sit with a bright window or lamp behind you.",
      image:illustration(`<g transform="translate(0 5)"><rect x="34" y="9" width="132" height="85" rx="4" fill="#ffebae" stroke="#ad761b" stroke-width="2.5"/>
<circle cx="140" cy="30" r="13" fill="#f2bc49"/>
<path d="M100 9V94 M34 51H166" stroke="#ad761b" stroke-width="2.5"/>
<path d="M57 120 Q60 98 86 91 L86 78 H114 L114 91 Q140 98 143 120" fill="#536d80" stroke="#24374b" stroke-width="2"/>
<ellipse cx="100" cy="59" rx="30" ry="40" fill="#8293a2" stroke="#24374b" stroke-width="2.3"/>
<path d="M71 48 Q75 17 100 19 Q125 17 129 48 Q110 33 71 48" fill="#42566a"/>
<path d="M87 55h5 M108 55h5 M99 58l-3 12h7 M91 79Q100 83 109 79" stroke="#24374b" stroke-width="2.5"/></g><circle cx="181" cy="17" r="11" fill="#fbe1df"/><path d="M176 12l10 10m0-10-10 10" stroke="#b64141" stroke-width="2.8"/>`)
    },
    {
      title:"Avoid glasses if possible",
      text:"Remove glasses if you can still see clearly. If needed, keep them on and avoid reflections.",
      image:illustration(`<g transform="translate(0 5)"><g stroke="#24374b" stroke-width="4">
<rect x="23" y="43" width="61" height="44" rx="13" fill="#d9e8ed"/>
<rect x="116" y="43" width="61" height="44" rx="13" fill="#d9e8ed"/>
<path d="M84 59Q100 48 116 59M23 54H13M177 54H187"/>
</g>
<path d="M34 75l28-24 M45 78l22-19 M127 75l28-24 M138 78l22-19" stroke="white" stroke-width="5"/>
<path d="M26 108L174 22" stroke="#b64141" stroke-width="6"/></g>`)
    },
    {
      title:"Keep your head steady",
      text:"Sit comfortably. Move your eyes rather than your head.",
      image:illustration(`<g transform="translate(0 5)"><rect x="55" y="7" width="90" height="116" rx="40" stroke="#087f72" stroke-width="2.5" stroke-dasharray="5 5"/>
<path d="M61 120Q63 99 88 94L88 80H112V94Q137 99 139 120" fill="#b9d4e1" stroke="#24374b" stroke-width="2"/>
<ellipse cx="100" cy="57" rx="31" ry="40" fill="#f7dfbf" stroke="#24374b" stroke-width="2"/>
<path d="M70 43Q73 17 100 17Q128 17 130 43Q101 32 70 43" fill="#42566a"/>
<ellipse cx="87" cy="53" rx="9" ry="5" fill="white" stroke="#24374b"/>
<ellipse cx="113" cy="53" rx="9" ry="5" fill="white" stroke="#24374b"/>
<circle cx="90" cy="53" r="3" fill="#24374b"/>
<circle cx="116" cy="53" r="3" fill="#24374b"/>
<path d="M99 57l-3 12h7M91 79Q100 83 109 79" stroke="#24374b" stroke-width="2"/>
<path d="M12 53H47M19 47l-7 6 7 6M40 47l7 6-7 6M153 53h35m-28-6-7 6 7 6m21-12 7 6-7 6" stroke="#087f72" stroke-width="2.5"/></g><circle cx="181" cy="17" r="11" fill="#d9f2e8"/><path d="M175 17l4 4 8-9" stroke="#087f72" stroke-width="3"/>`)
    },
    {
      title:"Look at the centre",
      text:"Look directly at the small centre of each dot, not the outer ring.",
      image:illustration(`<g transform="translate(0 5)"><circle cx="100" cy="65" r="34" fill="white" stroke="#24374b" stroke-width="4"/>
<circle cx="100" cy="65" r="7" fill="#24374b"/>
<path d="M100 9V49m-5-7 5 7 5-7 M100 121V81m-5 7 5-7 5 7 M44 65H84m-7-5 7 5-7 5 M156 65H116m7-5-7 5 7 5" stroke="#087f72" stroke-width="2.6"/></g><circle cx="181" cy="17" r="11" fill="#d9f2e8"/><path d="M175 17l4 4 8-9" stroke="#087f72" stroke-width="3"/>`)
    },
    {
      title:"Hold your gaze",
      text:"Keep looking at each dot until it moves. Do not anticipate the next location.",
      image:illustration(`<circle cx="48" cy="43" r="23" fill="white" stroke="#24374b" stroke-width="3"/>
<circle cx="48" cy="43" r="5" fill="#24374b"/>
<path d="M82 43H121m-8-6 8 6-8 6" stroke="#8294a5" stroke-dasharray="4 4" stroke-width="2.5"/>
<circle cx="153" cy="43" r="23" stroke="#8294a5" stroke-dasharray="5 5" stroke-width="2.5"/>
<circle cx="100" cy="91" r="15" stroke="#087f72" stroke-width="2.5" fill="#d9f2e8"/>
<path d="M100 81v10l6 4" stroke="#087f72" stroke-width="2.5"/>
<text x="100" y="127" font-family="system-ui,sans-serif" font-size="12" font-weight="bold" text-anchor="middle" fill="#087f72">Wait until it moves</text><circle cx="181" cy="17" r="11" fill="#d9f2e8"/><path d="M175 17l4 4 8-9" stroke="#087f72" stroke-width="3"/>`)
    }
  ];
  return `<section class="oet-prep" aria-label="Eye-tracking preparation tips">
  <style>
    .oet-prep{font:15px/1.35 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#172033;text-align:left;margin:12px 0}
    .oet-prep *{box-sizing:border-box}
    .oet-prep-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
    .oet-prep-card{min-width:0;border:1px solid #dbe3e8;border-radius:12px;background:#fff;padding:9px 12px}
    .oet-prep-card svg{display:block;width:100%;height:100px;margin:0 auto 5px;background:#f1f6f7;border-radius:7px}
    .oet-prep-card h3{margin:0 0 3px;font:700 15px/1.25 system-ui,sans-serif;color:#172033}
    .oet-prep-card p{margin:0;color:#43566a;font:14px/1.35 system-ui,sans-serif}
    @media(max-width:680px){.oet-prep-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
    @media(max-width:360px){.oet-prep-grid{grid-template-columns:1fr}}
    @media(min-width:681px) and (max-height:700px){.oet-prep-card svg{height:76px}.oet-prep-card{padding:7px 10px}.oet-prep-grid{gap:7px}}
  </style>
  <div class="oet-prep-grid">${cards.map(card=>`<article class="oet-prep-card">${card.image}<h3>${card.title}</h3><p>${card.text}</p></article>`).join("")}</div>
</section>`;
}
