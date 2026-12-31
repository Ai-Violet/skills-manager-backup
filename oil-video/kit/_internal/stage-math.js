// Oil Video 2.10.0. Screen pixels, seconds and radians.
(function(){
  function points(value,n){
    const p=Array.isArray(value)?value:[value];
    if(!p.length || (n!=null && p.length!==n) || p.some(v=>!Number.isFinite(v?.x)||!Number.isFinite(v?.y)))
      throw Error("Expected matching finite screen points");
    return p;
  }
  function fitPose(localPts,screenPts){
    const p=points(localPts),n=p.length,q=points(screenPts,n);
    function mean(a,k){return a.reduce((sum,v)=>sum+v[k],0)/n}
    const cx=mean(p,"x"),cy=mean(p,"y"),tx=mean(q,"x"),ty=mean(q,"y");
    let dot=0,cross=0,norm=0;
    p.forEach(({x,y},i)=>{
      x-=cx;y-=cy;
      const u=q[i].x-tx,v=q[i].y-ty;
      dot+=x*u+y*v;cross+=x*v-y*u;norm+=x*x+y*y;
    });
    if(!norm||!Math.hypot(dot,cross)) throw Error("Degenerate similarity");
    const a=dot/norm,b=cross/norm,x=tx-a*cx+b*cy,y=ty-b*cx-a*cy;
    const apply=p=>({x:x+a*p.x-b*p.y,y:y+b*p.x+a*p.y});
    function inverse(p){
      const u=p.x-x,v=p.y-y,d=a*a+b*b;
      return {x:(a*u+b*v)/d,y:(a*v-b*u)/d};
    }
    const residualPx=Math.sqrt(p.reduce((s,v,i)=>{
      const r=apply(v);return s+(r.x-q[i].x)**2+(r.y-q[i].y)**2;
    },0)/n);
    return {x,y,scale:Math.hypot(a,b),angleRad:Math.atan2(b,a),residualPx,apply,inverse};
  }
  function checkHandoff(outgoingFn,incomingFn,cutSec,{fps=60}={}){
    if(!Number.isFinite(cutSec)||!(fps>0&&Number.isFinite(fps))) throw Error("Invalid cut or fps");
    const a=points(outgoingFn(cutSec)),b=points(incomingFn(cutSec),a.length);
    // One-sided quadratic derivative in pixels per frame.
    function velocity(fn,p,sign){
      const u=points(fn(cutSec+sign/fps),a.length),v=points(fn(cutSec+2*sign/fps),a.length);
      return p.map((r,i)=>{
        const d=k=>sign*(4*u[i][k]-v[i][k]-3*r[k])/2;
        return {x:d("x"),y:d("y")};
      });
    }
    const outgoingVel=velocity(outgoingFn,a,-1),incomingVel=velocity(incomingFn,b,1);
    function worst(p,q){
      const errors=p.map((r,i)=>Math.hypot(r.x-q[i].x,r.y-q[i].y));
      const max=errors.reduce((a,b)=>Math.max(a,b));return [max,errors.indexOf(max)];
    }
    const [maxPx,worstPointIndex]=worst(a,b);
    const [maxVelocityChangePxPerFrame,worstVelocityPointIndex]=worst(outgoingVel,incomingVel);
    return {cutSec,maxPx,worstPointIndex,maxVelocityChangePxPerFrame,worstVelocityPointIndex,outgoingVel,incomingVel};
  }
  function rowOffsets(edges,minGap,{center=null,limits=null}={}){
    const interval=e=>Array.isArray(e)&&e.length===2&&e.every(Number.isFinite)&&e[0]<=e[1];
    if(!edges.every(interval)||!Number.isFinite(minGap)||minGap<0||
      (limits!==null&&!interval(limits))||(center!==null&&!Number.isFinite(center))) throw Error("Invalid row");
    if(!edges.length)return [];
    let width=0;
    const targets=edges.map(([l,r])=>{const t=l-width;width+=r-l+minGap;return t});
    width-=minGap;
    const [lo,hi]=limits||[-Infinity,Infinity];
    if(width>hi-lo) throw RangeError("Row exceeds limits: reduce content or recompose");
    const bound=v=>Math.max(lo,Math.min(hi-width,v));
    if(center!==null) return targets.map(t=>bound(center-width/2)-t);
    // Subtract packed widths, then pool adjacent violators (bounded isotonic regression).
    const pools=[];
    for(const t of targets){
      let sum=t,count=1;
      while(pools.length&&pools.at(-1).avg>sum/count){
        const last=pools.pop();sum+=last.sum;count+=last.count;
      }
      pools.push({sum,count,avg:sum/count});
    }
    let i=0;
    return pools.flatMap(({count,avg})=>Array.from({length:count},()=>bound(avg)-targets[i++]));
  }
  function contourQuery(shape){
    const edges=[],rows=[];
    function merge(spans){
      const result=[];
      for(const [a,b] of spans.sort((a,b)=>a[0]-b[0])){
        const last=result.at(-1);
        if(last&&last[1]>=a)last[1]=Math.max(last[1],b);
        else result.push([a,b]);
      }
      return result;
    }
    function edge(x,y,u,v,sign=1){
      const dx=u-x,dy=v-y,len=Math.hypot(dx,dy);
      if(len)edges.push({x,y,dx,dy,len,normal:{x:sign*dy/len,y:-sign*dx/len}});
    }
    const polygon=Array.isArray(shape);
    if(polygon){
      let area=0;
      shape.forEach(({x,y},i)=>{
        if(!Number.isFinite(x)||!Number.isFinite(y))throw Error("Invalid vertex");
        const b=shape[(i+1)%shape.length];area+=x*b.y-y*b.x;
      });
      if(!area)throw Error("Degenerate polygon");
      shape.forEach(({x,y},i)=>{
        const b=shape[(i+1)%shape.length];edge(x,y,b.x,b.y,Math.sign(area));
      });
    }else{
      const {data,width:w,height:h,threshold=1}=shape;
      const stride=data.length/(w*h);
      if(![1,4].includes(stride)||![w,h].every(n=>Number.isInteger(n)&&n>0))throw Error("Invalid mask");
      const on=(x,y)=>x>=0&&x<w&&y>=0&&y<h&&data[(y*w+x+1)*stride-1]>=threshold;
      for(let y=0;y<h;y++){
        const row=rows[y]=[];
        for(let x=0;x<w;x++)if(on(x,y)){
          if(!on(x-1,y)){row.push([x,x+1]);edge(x,y+1,x,y)}
          if(!on(x+1,y)){row.at(-1)[1]=x+1;edge(x+1,y,x+1,y+1)}
          if(!on(x,y-1))edge(x,y,x+1,y);
          if(!on(x,y+1))edge(x+1,y+1,x,y+1);
        }
      }
    }
    function xBoundsInBand(lo,hi){
      if(![lo,hi].every(Number.isFinite))throw Error("Invalid band");
      if(lo>hi)[lo,hi]=[hi,lo];
      if(!polygon)return merge(rows.slice(Math.max(0,Math.floor(lo)),Math.max(0,Math.floor(hi)+1)).flat());
      // Projection of the clipped polygon is covered by boundary segments plus an interior scanline.
      const spans=[],hits=[],mid=(lo+hi)/2;
      for(const {x,y,dx,dy} of edges){
        if(!dy){if(lo<=y&&y<=hi)spans.push([Math.min(x,x+dx),Math.max(x,x+dx)]);continue}
        const a=Math.min(y,y+dy),b=Math.max(y,y+dy);
        const at=t=>x+dx*(t-y)/dy;
        if(mid>=a&&mid<b)hits.push(at(mid));
        if(a<=hi&&b>=lo){
          const u=at(Math.max(a,lo)),v=at(Math.min(b,hi));
          spans.push([Math.min(u,v),Math.max(u,v)]);
        }
      }
      hits.sort((a,b)=>a-b);
      for(let i=1;i<hits.length;i+=2)spans.push([hits[i-1],hits[i]]);
      return merge(spans);
    }
    function freeSpansInBand(lo,hi,{bounds:[left,right],pad=12}){
      if(![left,right,pad].every(Number.isFinite)||pad<0||left>right)throw Error("Invalid bounds");
      const spans=[];
      for(const [a,b] of xBoundsInBand(lo,hi)){
        if(a-pad>left&&left<right)spans.push([left,Math.min(right,a-pad)]);
        left=Math.max(left,b+pad);
      }
      if(left<right)spans.push([left,right]);
      return spans;
    }
    function nearestEdge(pt){
      let best=null;
      for(const {x,y,dx,dy,len,normal} of edges){
        const t=Math.max(0,Math.min(1,((pt.x-x)*dx+(pt.y-y)*dy)/(len*len)));
        const point={x:x+t*dx,y:y+t*dy},distance=Math.hypot(pt.x-point.x,pt.y-point.y);
        if(!best||distance<best.distance)best={point,distance,normal};
      }
      return best;
    }
    return {xBoundsAtY:y=>xBoundsInBand(y,y),xBoundsInBand,freeSpansInBand,nearestEdge};
  }
  if(typeof module!=="undefined"){
    module.exports.contourQuery=contourQuery;
    module.exports.fitPose=fitPose;
    module.exports.checkHandoff=checkHandoff;
    module.exports.rowOffsets=rowOffsets;
  }else (globalThis.OilKit??={}).stage={contourQuery,fitPose,checkHandoff,rowOffsets};
})();
