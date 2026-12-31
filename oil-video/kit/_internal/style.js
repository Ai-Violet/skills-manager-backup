// Pure, per-call resolution. Tokens are keyed by semantic role, never by shot.
(function(root){
  const scopes={palette:"authoredGraphics",typography:"authoredGraphics",motion:"editorialCamera",audio:"addedAudio"};
  const groups=Object.freeze(Object.keys(scopes));
  function stable(x){
    if(Array.isArray(x)) return x.map(stable);
    if(x && typeof x==="object") return Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])]));
    return x;
  }
  const canonical=x=>JSON.stringify(stable(x));
  function validate(s){
    if(!s || s.schemaVersion!==1 || !s.name || !s.version || !["style-spec","series-preset"].includes(s.kind) ||
       !["single-video-candidate","verified"].includes(s.status) || !Array.isArray(s.unknowns) ||
       !Array.isArray(s.scope) || s.scope.some(x=>!Object.values(scopes).includes(x))) throw Error("Invalid style metadata");
    for(const g of groups) for(const [k,t] of Object.entries(s[g]||{})){
      if(!t || !Object.hasOwn(t,"value") || !["confirmed","suggested"].includes(t.strength) ||
        typeof t.when!=="string" || !t.when || (t.scope && !s.scope.includes(t.scope))) throw Error("Invalid token "+g+"."+k);
    }
    const object=x=>x && typeof x==="object" && !Array.isArray(x);
    const string=x=>typeof x==="string" && !!x.trim();
    for(const k of ["id","title","category","preview"]) if(k in s && !string(s[k])) throw Error("Invalid "+k);
    if("gallery" in s){
      const {name,group,phrase,nameEn,aliases}=s.gallery??{};
      if(![name,group,phrase].every(string)||nameEn!=null&&!string(nameEn)||aliases!=null&&!(Array.isArray(aliases)&&aliases.every(string))) throw Error("Invalid gallery");
    }
    if("isDefault" in s && typeof s.isDefault!=="boolean") throw Error("Invalid isDefault");
    if("tags" in s && (!Array.isArray(s.tags)||!s.tags.every(string))) throw Error("Invalid tags");
    for(const k of ["surface","spatial","cursor","components","antiPatterns"])
      if(k in s && !object(s[k]) && !(["components","antiPatterns"].includes(k)&&Array.isArray(s[k]))) throw Error("Invalid "+k);
    if("source" in s){
      const x=s.source;
      if(!object(x)||!["video","repo","authored"].includes(x.kind)) throw Error("Invalid source");
      for(const k of ["url","file","author"]) if(k in x && typeof x[k]!=="string") throw Error("Invalid source."+k);
      for(const k of ["durationSec","width","height","fps"]) if(k in x && !(Number.isFinite(x[k])&&x[k]>0)) throw Error("Invalid source."+k);
    }
    return s;
  }
  function resolveStyle({styles=[],layer="authored",explicit={},overrides={},defaults={},context=[],original={},delivery={}}={}){
    if(!["authored","product","subtitle"].includes(layer)) throw Error("Invalid layer "+layer);
    const packs=styles.map(item=>{
      const s=validate(item.tokens||item), scope=item.scope||s.scope;
      if(!scope.every(x=>s.scope.includes(x))) throw Error("Scope outside package "+s.name);
      return {s,scope,assetDigest:item.assetDigest||s.assetDigest||null};
    });
    const packages=packs.map(({s,scope,assetDigest})=>({name:s.name,version:s.version,status:s.status,scope,assetDigest}));
    const effectiveStyle={}, values={}, conflicts=[];
    for(const g of groups){
      const keys=new Set([defaults,explicit,overrides,original,delivery,...packs.map(p=>p.s)].flatMap(x=>Object.keys(x[g]||{})));
      const entries=[];
      for(const k of keys){
        const field=g+"."+k;
        let choice;
        const choose=(obj,source)=>{
          if(Object.hasOwn(obj,g) && (obj[g]==null || obj[g]===false)) return {value:obj[g],source};
          if(Object.hasOwn(obj[g]||{},k) && obj[g][k]!==undefined) return {value:obj[g][k],source};
        };
        if(layer==="product") choice=choose(original,"original");
        else {
          choice=choose(delivery,"delivery")||choose(overrides,"override")||choose(explicit,"explicit");
          if(!choice){
            const applicable=packs.flatMap(({s,scope})=>{
              const t=s[g]?.[k];
              if(!t || !scope.includes(t.scope||scopes[g]) || !(t.when==="always"||context.includes(t.when))) return [];
              return [{value:t.value,source:s.name+"@"+s.version,strength:t.strength,when:t.when}];
            });
            const top=applicable.some(x=>x.strength==="confirmed")?applicable.filter(x=>x.strength==="confirmed"):applicable;
            if(new Set(top.map(x=>canonical(x.value))).size>1) conflicts.push({field,choices:top});
            choice=top[0]||choose(defaults,"default");
          }
        }
        if(choice){
          entries.push([k,choice.value]);
          effectiveStyle[field]=choice;
        }
      }
      if(entries.length) values[g]=Object.fromEntries(entries);
    }
    if(conflicts.length) throw Object.assign(Error("Style conflicts: "+JSON.stringify(conflicts)),{conflicts});
    const result={schemaVersion:1,layer,packages,values,effectiveStyle};
    // Canonical material is hashed by the caller's cache, no ambient registry.
    return JSON.parse(JSON.stringify({...result,cacheKey:canonical([result,packs.map(p=>p.s),context])}));
  }
  function registrySummary(list){
    return list.map(({name,version,status,summary="",palette,...rest})=>{
      const row={name,version,status,summary};
      for(const k of ["id","title","isDefault","category","gallery","preview","tags","source"]) if(k in rest) row[k]=rest[k];
      if(palette) row.palette=[...new Set(Object.values(palette).map(t=>t.value).filter(c=>typeof c==="string"))];
      return row;
    });
  }
  const api=Object.freeze({resolveStyle,validate,groups,canonical,registrySummary});
  if(typeof module!=="undefined" && module.exports) module.exports=api;
  else (root.OilKit ||= {}).style=api;
})(globalThis);
