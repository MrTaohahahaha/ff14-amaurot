/* Solus' native right-hand snap, layered over his current standing/seated pose. */
(() => {
  'use strict';
  const T = THREE, path = 'assets/rituals/c0501.json';
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const allowed = new Set(['j_sako_r', 'j_ude_a_r', 'j_ude_b_r', 'j_te_r', 'n_hhiji_r', 'n_hijisoubi_r', 'n_hte_r',
    'j_hito_a_r', 'j_hito_b_r', 'j_ko_a_r', 'j_ko_b_r', 'j_kusu_a_r', 'j_kusu_b_r',
    'j_naka_a_r', 'j_naka_b_r', 'j_oya_a_r', 'j_oya_b_r']);
  let motionTask;
  function loadMotion() {
    if (!motionTask) {
      motionTask = fetch(path).then(r => { if (!r.ok) throw Error('Snap motion: HTTP ' + r.status); return r.json(); });
      motionTask.catch(() => { motionTask = null; });
    }
    return motionTask;
  }
  function contactFrame(clip) {
    const track = clip.tracks.find(t => t.name === 'j_naka_b_r' && t.attribute === 'quaternion');
    if (!track) throw Error('Native snap is missing its middle-finger track');
    let peak = -1, time = 1;
    for (let i = 1; i < track.times.length; i++) {
      const dt = track.times[i] - track.times[i - 1];
      if (dt <= 0 || track.times[i] < .5 || track.times[i] > 1.6) continue;
      let dot = 0, a2 = 0, b2 = 0;
      for (let j = 0; j < 4; j++) { const a = track.values[i * 4 + j], b = track.values[(i - 1) * 4 + j]; dot += a * b; a2 += a * a; b2 += b * b; }
      const speed = 2 * Math.acos(clamp(Math.abs(dot) / Math.sqrt(a2 * b2), 0, 1)) / dt;
      if (speed > peak) { peak = speed; time = track.times[i]; }
    }
    if (peak < 0) throw Error('Native snap has no contact frame');
    return time;
  }
  window.createEmetCreationSnap = function createEmetCreationSnap({ actor, camera, getAudioSettings = () => ({ volume: .55, muted: false }), isAudible = () => true }) {
    const nativeSound = window.NativeFingerSnap;
    let loaded = false, disposed = false, active = false, fired = false, time = 0, duration = 3.2666666666666666, contactTime = 1;
    let error = null, source = null, context, master, analyser, volume = .55, muted = false, distanceGain = 0;
    let played = 0, skipped = 0, lastGain = 0, peak = 0, lastSkip = null;
    const bindings = [], events = [], sources = new Set(), samples = new Float32Array(256);
    const world = new T.Vector3(), eye = new T.Vector3();
    function record(name, details = {}) { events.push({ name, time, ...details }); if (events.length > 48) events.shift(); }
    function samplePeak() {
      if (!analyser || context.state !== 'running') return;
      analyser.getFloatTimeDomainData(samples);
      for (const v of samples) peak = Math.max(peak, Math.abs(v));
    }
    function stopAudio() {
      for (const item of [...sources]) {
        try { item.node.stop(); } catch (_) {}
        item.clean();
      }
    }
    function settings() {
      try {
        const s = getAudioSettings() || {}, number = Number(s.volume);
        volume = clamp(Number.isFinite(number) ? number : .55, 0, 1); muted = !!s.muted;
      } catch (_) { muted = true; }
      if (master) master.gain.setValueAtTime(muted ? 0 : volume * distanceGain, context.currentTime);
      if (muted || volume === 0) stopAudio();
    }
    function unlock(event) {
      // This listener persists while assets load. Ambient playback must never
      // create/resume a context outside an actual pointer/key user gesture.
      if (disposed || event?.isTrusted === false) return;
      try {
        if (!context) {
          const Audio = window.AudioContext || window.webkitAudioContext;
          if (!Audio) return;
          context = new Audio(); master = context.createGain(); master.gain.value = 0;
          analyser = context.createAnalyser(); analyser.fftSize = 256;
          master.connect(analyser); analyser.connect(context.destination);
        }
        if (context.state === 'suspended') context.resume().catch(() => {});
        if (nativeSound) nativeSound.prepare(context).catch(e => { if (!disposed) record('audio-load-error', { message: e.message }); });
        settings();
      } catch (e) { record('audio-unavailable', { message: e.message }); }
    }
    window.addEventListener('pointerdown', unlock, { passive: true, capture: true });
    window.addEventListener('keydown', unlock, { passive: true, capture: true });
    function connectSource(node, chain, at, end) {
      const item = { node, clean() { if (!sources.delete(item)) return; node.onended = null; node.disconnect(); for (const n of chain) n.disconnect(); } };
      sources.add(item); node.onended = item.clean; node.start(at); node.stop(end);
    }
    function skip(reason) { skipped++; lastSkip = reason; lastGain = 0; record('audio-skipped', { reason }); }
    function audibleGain() {
      actor.root.getWorldPosition(world); camera.getWorldPosition(eye);
      const distance = world.distanceTo(eye);
      return Math.pow(1 - smooth(4, 28, distance), 2);
    }
    function snapSound() {
      settings();
      if (time - contactTime > .12) return skip('late');
      if (muted || volume === 0) return skip(muted ? 'muted' : 'zero-volume');
      if (!context || context.state !== 'running') return skip(context?.state || 'uninitialized');
      const buffer = nativeSound?.getBuffer(context);
      if (!buffer) return skip(nativeSound?.getLoadError(context) ? 'sample-error' : 'sample-loading');
      distanceGain = audibleGain();
      if (distanceGain < .0001) return skip('distance');
      if (!isAudible()) return skip('occluded');
      const at = context.currentTime;
      master.gain.setValueAtTime(volume * distanceGain, at);
      const node = context.createBufferSource(); node.buffer = buffer; node.connect(master);
      connectSource(node, [], at, at + buffer.duration);
      played++; lastGain = volume * distanceGain; lastSkip = null;
      record('snap', { audioTime: at, gain: lastGain, file: nativeSound.file });
    }
    function beforeUpdate() {
      for (const b of bindings) if (b.applied) { b.bone.quaternion.copy(b.base); b.applied = false; }
    }
    function cancel() {
      beforeUpdate(); stopAudio();
      if (active) record('cancel');
      active = false;
    }
    const ready = Promise.all([loadMotion(), nativeSound ? nativeSound.preload() : Promise.reject(Error('原版响指音效模块尚未载入'))]).then(([motions]) => {
      if (disposed) return false;
      const clip = motions.clips.snap;
      if (String(actor.pack.race).padStart(4, '0') !== '0501' || String(clip.resolvedRace).padStart(4, '0') !== '0501') throw Error('Solus snap requires his native 0501 rig');
      duration = clip.duration; contactTime = contactFrame(clip); source = clip.source;
      for (const track of clip.tracks) {
        if (track.attribute !== 'quaternion' || !allowed.has(track.name)) continue;
        const bone = actor.bonesByName.get(track.name); if (!bone) continue;
        const sampler = new T.QuaternionKeyframeTrack(track.name + '.quaternion', track.times, track.values).createInterpolant();
        bindings.push({ name: track.name, bone, sampler, base: new T.Quaternion(), sample: new T.Quaternion(), applied: false });
      }
      if (!bindings.some(b => b.name === 'j_naka_b_r') || !bindings.some(b => b.name === 'j_ude_a_r')) throw Error('Solus snap has no compatible right arm');
      loaded = true; record('ready', { source, contactTime, duration }); return true;
    }).catch(e => { error = e.message; record('load-error', { message: error }); return false; });
    return {
      ready, isReady: () => loaded && !disposed,
      getLoadError: () => error || nativeSound?.getLoadError(context) || null,
      get contactTime() { return contactTime; }, get duration() { return duration; },
      start() {
        if (!loaded || disposed) return false;
        cancel(); active = true; fired = false; time = 0; record('start'); return true;
      },
      beforeUpdate,
      update(elapsed) {
        if (disposed) return;
        samplePeak(); settings();
        if (sources.size && (!isAudible() || (distanceGain = audibleGain()) < .0001)) stopAudio();
        if (master) master.gain.setValueAtTime(muted ? 0 : volume * distanceGain, context.currentTime);
        if (!active || !Number.isFinite(elapsed)) return;
        beforeUpdate(); time = Math.max(time, elapsed, 0);
        if (!fired && time >= contactTime) { fired = true; record('contact'); snapSound(); }
        if (time >= duration) { active = false; record('end'); return; }
        const weight = smooth(0, .18, time) * (1 - smooth(duration - .5, duration, time));
        for (const b of bindings) {
          b.base.copy(b.bone.quaternion); b.sample.fromArray(b.sampler.evaluate(time)).normalize();
          b.bone.quaternion.slerp(b.sample, weight); b.applied = true;
        }
      },
      cancel,
      diagnostics() {
        samplePeak();
        return { ready: loaded && !disposed, active, fired, time, contactTime, duration, source, error,
          bones: bindings.map(b => b.name), events: events.map(e => ({ ...e })),
          audio: { state: context?.state || 'uninitialized', played, skipped, lastSkip, lastGain, peak, volume, muted, activeSources: sources.size, sample: nativeSound?.diagnostics(context) || null } };
      },
      dispose() {
        if (disposed) return; cancel(); disposed = true;
        window.removeEventListener('pointerdown', unlock, true); window.removeEventListener('keydown', unlock, true);
        master?.disconnect(); analyser?.disconnect(); context?.close().catch(() => {});
        nativeSound?.release(context);
      }
    };
  };
})();
