export function installSilentDevices() {
  window.AudioContext = class {
    currentTime = 0; destination = {};
    resume() { return Promise.resolve(); }
    createGain() { return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} }; }
    createOscillator() { return { frequency: {}, connect() {}, start() {}, stop() {} }; }
  };
  Object.defineProperty(window, 'speechSynthesis', { value: { cancel() {}, addEventListener() {}, getVoices: () => [], speak() {} } });
}
