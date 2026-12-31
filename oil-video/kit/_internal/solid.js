// Solid things with real light: a few plain shapes, traced with few rays, smoothed where nothing changes, then given clean edges.
(function(root){
  const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
  // 真光线：全片共用一块画布，谁要画就借它画一张。
  let one=null;const drawn=new Map();  // 一模一样的东西只渲一次
  const tracer=()=>one??=(()=>{
    const cv=document.createElement("canvas"),g=cv.getContext("webgl2",{alpha:true,premultipliedAlpha:true,antialias:false,preserveDrawingBuffer:true,powerPreference:"high-performance"});if(!g||!g.getExtension("EXT_color_buffer_float"))throw Error("S.solid 要用 WebGL2，这台机器的浏览器没有打开，改用照片");
    // 没有显卡的电脑靠处理器硬算：光照只用一半尺寸算，边缘仍按原尺寸描
    const slow=/swiftshader|llvmpipe|software/i.test(g.getParameter(g.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL??g.RENDERER)||"");
    const MAX=200,COL=10,GR=64,TW=1024,TH=256,TL=32,MAT={clay:[.75,0,0],plastic:[.16,0,0],lacquer:[.05,0,0],wood:[.55,0,1],metal:[.34,1,0],iron:[.42,.55,2],chrome:[.05,1,0],gold:[.24,1,0],paper:[1,0,0],stone:[.9,0,2],glass:[0,0,0,1]},TINT={clay:"#e9e4db",plastic:"#ffffff",lacquer:"#1b1d22",wood:"#c78a4e",metal:"#c9ced6",iron:"#4a5361",chrome:"#eef1f5",gold:"#f0b63f",paper:"#ffffff",stone:"#b9b6b0",glass:"#eef6ff"};
    const LIB=`#version 300 es
precision highp float;uniform sampler2D O;uniform int N,F,S;uniform vec2 R;uniform vec3 E,U,Q,D;uniform float Z,C;precision highp sampler2DArray;uniform sampler2DArray INK,PIC;uniform vec4 KD,KA,KP;uniform vec3 KC;uniform vec2 KF;uint sd;vec3 sT;
float r1(){sd=sd*747796405u+2891336453u;uint w=((sd>>((sd>>28)+4u))^sd)*277803737u;return float((w>>22)^w)/4294967296.;}
vec4 ob(int i,int k){return texelFetch(O,ivec2(k,i),0);}
vec3 qr(vec4 q,vec3 v){return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v);}vec3 qi(vec4 q,vec3 v){return qr(vec4(-q.xyz,q.w),v);}
float h3(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float ns(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fb(vec3 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*ns(p);p=p*2.03+7.1;a*=.5;}return s;}
float sdf(int ty,vec3 p,vec3 s,float r){
 if(ty==1){vec3 q=abs(p)-s+r;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r;}
 if(ty==4){p.y-=clamp(p.y,-s.y,s.y);return length(p)-s.x;}
 if(ty==5){float h=s.y*2.-s.x-s.z;vec2 q=vec2(length(p.xz),p.y+s.y-s.x);float b=(s.x-s.z)/h,a=sqrt(1.-b*b),k=dot(q,vec2(-b,a));if(k<0.)return length(q)-s.x;if(k>a*h)return length(q-vec2(0,h))-s.z;return dot(q,vec2(a,b))-s.x;}
 if(ty==6){vec2 q=vec2(length(p.xz),p.y);float h=s.y-r,a=s.x-r,b=s.z-r;vec2 k1=vec2(b,h),k2=vec2(b-a,2.*h),ca=vec2(q.x-min(q.x,q.y<0.?a:b),abs(q.y)-h),cb=q-k1+k2*clamp(dot(k1-q,k2)/dot(k2,k2),0.,1.);return (cb.x<0.&&ca.y<0.?-1.:1.)*sqrt(min(dot(ca,ca),dot(cb,cb)))-r;}
 vec2 w=vec2(length(p.xz)-s.x,abs(p.y)-s.y)+r;return min(max(w.x,w.y),0.)+length(max(w,0.))-r;}
bool hit(vec3 ro,vec3 rd,out float t,out vec3 n,out int id,bool sh,float far){t=far;id=-2;
 if(rd.y<-1e-5){float a=-ro.y/rd.y;if(a>1e-3&&a<t){t=a;n=vec3(0,1,0);id=-1;}}
 // 零件按位置分组，光线先问这一组碰不碰得到，再问里面的
 vec3 ir=1./(rd+vec3(1e-7));for(int k=0;k<N;k++){vec4 b0=ob(200+k,0),b1=ob(200+k,1);vec3 u0=(b0.xyz-ro)*ir,u1=(b1.xyz-ro)*ir,ua=min(u0,u1),ub=max(u0,u1);float ta=max(ua.x,max(ua.y,ua.z)),tb=min(ub.x,min(ub.y,ub.z));if(ta>tb||tb<1e-3||ta>t)continue;int i0=int(b0.w),i1=i0+int(b1.w);
 for(int i=i0;i<i1;i++){vec4 A=ob(i,0),B=ob(i,2);vec3 oc=ro-A.xyz;float b=dot(oc,rd),c=dot(oc,oc)-B.w*B.w,h=b*b-c;if(h<0.)continue;h=sqrt(h);float a=-b-h,e=-b+h;if(e<1e-3||a>t)continue;int ty=int(A.w);
if(ty==0){float q=a>1e-3?a:e;if(q<t){if(sh){if(ob(i,4).w>.5){sT*=mix(vec3(.96),ob(i,3).rgb,.6);continue;}return true;}t=q;n=normalize(ro+rd*q-A.xyz);id=i;}continue;}
vec4 q=ob(i,1);float r=ob(i,4).x;vec3 lo=qi(q,oc),ld=qi(q,rd);
vec3 bx=ty==1?B.xyz:ty>4?vec3(max(B.x,B.z),B.y,max(B.x,B.z)):ty==4?B.xyz+vec3(0,B.x,0):B.xyz,iv=1./(ld+vec3(1e-7)),t0=(-bx-lo)*iv,t1=(bx-lo)*iv,mn=min(t0,t1),mx=max(t0,t1);a=max(mn.x,max(mn.y,mn.z));e=min(mx.x,min(mx.y,mx.z));if(a>e||e<1e-3||a>t)continue;
bool gz=ob(i,4).w>.5;float s=max(a,1e-3),m=min(e,t)+1e-4;
for(int j=0;j<60;j++){float d=sdf(ty,lo+ld*s,B.xyz,r);if(gz)d=abs(d);if(d<4e-4){if(s<t){if(sh){if(gz){sT*=mix(vec3(.96),ob(i,3).rgb,.6);break;}return true;}t=s;id=i;vec3 p=lo+ld*s;vec2 k=vec2(6e-4,0);n=qr(q,normalize(vec3(sdf(ty,p+k.xyy,B.xyz,r)-d,sdf(ty,p+k.yxy,B.xyz,r)-d,sdf(ty,p+k.yyx,B.xyz,r)-d)));if(gz)n=qr(q,normalize(vec3(sdf(ty,p+k.xyy,B.xyz,r)-sdf(ty,p-k.xyy,B.xyz,r),sdf(ty,p+k.yxy,B.xyz,r)-sdf(ty,p-k.yxy,B.xyz,r),sdf(ty,p+k.yyx,B.xyz,r)-sdf(ty,p-k.yyx,B.xyz,r))));}break;}s+=d;if(s>m)break;}}}
 return id>-2;}
vec3 cosu(vec3 n,float u,float v){u*=6.2831853;vec3 a=normalize(abs(n.x)>.5?cross(n,vec3(0,1,0)):cross(n,vec3(1,0,0))),b=cross(n,a);float r=sqrt(v);return normalize(a*cos(u)*r+b*sin(u)*r+n*sqrt(1.-v));}
// 四面是亮的白棚，左上一块大柔光，中间留几道暗，金属才立得住
vec3 room(vec3 d,bool key){if(KC.x>0.){float s=mix(KA.x,KA.y,smoothstep(-.2,.9,d.y));s+=KA.z*smoothstep(.30,.16,abs(d.x-.62))*smoothstep(-.05,.1,d.y)*smoothstep(.9,.5,d.y)*step(0.,d.z);if(key)s+=KD.w*smoothstep(KA.w,mix(KA.w,1.,.25),dot(d,KD.xyz));return s*KC;}float az=atan(d.x,d.z);float s=mix(.42,1.02,smoothstep(-.3,.9,d.y));vec3 L=normalize(vec3(-.55,.72,.46));s+=3.4*smoothstep(.80,.93,dot(d,L));s+=1.3*smoothstep(.22,.10,abs(az-1.75))*smoothstep(-.1,.15,d.y)*smoothstep(.95,.6,d.y);s*=1.-.55*smoothstep(.20,.08,abs(abs(az-.35)-.62))*smoothstep(.75,.3,abs(d.y));return s*mix(vec3(1.,.985,.96),vec3(.95,.98,1.03),smoothstep(-.4,.6,d.x));}
vec3 cosd(vec3 n){return cosu(n,r1(),r1());}
// 这一点是什么颜色、多糙、多金属，木纹和锻铁的纹路也在这里
void surf(int id,vec3 p,vec3 rd,inout vec3 n,out vec3 al,out float ro2,out float me,out vec3 gl){

 vec4 A=ob(id,3),M=ob(id,4),W=ob(id,5),H=ob(id,6);gl=vec3(0);al=A.rgb;vec3 lp=qi(ob(id,1),p-ob(id,0).xyz);ro2=A.a;me=M.y;
 if(M.z>.5&&M.z<1.5){vec3 g=lp;float sdv=float(id)*3.7;vec3 hs=ob(id,2).xyz;if(hs.y>hs.x&&hs.y>hs.z)g=g.yxz;float k=fb(vec3(g.x*1.3+sdv,g.y*22.+sdv,g.z*22.)),f=ns(vec3(g.x*7.,g.y*170.,g.z*170.)),rg=sin((length(g.yz*vec2(1.,1.6)+vec2(.3+fract(sdv)*.3,.1))+.06*fb(vec3(g.x*1.1+sdv,g.yz*3.)))*120.);al*=.70+.42*k+.10*rg*.6;al*=.90+.16*f;al=mix(al,al*vec3(1.08,.96,.84),k);}
 else if(M.z>1.5){float k=ns(p*70.),c=fb(p*9.);al*=.86+.22*c;ro2=clamp(ro2+.2*(k-.5),.05,1.);n=normalize(n+(vec3(ns(p*90.),ns(p*90.+9.),ns(p*90.+31.))-.5)*.10);}
   if(M.w>.5)al=vec3(1);
   // 印在面上的字：落在字的方框里就换成字的颜色，远的地方取粗一级的贴图
 vec4 X=ob(id,9);if(X.w>0.){vec4 a=ob(id,7),b=ob(id,8);vec3 hs=ob(id,2).xyz;bool tp=a.y<.5;vec2 v=(tp?lp.xz:vec2(lp.x,-lp.y))-a.zw,uv=v/b.xy*.5+.5;if((tp?lp.y>hs.y-.02*b.z:lp.z>hs.z-.02*b.z)&&uv.x>0.&&uv.x<1.&&uv.y>0.&&uv.y<1.&&X.w>1.5){vec4 c=textureLod(PIC,vec3(uv,a.x),max(0.,log2(length(p-E)*Z*2./R.y*float(1024)/(b.x*2.))-.7));al=mix(al,c.rgb,c.a);ro2=mix(ro2,X.g,c.a);gl+=c.rgb*c.a*X.r;}
 else if((tp?lp.y>hs.y-.02*b.z:lp.z>hs.z-.02*b.z)&&uv.x>0.&&uv.x<1.&&uv.y>0.&&uv.y<1.){float c=textureLod(INK,vec3(uv,a.x),max(0.,log2(length(p-E)*Z*2./R.y*float(1024)/(b.x*2.))-.6)).r;al=mix(al,X.rgb,c);ro2=mix(ro2,1.,c);}}
   if(W.w>0.){float k=1.-smoothstep(W.w*.25,W.w,length(p-W.xyz));k*=H.a;al=mix(al,H.rgb,k);me=mix(me,0.,k);gl+=H.rgb*k*.42;}
 if(dot(n,rd)>0.)n=-n;}
// 隔着玻璃看到的是什么颜色。光照单独抹匀，照片本身的细节按这个原样还回去，才不会糊
vec3 thru(vec3 a,vec3 d,vec3 nn,int ii){for(int k=0;k<6;k++){bool o=dot(nn,d)>0.;vec3 q=refract(d,o?-nn:nn,o?1.47:1./1.47);if(dot(q,q)<.1)q=reflect(d,nn);d=q;a+=d*3e-3;float t;if(!hit(a,d,t,nn,ii,false,500.)||ii<0)break;a+=d*t;if(ob(ii,4).w<.5){vec3 m=nn,al,g;float x,y;surf(ii,a,d,m,al,x,y,g);return max(al,vec3(.06));}}return vec3(1);}
`;
    // 光：只从像素正中看出去，遍数少，颗粒留给下一步抹匀
    const FS=LIB+`layout(location=0) out vec4 o;layout(location=1) out vec4 oN;layout(location=2) out vec4 oA;vec4 hp;float si;
float ld(int k){float g=k==0?.7548776662:k==1?.5698402910:k==2?.8191725134:.6710436067;return fract(hp[k]+si*g);}
void main(){vec2 px=gl_FragCoord.xy;vec4 acc=vec4(0);oN=vec4(0);oA=vec4(0);sd=uint(px.x)*1973u+uint(px.y)*9277u|1u;r1();hp=vec4(r1(),r1(),r1(),r1());vec2 uv=(px-R*.5)/R.y*2.;vec3 rd0=normalize(D+(U*uv.x+Q*uv.y)*Z);float t0;vec3 n0;int id0;bool h0=hit(E,rd0,t0,n0,id0,false,500.);
 for(int s=0;s<S;s++){sd=uint(px.x)*1973u+uint(px.y)*9277u+uint(F*64+s)*26699u|1u;r1();si=float(F*S+s);vec3 rd=rd0,ro=E,th=vec3(1),L=vec3(0),al0=vec3(1);bool on=false,dif=false;
  for(int b=0;b<(KC.x>0.?9:5);b++){float t;vec3 n;int id;bool h;if(b==0){h=h0;t=t0;n=n0;id=id0;}else h=hit(ro,rd,t,n,id,false,500.);
   if(!h){if(b>0)L+=th*room(rd,!dif);break;}
   vec3 p=ro+rd*t;
   if(id<0){if(b==0){float t2;vec3 n2;int i2;if(hit(p+vec3(0,2e-3,0),cosu(n,ld(1),ld(2)),t2,n2,i2,false,3.)&&i2>=0)acc.a+=C*exp(-t2*2.2);break;}L+=th*.80*mix(.75,1.,r1());break;}
   vec3 al,gl;float ro2,me;bool ins=dot(n,rd)>0.;surf(id,p,rd,n,al,ro2,me,gl);L+=th*gl;
   if(b==0){on=true;al0=ob(id,4).w>.5?thru(p,rd,dot(n0,rd0)>0.?-n0:n0,id):max(al,vec3(.04));oN=vec4(n,t/length(E));oA=vec4(al0,.5+.5*clamp(ro2*4.-.2,0.,1.));}
if(ob(id,4).w>.5){vec3 tint=ob(id,3).rgb;float gr=ob(id,3).a;if(ins)th*=exp(-(1.-tint)*t*ob(id,6).a);float c0=max(0.,-dot(n,rd)),F0=.04+.96*pow(1.-c0,5.);vec3 q=refract(rd,n,ins?1.47:1./1.47);if(dot(q,q)<.1||(b==0?ld(0):r1())<F0){rd=reflect(rd,n);ro=p+n*2e-3;}else{rd=gr>0.?normalize(mix(q,cosd(-n),gr*gr)):q;ro=p-n*2e-3;}dif=false;continue;}
float co=max(0.,-dot(n,rd)),pw=pow(1.-co,5.)*(1.-ro2*.85);float fr=mix(.04+.96*pw,1.,me),pk=clamp(max(fr,.12),0.,1.);
 if(me>.99||(b==0?ld(0):r1())<pk){dif=false;th*=me>.99?mix(al,vec3(1),pw*.6):mix(vec3(fr),mix(al,vec3(1),pw)*1.,me)/pk;vec3 r=reflect(rd,n),q=normalize(mix(r,(b==0?cosu(r,ld(1),ld(2)):cosd(r)),ro2*ro2));if(dot(q,n)<=0.)q=r;rd=q;}
 else{th*=al*(1.-fr)/(1.-pk);rd=b==0?cosu(n,ld(1),ld(2)):cosd(n);dif=false;
 if(KC.x>0.&&KD.w>0.){dif=true;float cz=mix(KA.w,1.,b==0?ld(1):r1()),sz=sqrt(1.-cz*cz),fz=6.2831853*(b==0?ld(3):r1());vec3 a=normalize(cross(KD.xyz,vec3(.3,1,.2))),c=cross(KD.xyz,a),l=a*cos(fz)*sz+c*sin(fz)*sz+KD.xyz*cz;float nl=dot(n,l);if(nl>0.){float t2;vec3 n2;int i2;sT=vec3(1);if(!hit(p+n*2e-3,l,t2,n2,i2,true,200.)){float pool=KP.w>0.?mix(1.-KP.w,1.,smoothstep(KP.z,KP.z*.25,length(p.xz-KP.xy))):1.;L+=th*sT*KC*KD.w*nl*2.*(1.-KA.w)*pool;}}}}
 ro=p+n*1.5e-3;if(b>1){float q=min(.95,max(.1,max(th.r,max(th.g,th.b))));if(r1()>q)break;th/=q;}}
if(on)acc+=vec4(min(L/al0,vec3(10)),1.);}
 o=acc;}`;
    // 抹匀：朝向、远近、颜色不一样的地方互不沾
    const FN=`#version 300 es
precision highp float;uniform sampler2D A,B,C;uniform float Q,Y;uniform int T;out vec4 o;const float k[3]=float[3](.375,.25,.0625);
void main(){ivec2 p=ivec2(gl_FragCoord.xy),m=textureSize(A,0)-1;vec4 c=texelFetch(A,p,0)*Q,n=texelFetch(B,p,0),a=texelFetch(C,p,0);const vec3 G=vec3(.3,.59,.11);float lc=dot(c.rgb,G),y0=Y*(a.a>.01?mix(.12,1.,(a.a-.5)*2.):1.);vec4 s=vec4(0);float w=0.;
 for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){ivec2 q=clamp(p+ivec2(x,y)*T,ivec2(0),m);vec4 d=texelFetch(A,q,0)*Q,e=texelFetch(B,q,0),f=texelFetch(C,q,0);float g=k[abs(x)]*k[abs(y)];if((a.a>.01)!=(f.a>.01))continue;
  if(a.a>.01){g*=pow(max(dot(n.xyz,e.xyz),0.),40.)*exp(-abs(n.w-e.w)*300./float(T))*exp(-dot(abs(a.rgb-f.rgb),vec3(9.)))*exp(-abs(lc-dot(d.rgb,G))/y0);}else g*=exp(-abs(c.a-d.a)/(Y*.4));s+=d*g;w+=g;}
 o=s/w;}`;
    // 描边：每个像素再看几眼，看到哪样东西，就取旁边同一样东西的光
    const FE=LIB+`uniform sampler2D A,B;uniform float X;out vec4 o;
void main(){vec2 px=gl_FragCoord.xy;ivec2 ip=ivec2(px),m=textureSize(A,0)-1;vec4 s=vec4(0);
 for(int i=0;i<S;i++){vec2 j=fract(vec2(.5)+float(i)*vec2(.7548776662,.5698402910))-.5,q=px+j,uv=(q-R*.5)/R.y*2.;vec3 rd=normalize(D+(U*uv.x+Q*uv.y)*Z);float t;vec3 n;int id;sd=uint(ip.x)*1973u+uint(ip.y)*9277u|1u;r1();bool h=hit(E,rd,t,n,id,false,500.);
  bool on=h&&id>=0;vec3 al=vec3(1),gl;float a1,a2;if(on){vec3 n1=n;surf(id,E+rd*t,rd,n,al,a1,a2,gl);if(ob(id,4).w>.5)al=thru(E+rd*t,rd,n1,id);}float dz=t/length(E);vec4 l=vec4(0);float w=0.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ivec2 z=clamp(ivec2(floor(q*X))+ivec2(x,y),ivec2(0),m);vec4 b=texelFetch(B,z,0);bool o2=dot(b.xyz,b.xyz)>.1;vec2 e=vec2(z)+.5-q*X;float g=exp(-dot(e,e)*1.6)*(o2==on?1.:1e-6);if(on&&o2)g*=pow(max(dot(n,b.xyz),0.),24.)*exp(-abs(dz-b.w)*300.)+1e-5;l+=texelFetch(A,z,0)*g;w+=g;}
  l/=w;float fa=1.;if(on&&KF.y>0.&&n.y>.99){vec3 p=E+rd*t;if(p.y<.02)fa=1.-smoothstep(KF.x,KF.y,length(p.xz-KP.xy));}s+=on?vec4(l.rgb*max(al,vec3(.04)),1.)*fa:vec4(0,0,0,l.a);}
 o=s/float(S);}`;
    const FT=`#version 300 es
precision highp float;uniform sampler2D A;out vec4 o;void main(){vec4 c=texelFetch(A,ivec2(gl_FragCoord.xy),0);if(c.a<.002){o=vec4(0);return;}vec3 v=c.rgb/c.a;v=1.-exp(-1.22*v);v=pow(v,vec3(1./2.2));float l=dot(v,vec3(.3,.59,.11));v=clamp(mix(vec3(l),v,1.14),0.,1.);v=mix(v,v*v*(3.-2.*v),.28);o=vec4(v*c.a,c.a);}`;
    const VS=`#version 300 es
void main(){gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0,1);}`;
    const prog=f=>{const p=g.createProgram();for(const [k,s] of [[g.VERTEX_SHADER,VS],[g.FRAGMENT_SHADER,f]]){const h=g.createShader(k);g.shaderSource(h,s);g.compileShader(h);if(!g.getShaderParameter(h,g.COMPILE_STATUS))throw Error("solid "+g.getShaderInfoLog(h));g.attachShader(p,h)}g.linkProgram(p);return p},pt=prog(FS),tm=prog(FT),dn=prog(FN),ed=prog(FE),at=(p,n)=>g.getUniformLocation(p,n);g.bindVertexArray(g.createVertexArray());
    const tex=()=>{const x=g.createTexture();g.bindTexture(g.TEXTURE_2D,x);for(const k of [g.TEXTURE_MIN_FILTER,g.TEXTURE_MAG_FILTER])g.texParameteri(g.TEXTURE_2D,k,g.NEAREST);return x},list=tex();g.texStorage2D(g.TEXTURE_2D,1,g.RGBA32F,COL,MAX+GR);const fb=g.createFramebuffer();const f2=g.createFramebuffer();let sum=null,sw=0,sh=0,aux=[],pp=[];
    const lin=v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4,rgb=h=>{h=String(h).replace(/^#?([\da-f])([\da-f])([\da-f])$/i,"#$1$1$2$2$3$3");const m=/^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(h);if(!m)throw Error("颜色写成 #rrggbb，现在是 "+h);return m.slice(1).map(v=>lin(parseInt(v,16)/255))};
    const inkTex=g.createTexture();g.bindTexture(g.TEXTURE_2D_ARRAY,inkTex);g.texStorage3D(g.TEXTURE_2D_ARRAY,Math.log2(TW)+1,g.R8,TW,TH,TL);g.texParameteri(g.TEXTURE_2D_ARRAY,g.TEXTURE_MIN_FILTER,g.LINEAR_MIPMAP_LINEAR);for(const k of [g.TEXTURE_WRAP_S,g.TEXTURE_WRAP_T])g.texParameteri(g.TEXTURE_2D_ARRAY,k,g.CLAMP_TO_EDGE);
    const PW=1024,PL=12,picTex=g.createTexture();let picReady=false,picDirty=false;const pics=new Map(),pg=document.createElement("canvas");pg.width=pg.height=PW;const px2=pg.getContext("2d");
    const pic=src=>{if(!picReady){g.activeTexture(g.TEXTURE6);g.bindTexture(g.TEXTURE_2D_ARRAY,picTex);g.texStorage3D(g.TEXTURE_2D_ARRAY,Math.log2(PW)+1,g.SRGB8_ALPHA8,PW,PW,PL);g.texParameteri(g.TEXTURE_2D_ARRAY,g.TEXTURE_MIN_FILTER,g.LINEAR_MIPMAP_LINEAR);for(const k of [g.TEXTURE_WRAP_S,g.TEXTURE_WRAP_T])g.texParameteri(g.TEXTURE_2D_ARRAY,k,g.CLAMP_TO_EDGE);picReady=true}
      let o=pics.get(src);const w=src.videoWidth||src.naturalWidth||src.width,h=src.videoHeight||src.naturalHeight||src.height,stamp=(src.currentTime??0)+"|"+(src.src??"")+"|"+(src.dataset?.v??"");if(!w)return null;if(o?.stamp===stamp)return o;if(!o){if(pics.size>=PL)throw Error("一个画面里最多贴 "+PL+" 张图");o={lay:pics.size};pics.set(src,o)}o.stamp=stamp;o.ratio=w/h;
      px2.clearRect(0,0,PW,PW);px2.imageSmoothingQuality="high";px2.drawImage(src,0,0,PW,PW);g.activeTexture(g.TEXTURE6);g.bindTexture(g.TEXTURE_2D_ARRAY,picTex);g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);g.texSubImage3D(g.TEXTURE_2D_ARRAY,0,0,0,o.lay,PW,PW,1,g.RGBA,g.UNSIGNED_BYTE,pg);picDirty=true;return o};
    const page=document.createElement("canvas"),px=page.getContext("2d",{willReadFrequently:true}),inks=new Map();page.width=TW;page.height=TH;let turn=0,dirty=false;
    const ink=(text,weight,font)=>{const key=text+"|"+weight+"|"+font,got=inks.get(key);if(got){got.used=turn;return got}
      let lay=inks.size;if(lay>=TL){const [k,o]=[...inks].sort((a,b)=>a[1].used-b[1].used)[0];if(o.used===turn)throw Error("一个画面里最多印 "+TL+" 段不同的字");lay=o.lay;inks.delete(k)}
      px.clearRect(0,0,TW,TH);let fs=TH*.80;px.font=`${weight} ${fs}px ${font}`;const m=px.measureText(text),k=Math.min(1,TW*.96/m.width);fs*=k;px.font=`${weight} ${fs}px ${font}`;px.textAlign="center";px.textBaseline="alphabetic";px.fillStyle="#fff";const q=px.measureText("国");px.fillText(text,TW/2,TH/2+(q.actualBoundingBoxAscent-q.actualBoundingBoxDescent)/2);
      const a=px.getImageData(0,0,TW,TH).data,b=new Uint8Array(TW*TH);for(let i=0;i<b.length;i++)b[i]=a[i*4+3];g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D_ARRAY,inkTex);g.pixelStorei(g.UNPACK_ALIGNMENT,1);g.texSubImage3D(g.TEXTURE_2D_ARRAY,0,0,0,lay,TW,TH,1,g.RED,g.UNSIGNED_BYTE,b);dirty=true;const o={lay,used:turn,em:fs/TH,wide:m.width*k/fs};inks.set(key,o);return o};
    const quat=([x,y,z])=>{const c=Math.cos,s=Math.sin,a=x/2,b=y/2,d=z/2;return [s(a)*c(b)*c(d)-c(a)*s(b)*s(d),c(a)*s(b)*c(d)+s(a)*c(b)*s(d),c(a)*c(b)*s(d)-s(a)*s(b)*c(d),c(a)*c(b)*c(d)+s(a)*s(b)*s(d)]};
    return {draw(items,eye,w,h,n,contact){
      if(items.length>MAX)throw Error("一件东西最多用 "+MAX+" 块拼，现在 "+items.length);const d=new Float32Array((MAX+GR)*COL*4),groups=[];turn++;
      const box=m=>{const [x,y,z,w]=m.q??quat(m.turn),s=m.half,h=m.kind===0?[s[0],s[0],s[0]]:m.kind===4?[s[0],s[1]+s[0],s[0]]:m.kind>4?[Math.max(s[0],s[2]),s[1],Math.max(s[0],s[2])]:s,R=[[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]],e=R.map(r=>Math.abs(r[0])*h[0]+Math.abs(r[1])*h[1]+Math.abs(r[2])*h[2]+1e-3);return {m,lo:m.at.map((v,i)=>v-e[i]),hi:m.at.map((v,i)=>v+e[i])}};
      const split=l=>{const lo=[0,1,2].map(i=>Math.min(...l.map(b=>b.lo[i]))),hi=[0,1,2].map(i=>Math.max(...l.map(b=>b.hi[i])));if(l.length<=5){groups.push({l,lo,hi});return}const c=b=>i=>b.lo[i]+b.hi[i],wide=[0,1,2].map(i=>Math.max(...l.map(b=>c(b)(i)))-Math.min(...l.map(b=>c(b)(i)))),a=wide.indexOf(Math.max(...wide));l.sort((p,q)=>c(p)(a)-c(q)(a));const n=l.length>>1;split(l.slice(0,n));split(l.slice(n))};
      if(items.length)split(items.map(box));let from=0;items=groups.flatMap((q,k)=>{d.set([...q.lo,from,...q.hi,q.l.length],(MAX+k)*COL*4);from+=q.l.length;return q.l.map(b=>b.m)});
      items.forEach((m,i)=>{const a=MAT[m.material];if(!a)throw Error("没有这种材质 "+m.material+"，有 "+Object.keys(MAT).join("、"));let im;const s=m.half,k=m.warm,reach=m.kind===0?s[0]:m.kind===1?Math.hypot(...s):m.kind===4?s[1]+s[0]:Math.hypot(Math.max(s[0],s[2]),s[1]);
        const c=m.print&&m.print.text?m.print:null,o=c&&ink(c.text,c.weight??700,c.font??'"Helvetica Neue","PingFang SC",sans-serif');
        d.set([...m.at,m.kind,...(m.q??quat(m.turn)),...s,reach,...rgb(m.color??TINT[m.material]),m.rough??a[0],m.round,a[1],a[2],a[3]??0,...(k?[...k.at,k.r]:[0,0,0,0]),...rgb(k?.color??"#ff6a2b"),a[3]?m.thick??.6:k?.k??1,...(m.picture&&(im=pic(m.picture.src))?[im.lay,m.picture.on==="top"?0:1,m.picture.x??0,m.picture.y??0,m.picture.w/2,m.picture.h/2,1,0,m.picture.glow??0,m.picture.rough??.5,0,2]:c?[o.lay,c.on==="front"?1:0,c.x??0,c.y??0,c.size/o.em*TW/TH/2,c.size/o.em/2,1,0,...rgb(c.color??"#ffffff"),1]:new Array(12).fill(0))],i*COL*4)});
      if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h}const lw=slow?Math.ceil(w/2):w,lh=slow?Math.ceil(h/2):h;if(sw!==w||sh!==h){for(const x of [sum,...aux,...pp])if(x)g.deleteTexture(x);const mk=(k,a=lw,b=lh)=>{const x=tex();g.texStorage2D(g.TEXTURE_2D,1,k,a,b);return x};sum=mk(g.RGBA16F);aux=[mk(g.RGBA16F),mk(g.RGBA16F)];pp=[mk(g.RGBA16F),mk(g.RGBA16F),mk(g.RGBA16F,w,h)];g.bindFramebuffer(g.FRAMEBUFFER,fb);[sum,...aux].forEach((x,k)=>g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0+k,g.TEXTURE_2D,x,0));sw=w;sh=h}
      const nrm=a=>{const l=Math.hypot(...a);return a.map(v=>v/l)},crs=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],dir=nrm(eye.to.map((v,i)=>v-eye.from[i])),rt=nrm(crs(dir,[0,1,0])),up=crs(rt,dir);
      const W=slow?Math.ceil(w/2):w,H=slow?Math.ceil(h/2):h;
      const bind=(u,x,p,n)=>{g.activeTexture(g.TEXTURE0+u);g.bindTexture(g.TEXTURE_2D,x);g.uniform1i(at(p,n),u)},into=x=>{g.bindFramebuffer(g.FRAMEBUFFER,x?f2:null);if(x)g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,x,0)},all=()=>g.drawArrays(g.TRIANGLES,0,3);
      const look=(p,S,w=W,h=H)=>{g.useProgram(p);g.activeTexture(g.TEXTURE5);g.bindTexture(g.TEXTURE_2D_ARRAY,inkTex);g.uniform1i(at(p,"INK"),5);if(picReady){g.activeTexture(g.TEXTURE6);g.bindTexture(g.TEXTURE_2D_ARRAY,picTex)}g.uniform1i(at(p,"PIC"),6);{const q=eye.light,d=q?nrm(q.from):[0,1,0];g.uniform4f(at(p,"KD"),...d,q?.power??0);g.uniform4f(at(p,"KA"),q?.low??.3,q?.high??.7,q?.strip??1.2,1-(q?.size??.03));g.uniform3f(at(p,"KC"),...(q?rgb(q.color??"#ffffff"):[0,0,0]));g.uniform2f(at(p,"KF"),...(q?.fade??[0,0]));g.uniform4f(at(p,"KP"),...(q?.pool??[0,0,0,0]))}bind(0,list,p,"O");g.uniform1i(at(p,"N"),groups.length);g.uniform2f(at(p,"R"),w,h);g.uniform3f(at(p,"E"),...eye.from);g.uniform3f(at(p,"D"),...dir);g.uniform3f(at(p,"U"),...rt);g.uniform3f(at(p,"Q"),...up);g.uniform1f(at(p,"Z"),Math.tan(eye.zoom*Math.PI/360));g.uniform1f(at(p,"C"),contact);g.uniform1i(at(p,"S"),S)};
      if(picDirty){g.activeTexture(g.TEXTURE6);g.bindTexture(g.TEXTURE_2D_ARRAY,picTex);g.generateMipmap(g.TEXTURE_2D_ARRAY);picDirty=false}if(dirty){g.activeTexture(g.TEXTURE5);g.bindTexture(g.TEXTURE_2D_ARRAY,inkTex);g.generateMipmap(g.TEXTURE_2D_ARRAY);dirty=false}
      g.viewport(0,0,W,H);g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D,list);g.texSubImage2D(g.TEXTURE_2D,0,0,0,COL,MAX+GR,g.RGBA,g.FLOAT,d);
      if(slow)n=Math.min(n,8);const each=4,pass=Math.ceil(n/each);look(pt,each);g.bindFramebuffer(g.FRAMEBUFFER,fb);const on=[0,1,2].map(k=>g.COLOR_ATTACHMENT0+k);g.drawBuffers(on);g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT);
      // 朝向和颜色每遍都一样，第一遍记下就够，后面只累加光
      for(let i=0;i<pass;i++){g.uniform1i(at(pt,"F"),i);if(i===1){g.drawBuffers([on[0],g.NONE,g.NONE]);g.enable(g.BLEND);g.blendFunc(g.ONE,g.ONE)}all();if(i%4===3)g.flush()}g.disable(g.BLEND);
      let src=sum,q=1/(pass*each);g.useProgram(dn);[[1,3],[2,1.2],[4,.5],[8,.25],[16,.14],[32,.09]].forEach(([T,Y],k)=>{const dst=pp[k%2];into(dst);bind(0,src,dn,"A");bind(1,aux[0],dn,"B");bind(2,aux[1],dn,"C");g.uniform1f(at(dn,"Q"),q);g.uniform1f(at(dn,"Y"),Y*(n>64?Math.sqrt(64/n):Math.max(1,Math.sqrt(16/n))));g.uniform1i(at(dn,"T"),T);all();src=dst;q=1});
      const dst=pp[2];g.viewport(0,0,w,h);look(ed,slow?4:8,w,h);g.uniform1f(at(ed,"X"),W/w);into(dst);bind(1,src,ed,"A");bind(2,aux[0],ed,"B");all();
      g.useProgram(tm);into(null);bind(0,dst,tm,"A");all();g.activeTexture(g.TEXTURE0);g.finish();return cv}};
  })();
  // 一件真材质的东西，透明底，直接摆在画布上。单位随意，y 向上，地面在 y=0。不动就只算一次，拖来拖去不花时间。
  // const D=S.solid(paper.el,{x,y,w,h}); D.add("block",{size:[宽,高,深],at:[x,y,z],color:"#c98a4b",material:"wood"}); D.camera({…}); D.render()
  function solid(host=document.body,{x=0,y=0,w=800,h=600,samples=16,contact=.34,scale=1}={}){
    const el=document.createElement("canvas");el.width=Math.round(w*scale);el.height=Math.round(h*scale);Object.assign(el.style,{position:"absolute",left:x+"px",top:y+"px",width:w+"px",height:h+"px"});host.append(el);
    const items=[],kinds={ball:0,block:1,rod:3,stick:4,cone:5,taper:6},c2=el.getContext("2d");let eye={from:[3,2,6],to:[0,.5,0],zoom:24},seen="";
    const D={el,items,
      // ball 半径；block 宽高深；rod 半径和高；stick 从 from 到 to 的圆棍，r 是半径；taper 是上下粗细不同的筒，cone 一样但两头是圆的，都写 [下半径,高,上半径]
      add(shape,{at=[0,0,0],size=1,turn=[0,0,0],from,to,r=.03,round,material="clay",color,warm,...o}={}){
        let s=[].concat(size),q=null;if(shape==="ball")s=[s[0],s[0],s[0]];else if(shape==="block"){if(s.length<3)s=[s[0],s[0],s[0]];s=s.map(v=>v/2);round??=Math.min(...s)*.25}else if(shape==="rod"){s=[s[0],s[1]/2,s[0]];round??=Math.min(s[0],s[1])*.2}else if(shape==="cone"||shape==="taper"){s=[s[0],s[1]/2,s[2]];round??=.02}
        else if(shape==="stick"){const d=to.map((v,i)=>v-from[i]),L=Math.hypot(...d)||1e-6,n=d.map(v=>v/L);at=from.map((v,i)=>(v+to[i])/2);s=[r,L/2,r];const a=[n[2],0,-n[0]],m=Math.hypot(...a,1+n[1]);q=n[1]<-.9999?[1,0,0,0]:[a[0]/m,0,a[2]/m,(1+n[1])/m]}
        if(!(shape in kinds))throw Error("S.solid 没有这种形状 "+shape+"，有 "+Object.keys(kinds).join("、"));
        const m={kind:kinds[shape],at:[...at],turn:[...turn],q,half:s,round:round??0,material,color,warm,show:true,...o};items.push(m);return m},
      // 弯的管子：给几个点，连成顺的。椅子扶手、把手、电线都用它
      tube(points,o={}){const P=i=>points[clamp(i,0,points.length-1)],out=[],n=o.steps??6;for(let i=0;i<points.length-1;i++)for(let k=0;k<n;k++)out.push([0,1,2].map(a=>{const t=k/n,[p,q,r,s]=[P(i-1)[a],P(i)[a],P(i+1)[a],P(i+2)[a]];return .5*(2*q+(r-p)*t+(2*p-5*q+4*r-s)*t*t+(3*q-p-3*r+s)*t*t*t)}));out.push(points.at(-1));return out.slice(1).map((p,i)=>D.add("stick",{from:out[i],to:p,...o}))},
      // 把字印在一块东西的顶面或正面，会跟着它转、被别的东西挡住。x、y 从那一面的中心量，size 是字高。返回的 text、color 随时能改
      print(m,text,{on="top",x=0,y=0,size=.6,color="#ffffff",weight=700,font}={}){m.print={text:String(text),on,x,y:on==="front"?-y:y,size,color,weight,font};return m.print},
      camera(o){eye={...eye,...o};return D},
      // 空间里的一点落在画面哪里，按这张图的像素算；字和线要贴住物件时用
      project([a,b,c]){const sub=eye.to.map((v,i)=>v-eye.from[i]),l=Math.hypot(...sub),f=sub.map(v=>v/l),k=Math.hypot(f[0],f[2])||1e-6,r=[-f[2]/k,0,f[0]/k],u=[r[1]*f[2]-r[2]*f[1],r[2]*f[0]-r[0]*f[2],r[0]*f[1]-r[1]*f[0]],p=[a,b,c].map((v,i)=>v-eye.from[i]),dot=(m,n)=>m[0]*n[0]+m[1]*n[1]+m[2]*n[2],z=dot(p,f),q=h/2/Math.tan(eye.zoom*Math.PI/360)/z;return [w/2+dot(p,r)*q,h/2-dot(p,u)*q,z]},
      render(n=samples){const key=JSON.stringify([items,eye,n],(k,v)=>v?.nodeType?[v.src??"",v.currentTime??0,v.dataset?.v??"",v.complete]:v);if(key===seen)return D;seen=key;const same=key+el.width+'x'+el.height+contact,old=drawn.get(same);if(old){c2.clearRect(0,0,el.width,el.height);c2.drawImage(old,0,0);return D}const pic=tracer().draw(items.filter(m=>m.show),eye,el.width,el.height,window.__OIL_MEASURE_DOM__?4:n,contact);c2.clearRect(0,0,el.width,el.height);c2.drawImage(pic,0,0);if(el.width*el.height<6e5){if(drawn.size>60)drawn.delete(drawn.keys().next().value);drawn.set(same,el.cloneNode());drawn.get(same).getContext('2d').drawImage(el,0,0)}return D}};
    return D;
  }
  (root.OilKit||={}).solid=solid;
})(typeof window==="undefined"?globalThis:window);
