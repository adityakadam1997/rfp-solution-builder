// The AudioContext resamples the microphone to 16 kHz before this worklet.
class Microphone extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunk = new Int16Array(1024);
    this.offset = 0;
  }
  process(inputs) {
    const mono = inputs[0][0];
    if (mono) {
      for (const sample of mono) {
        this.chunk[this.offset++] = Math.round(Math.max(-1,Math.min(1,sample))*32767);
        if (this.offset === this.chunk.length) {
          this.port.postMessage(this.chunk.buffer);
          this.offset = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor("microphone",Microphone);
