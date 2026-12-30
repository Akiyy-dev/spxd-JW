precision highp float;
uniform vec2 spin;
uniform float size;
uniform float tint;
mat2 turn(float a) {
  float s = sin(a), c = cos(a);
  return mat2(c,-s,s,c);
}
vec3 toLocal(vec3 p) {
  p.xy = turn(-.61 + spin.y * .42)*p.xy;
  p.xz = turn(.18 + spin.x)*p.xz;
  p.yz = turn(-.27 + spin.y)*p.yz;
  return p;
}
float seam(vec3 p) {
  vec3 v = toLocal(p);
  float d = abs(abs(v.x)-.527-.395*v.y*v.y);
  return min(min(abs(v.x),abs(v.y)),d);
}
float pane(vec3 r, vec3 center, vec2 halfSize,float blur,float angle) {
  vec3 axis = normalize(center);
  vec3 right = normalize(cross(axis,vec3(0.,1.,0.)));
  vec3 up = cross(right,axis);
  float forward=dot(r,axis);
  vec2 delta=abs(turn(angle)*vec2(dot(r,right),dot(r,up))/max(.005,forward))-halfSize;
  float distance = length(max(delta,vec2(0.))) + min(max(delta.x,delta.y),0.);
  return (1. - smoothstep(-blur,blur,distance))*step(.02,forward);
}
float shine(vec3 n, vec3 h, float power) {
  return pow(max(0.,dot(n,normalize(h))),power);
}
void main() {
  vec2 p=(gl_FragCoord.xy/size-.5)*2.045;
  float r=length(p);
  float alpha=1.-smoothstep(1.-1.8/size,1.+1.8/size,r);
  if(alpha<.001) { gl_FragColor=vec4(0.);return; }
  vec3 u=normalize(vec3(p,sqrt(max(0.,1.-dot(p,p)))));
  float d=seam(u);
  vec2 e=vec2(.001,0.);
  vec3 g=vec3(seam(u+e.xyy)-seam(u-e.xyy),seam(u+e.yxy)-seam(u-e.yxy),seam(u+e.yyx)-seam(u-e.yyx))*500.;
  float edge=exp(-pow(abs(d-.029)*71.,2.));
  vec3 n=normalize(u-.30*edge*(g-dot(u,g)*u));
  vec3 ref=reflect(vec3(0.,0.,-1.),n);
  float fres=pow(1.-max(n.z,0.),2.75);
  float light=dot(n,normalize(vec3(-.54,.8,.43)));
  vec3 dark=mix(vec3(.64,.087,.022),vec3(.036,.064,.55),tint);
  vec3 mid=mix(vec3(1.,.409,.03),vec3(.15,.53,1.),tint);
  vec3 bright=mix(vec3(1.,.78,.28),vec3(.36,.97,1.),tint);
  vec3 col=mix(dark,mid,smoothstep(-.85,.35,light));
  col=mix(col,bright,.88*smoothstep(.17,1.05,light));
  col+=shine(n,vec3(.3,-.92,.27),10.)*mix(vec3(.48,.12,.16),vec3(.25,.06,.33),tint);
  col+=shine(n,vec3(-.8,-.72,.16),10.)*vec3(.31,.12,.24);
  col+=shine(n,vec3(.97,.15,.14),9.)*vec3(.25,.28,.17);
  col+=vec3(.42,.25,.16)*smoothstep(.72,1.,r);
  col+=shine(n,vec3(.72,-.56,.36),30.)*vec3(.22,.29,.11);
  float a=1.7/size;
  float cut=1.-smoothstep(.021-a,.021+a,d);
  vec3 join=mix(vec3(.13,.046,.076),vec3(.035,.18,.56),tint);
  join+=vec3(.14,.07,.062)*(light+.3);
  join=mix(join,vec3(.86,.95,1.),.77*tint);
  col*=1.-.26*exp(-pow(abs(d-.026)*100.,2.));
  col=mix(col,join,cut);
  float wave=smoothstep(.59,.88,r)*(1.-smoothstep(.88,.98,r));
  col+=vec3(.21,.095,.055)*wave*max(0.,-n.y);
  col+=vec3(.88,.81,.71)*shine(n,vec3(-.47,.68,.76),31.)*.36;
  col+=pane(ref,vec3(-.65,.74,.14),vec2(.53,.119),.08,-.18)*vec3(.62,.54,.53);
  col+=pane(ref,vec3(-.67,.76,-.31),vec2(.38,.032),.052,-.15)*vec3(.73,.76,.8);
  col+=pane(ref,vec3(.87,.38,-.64),vec2(.054,.67),.09,-.6)*vec3(.43,.45,.48);
  col+=pane(ref,vec3(.61,-.84,-.38),vec2(.73,.08),.085,.26)*vec3(.26,.22,.29);
  col+=pane(ref,vec3(-.8,-.28,-.66),vec2(.064,.39),.08,-.28)*vec3(.27,.29,.33);
  col+=shine(n,vec3(-.26,.48,.8),62.)*vec3(.08,.17,.13);
  col=mix(col,vec3(.91,.86,1.),clamp(.85*fres,0.,1.));
  col+=vec3(.17,.21,.25)*smoothstep(.969,1.,r);
  gl_FragColor=vec4(col,alpha);
}
