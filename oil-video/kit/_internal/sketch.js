// Seeded SVG pen strokes. Geometry is independent of render order and wall time.
(function(root){
  function mulberry32(seed){
    let a=seed|0;
    return ()=>{
      let t=a=(a+0x6D2B79F5)|0;
      t=Math.imul(t^t>>>15,t|1);
      t^=t+Math.imul(t^t>>>7,t|61);
      return ((t^t>>>14)>>>0)/4294967296;
    };
  }
  const xy=(x,y)=>Number(x.toFixed(3))+" "+Number(y.toFixed(3));
  function strokes(seed,roughness,passes,draw){
    const next=mulberry32(seed);
    const jitter=()=>roughness*(next()*2-1);
    return Array.from({length:passes},()=>draw(jitter)).join(" ");
  }
  function roughLine(x,y,X,Y,{seed=1,roughness=1.4,bowing=1.2,passes=2}={}){
    const dx=X-x,dy=Y-y,len=Math.hypot(dx,dy)||1;
    return strokes(seed,roughness,passes,j=>{
      const bow=bowing+j();
      return "M"+xy(x+j(),y+j())+" Q"+xy(x+dx/2-dy*bow/len+j(),y+dy/2+dx*bow/len+j())+" "+xy(X+j(),Y+j());
    });
  }
  function roughRect(x,y,w,h,{seed=1,roughness=1.3,radius=0,passes=2}={}){
    const r=Math.max(0,Math.min(radius,w/2,h/2)),X=x+w,Y=y+h;
    return strokes(seed,roughness,passes,j=>{
      const p=(a,b)=>xy(a+j(),b+j());
      return "M"+p(x+r,y)+" Q"+p(x+w/2,y)+" "+p(X-r,y)+" Q"+p(X,y)+" "+p(X,y+r)
        +" Q"+p(X,y+h/2)+" "+p(X,Y-r)+" Q"+p(X,Y)+" "+p(X-r,Y)
        +" Q"+p(x+w/2,Y)+" "+p(x+r,Y)+" Q"+p(x,Y)+" "+p(x,Y-r)
        +" Q"+p(x,y+h/2)+" "+p(x,y+r)+" Q"+p(x,y)+" "+p(x+r,y)+" Z";
    });
  }
  function roughEllipse(cx,cy,rx,ry,{seed=1,roughness=1.3,gapDeg=18,passes=1}={}){
    const gap=gapDeg*Math.PI/180,step=(Math.PI*2-gap)/12;
    return strokes(seed,roughness,passes,j=>{
      const p=(i,k=1)=>xy(cx+k*rx*Math.cos(gap/2+i*step)+j(),cy+k*ry*Math.sin(gap/2+i*step)+j());
      let d="M"+p(0);
      for(let i=1;i<=12;i++)d+=" Q"+p(i-.5,1/Math.cos(step/2))+" "+p(i);
      return gap?d:d+"Z";
    });
  }
  function roughArrow(pts,{seed=1,roughness=1.2,headSize=14}={}){
    const points=pts.map(p=>Array.isArray(p)?p:[p.x,p.y]);
    const [x,y]=points.at(-1),[a,b]=points.at(-2),theta=Math.atan2(y-b,x-a);
    const parts=points.slice(1).map((p,i)=>roughLine(...points[i],...p,{seed:seed+i,roughness}));
    for(const delta of [-.52,.52])parts.push(roughLine(x,y,x-headSize*Math.cos(theta+delta),
      y-headSize*Math.sin(theta+delta),{seed:seed+parts.length,roughness}));
    return parts.join(" ");
  }
  function roughHachure(x,y,w,h,{seed=1,angleDeg=-41,gap=8,roughness=1}={}){
    if(!(gap>0))throw Error("Expected positive hatch spacing");
    const rad=angleDeg*Math.PI/180,c=Math.cos(rad),s=Math.sin(rad);
    const extent=(Math.abs(w*s)+Math.abs(h*c))/2,parts=[];
    // Intersect parallel lines with both slabs of the box, including axial angles.
    for(let i=-Math.floor(extent/gap);i<=Math.floor(extent/gap);i++){
      const X=x+w/2-i*gap*s,Y=y+h/2+i*gap*c;
      let lo=-Infinity,hi=Infinity;
      for(const [a,b,v] of [[x-X,x+w-X,c],[y-Y,y+h-Y,s]]){
        if(Math.abs(v)<1e-10)continue;
        lo=Math.max(lo,Math.min(a/v,b/v));hi=Math.min(hi,Math.max(a/v,b/v));
      }
      if(hi>lo)parts.push(roughLine(X+c*lo,Y+s*lo,X+c*hi,Y+s*hi,{seed:seed+parts.length,roughness,passes:1,bowing:0}));
    }
    return parts.join(" ");
  }
  const shapes={roughLine,roughRect,roughEllipse,roughArrow,roughHachure};
  function mountRough(svgHost,pathsOrSpec,{stroke="currentColor",strokeWidth=2,progress=1}={}){
    const create=tag=>document.createElementNS("http://www.w3.org/2000/svg",tag);
    const el=create("g");svgHost.append(el);
    el.setAttribute("fill","none");el.setAttribute("stroke",stroke);el.setAttribute("stroke-width",strokeWidth);
    el.setAttribute("stroke-linecap","round");el.setAttribute("stroke-linejoin","round");
    // SVG restarts its dash pattern at every moveto. Split absolute strokes
    // so each pass and hatch starts only once the preceding line is complete.
    const paths=[].concat(pathsOrSpec).flatMap(spec=>{
      const d=typeof spec==="string"?spec:spec.d??shapes[spec.type](...spec.args,spec.opts??spec);
      return d.trim().split(/(?=M)/).filter(Boolean).map(segment=>{
        const path=create("path");
        path.setAttribute("d",segment);el.append(path);return path;
      });
    });
    const lengths=paths.map(p=>p.getTotalLength()),total=lengths.reduce((a,b)=>a+b,0);
    function setProgress(u){
      let remaining=total*Math.max(0,Math.min(1,u));
      paths.forEach((p,i)=>{
        const n=lengths[i],drawn=Math.min(n,Math.max(0,remaining));
        p.style.visibility=drawn>0?"visible":"hidden";
        p.style.strokeDasharray=n+" "+n;
        p.style.strokeDashoffset=n-drawn;
        remaining-=n;
      });
    }
    setProgress(progress);
    return {el,paths,setProgress};
  }
  (root.OilKit||={}).sketch=Object.freeze({mulberry32,...shapes,mountRough});
})(window);
