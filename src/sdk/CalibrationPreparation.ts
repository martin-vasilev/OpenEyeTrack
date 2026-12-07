/**
 * Shared participant-facing instructions. No images, fonts or camera stream
 * are requested by this guide; the host controls when to connect the camera.
 */
export function calibrationPreparationMarkup(): string {
  const illustration = (body: string) =>
    '<svg viewBox="0 0 160 86" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" fill="none" stroke-linecap="round" stroke-linejoin="round">' + body + '</svg>';
  const head = (x: number, y: number, fill = "#d9e8ed") =>
    '<g transform="translate('+x+' '+y+')" stroke="#24374b" stroke-width="2"><path d="M-22 38 Q-21 23 0 23 Q21 23 22 38" fill="'+fill+'"/><ellipse cy="0" rx="18" ry="24" fill="'+fill+'"/><path d="M-8 -4h2 M6 -4h2 M-4 11Q0 13 4 11"/></g>';
  const sun = (x: number, y: number) =>
    '<g transform="translate('+x+' '+y+')" stroke="#ad761b" stroke-width="2.4"><circle r="10" fill="#ffe6a5"/><path d="M0-16V-20 M0 16V20 M-16 0H-20 M16 0H20 M-12-12L-15-15 M12 12L15 15 M12-12L15-15 M-12 12L-15 15"/></g>';
  const check = '<path d="M135 15l4 4 8-9" stroke="#087f72" stroke-width="3.5"/>';
  const cross = '<path d="M137 10l10 10m0-10-10 10" stroke="#b64141" stroke-width="3.5"/>';
  const cards = [
    {
      title:"Light your face",
      text:"Use soft, even light from in front of you.",
      image:illustration(sun(27,31)+head(100,39)+'<path d="M49 31h24m-6-5 6 5-6 5M49 45h24m-6-5 6 5-6 5" stroke="#ad761b" stroke-width="2.4"/>'+check)
    },{
      title:"Avoid backlighting",
      text:"Do not sit with a bright window or lamp behind you.",
      image:illustration('<rect x="35" y="8" width="90" height="61" rx="4" fill="#fff0b9" stroke="#ad761b" stroke-width="2"/><path d="M80 8v61M35 38h90" stroke="#ad761b" stroke-width="2"/>'+sun(106,23)+head(80,46,"#7e91a1")+cross)
    },{
      title:"Avoid glasses if possible",
      text:"Remove glasses if you can still see clearly. If needed, keep them on and avoid reflections.",
      image:illustration('<g stroke="#24374b" stroke-width="3"><rect x="14" y="28" width="45" height="31" rx="9" fill="#d9e8ed"/><rect x="101" y="28" width="45" height="31" rx="9" fill="#d9e8ed"/><path d="M59 39Q80 30 101 39M14 37H6M146 37h8"/></g><path d="M22 52l25-18M108 52l25-18" stroke="#fff" stroke-width="5"/><path d="M18 73L142 13" stroke="#b64141" stroke-width="4"/>')
    },{
      title:"Keep your head steady",
      text:"Sit comfortably. Move your eyes, not your head, as you follow the dots.",
      image:illustration('<rect x="43" y="3" width="74" height="80" rx="30" stroke="#087f72" stroke-width="2" stroke-dasharray="4 4"/>'+head(80,40)+'<path d="M50 36h12m36 0h12m-55-4-5 4 5 4m50-8 5 4-5 4" stroke="#087f72" stroke-width="2"/>')
    },{
      title:"Look at the centre",
      text:"Look directly at the small centre of each dot, not its outer ring.",
      image:illustration('<circle cx="80" cy="43" r="25" fill="white" stroke="#24374b" stroke-width="4"/><circle cx="80" cy="43" r="5" fill="#24374b"/><path d="M80 5v21m0 34v21M42 43h21m34 0h21" stroke="#087f72" stroke-width="2.4"/><path d="M72 43l-5-4m5 4-5 4" stroke="#087f72" stroke-width="2"/>'+check)
    },{
      title:"Hold your gaze",
      text:"Keep looking at each dot until it moves. Do not look ahead to the next dot.",
      image:illustration('<circle cx="38" cy="43" r="15" fill="white" stroke="#24374b" stroke-width="3"/><circle cx="38" cy="43" r="3.5" fill="#24374b"/><path d="M63 43h32m-6-5 6 5-6 5" stroke="#8294a5" stroke-width="2" stroke-dasharray="4 4"/><circle cx="122" cy="43" r="15" stroke="#8294a5" stroke-width="2" stroke-dasharray="4 4"/><path d="M28 68v7m7-7v7m7-7v7m7-7v7" stroke="#087f72" stroke-width="3"/><path d="M22 77h32" stroke="#087f72" stroke-width="2"/>'+check)
    }
  ];
  return `<section class="oet-prep" aria-label="Eye-tracking preparation tips">
  <style>
    .oet-prep{font:15px/1.35 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#172033;text-align:left;margin:12px 0}
    .oet-prep *{box-sizing:border-box}
    .oet-prep-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
    .oet-prep-card{min-width:0;border:1px solid #dbe3e8;border-radius:12px;background:#fff;padding:9px 12px}
    .oet-prep-card svg{display:block;width:100%;height:76px;margin:0 auto 5px;background:#f1f6f7;border-radius:7px}
    .oet-prep-card h3{margin:0 0 3px;font:700 15px/1.25 system-ui,sans-serif;color:#172033}
    .oet-prep-card p{margin:0;color:#43566a;font:14px/1.35 system-ui,sans-serif}
    @media(max-width:680px){.oet-prep-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
    @media(max-width:360px){.oet-prep-grid{grid-template-columns:1fr}}
    @media(min-width:681px) and (max-height:700px){.oet-prep-card svg{height:56px}.oet-prep-card{padding:7px 10px}.oet-prep-grid{gap:7px}}
  </style>
  <div class="oet-prep-grid">${cards.map(card=>`<article class="oet-prep-card">${card.image}<h3>${card.title}</h3><p>${card.text}</p></article>`).join("")}</div>
</section>`;
}
