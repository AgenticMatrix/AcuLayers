import * as T from 'three'
import { lungWallTransition } from './capillary-bed.js'
import { cardiacVertex } from './organ-motion.js'
import { sexFor } from './female.js'

// The inset and the in-body meshes must agree even while the capillary
// slider is off (an open portrait can turn it back on).
export function includesBed(body, organ) {
  const { mode, id, focus, hidden, sex } = body.state
  if (focus || (sexFor(organ) && sexFor(organ) !== sex)) return false
  if (mode === 1) return organ === 'lung' ? id !== 'body' : id !== 'pulm'
  const key = { lung: 'lungL', ovary: 'ovary_l' }[organ] || organ
  return mode === 0 && !hidden.has(key) && (!body.located || organ === id)
}

export function bedOverview(body) {
  const { mode, focus, layers } = body.state
  return (
    mode === 1 ||
    (mode === 0 &&
      !focus &&
      !body.located &&
      body.view !== 'face' &&
      layers.vascular > 0 &&
      (body.vascularView || layers.organs < 20))
  )
}

// Every marked site must remain in the smallest visible set of paths.
export const minimumBedRank = 0.025

export function strandGeometry() {
  const g = new T.InstancedBufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0], 3))
  g.setIndex([0, 2, 1, 1, 2, 3])
  return g
}

// Camera-facing strips around 3-D centre lines, with rounded junctions.
// Width has a subpixel floor. Attenuate dense beds at whole-body scale.
export function capillaryMesh(geometry, network, detail) {
  const { organ, breath, wave } = geometry.userData
  const defines = {}
  if (organ) defines.SYSTEMIC = 1
  if (organ && detail) defines.PORTRAIT = 1
  if (organ === 'heart') defines.CARDIAC = 1
  if (organ === 'liver') defines.HEPATIC = 1
  if (!organ || breath) defines.BREATHING = 1
  if (wave) defines.CONTRACTION = 1
  const mat = new T.ShaderMaterial({
    defines,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    uniforms: {
      clock: network.time,
      squeeze: network.beat,
      atrial: { value: 0 },
      wave: { value: new T.Vector2() },
      flow: network.enabled,
      stage: network.stage,
      excursion: { value: 0 },
      pixel: { value: 1 },
      strength: { value: 1 },
      cutoff: { value: 1 },
      tracing: { value: 0 },
      castMode: { value: 0 },
    },
    vertexShader: `
      attribute vec4 start,finish;
      attribute vec3 branch;
      #ifdef BREATHING
        attribute vec3 startShift,finishShift;
      #endif
      #ifdef CONTRACTION
        attribute vec4 startWave,finishWave;
        uniform vec2 wave;
        vec3 waveOffset(vec4 offset) {
          if(wave.y<=0.)return vec3(0.);
          float d=abs(fract(wave.x-offset.w+.5)-.5);
          return offset.xyz*(1.-smoothstep(0.,wave.y,d));
        }
      #endif
      #ifdef CARDIAC
        uniform float squeeze,atrial;
        ${cardiacVertex}
      #endif
      #ifdef SYSTEMIC
        attribute vec3 trace;
        varying float portal;
      #endif
      attribute vec2 radii;
      uniform float tracing,castMode;
      uniform float excursion,pixel,cutoff;
      varying vec2 uvLine;
      varying float extent,progress,thin,alphaScale,depth,delay;
      // Match the signed wave in vessels.js at each end. Unwrap through
      // the field so that a highlight always travels artery -> vein.
      float flowPhase(float p) {
        float period=mix(92.,55.,tracing);
        float entry=branch.y/period+.65;
        float exitPhase=-branch.z/period-.65;
        if(p<=0.)return entry+p*.65;
        if(p>=1.)return exitPhase+ceil(entry-exitPhase+.45)+(p-1.)*.65;
        return mix(entry,exitPhase+ceil(entry-exitPhase+.45),p);
      }
      void main(){
        vec3 a=start.xyz,b=finish.xyz;
        #ifdef BREATHING
          a+=startShift*excursion;
          b+=finishShift*excursion;
        #endif
        #ifdef CONTRACTION
          a+=waveOffset(startWave);
          b+=waveOffset(finishWave);
        #endif
        #ifdef CARDIAC
          mat2 turn;
          a=cardiacPosition(a,squeeze,atrial,turn);
          b=cardiacPosition(b,squeeze,atrial,turn);
        #endif
        a=(modelViewMatrix*vec4(a,1.)).xyz;
        b=(modelViewMatrix*vec4(b,1.)).xyz;
        vec2 axis=b.xy-a.xy;
        float len=max(.00001,length(axis));
        axis/=len;
        float t=position.x;
        progress=mix(start.w,finish.w,t);
        thin=step(0.,start.w)*step(finish.w,1.);
        // At body scale several beds occupy one pixel. Reveal complete
        // paths in order, keeping both sides of a field equally readable.
        float scale=1./pixel;
        float visible=1.-smoothstep(cutoff,cutoff*1.56,branch.x);
        #ifdef PORTRAIT
          visible=1.;
        #endif
        float r=mix(radii.x,radii.y,t);
        float width=sqrt(r*r+pixel*pixel*mix(.52,.31,thin));
        alphaScale=mix(.47,.85,smoothstep(.2,2.7,scale))*mix(1.,.64,thin)*visible;
        if(branch.x<0.)alphaScale=thin>.5 ? .58 : .91;
        // At high zoom individual strands no longer overlap as much.
        alphaScale*=1.+thin*(1.-castMode)*mix(.14,.5,smoothstep(1.5,7.,scale));
        vec3 pos=mix(a,b,t);
        pos.xy+=width*(axis*(2.*t-1.)+vec2(-axis.y,axis.x)*position.y);
        uvLine=vec2(mix(-1.,len/width+1.,t),position.y);
        extent=len/width;
        #ifdef SYSTEMIC
          vec2 waveTimes=mix(branch.yz,trace.xy,tracing);
          delay=mix(waveTimes.x,waveTimes.y,t);
          portal=trace.z;
        #else
          delay=flowPhase(progress);
        #endif
        depth=(modelMatrix*vec4(mix(start.xyz,finish.xyz,t),1.)).z;
        gl_Position=projectionMatrix*vec4(pos,1.);
      }`,
    fragmentShader: `
      varying vec2 uvLine;
      varying float extent,progress,thin,alphaScale,depth,delay;
      uniform float strength,clock,flow,tracing,castMode;
      uniform vec3 stage;
      #ifdef SYSTEMIC
        varying float portal;
      #endif
      void main(){
        if(alphaScale<=.0)discard;
        float x=uvLine.x-clamp(uvLine.x,0.,extent);
        float dist=length(vec2(x,uvLine.y));
        if(dist>1.)discard;
        float profile=sqrt(max(0.,1.-dist*dist));
        vec3 cool=mix(vec3(.01,.6,1.),vec3(.08,.46,.96),smoothstep(0.,1.,-progress));
        vec3 warm=mix(vec3(1.,.32,.33),vec3(.97,.24,.18),smoothstep(1.,2.,progress));
        #ifdef SYSTEMIC
          float route=1.-smoothstep(.2,.8,progress);
          #ifdef HEPATIC
            route*=mix(.68,1.,1.-smoothstep(-.25,0.,progress));
            if(portal>.5)route=.68*smoothstep(-.25,0.,progress);
          #endif
        #else
          float route=smoothstep(${lungWallTransition.start},${lungWallTransition.end},progress);
        #endif
        vec3 base=mix(cool,warm,route);
        base+=vec3(.065,.01,.25)*4.*route*(1.-route);
        // Compensate for the translucent red tissue above the inflow side.
        float opacity=min(1.,alphaScale*(1.+.18*(1.-route)*(1.-castMode)));
        base=mix(base,mix(vec3(.71,.085,.13),vec3(1.,.34,.25),smoothstep(-1.,1.6,progress)),castMode);
        float phase=fract(delay-clock*mix(1.2,.86,tracing));
        float bright=flow*(1.-smoothstep(.0,.16,abs(phase-mix(.206,.33,tracing))));
        float focusWeight=thin>.5?stage.y:(progress<0.?stage.x:stage.z);
        float weight=mix(1.,.23+.77*min(1.,focusWeight*2.5),tracing);
        vec3 color=base*(.72+.35*profile)+.11*pow(profile,9.)+bright*vec3(.19,.16,.13);
        color+=tracing*stage.y*thin*vec3(.12,.13,.01);
        #ifdef SYSTEMIC
          color*=mix(1.,mix(.62,1.07,smoothstep(-40.,40.,depth)),castMode);
        #else
          color*=mix(1.,mix(.48,1.06,smoothstep(-65.,62.,depth)),castMode);
        #endif
        gl_FragColor=vec4(color,(1.-smoothstep(.64,1.,dist))*opacity*strength*weight);
      }`,
  })
  const mesh = new T.Mesh(geometry, mat)
  mesh.frustumCulled = false
  mesh.renderOrder = detail ? 2 : 3
  mesh.name = organ ? organ + 'Plexus' : 'pulmonaryPlexus'
  mesh.onBeforeRender = () => {
    const g = mesh.geometry
    const ranks = g.attributes.branch
    if (organ && detail) {
      g.instanceCount = ranks.count
      return
    }
    // Preserve complete paths in the smaller, more sparsely sampled beds.
    // Use the same cutoff for the draw range and its gradual fade in GLSL.
    const scale = 1 / mat.uniforms.pixel.value
    const floor = mesh.userData.rankFloor ?? minimumBedRank
    const limit = T.MathUtils.lerp(floor, 1, T.MathUtils.smoothstep(scale, 0.38, 3.8))
    mat.uniforms.cutoff.value = limit
    if (!organ) return // Only the systemic strands are sorted by rank.
    let lo = 0,
      hi = ranks.count
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (ranks.getX(mid) < limit * 1.56) lo = mid + 1
      else hi = mid
    }
    g.instanceCount = lo
  }
  return mesh
}
