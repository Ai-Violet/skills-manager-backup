(function(root){
  function normalize(...sources){
    const seen=new Map();
    for(const src of sources.filter(Boolean)){
      const list=Array.isArray(src)?src:src.events;
      if(!Array.isArray(list)) throw Error("Expected events array");
      for(const e of list){
        if(![e.id,e.kind,e.subject].every(x=>typeof x==="string" && x.trim()) ||
           !["authored","product","subtitle"].includes(e.layer) ||
           !Number.isFinite(e.tStart) || !Number.isFinite(e.tEnd) || e.tStart<0 || e.tEnd<e.tStart ||
           (e.peak!=null && !(e.peak>=e.tStart && e.peak<=e.tEnd))) throw Error("Invalid event "+e.id);
        if(seen.has(e.id) && JSON.stringify(seen.get(e.id))!==JSON.stringify(e)) throw Error("Conflicting event "+e.id);
        seen.set(e.id,e);
      }
    }
    return [...seen.values()].sort((a,b)=>a.tStart-b.tStart);
  }
  if(typeof module!=="undefined" && module.exports) module.exports={normalize};
  else (root.OilKit ||= {}).events={register,group,normalize};
  function register(...events){
    const current=root.__OIL_EVENTS__||[];
    const list=normalize(current,events.flat());
    root.__OIL_EVENTS__=Array.isArray(current)?list:{...current,events:list};
    return list;
  }
  // "These moments belong together." The page draws from the returned times and the mix reads the
  // same ones through {type:"group",id} in cues.json, so nothing is written twice.
  function group(id,at,{land}={}){
    const times=[...at];
    if(times.length<2||times.some((t,i)=>!Number.isFinite(t)||t<0||i&&t<=times[i-1])||land!==undefined&&!(land>times.at(-1)))
      throw RangeError("group "+id+": expected two or more ascending times, then an optional later land");
    register({id,kind:"sound-group",subject:id,layer:"authored",tStart:times[0],tEnd:land??times.at(-1),
      attributes:{soundGroup:{at:times,...(land===undefined?{}:{land})}}});
    return Object.freeze({at:times,land,
      shown:t=>times.filter(x=>t>=x-1e-6).length,
      landed:t=>land!==undefined&&t>=land-1e-6});
  }
})(globalThis);
