// 在页面里跑的像素小工具，抠图和贴图共用。写成独立函数，转成文字送进 Chrome
export function boxBlur(a,W,H,r){
  r=Math.max(1,Math.round(r));let s=a;
  for(let pass=0;pass<2;pass++)for(const [M,N,P,Q] of [[H,W,W,1],[W,H,1,W]]){const t=new Float32Array(W*H);for(let l=0;l<M;l++){let sum=0,cnt=0;for(let i=-r;i<N;i++){if(i+r<N){sum+=s[l*P+(i+r)*Q];cnt++}if(i-r-1>=0){sum-=s[l*P+(i-r-1)*Q];cnt--}if(i>=0)t[l*P+i*Q]=sum/cnt}}s=t}
  return s;
}
// 边上半透明的像素还带着旧背景的颜色，换成里面离得最近那一片的颜色，才不发灰、不留白。p 是 RGBA，A 是 0 到 1 的不透明度
export function cleanEdge(p,A,W,H,boxBlur){
  const n=W*H,solid=new Float32Array(n);for(let i=0;i<n;i++)solid[i]=A[i]>.97?1:0;
  const r=Math.max(2,Math.max(W,H)*.006),wsum=boxBlur(solid,W,H,r),ch=[0,1,2].map(q=>{const a=new Float32Array(n);for(let i=0;i<n;i++)a[i]=solid[i]?p[i*4+q]:0;return boxBlur(a,W,H,r)});
  for(let i=0;i<n;i++)if(A[i]>0&&A[i]<.97&&wsum[i]>.004){const t=Math.min(1,(1-A[i])*1.5);for(let q=0;q<3;q++)p[i*4+q]=p[i*4+q]*(1-t)+ch[q][i]/wsum[i]*t}
}
