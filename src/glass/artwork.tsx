import {useEffect, useRef} from 'react'
import fallback from './basketball.svg'
import trails from './orbit.svg'
import fragmentSource from './basketball.frag?raw'

export type Illustration = 0 | 1 | 2

// The same silhouette is available as an SVG when a device cannot create a WebGL context.
function createBall(canvas:HTMLCanvasElement) {
  const gl=canvas.getContext('webgl',{alpha:true,premultipliedAlpha:false,antialias:false,powerPreference:'low-power'})
  if(!gl)return
  const program=gl.createProgram()
  const buffer=gl.createBuffer()
  if(!program||!buffer)return
  const dispose=()=>{
    gl.useProgram(null)
    gl.deleteBuffer(buffer)
    gl.deleteProgram(program)
  }
  for(const [type,source] of [
    [gl.VERTEX_SHADER,'attribute vec2 pos;void main(){gl_Position=vec4(pos,0.,1.);}'],
    [gl.FRAGMENT_SHADER,fragmentSource],
  ] as const){
    const shader=gl.createShader(type)
    if(!shader){dispose();return}
    gl.shaderSource(shader,source)
    gl.compileShader(shader)
    gl.attachShader(program,shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)){dispose();return}
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW)
  const pos=gl.getAttribLocation(program,'pos')
  gl.enableVertexAttribArray(pos)
  gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0)
  gl.uniform1f(gl.getUniformLocation(program,'size'),canvas.width)
  const spin=gl.getUniformLocation(program,'spin'),tint=gl.getUniformLocation(program,'tint')
  gl.viewport(0,0,canvas.width,canvas.height)
  return {
    draw(x:number,y:number,ice:number){
      gl.uniform2f(spin,x,y)
      gl.uniform1f(tint,ice)
      gl.drawArrays(gl.TRIANGLES,0,3)
    },
    dispose
  }
}

export function Artwork({art,moves,ice,subject}:{art:Illustration;moves:boolean;ice:boolean;subject:string}){
  const ref=useRef<HTMLDivElement>(null)
  const ball=useRef<HTMLCanvasElement>(null)
  const still=useRef<HTMLImageElement>(null)
  const painter=useRef<ReturnType<typeof createBall>>(undefined)
  const tone=useRef(Number(ice))
  useEffect(()=>{
    if(art!==1)return
    const canvas=ball.current!, image=still.current!
    function setup(){
      try {painter.current=createBall(canvas)}catch{painter.current=undefined}
      painter.current?.draw(0,0,tone.current)
      canvas.hidden=!painter.current
      image.hidden=!!painter.current
    }
    const lost=(event:Event)=>{
      event.preventDefault()
      painter.current=undefined
      canvas.hidden=true
      image.hidden=false
    }
    canvas.addEventListener('webglcontextlost',lost)
    canvas.addEventListener('webglcontextrestored',setup)
    setup()
    return ()=>{
      canvas.removeEventListener('webglcontextlost',lost)
      canvas.removeEventListener('webglcontextrestored',setup)
      painter.current?.dispose()
      painter.current=undefined
    }
  },[art])

  useEffect(()=>{
    const visual=ref.current!,image=still.current!
    const hero=visual.closest<HTMLElement>('.op-hero')!
    let frame=0,visible=true,last=performance.now()
    let x=0,y=0,tx=0,ty=0,spin=moves?-.98:0,wave=moves?1:0
    function tick(time:number){
      frame=0
      const dt=Math.max(7,Math.min(48,time-last))
      last=time
      const f=moves?1-Math.exp(-dt/95):1
      x+=(tx-x)*f
      y+=(ty-y)*f
      tone.current+=(Number(ice)-tone.current)*f
      spin*=Math.exp(-dt/245)
      wave=Math.max(0,wave-dt/4000)
      const drift=Math.sin(wave*2*Math.PI)*Math.sin(wave*Math.PI)
      const ax=x*.39+spin+drift*.12
      if(art===1){
        painter.current?.draw(ax,y*.25+drift*.08,tone.current)
        if(!painter.current)image.style.transform='rotate('+(ax*45)+'deg)'
      }
      visual.style.setProperty('--op-mx',x*8+'px')
      visual.style.setProperty('--op-my',y*7+drift*6+'px')
      if(moves&&(wave||Math.abs(x-tx)+Math.abs(y-ty)+Math.abs(spin)+Math.abs(tone.current-Number(ice))>.003))schedule()
    }
    function schedule(){
      if(!frame&&visible&&!document.hidden)frame=requestAnimationFrame(tick)
    }
    function point(e:PointerEvent){
      if(e.pointerType==='touch')return
      const b=hero.getBoundingClientRect()
      tx=(e.clientX-b.x)/b.width*2-1
      ty=(e.clientY-b.y)/b.height*2-1
      schedule()
    }
    const leave=()=>{tx=ty=0;schedule()}
    const observer=new IntersectionObserver(([row])=>{
      visible=row.isIntersecting
      hero.classList.toggle('op-sleep',!visible)
      if(visible)schedule()
      else {cancelAnimationFrame(frame);frame=0;wave=0}
    })
    observer.observe(hero)
    if(moves){
      hero.addEventListener('pointermove',point)
      hero.addEventListener('pointerleave',leave)
    }
    document.addEventListener('visibilitychange',schedule)
    tick(performance.now())
    return ()=>{
      observer.disconnect()
      document.removeEventListener('visibilitychange',schedule)
      hero.removeEventListener('pointermove',point)
      hero.removeEventListener('pointerleave',leave)
      cancelAnimationFrame(frame)
    }
  },[art,moves,ice,subject])
  return <>
    <div className="op-hero-haze"/>
    <img className="op-lanes" src={trails} alt=""/>
    <div className="op-illustration" aria-hidden="true"><div className="op-visual" ref={ref}>
      <span className="op-bead op-bead1"/><span className="op-bead op-bead2"/><span className="op-bead op-bead3"/>
      <span className="op-halo"/>
      <div className="op-object">
        <div className="op-sport">
          <img ref={still} className="op-spare" src={fallback} alt="" style={{filter:ice?'hue-rotate(186deg)':undefined}}/>
          <canvas ref={ball} className="op-ball" width={450} height={450}/>
        </div>
        <div className="op-book"><span/><span/><span/><b>{/英语|外语|English/i.test(subject)?<>A<span>a</span></>:'文'}</b></div>
        <div className="op-code"><span/><span/><span/><b>{/数学|代数|高数/.test(subject)?'π':'</>'}</b></div>
      </div>
      <span className="op-halo op-front"/>
    </div></div>
  </>
}
