/* Local client BGM. AudioContext is unlocked synchronously by a real user gesture. */
(() => {
  'use strict';
  window.createMusicPlayer = function ({ container, gestureTarget, onInteract = () => {} }) {
    if (!container || !gestureTarget) throw new TypeError('Music player needs a container and a game canvas');
    const storageKey = 'amaurot.music.v1', fadeSeconds = 0.14;
    let preference = {};
    try { preference = JSON.parse(localStorage.getItem(storageKey) || '{}') || {}; } catch (_) {}
    let volume = Number.isFinite(preference.volume) ? Math.max(0, Math.min(1, preference.volume)) : 0.25;
    let muted = preference.muted === true, wanted = preference.paused !== true;
    let selectedId = typeof preference.trackId === 'string' ? preference.trackId : '';
    let tracks = [], current = null, context = null, master = null, voice = null, cached = null;
    let position = 0, generation = 0, disposed = false, loading = false, request = null, pending = null;
    let decodeTail = Promise.resolve(), error = null, statusText = '正在准备音乐…';
    const decodedTracks = {}, disposers = [], fadingVoices = new Set();
    const node = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text) el.textContent = text; return el; };
    const label = node('label', 'music-track-label', '背景音乐');
    const select = node('select', 'music-track'); select.setAttribute('aria-label', '背景音乐曲目'); select.disabled = true;
    const playButton = node('button', 'music-toggle', '播放'); playButton.type = 'button';
    const muteButton = node('button', 'music-mute', muted ? '取消静音' : '静音'); muteButton.type = 'button';
    const volumeControl = node('input', 'music-volume'); volumeControl.type = 'range'; volumeControl.min = '0'; volumeControl.max = '1'; volumeControl.step = '0.01'; volumeControl.value = String(volume); volumeControl.setAttribute('aria-label', '音乐音量');
    volumeControl.title = '音乐音量';
    const volumeLabel = node('label', 'music-volume-label', '音量'); volumeLabel.append(volumeControl);
    const status = node('span', 'music-status', statusText); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); status.style.display = 'block';
    label.append(select); container.replaceChildren(label, playButton, muteButton, volumeLabel, status);
    function listen(target, type, fn, options) { target.addEventListener(type, fn, options); disposers.push(() => target.removeEventListener(type, fn, options)); }
    function save() { try { localStorage.setItem(storageKey, JSON.stringify({ trackId: selectedId, volume, muted, paused: !wanted })); } catch (_) {} }
    function render(message) {
      if (disposed) return;
      if (message !== undefined) statusText = message;
      status.textContent = statusText;
      playButton.textContent = wanted && (voice || loading) ? '暂停' : '播放';
      playButton.setAttribute('aria-label', playButton.textContent + '背景音乐');
      muteButton.textContent = muted ? '取消静音' : '静音';
      muteButton.setAttribute('aria-pressed', String(muted));
    }
    function fail(err, token = generation) {
      if (disposed || token !== generation || err?.name === 'AbortError') return;
      loading = false; error = String(err?.message || err); render('音乐暂时无法播放，请点击播放重试');
    }
    function setLevel() {
      if (!master || !context) return;
      master.gain.cancelScheduledValues(context.currentTime);
      master.gain.setTargetAtTime(muted ? 0 : volume, context.currentTime, 0.025);
    }
    function unlock() {
      // Do not move creation/resume below an await: Chrome requires gesture activation here.
      if (disposed) return false;
      try {
        if (!context) {
          const AudioContextType = window.AudioContext || window.webkitAudioContext;
          if (!AudioContextType) throw new Error('Web Audio is unavailable');
          context = new AudioContextType({ latencyHint: 'playback', sampleRate: 44100 });
          master = context.createGain(); master.gain.value = muted ? 0 : volume; master.connect(context.destination);
        }
        if (context.state === 'suspended') context.resume().catch(err => fail(err));
        return true;
      } catch (err) { fail(err); return false; }
    }
    function loopBounds(track, buffer) {
      const end = Math.min(buffer.duration, Number.isFinite(track.loopEnd) ? track.loopEnd : buffer.duration);
      const start = Math.max(0, Math.min(end - 0.001, Number(track.loopStart) || 0));
      return { start, end };
    }
    function currentPosition() {
      if (!voice || !context) return position;
      let value = voice.offset + Math.max(0, context.currentTime - voice.startedAt);
      const { start, end } = voice.bounds;
      if (current?.loop && value >= end) value = start + ((value - start) % (end - start));
      return Math.min(value, voice.duration);
    }
    function stopVoice(immediate = false) {
      if (!voice || !context) return;
      const old = voice; voice = null;
      const now = context.currentTime;
      fadingVoices.add(old);
      const cleanup = () => { old.source.disconnect(); old.gain.disconnect(); old.source.buffer = null; fadingVoices.delete(old); };
      old.source.onended = cleanup;
      old.gain.gain.cancelScheduledValues(now);
      old.gain.gain.setValueAtTime(old.gain.gain.value, now);
      if (!immediate && context.state === 'running') old.gain.gain.linearRampToValueAtTime(0, now + fadeSeconds);
      try { old.source.stop(immediate ? now : now + fadeSeconds); } catch (_) { cleanup(); }
    }
    function startVoice(buffer) {
      if (disposed || !wanted || voice || !context || !current) return;
      const source = context.createBufferSource(), gain = context.createGain(), bounds = loopBounds(current, buffer);
      source.buffer = buffer; source.loop = !!current.loop; source.loopStart = bounds.start; source.loopEnd = bounds.end;
      source.connect(gain); gain.connect(master);
      const now = context.currentTime;
      gain.gain.setValueAtTime(0, now); gain.gain.linearRampToValueAtTime(1, now + fadeSeconds);
      position = Math.min(position, Math.max(0, buffer.duration - 0.001));
      voice = { source, gain, offset: position, startedAt: now, bounds, duration: buffer.duration };
      source.start(now, position); error = null; render('正在播放');
    }
    async function getBuffer(track, token) {
      if (cached?.id === track.id) return cached.buffer;
      if (pending?.id === track.id && pending.token === token) return pending.promise;
      const controller = new AbortController(); request = controller;
      loading = true; render('正在加载音乐…');
      const promise = (async () => {
        const response = await fetch(track.file, { signal: controller.signal });
        if (!response.ok) throw new Error('Music HTTP ' + response.status);
        const bytes = await response.arrayBuffer();
        if (disposed || token !== generation) return null;
        // Serial decoding bounds peak memory during rapid track changes. Superseded
        // decodes are dropped immediately, and only the selected PCM buffer is cached.
        const decoding = decodeTail.then(async () => {
          if (disposed || token !== generation) return null;
          return context.decodeAudioData(bytes);
        });
        decodeTail = decoding.then(() => undefined, () => undefined);
        const buffer = await decoding;
        if (!buffer || disposed || token !== generation) return null;
        cached = { id: track.id, buffer };
        decodedTracks[track.id] = { duration: buffer.duration, channels: buffer.numberOfChannels, sampleRate: buffer.sampleRate };
        return buffer;
      })();
      pending = { id: track.id, token, promise };
      try { return await promise; }
      finally { if (pending?.promise === promise) { pending = null; request = null; loading = false; } }
    }
    async function play() {
      if (disposed) return false;
      wanted = true; save();
      if (!unlock()) return false;
      let token = generation;
      try {
        await ready;
        if (disposed || !current || !wanted) return false;
        token = generation;
        const track = current;
        const buffer = await getBuffer(track, token);
        if (disposed || token !== generation || !wanted || !buffer) return false;
        startVoice(buffer); return true;
      } catch (err) { fail(err, token); return false; }
    }
    function pause() {
      if (disposed) return;
      position = currentPosition(); wanted = false; stopVoice(); save(); render('已暂停');
    }
    function choose(id) {
      if (disposed || id === selectedId) return;
      const next = tracks.find(track => track.id === id); if (!next) return;
      generation++; request?.abort(); request = null; pending = null;
      stopVoice(); cached = null; position = 0; current = next; selectedId = id;
      loading = false; error = null; select.value = id; save();
      if (wanted) void play(); else render('已暂停');
    }
    // No rejection escapes player initialization or blocks the game's loading flow.
    const manifestController = new AbortController();
    const ready = fetch('assets/audio/tracks.json', { signal: manifestController.signal }).then(response => {
      if (!response.ok) throw new Error('Music manifest HTTP ' + response.status); return response.json();
    }).then(manifest => {
      if (disposed) return;
      tracks = (manifest.tracks || []).filter(track => track.id && track.file);
      if (!tracks.length) throw new Error('No music tracks');
      current = tracks.find(track => track.id === selectedId) || tracks.find(track => track.id === manifest.defaultTrack) || tracks[0];
      selectedId = current.id;
      for (const track of tracks) {
        const option = node('option', '', track.id === 'tomorrow-and-tomorrow' ? 'Tomorrow and Tomorrow' : track.title);
        option.value = track.id; select.append(option);
      }
      select.value = selectedId; select.disabled = false; save(); render(wanted ? '点击画面后播放' : '已暂停');
    }).catch(err => { fail(err); if (!disposed && err?.name !== 'AbortError') render('音乐清单加载失败，请刷新页面重试'); });
    function interact() { try { onInteract(); } catch (_) {} }
    listen(container, 'pointerdown', interact);
    listen(container, 'focusin', interact);
    listen(container, 'keydown', event => { event.stopPropagation(); interact(); });
    listen(container, 'keyup', event => event.stopPropagation());
    listen(playButton, 'click', () => { interact(); if (wanted && (voice || loading)) pause(); else void play(); });
    listen(select, 'change', () => { interact(); choose(select.value); });
    listen(muteButton, 'click', () => { interact(); muted = !muted; setLevel(); save(); render(); if (wanted && !voice) void play(); });
    listen(volumeControl, 'input', () => { interact(); volume = Math.max(0, Math.min(1, Number(volumeControl.value))); setLevel(); save(); });
    function gameGesture(event) {
      if (disposed || !wanted || event.isTrusted === false) return;
      if (event.type === 'keydown') {
        if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || container.contains(event.target)) return;
        if (event.target?.isContentEditable || /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(event.target?.tagName || '')) return;
        if (!/^(Key[WASDQEGRH]|Space|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|ShiftLeft|ShiftRight)$/.test(event.code)) return;
      }
      if (voice || loading) { if (context?.state === 'suspended') unlock(); return; }
      void play();
    }
    listen(gestureTarget, 'pointerdown', gameGesture);
    listen(window, 'keydown', gameGesture);
    return {
      ready,
      diagnostics() {
        return { trackId: selectedId, wanted, playing: !!voice && context?.state === 'running', paused: !wanted,
          position: currentPosition(), volume, muted, loading, status: statusText, error, disposed,
          contextState: context?.state || 'uninitialized', duration: cached?.buffer.duration || current?.duration || 0,
          sourceDuration: current?.duration || 0,
          decodedDurationDelta: cached && current ? cached.buffer.duration - current.duration : null,
          bufferCount: cached ? 1 : 0, bufferBytes: cached ? cached.buffer.length * cached.buffer.numberOfChannels * 4 : 0,
          decodedTracks: JSON.parse(JSON.stringify(decodedTracks)),
          loopStart: voice?.bounds.start ?? current?.loopStart ?? 0, loopEnd: voice?.bounds.end ?? current?.loopEnd ?? 0 };
      },
      dispose() {
        if (disposed) return;
        generation++; wanted = false; disposed = true; loading = false;
        request?.abort(); manifestController.abort(); disposers.forEach(off => off());
        stopVoice(true);
        for (const old of fadingVoices) { old.source.onended = null; try { old.source.stop(); } catch (_) {} old.source.disconnect(); old.gain.disconnect(); old.source.buffer = null; }
        fadingVoices.clear(); cached = null; pending = null; master?.disconnect();
        if (context) context.close().catch(() => {});
      }
    };
  };
})();
