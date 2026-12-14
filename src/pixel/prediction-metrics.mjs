// Differences are in ELG crop coordinates, not screen gaze or ground truth.
export function eyeDifference(reference,alternative,g,W=60,H=36){
 const dx=alternative.x-reference.x,dy=alternative.y-reference.y;
 const cropDx=dx*(W-1),cropDy=dy*(H-1);
 const u=cropDx*g.cw/W,v=cropDy*g.ch/H,c=Math.cos(g.angle),s=Math.sin(g.angle);
 const points=reference.points.map(p=>{
  const q=alternative.points.find(q=>q.channel===p.channel);
  if(!q)throw Error('Missing iris heatmap channel '+p.channel);
  const x=(q.x-p.x)*(W-1),y=(q.y-p.y)*(H-1);
  return {channel:p.channel,dxCropPx:x,dyCropPx:y,distanceCropPx:Math.hypot(x,y),confidenceDelta:q.confidence-p.confidence};
 });
 return {dxRelative:dx,dyRelative:dy,distanceRelative:Math.hypot(dx,dy),dxCropPx:cropDx,dyCropPx:cropDy,distanceCropPx:Math.hypot(cropDx,cropDy),dxSourcePx:c*u-s*v,dySourcePx:s*u+c*v,distanceSourcePx:Math.hypot(u,v),confidenceDelta:alternative.confidence-reference.confidence,points};
}
export function compareHeatmaps(a,b){
 if(a.length!==b.length)throw Error('Heatmap length mismatch');
 let sum=0,sq=0,max=0,exact=0;
 for(let i=0;i<a.length;i++){const d=Math.abs(a[i]-b[i]);if(!Number.isFinite(d))throw Error('Nonfinite heatmap');sum+=d;sq+=d*d;max=Math.max(max,d);exact+=Number(d===0);}
 return {n:a.length,mae:sum/a.length,rmse:Math.sqrt(sq/a.length),maxAbs:max,exactFraction:exact/a.length};
}
