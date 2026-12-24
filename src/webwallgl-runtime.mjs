// WebWallGL 3.0.0 already validates font bytes with sanitizeFontForBrowser.
// FontFace also accepts those bytes directly, without a URL fetch. Codex permits
// font-src self/data but not blob. Keep the installed MIT runtime unchanged and
// adapt only this exact pinned constructor in the sandbox's in-memory source.
export function codexRuntimeSource(source){
 const before='Ie=new FontFace(me,`url(${We})`)',after='Ie=new FontFace(me,ge)';
 const fontBuffers=source.includes('const ge=rE(ee),me="wefont_"')&&source.split(before).length===2;
 const adaptations=[
  ['const G=R.gainFor(B.left,B.right,z,H);nr.current=G;', 'const G=B.normalized?1:R.gainFor(B.left,B.right,z,H);nr.current=G;'],
  ['const se=Math.min(1,(B.left[Z]||0)*G),D=Math.min(1,(B.right[Z]||0)*G);', 'const se=B.normalized?(B.left[Z]||0):Math.min(1,(B.left[Z]||0)*G),D=B.normalized?(B.right[Z]||0):Math.min(1,(B.right[Z]||0)*G);'],
  ['P(y.left32,y.left64),P(y.right32,y.right64),P(y.left16,y.left64),P(y.right16,y.right64),y.level=', 'B.normalized?(Y(y.left32,y.left64),Y(y.right32,y.right64),Y(y.left16,y.left64),Y(y.right16,y.right64)):(P(y.left32,y.left64),P(y.right32,y.right64),P(y.left16,y.left64),P(y.right16,y.right64)),y.level='],
  ['R=Oh();let C=0;return{active:!1,snapshot:y,pump(){', 'Y=(to,from)=>{const width=from.length/to.length;for(let index=0;index<to.length;index++){let peak=0;for(let step=0;step<width;step++)peak=Math.max(peak,from[index*width+step]);to[index]=peak}},R=Oh();let C=0;return{active:!1,snapshot:y,pump(){'],
 ];
 const nativeAudio=adaptations.every(([pattern])=>source.split(pattern).length===2);
 let adapted=fontBuffers?source.replace(before,after):source;
 if(nativeAudio)for(const [pattern,replacement] of adaptations)adapted=adapted.replace(pattern,replacement);
 const drawAdapters=[
  ['.then(()=>{if(F=!0,!d){if(t.onFirstFrame)', '.then(()=>{if(F=!0,!d){globalThis.__cwbDidDraw?.(o);if(t.onFirstFrame)'],
  ['if(!oe&&F&&!Ve&&!Ue&&!it&&!(vt!==L))', 'if(!oe&&F&&!Ve&&!Ue&&!it&&!(vt!==L)&&!globalThis.__cwbFreshDrawPending?.(o))'],
  ['try{tm()}catch{}_n.beginFrame();', 'globalThis.__cwbDidDraw?.(n);try{tm()}catch{}_n.beginFrame();'],
 ];
 const frameReady=drawAdapters.every(([pattern])=>adapted.split(pattern).length===2);
 if(frameReady)for(const [pattern,replacement] of drawAdapters)adapted=adapted.replace(pattern,replacement);
 // 3.0.0 drops bake:false when building its load configuration. Encoding
 // PNGs after first paint is wasted in a fresh opaque sandbox per mount.
 const loadOptions='sceneFps:e.fps??60,muted:(e.volume??0)<=0,loop:!0,canvas:t,source:e.source,quality:e.quality,scripts:e.scripts!==!1';
 const forwardsBake=adapted.split(loadOptions).length===2;
 if(forwardsBake)adapted=adapted.replace(loadOptions,loadOptions+',bake:e.bake');
 // Keep the phase on normal refresh jitter. After a missed interval, skip
 // overdue draws instead of submitting them on consecutive display ticks.
 const clock='e+qo.EPS_MS<this.nextAt?!1:(this.nextAt+=n,this.nextAt<e-n&&(this.nextAt=e+n),!0):(this.armed=!0,this.nextAt=e,!0)';
 const paced=adapted.split(clock).length===2;
 if(paced)adapted=adapted.replace(clock,'e+qo.EPS_MS<this.nextAt?!1:(this.nextAt+=n,this.nextAt<=e+qo.EPS_MS&&(this.nextAt=e+n),!0):(this.armed=!0,this.nextAt=e+n,!0)');
 return {source:adapted,fontBuffers,nativeAudio,frameReady,forwardsBake,paced};
}
