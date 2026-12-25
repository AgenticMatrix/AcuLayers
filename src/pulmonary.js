import * as T from 'three'
import { lungWallTransition } from './capillary-bed.js'
import { femalePoint, showModel } from './female.js'
import { chestExcursion, inspiration } from './organ-motion.js'

// The samples represent beds, not individual 6 µm-wide vessels. Each
// directed segment stores its registered endpoints and progression from
// supplying branches (-1..0) via gas exchange (0..1) to return (1..2).
export function pulmonaryGeometry(buffer, female) {
  const data = new Int16Array(buffer)
  const g = new T.InstancedBufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0], 3))
  g.setIndex([0, 2, 1, 1, 2, 3])
  g.instanceCount = data.length / 12
  const route = new T.InstancedBufferAttribute(new Float32Array(g.instanceCount * 3), 3)
  const radii = new T.InstancedBufferAttribute(new Uint8Array(g.instanceCount * 2), 2, true)
  for (let i = 0; i < g.instanceCount; i++) {
    const k = i * 12
    const rank = data[k + 9]
    radii.setXY(i, (data[k + 8] & 255) / 255, ((data[k + 8] >>> 8) & 255) / 255)
    route.setXYZ(i, rank / 32767, data[k + 10] / 64, data[k + 11] / 64)
    if (rank < 0 && data[k + 3] === 0) g.userData.inlet = i
    if (rank < 0 && data[k + 7] === 12000) g.userData.outlet = i
  }
  g.setAttribute('branch', route)
  g.setAttribute('radii', radii)
  const p = new T.Vector3(),
    delta = new T.Vector3()
  for (const [j, name] of ['start', 'finish'].entries()) {
    const at = new T.InstancedBufferAttribute(new Float32Array(g.instanceCount * 4), 4)
    const shift = new T.InstancedBufferAttribute(new Float32Array(g.instanceCount * 3), 3)
    for (let i = 0; i < g.instanceCount; i++) {
      const k = i * 12 + j * 4
      p.set(data[k] / 128, 1310 + data[k + 1] / 128, data[k + 2] / 128)
      // The female atlas reuses the inspiration displacement of each
      // source vertex. Apply registration after computing the excursion.
      inspiration('lung', p, true, delta)
      if (female) femalePoint(p)
      at.setXYZW(i, p.x, p.y, p.z, data[k + 3] / 12000)
      shift.setXYZ(i, delta.x, delta.y, delta.z)
    }
    g.setAttribute(name, at)
    g.setAttribute(name + 'Shift', shift)
  }
  return g
}

// Camera-facing strips around 3-D centre lines, with rounded junctions.
// Width has a subpixel floor. Attenuate dense beds at whole-body scale.
function vessels(geometry, network, detail) {
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    uniforms: {
      clock: network.time,
      flow: network.enabled,
      stage: network.stage,
      excursion: { value: 0 },
      pixel: { value: 1 },
      strength: { value: 1 },
      tracing: { value: 0 },
      castMode: { value: 0 },
    },
    vertexShader: `
      attribute vec4 start,finish;
      attribute vec3 startShift,finishShift,branch;
      attribute vec2 radii;
      uniform float tracing,castMode;
      uniform float excursion,pixel;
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
        vec3 a=(modelViewMatrix*vec4(start.xyz+startShift*excursion,1.)).xyz;
        vec3 b=(modelViewMatrix*vec4(finish.xyz+finishShift*excursion,1.)).xyz;
        vec2 axis=b.xy-a.xy;
        float len=max(.00001,length(axis));
        axis/=len;
        float t=position.x;
        progress=mix(start.w,finish.w,t);
        thin=step(0.,start.w)*step(finish.w,1.);
        // At body scale several beds occupy one pixel. Reveal complete
        // paths in order, keeping both sides of a field equally readable.
        float scale=1./pixel;
        float limit=.025+.975*smoothstep(.38,3.8,scale);
        float visible=1.-smoothstep(limit,limit*1.56,branch.x);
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
        delay=flowPhase(progress);
        depth=(modelMatrix*vec4(mix(start.xyz,finish.xyz,t),1.)).z;
        gl_Position=projectionMatrix*vec4(pos,1.);
      }`,
    fragmentShader: `
      varying vec2 uvLine;
      varying float extent,progress,thin,alphaScale,depth,delay;
      uniform float strength,clock,flow,tracing,castMode;
      uniform vec3 stage;
      void main(){
        if(alphaScale<=.0)discard;
        float x=uvLine.x-clamp(uvLine.x,0.,extent);
        float dist=length(vec2(x,uvLine.y));
        if(dist>1.)discard;
        float profile=sqrt(max(0.,1.-dist*dist));
        vec3 cool=mix(vec3(.01,.6,1.),vec3(.08,.46,.96),smoothstep(0.,1.,-progress));
        vec3 warm=mix(vec3(1.,.32,.33),vec3(.97,.24,.18),smoothstep(1.,2.,progress));
        float route=smoothstep(${lungWallTransition.start},${lungWallTransition.end},progress);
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
        color*=mix(1.,mix(.48,1.06,smoothstep(-65.,62.,depth)),castMode);
        gl_FragColor=vec4(color,(1.-smoothstep(.64,1.,dist))*opacity*strength*weight);
      }`,
  })
  const mesh = new T.Mesh(geometry, mat)
  mesh.frustumCulled = false
  mesh.renderOrder = detail ? 2 : 3
  mesh.name = 'pulmonaryPlexus'
  return mesh
}

export class PulmonaryPlexus {
  constructor(body, data) {
    this.data = data
    this.atlas = []
    this.mesh = vessels(this.geometry(false), body.network, false)
    body.deep.add(this.mesh)
  }
  geometry(female) {
    return (this.atlas[Number(female)] ??= pulmonaryGeometry(this.data, female))
  }
  show(body) {
    const { mode, id, focus, layers, hidden } = body.state
    const cycle = mode === 1
    const alpha = (layers.capillaries / 100) * (cycle ? 1 : layers.vascular / 100)
    this.mesh.visible = !!alpha && !focus && (cycle ? id !== 'body' : !hidden.has('lungL'))
    if (!this.mesh.visible) return
    this.mesh.geometry = this.geometry(body.female)
    const u = this.mesh.material.uniforms
    u.strength.value = alpha * (body.located && id !== 'lung' ? 0.16 : 1)
    u.tracing.value = Number(body.network.organ === 'lung')
  }
  // Track the middle of the marked alveolar field in both fitted subjects.
  anchor(body) {
    const geometry = this.geometry(body.female)
    const { start, startShift, finish, finishShift } = geometry.attributes
    const { inlet, outlet } = geometry.userData
    const f = body.state.flow ? this.mesh.material.uniforms.excursion.value : 0
    const at = (attr, shift, i) =>
      new T.Vector3()
        .fromBufferAttribute(attr, i)
        .addScaledVector(new T.Vector3().fromBufferAttribute(shift, i), f)
    return at(start, startShift, inlet)
      .lerp(at(finish, finishShift, outlet), 0.5)
      .toArray()
  }
  update(t, body) {
    if (!this.mesh.visible) return
    const u = this.mesh.material.uniforms
    u.excursion.value = body.state.flow ? chestExcursion(t) : 0
    u.pixel.value = body.span / body.height
  }
}

// In the magnifier, reuse the entire registered pulmonary tree, including
// its root vessels, plus the same fitted lung surface and distal branches.
export function lungPortrait(body) {
  const network = body.network
  const group = new T.Group()
  const lung = body.assembly.parts.get('lung')[0]
  showModel(lung, body.female, true)
  const shell = lung.clone()
  shell.geometry = lung.geometry.clone()
  shell.geometry.setDrawRange(0, shell.geometry.userData.primaryCount)
  shell.material = lung.material.clone()
  shell.material.uniforms.alpha.value = 0.16
  shell.material.uniforms.feederCount.value = 0
  shell.material.transparent = true
  shell.material.depthWrite = false
  shell.material.side = T.FrontSide
  shell.visible = true
  shell.renderOrder = 4
  group.add(shell)
  const motion = [shell]
  for (const type of ['P', 'R']) {
    const { mesh } = network.batches.get(type + ':lung')
    showModel(mesh, body.female)
    const obj = mesh.clone()
    obj.geometry = mesh.geometry.clone()
    obj.material = mesh.material.clone()
    const u = obj.material.uniforms
    u.clock = network.time
    u.enabled = network.enabled
    u.studying.value = 0
    u.alpha.value = 1
    obj.visible = true
    obj.material.depthWrite = true
    obj.renderOrder = 1
    motion.push(obj)
    group.add(obj)
  }
  const fine = vessels(network.plexus.geometry(body.female), network, true)
  fine.userData.shared = true
  group.add(fine)
  const box = new T.Box3()
  const { position } = shell.geometry.attributes,
    idx = shell.geometry.index,
    p = new T.Vector3()
  for (let i = 0; i < shell.geometry.userData.primaryCount; i++) {
    box.expandByPoint(p.fromBufferAttribute(position, idx.getX(i)).applyMatrix4(shell.matrix))
  }
  const size = box.getSize(p)
  group.position.copy(box.getCenter(new T.Vector3())).negate()
  return {
    group,
    width: size.x * 1.08,
    height: size.y * 1.14,
    update(t) {
      const excursion = body.state.flow ? chestExcursion(t) : 0
      for (const m of motion) m.material.uniforms.motion.value.x = excursion
      fine.material.uniforms.excursion.value = excursion
    },
    display(scale, castMode) {
      fine.visible = body.state.layers.capillaries > 0
      fine.material.uniforms.strength.value = body.state.layers.capillaries / 100
      fine.material.uniforms.pixel.value = 1 / scale
      fine.material.uniforms.castMode.value = Number(castMode)
      shell.visible = !castMode
      if (castMode) motion[1].material.uniforms.tint.value.set(0.46, 0.1, 0.16)
      else motion[1].material.uniforms.tint.value.set(0.168, 0.372, 0.684)
    },
  }
}
