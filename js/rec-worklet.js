/* Runs on the browser's audio thread: passes what the microphone hears to the recorder, mixed to one channel. */
class FamilyBookshelfTap extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (input && input.length && input[0].length) {
      const n = input[0].length, out = new Float32Array(n);
      for (let c = 0; c < input.length; c++) { const d = input[c]; for (let i = 0; i < n; i++) out[i] += d[i] / input.length; }
      this.port.postMessage(out, [out.buffer]);
    }
    return true;
  }
}
registerProcessor('fb-tap', FamilyBookshelfTap);
