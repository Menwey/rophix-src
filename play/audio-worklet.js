// AudioWorklet processor for the OpenSL ES output (bridges/opensles/web_audio.cpp): drains the ring buffer the guest's
// player thread fills. The ring and its two frame counters live in the shared wasm memory.
class MdPcm extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = options.processorOptions;
    this.frames = o.frames;
    this.channels = o.channels;
    this.ring = new Int16Array(o.mem, o.ring, o.frames * o.channels);
    this.ctl = new Int32Array(o.mem, o.ctl, 4);   // [0] consumed frames (written here), [1] produced frames
    this.peak = 0;
    this.blocks = 0;
  }

  process(inputs, outputs) {
    const out = outputs[0];
    const n = out[0].length;
    const rd = Atomics.load(this.ctl, 0), wr = Atomics.load(this.ctl, 1);
    const avail = Math.min((wr - rd) >>> 0, n);
    for (let i = 0; i < n; ++i) {
      if (i < avail) {
        const base = ((rd + i) >>> 0) % this.frames * this.channels;
        for (let c = 0; c < out.length; ++c) out[c][i] = this.ring[base + Math.min(c, this.channels - 1)] / 32768;
      } else {
        for (let c = 0; c < out.length; ++c) out[c][i] = 0;
      }
    }
    for (let i = 0; i < n; ++i) this.peak = Math.max(this.peak, Math.abs(out[0][i]));
    if (++this.blocks >= 188) {  // about every half second: the loudest sample since the last report, for the page's ?audiolog=1
      this.port.postMessage({ peak: this.peak, consumed: Atomics.load(this.ctl, 0) >>> 0, produced: Atomics.load(this.ctl, 1) >>> 0 });
      this.peak = 0;
      this.blocks = 0;
    }
    if (avail > 0) {
      Atomics.store(this.ctl, 0, (rd + avail) | 0);
      Atomics.notify(this.ctl, 0);
    }
    return true;
  }
}
registerProcessor('md-pcm', MdPcm);
