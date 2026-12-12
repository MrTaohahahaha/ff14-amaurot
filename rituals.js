/* Local original-client gestures and Azem's sun crystal. Visual and sound effects are reconstructed. */
(() => {
  'use strict';
  const T = THREE, motionCache = new Map();
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const decode = (s, Type) => new Type(Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer);
  async function json(url) { const r = await fetch(url); if (!r.ok) throw Error('演出资源加载失败：' + r.status + ' ' + url); return r.json(); }
  function snapContact(clip) {
    // The middle finger's distal phalanx releases onto the palm. Locate that
    // single-frame angular-velocity peak in the original 30 Hz racial motion.
    const track = clip.tracks.find(t => t.name === 'j_naka_b_r' && t.attribute === 'quaternion');
    let peak = -1, time = 1;
    if (track) for (let i = 1; i < track.times.length; i++) {
      if (track.times[i] < .5 || track.times[i] > 1.6) continue;
      let dot = 0; for (let k = 0; k < 4; k++) dot += track.values[i * 4 + k] * track.values[(i - 1) * 4 + k];
      const angle = 2 * Math.acos(clamp(Math.abs(dot), 0, 1));
      if (angle > peak) { peak = angle; time = track.times[i]; }
    }
    return time;
  }
  function makeClip(name, data, pack, sourceBones) {
    const target = new Map(pack.rig.bones.map(b => [b.name, b]));
    const source = sourceBones && new Map(sourceBones.map(b => [b.name, b]));
    const tracks = data.tracks.filter(t => target.has(t.name)).map(t => {
      let values = t.values;
      if (t.attribute === 'position') {
        const to = target.get(t.name), from = source?.get(t.name);
        if (from && String(data.resolvedRace) !== String(pack.race)) {
          const length = Math.hypot(...from.position), ratio = length > 1e-5 ? Math.hypot(...to.position) / length : 1;
          values = values.map((v, i) => to.position[i % 3] + (v - from.position[i % 3]) * ratio);
        }
        if (to.parent == null) { values = [...values]; for (let i = 0; i < values.length; i += 3) { values[i] = to.position[0]; values[i + 2] = to.position[2]; } }
      }
      return new (t.attribute === 'quaternion' ? T.QuaternionKeyframeTrack : T.VectorKeyframeTrack)(t.name + '.' + t.attribute, t.times, values);
    });
    return new T.AnimationClip(name, data.duration, tracks);
  }
  function makeAudio(record) {
    const nativeSnap = window.NativeFingerSnap;
    let context, master, analyser, volume = .55, muted = false;
    const active = new Set(), scheduled = { snap: 0, crystal: 0, swell: 0, arrival: 0 }, samples = new Float32Array(256);
    function ensure() {
      try {
        if (!context) {
          const Audio = window.AudioContext || window.webkitAudioContext;
          if (!Audio) return false;
          context = new Audio(); master = context.createGain(); master.gain.value = muted ? 0 : volume;
          analyser = context.createAnalyser(); analyser.fftSize = 256;
          master.connect(analyser); analyser.connect(context.destination);
        }
        // Called synchronously from start(), before its first await: retain the
        // click's user activation instead of relying on autoplay permission.
        if (context.state === 'suspended') context.resume().catch(() => {});
        nativeSnap?.prepare(context).catch(e => record('audio-load-error', { kind: 'snap', message: e.message }));
        return true;
      } catch (e) { record('audio-unavailable', { message: e.message }); return false; }
    }
    function source(node, output, start, end) {
      node.connect(output); active.add(node); node.onended = () => { active.delete(node); node.disconnect(); output.disconnect(); };
      node.start(start); node.stop(end);
    }
    function tone(at, frequency, length, strength, type = 'sine') {
      const oscillator = context.createOscillator(), gain = context.createGain();
      oscillator.type = type; oscillator.frequency.setValueAtTime(frequency, at);
      gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(strength, at + .012);
      gain.gain.exponentialRampToValueAtTime(.0001, at + length); gain.connect(master);
      source(oscillator, gain, at, at + length + .02);
    }
    function noise(at, length, frequency, strength, attack) {
      const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * length), context.sampleRate), data = buffer.getChannelData(0);
      let seed = 73129; for (let i = 0; i < data.length; i++) { seed = (1664525 * seed + 1013904223) >>> 0; data[i] = (seed / 2147483648 - 1); }
      const node = context.createBufferSource(), filter = context.createBiquadFilter(), gain = context.createGain(); node.buffer = buffer;
      filter.type = 'bandpass'; filter.frequency.setValueAtTime(frequency, at); filter.Q.value = .65;
      filter.frequency.exponentialRampToValueAtTime(frequency * .58, at + length);
      node.connect(filter); filter.connect(gain); gain.connect(master);
      gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(strength, at + attack); gain.gain.exponentialRampToValueAtTime(.0001, at + length);
      active.add(node); node.onended = () => { active.delete(node); node.disconnect(); filter.disconnect(); gain.disconnect(); }; node.start(at); node.stop(at + length + .02);
    }
    function play(kind) {
      if (!context || context.state !== 'running') { record('audio-skipped', { kind, state: context?.state || 'uninitialized' }); return; }
      const at = context.currentTime;
      if (kind === 'snap') {
        if (muted || volume === 0) { record('audio-skipped', { kind, reason: muted ? 'muted' : 'zero-volume' }); return; }
        const buffer = nativeSnap?.getBuffer(context);
        if (!buffer) { record('audio-skipped', { kind, reason: nativeSnap?.getLoadError(context) || 'sample-loading' }); return; }
        const node = context.createBufferSource(), gain = context.createGain(); node.buffer = buffer; gain.gain.value = 1; gain.connect(master);
        source(node, gain, at, at + buffer.duration);
      }
      if (kind === 'crystal') { [880, 1320, 1760, 2640].forEach((hz, i) => tone(at + i * .045, hz, .95 - i * .1, .09 / (1 + i * .4))); }
      if (kind === 'swell') { noise(at, .68, 1400, .32, .17); tone(at, 220, .65, .075); tone(at + .08, 330, .55, .07); }
      if (kind === 'arrival') { noise(at, .36, 800, .25, .018); [440, 660, 880, 1320].forEach((hz, i) => tone(at, hz, .8, .075 / (1 + i * .5))); }
      scheduled[kind]++; record(kind, { audioTime: at, muted, volume });
    }
    function sync() { if (master) master.gain.setValueAtTime(muted ? 0 : volume, context.currentTime); }
    return {
      ensure, play,
      prepareSnap() { if (!nativeSnap) return Promise.reject(Error('原版响指音效模块尚未载入')); return nativeSnap.prepare(context); },
      setVolume(v) { volume = clamp(Number.isFinite(Number(v)) ? Number(v) : .55, 0, 1); sync(); },
      setMuted(v) { muted = !!v; sync(); },
      stop() { for (const node of active) { try { node.stop(); } catch (_) {} } },
      diagnostics() {
        let peak = 0, sum = 0; if (analyser) { analyser.getFloatTimeDomainData(samples); for (const x of samples) { peak = Math.max(peak, Math.abs(x)); sum += x * x; } }
        return { state: context?.state || 'uninitialized', volume, muted, scheduled: { ...scheduled }, activeSources: active.size, peak, rms: Math.sqrt(sum / samples.length), snapSample: nativeSnap?.diagnostics(context) || null };
      },
      dispose() { this.stop(); master?.disconnect(); analyser?.disconnect(); context?.close().catch(() => {}); nativeSnap?.release(context); }
    };
  }
  function glowTexture() {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d'), gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, 'rgba(255,255,255,1)'); gradient.addColorStop(.12, 'rgba(255,255,255,.85)'); gradient.addColorStop(.4, 'rgba(255,255,255,.18)'); gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, 128, 128); return new T.CanvasTexture(canvas);
  }
  window.createRituals = async function createRituals(options) {
    const { scene, getAvatar, getEmet, player } = options;
    const getDestination = options.getDestination || (() => null), report = options.onStatus || (() => {});
    let state = null, generation = 0, disposed = false;
    const events = [], world = new T.Vector3(), direction = new T.Vector3(), heldPoint = new T.Vector3();
    function record(name, extra = {}) { events.push({ name, time: state?.time || 0, at: performance.now(), ...extra }); if (events.length > 80) events.shift(); }
    const audio = makeAudio(record), texture = glowTexture();
    const fx = new T.Group(); fx.name = 'AzemRitualEffects'; scene.add(fx); fx.visible = false;
    const glowMat = new T.SpriteMaterial({ map: texture, color: 0xffcd75, blending: T.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false });
    const handGlow = new T.Sprite(glowMat.clone()); handGlow.name = 'AzemHandLight'; fx.add(handGlow);
    const destinationGlow = new T.Sprite(glowMat.clone()); fx.add(destinationGlow);
    const ringMaterial = new T.MeshBasicMaterial({ color: 0xffdc96, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, toneMapped: false });
    const ring = new T.Mesh(new T.RingGeometry(.84, 1, 64), ringMaterial); ring.rotation.x = -Math.PI / 2; fx.add(ring);
    const particlePositions = new Float32Array(80 * 3), seeds = Array.from({ length: 80 }, (_, i) => ({ a: i * 2.399963, r: .25 + ((i * 37) % 80) / 80, h: ((i * 53) % 80) / 80 }));
    const particleGeometry = new T.BufferGeometry(); particleGeometry.setAttribute('position', new T.BufferAttribute(particlePositions, 3));
    const particleMaterial = new T.PointsMaterial({ map: texture, size: .13, color: 0xffce72, transparent: true, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false });
    const particles = new T.Points(particleGeometry, particleMaterial); particles.frustumCulled = false; fx.add(particles);
    const crystal = new T.Group(); crystal.name = 'AzemsOriginalSunCrystal'; crystal.visible = false;
    const original = await json('assets/rituals/azem-crystal.json'), map = await new T.TextureLoader().loadAsync(original.map);
    map.flipY = false; map.colorSpace = T.SRGBColorSpace;
    const crystalMaterial = new T.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: .35, roughness: .22, metalness: .05, transparent: true, toneMapped: false });
    for (const part of original.meshes) {
      const geometry = new T.BufferGeometry(); geometry.setAttribute('position', new T.BufferAttribute(decode(part.position, Float32Array), 3));
      geometry.setAttribute('uv', new T.BufferAttribute(decode(part.uv, Float32Array), 2));
      if (part.normal) geometry.setAttribute('normal', new T.BufferAttribute(decode(part.normal, Float32Array), 3)); else geometry.computeVertexNormals();
      geometry.setIndex(new T.BufferAttribute(decode(part.index, Uint16Array), 1)); crystal.add(new T.Mesh(geometry, crystalMaterial));
    }
    const box = new T.Box3().setFromObject(crystal), center = box.getCenter(new T.Vector3());
    for (const mesh of crystal.children) mesh.position.sub(center);
    async function prepare(avatar = getAvatar()) {
      if (!avatar) throw Error('人物尚未准备完成');
      const race = String(avatar.pack.race).padStart(4, '0');
      if (!/^\d{4}$/.test(race)) throw Error('无法识别人物种族');
      if (!motionCache.has(race)) { const pending = json('assets/rituals/c' + race + '.json'); motionCache.set(race, pending); pending.catch(() => motionCache.delete(race)); }
      const motions = await motionCache.get(race);
      for (const key of ['snap', 'summon']) if (!avatar.resources.clips.has('ritual_' + key)) avatar.resources.clips.set('ritual_' + key, makeClip('ritual_' + key, motions.clips[key], avatar.pack, motions.sourceBones));
      return motions;
    }
    function finish(cancelled, message) {
      const previous = state; if (!previous) return;
      generation++; state = null; fx.visible = false; crystal.visible = false; crystal.removeFromParent();
      if (previous.hidden) previous.avatar.root.visible = previous.originalVisible;
      if (cancelled) audio.stop();
      record(cancelled ? 'cancel' : 'end', { type: previous.type, time: previous.time });
      try { options.onEnd?.(previous.type, cancelled); } catch (error) { console.error('Ritual end callback:', error); }
      report(message || (cancelled ? '已取消。' : previous.type === 'find' ? '已来到爱梅特赛尔克身旁。' : '阿谢姆的水晶回应了你的呼唤。'));
    }
    async function start(type = 'find') {
      if (disposed || state || !['find', 'summon'].includes(type) || options.canStart?.(type) === false) return false;
      audio.ensure(); const token = ++generation, avatar = getAvatar();
      state = { type, phase: 'loading', time: 0, avatar, race: avatar?.pack.race, committed: false, originalVisible: avatar?.root.visible, hidden: false, fired: new Set() };
      report('正在准备动作…');
      try {
        const [motions] = await Promise.all([prepare(avatar), type === 'find' ? audio.prepareSnap() : Promise.resolve()]);
        if (!state || generation !== token || disposed) return false;
        if (getAvatar() !== avatar || options.canStart?.(type) === false) { finish(true); return false; }
        const hand = avatar.bonesByName.get('j_te_r'); if (!hand) throw Error('人物缺少右手骨骼');
        const clip = motions.clips[type === 'find' ? 'snap' : 'summon'];
        Object.assign(state, { phase: 'gesture', hand, duration: clip.duration + .12, snapTime: snapContact(motions.clips.snap), commitTime: type === 'find' ? snapContact(motions.clips.snap) + .28 : clip.duration * .57 });
        const handLength = avatar.bonesByName.get('j_naka_a_r')?.position.x || .094, scale = clamp(handLength / .094, .6, 1.4);
        crystal.position.set(.075 * scale, -.004 * scale, .025 * scale); crystal.rotation.set(0, 0, -Math.PI / 2); crystal.scale.setScalar(scale); hand.add(crystal);
        crystal.visible = false; crystalMaterial.opacity = 1;
        if (options.onBegin?.(type, type === 'find' ? 'ritual_snap' : 'ritual_summon') === false) { finish(true, '人物暂时无法播放这个动作。'); return false; }
        fx.visible = true; handGlow.material.opacity = 0; destinationGlow.material.opacity = 0; ring.material.opacity = 0; particleMaterial.opacity = 0;
        record('begin', { type, race: state.race, clip: type === 'find' ? 'ritual_snap' : 'ritual_summon' });
        report(type === 'find' ? '抬手，打响指…' : '取出阿谢姆的水晶…'); return true;
      } catch (error) { if (state && token === generation) finish(true, '演出未能完成：' + error.message); console.error(error); return false; }
    }
    function fire(name, when, fn) { if (state.time >= when && !state.fired.has(name)) { state.fired.add(name); fn(); } }
    function update(dt) {
      if (!state || state.phase === 'loading') return;
      if (getAvatar() !== state.avatar) { finish(true); return; }
      const s = state; s.time += clamp(Number.isFinite(dt) ? dt : 0, 0, .1);
      try {
        if (s.type === 'find') fire('snap', s.snapTime, () => { audio.play('snap'); s.phase = 'charge'; report('以太汇聚…'); });
        else {
          fire('take', .30, () => { crystal.visible = true; record('take-crystal'); });
          fire('crystal', .85, () => { audio.play('crystal'); s.phase = 'charge'; report('让群星的光芒在此相聚…'); });
        }
        fire('swell', s.commitTime - .24, () => audio.play('swell'));
        if (s.type === 'find' && !s.committed && s.time >= s.commitTime - .065) { s.avatar.root.visible = false; s.hidden = true; }
        fire('commit', s.commitTime, () => {
          s.phase = 'commit';
          if (options.onCommit?.(s.type) === false) { finish(true, '附近没有安全的落脚处，已取消传送。'); return; }
          s.committed = true; s.avatar.root.visible = s.originalVisible; s.hidden = false;
          record('commit', { type: s.type }); audio.play('arrival'); s.phase = 'recover';
        });
        if (state !== s) return;
        s.avatar.root.updateWorldMatrix(true, true); s.hand.getWorldPosition(heldPoint); crystal.getWorldPosition(world);
        handGlow.position.copy(s.type === 'summon' ? world : heldPoint);
        const contact = s.time - s.snapTime, charge = s.type === 'find' ? Math.exp(-Math.max(0, contact) * 7) * (contact >= 0 ? 1 : 0) : smooth(.32, 1.35, s.time) * (1 - smooth(s.duration - 1, s.duration - .35, s.time));
        handGlow.material.color.setHex(s.type === 'summon' ? 0xffbd61 : 0xc0b3ff); handGlow.material.opacity = charge * .65;
        handGlow.scale.setScalar((s.type === 'find' ? .75 : .45) * (.85 + charge * .45));
        crystalMaterial.emissiveIntensity = .35 + charge * 1.5; crystalMaterial.opacity = 1 - smooth(s.duration - .85, s.duration - .45, s.time);
        if (crystalMaterial.opacity <= .01) crystal.visible = false;
        const destination = getDestination();
        if (destination) direction.copy(destination); else if (s.type === 'find') player.getWorldPosition(direction); else getEmet()?.root.getWorldPosition(direction);
        ring.position.copy(direction); ring.position.y += .035;
        const elapsed = s.time - s.commitTime, burst = elapsed >= -.25 ? (elapsed < 0 ? smooth(-.25, 0, elapsed) : Math.exp(-elapsed * 3.2)) : 0;
        const color = s.type === 'summon' ? 0xffce72 : 0xbba9ff;
        ring.material.color.setHex(color); ring.material.opacity = burst * .65; ring.scale.setScalar(.65 + clamp(elapsed + .25, 0, 1) * 1.4);
        destinationGlow.position.copy(direction); destinationGlow.position.y += .9; destinationGlow.material.color.setHex(color); destinationGlow.material.opacity = burst * .75; destinationGlow.scale.set(2.6, 3.3, 1);
        particleMaterial.color.setHex(color); particleMaterial.opacity = burst * .85;
        for (let i = 0; i < seeds.length; i++) { const seed = seeds[i], angle = seed.a + s.time * .8, radius = seed.r * (.55 + Math.max(0, elapsed) * 1.2); particlePositions[i * 3] = direction.x + Math.cos(angle) * radius; particlePositions[i * 3 + 1] = direction.y + seed.h * 2.5 + Math.max(0, elapsed) * .7; particlePositions[i * 3 + 2] = direction.z + Math.sin(angle) * radius; }
        particleGeometry.attributes.position.needsUpdate = true;
        if (s.time >= s.duration) finish(false);
      } catch (error) { finish(true, '演出未能完成：' + error.message); console.error(error); }
    }
    const controller = {
      ready: null, start, update, prepare, cancel() { finish(true); }, isBusy: () => !!state,
      setVolume: v => audio.setVolume(v), setMuted: v => audio.setMuted(v),
      diagnostics() { return { busy: !!state, type: state?.type || null, phase: state?.phase || 'idle', time: state?.time || 0, race: state?.race || getAvatar()?.pack.race, snapTime: state?.snapTime, commitTime: state?.commitTime, duration: state?.duration, handBone: state?.hand?.name || null, crystalVisible: crystal.visible, crystalWorld: crystal.visible ? crystal.getWorldPosition(world).toArray() : null, events: events.map(e => ({ ...e })), audio: audio.diagnostics(), source: { crystal: original.source, variant: original.variant, effects: 'native client snap; locally synthesized crystal effects', snapSound: window.NativeFingerSnap?.source || null, snap: 'emote_sp/sp21', summon: 'event/event_take_look' } }; },
      dispose() { if (disposed) return; finish(true); disposed = true; audio.dispose(); fx.removeFromParent(); crystal.removeFromParent(); crystal.children.forEach(mesh => mesh.geometry.dispose()); crystalMaterial.dispose(); map.dispose(); ring.geometry.dispose(); ringMaterial.dispose(); particleGeometry.dispose(); particleMaterial.dispose(); handGlow.material.dispose(); destinationGlow.material.dispose(); glowMat.dispose(); texture.dispose(); }
    };
    controller.ready = prepare().then(() => controller); await controller.ready; return controller;
  };
})();
