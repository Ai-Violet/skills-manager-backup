// Matrices are column-major. Screen coordinates use drawing-buffer pixels, top left origin.
(function(root){
  const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
  const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
  function unit(v){
    const length=Math.hypot(...v);
    if(!Number.isFinite(length)||length<1e-9)throw Error("Degenerate camera");
    return v.map(x=>x/length);
  }
  const transform=(m,v)=>[0,1,2,3].map(i=>v.reduce((s,x,j)=>s+x*m[4*j+i],0));
  function createStage(canvas,{width=canvas.width,height=canvas.height,fovDeg=42,near=.1,far=200,clearColor=[0,0,0,0]}={}){
    const options={alpha:true,antialias:false,preserveDrawingBuffer:true,premultipliedAlpha:true};
    let gl;
    try{gl=canvas.getContext("webgl2",options)||canvas.getContext("webgl",options)}
    catch(e){return {supported:false,reason:e.message}}
    if(!gl)return {supported:false,reason:"WebGL unavailable"};
    if(![width,height].every(n=>Number.isInteger(n)&&n>0)||!(near>0&&far>near))throw Error("Invalid frustum");
    canvas.width=width;canvas.height=height;
    let camera={pos:[0,0,5],target:[0,0,0],up:[0,1,0],fovDeg},viewMatrix,projectionMatrix;
    function setCamera(pose){
      const next={...camera,...pose}, {pos,target,up,fovDeg}=next;
      if(!(fovDeg>0&&fovDeg<180))throw Error("Invalid camera FOV");
      const z=unit(pos.map((v,i)=>v-target[i])),x=unit(cross(up,z)),y=cross(z,x);
      const f=1/Math.tan(fovDeg*Math.PI/360);
      viewMatrix=new Float32Array([x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,pos),-dot(y,pos),-dot(z,pos),1]);
      projectionMatrix=new Float32Array([f*height/width,0,0,0,0,f,0,0,0,0,(far+near)/(near-far),-1,0,0,2*far*near/(near-far),0]);
      camera=next;
    }
    setCamera({});
    function worldToScreen(point){
      const [a,b,c,w]=transform(projectionMatrix,transform(viewMatrix,[...point,1]));
      if(!w)return {x:null,y:null,depth:null,visible:false};
      return {x:width*(1+a/w)/2,y:height*(1-b/w)/2,depth:(1+c/w)/2,
        visible:w>0&&Math.max(Math.abs(a),Math.abs(b),Math.abs(c))<=w};
    }
    const program=gl.createProgram();
    function shader(type,code){
      const s=gl.createShader(type);
      gl.shaderSource(s,code);gl.compileShader(s);
      if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
      gl.attachShader(program,s);gl.deleteShader(s);
    }
    shader(gl.VERTEX_SHADER,`
      attribute vec3 position,normal;
      uniform mat4 projection,view;
      uniform vec3 light;
      varying float brightness;
      void main(){
        gl_Position=projection*view*vec4(position,1.);
        brightness=length(normal)>0.? .2+.8*max(0.,dot(normalize(normal),normalize(light))) : 1.;
      }`);
    shader(gl.FRAGMENT_SHADER,`
      precision mediump float;
      varying float brightness;
      uniform vec4 color;
      void main(){gl_FragColor=vec4(color.rgb*brightness*color.a,color.a);}`);
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    const buffers=[gl.createBuffer(),gl.createBuffer()];
    const uniform=k=>gl.getUniformLocation(program,k);
    function clear(){
      gl.viewport(0,0,width,height);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LESS);gl.depthMask(true);
      gl.clearColor(...clearColor);gl.clearDepth(1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    }
    function drawSurface({positions,normals,color=[1,1,1,1],light=[0,0,1],depthWrite=color[3]>=1}){
      if(!positions.length||positions.length%9||normals&&normals.length!==positions.length)throw Error("Expected XYZ triangle arrays");
      gl.useProgram(program);
      gl.uniformMatrix4fv(uniform("projection"),false,projectionMatrix);
      gl.uniformMatrix4fv(uniform("view"),false,viewMatrix);
      gl.uniform4fv(uniform("color"),color);gl.uniform3fv(uniform("light"),light);
      for(const [i,key,values] of [[0,"position",positions],[1,"normal",normals]]){
        const loc=gl.getAttribLocation(program,key);
        if(!values){gl.disableVertexAttribArray(loc);gl.vertexAttrib3f(loc,0,0,0);continue}
        gl.bindBuffer(gl.ARRAY_BUFFER,buffers[i]);
        gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(values),gl.STREAM_DRAW);
        gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,3,gl.FLOAT,false,0,0);
      }
      gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(depthWrite);gl.drawArrays(gl.TRIANGLES,0,positions.length/3);gl.depthMask(true);
    }
    clear();
    return {supported:true,gl,setCamera,worldToScreen,clear,drawSurface,
      get projectionMatrix(){return projectionMatrix},get viewMatrix(){return viewMatrix},
      dispose(){buffers.forEach(b=>gl.deleteBuffer(b));gl.deleteProgram(program)}};
  }
  (root.OilKit??={}).webgl={createStage};
})(globalThis);
