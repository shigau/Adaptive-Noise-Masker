const startButton = document.querySelector("#startButton");
const micStatus = document.querySelector("#micStatus");
const noiseProfile = document.querySelector("#noiseProfile");
const dominantBand = document.querySelector("#dominantBand");
const outputLevel = document.querySelector("#outputLevel");
const bandBadge = document.querySelector("#bandBadge");
const canvas = document.querySelector("#spectrumCanvas");
const modeSelect = document.querySelector("#modeSelect");
const micSelect = document.querySelector("#micSelect");
const volumeSlider = document.querySelector("#volumeSlider");
const responseSlider = document.querySelector("#responseSlider");
const warmthSlider = document.querySelector("#warmthSlider");
const sensitivitySlider = document.querySelector("#sensitivitySlider");
const safetyToggle = document.querySelector("#safetyToggle");
const volumeValue = document.querySelector("#volumeValue");
const responseValue = document.querySelector("#responseValue");
const warmthValue = document.querySelector("#warmthValue");
const sensitivityValue = document.querySelector("#sensitivityValue");
const inputEnergy = document.querySelector("#inputEnergy");
const energyMeter = document.querySelector("#energyMeter");
const micDetail = document.querySelector("#micDetail");
const safetyDetail = document.querySelector("#safetyDetail");
const originSwitchLink = document.querySelector("#originSwitchLink");

const ctx = canvas.getContext("2d");
const bands = [
  { name: "low rumble", min: 50, max: 180, profile: "brown-leaning" },
  { name: "traffic hum", min: 180, max: 420, profile: "warm pink" },
  { name: "HVAC drone", min: 420, max: 900, profile: "pink notch" },
  { name: "office chatter", min: 900, max: 2400, profile: "soft white" },
  { name: "sharp hiss", min: 2400, max: 6200, profile: "bright veil" },
  { name: "high whine", min: 6200, max: 12000, profile: "narrow shimmer" },
];
const defaultBandIndex = 1;

let audioContext;
let analyser;
let micStream;
let micSource;
let micInputGain;
let noiseSource;
let gainNode;
let lowShelf;
let bandPass;
let highShelf;
let lowLayerFilter;
let lowLayerGain;
let highLayerFilter;
let highLayerGain;
let animationId;
let data;
let persistence = bands.map(() => 0);
let currentBandIndex = defaultBandIndex;
let candidateBandIndex = defaultBandIndex;
let candidateSince = 0;
let quietSince = 0;
let smoothedEnergy = 0;
let smoothedConfidence = 0;
let smoothedLowLayer = 0;
let smoothedHighLayer = 0;
let shapedCenterFrequency = Math.sqrt(bands[defaultBandIndex].min * bands[defaultBandIndex].max);
let shapedOutputGain = 0;
let shapedLowLayerGain = 0;
let shapedHighLayerGain = 0;
let running = false;
let micAvailable = false;
let sessionStartedAt = 0;
let lastSpectrumPeak = 0;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const lerp = (from, to, amount) => from + (to - from) * amount;

function formatFrequency(value) {
  return value >= 1000 ? `${(value / 1000).toFixed(value >= 10000 ? 0 : 1)} kHz` : `${Math.round(value)} Hz`;
}

function activeLayerLabel(analysis) {
  const layers = [];
  if (analysis.lowLayer > 0.12) layers.push("low layer");
  if (analysis.highLayer > 0.1) layers.push("high layer");
  return layers.length ? ` + ${layers.join(" + ")}` : "";
}

function updateStaticLabels() {
  volumeValue.textContent = `${volumeSlider.value}%`;
  warmthValue.textContent = `${warmthSlider.value}%`;
  sensitivityValue.textContent = `${Number(sensitivitySlider.value).toFixed(1)}x`;
  const responseNames = ["very calm", "very calm", "calm", "calm", "balanced", "balanced", "aware", "aware", "responsive", "responsive"];
  responseValue.textContent = responseNames[Number(responseSlider.value) - 1];
}

async function refreshAudioInputs() {
  if (!navigator.mediaDevices?.enumerateDevices) return;

  const selected = micSelect.value;
  const devices = await navigator.mediaDevices.enumerateDevices();
  const inputs = devices.filter((device) => device.kind === "audioinput");
  micSelect.innerHTML = '<option value="">Default microphone</option>';

  inputs.forEach((device, index) => {
    const option = document.createElement("option");
    option.value = device.deviceId;
    option.textContent = device.label || `Microphone ${index + 1}`;
    micSelect.append(option);
  });

  if ([...micSelect.options].some((option) => option.value === selected)) {
    micSelect.value = selected;
  }
}

function formatDuration(milliseconds) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function updateSafetyDetail(outputGain = 0) {
  const elapsed = sessionStartedAt ? formatDuration(performance.now() - sessionStartedAt) : "0:00";
  const capText = safetyToggle.checked ? "Safety cap active" : "Safety cap off";
  const guidance = safetyToggle.checked
    ? "Keep device volume low; this output % is relative, not dB."
    : "Use extra caution; browser output is not calibrated in dB.";
  safetyDetail.textContent = `${capText}. Session ${elapsed}. Relative output ${Math.round(outputGain * 100)}%. ${guidance}`;
}

function updateOriginLink() {
  if (location.protocol === "file:") {
    originSwitchLink.href = "http://127.0.0.1:4173/";
    originSwitchLink.textContent = "Open the HTTP version for live mic control";
    return;
  }

  const alternateHost = location.hostname === "127.0.0.1" ? "localhost" : "127.0.0.1";
  const alternateUrl = `${location.protocol}//${alternateHost}:${location.port || "4173"}/`;
  originSwitchLink.href = alternateUrl;
  originSwitchLink.textContent = `Try fresh mic permission on ${alternateHost}`;
}

function updateProtocolWarning() {
  if (location.protocol === "file:") {
    micStatus.textContent = "http needed";
    bandBadge.textContent = "open via local server";
    micDetail.textContent = "This file:// page cannot reliably use the microphone. Open http://127.0.0.1:4173/ instead.";
    return;
  }

  if (!window.isSecureContext) {
    micStatus.textContent = "https needed";
    bandBadge.textContent = "secure context required";
    micDetail.textContent = "iPhone and most mobile browsers require HTTPS for microphone access. Deploy this app to an HTTPS host.";
  }
}

function describeMicError(error, permissionState = "unknown") {
  if (error?.name === "NotAllowedError") {
    if (permissionState === "denied") {
      return "Mic permission is denied for this browser origin. In the Codex in-app browser this can stay blocked even after OS settings change; open this same URL in Chrome or Safari to test the live mic path.";
    }
    return "Mic access was denied by the browser or OS. Check site permission, then Stop and Start again.";
  }

  if (error?.name === "NotFoundError") {
    return "No microphone device was found.";
  }

  if (error?.name === "NotReadableError") {
    return "The microphone is already in use by another app or cannot be opened.";
  }

  if (error?.name === "OverconstrainedError") {
    return "The selected microphone constraints are not supported.";
  }

  return `Mic error: ${error?.name ?? "unknown"}`;
}

async function queryMicrophonePermission() {
  if (!navigator.permissions?.query) {
    return "unsupported";
  }

  try {
    const status = await navigator.permissions.query({ name: "microphone" });
    return status.state;
  } catch {
    return "unsupported";
  }
}

function createNoiseBuffer(context) {
  const duration = 2;
  const frameCount = context.sampleRate * duration;
  const buffer = context.createBuffer(1, frameCount, context.sampleRate);
  const channel = buffer.getChannelData(0);
  let brown = 0;

  for (let i = 0; i < frameCount; i += 1) {
    const white = Math.random() * 2 - 1;
    brown = (brown + 0.025 * white) / 1.025;
    channel[i] = clamp(white * 0.64 + brown * 3.2, -1, 1);
  }

  return buffer;
}

async function createOutputGraph() {
  audioContext = new AudioContext();
  await audioContext.resume();

  noiseSource = audioContext.createBufferSource();
  noiseSource.buffer = createNoiseBuffer(audioContext);
  noiseSource.loop = true;

  lowShelf = audioContext.createBiquadFilter();
  lowShelf.type = "lowshelf";
  lowShelf.frequency.value = 260;
  lowShelf.gain.value = 2;

  bandPass = audioContext.createBiquadFilter();
  bandPass.type = "bandpass";
  bandPass.frequency.value = 350;
  bandPass.Q.value = 0.55;

  highShelf = audioContext.createBiquadFilter();
  highShelf.type = "highshelf";
  highShelf.frequency.value = 2200;
  highShelf.gain.value = -3;

  gainNode = audioContext.createGain();
  gainNode.gain.value = 0;

  lowLayerFilter = audioContext.createBiquadFilter();
  lowLayerFilter.type = "lowpass";
  lowLayerFilter.frequency.value = 360;
  lowLayerFilter.Q.value = 0.7;

  lowLayerGain = audioContext.createGain();
  lowLayerGain.gain.value = 0;

  highLayerFilter = audioContext.createBiquadFilter();
  highLayerFilter.type = "bandpass";
  highLayerFilter.frequency.value = 5200;
  highLayerFilter.Q.value = 0.85;

  highLayerGain = audioContext.createGain();
  highLayerGain.gain.value = 0;

  noiseSource.connect(lowShelf).connect(bandPass).connect(highShelf).connect(gainNode).connect(audioContext.destination);
  noiseSource.connect(lowLayerFilter).connect(lowLayerGain).connect(audioContext.destination);
  noiseSource.connect(highLayerFilter).connect(highLayerGain).connect(audioContext.destination);
  noiseSource.start();
}

async function attachMicrophone() {
  const permissionState = await queryMicrophonePermission();
  micDetail.textContent = `Mic permission before request: ${permissionState}.`;
  const deviceId = micSelect.value;
  const preferredAudio = deviceId
    ? {
        deviceId: { exact: deviceId },
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      }
    : {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      };

  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: preferredAudio });
  } catch (error) {
    try {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (fallbackError) {
      const nextPermissionState = await queryMicrophonePermission();
      micDetail.textContent = describeMicError(fallbackError, nextPermissionState);
      throw fallbackError;
    }
  }

  analyser = audioContext.createAnalyser();
  analyser.fftSize = 4096;
  analyser.smoothingTimeConstant = 0.82;
  analyser.minDecibels = -112;
  analyser.maxDecibels = -22;
  data = new Uint8Array(analyser.frequencyBinCount);

  micSource = audioContext.createMediaStreamSource(micStream);
  micInputGain = audioContext.createGain();
  micInputGain.gain.value = Number(sensitivitySlider.value);
  micSource.connect(micInputGain).connect(analyser);
  micAvailable = true;
  await refreshAudioInputs();
  const [track] = micStream.getAudioTracks();
  const label = track?.label ? ` (${track.label})` : "";
  micDetail.textContent = `Mic is connected${label}. Waiting for live spectrum energy.`;
}

async function startAudio() {
  await createOutputGraph();

  try {
    await attachMicrophone();
  } catch (error) {
    console.warn("Microphone unavailable; continuing with manual masking output.", error);
    analyser = undefined;
    micSource = undefined;
    micStream = undefined;
    micAvailable = false;
    data = new Uint8Array(2048);
  }
}

function stopAudio() {
  cancelAnimationFrame(animationId);
  animationId = undefined;

  if (noiseSource) {
    try {
      noiseSource.stop();
    } catch {
      // The node may already be stopped during browser cleanup.
    }
  }

  if (micStream) {
    micStream.getTracks().forEach((track) => track.stop());
  }

  if (audioContext) {
    audioContext.close();
  }

  audioContext = undefined;
  analyser = undefined;
  micStream = undefined;
  micSource = undefined;
  micInputGain = undefined;
  noiseSource = undefined;
  gainNode = undefined;
  lowLayerFilter = undefined;
  lowLayerGain = undefined;
  highLayerFilter = undefined;
  highLayerGain = undefined;
  micAvailable = false;
  running = false;
  sessionStartedAt = 0;
  startButton.classList.remove("running");
  startButton.querySelector(".button-icon").textContent = "▶";
  startButton.querySelector("span:last-child").textContent = "Start";
  micStatus.textContent = "idle";
  bandBadge.textContent = "listening paused";
  outputLevel.textContent = "0%";
  inputEnergy.textContent = "0%";
  energyMeter.style.width = "0%";
  updateSafetyDetail(0);
  micDetail.textContent = "Mic permission has not been checked yet.";
  persistence = bands.map(() => 0);
  currentBandIndex = defaultBandIndex;
  candidateBandIndex = defaultBandIndex;
  candidateSince = 0;
  quietSince = 0;
  smoothedEnergy = 0;
  smoothedConfidence = 0;
  smoothedLowLayer = 0;
  smoothedHighLayer = 0;
  shapedCenterFrequency = Math.sqrt(bands[defaultBandIndex].min * bands[defaultBandIndex].max);
  shapedOutputGain = 0;
  shapedLowLayerGain = 0;
  shapedHighLayerGain = 0;
}

function synthesizeFallbackSpectrum() {
  const time = performance.now() / 1000;
  const center = bands[currentBandIndex] ?? bands[1];
  const centerFrequency = Math.sqrt(center.min * center.max);
  const nyquist = audioContext.sampleRate / 2;

  for (let i = 0; i < data.length; i += 1) {
    const freq = (i / data.length) * nyquist;
    const distance = Math.abs(Math.log2(Math.max(freq, 20) / centerFrequency));
    const shaped = Math.max(0, 1 - distance / 2.4);
    const motion = Math.sin(i * 0.025 + time * 2.2) * 9 + Math.sin(i * 0.006 + time * 0.8) * 12;
    data[i] = clamp(38 + shaped * 82 + motion, 0, 255);
  }
}

function bandAverage(min, max) {
  const nyquist = audioContext.sampleRate / 2;
  const start = Math.max(0, Math.floor((min / nyquist) * data.length));
  const end = Math.min(data.length - 1, Math.ceil((max / nyquist) * data.length));
  let sum = 0;

  for (let i = start; i <= end; i += 1) {
    sum += data[i];
  }

  return sum / Math.max(1, end - start + 1);
}

function analyzeBands() {
  const response = Number(responseSlider.value) / 10;
  const memory = lerp(0.985, 0.925, response);
  const switchHoldMs = lerp(2400, 900, response);
  const switchMargin = lerp(0.18, 0.08, response);
  const quietThreshold = lerp(0.08, 0.12, response);
  const returnDelayMs = lerp(5200, 2600, response);
  const now = performance.now();
  let bestIndex = candidateBandIndex;
  let bestScore = -Infinity;
  const currentScore = persistence[currentBandIndex] ?? 0;
  let total = 0;

  bands.forEach((band, index) => {
    const raw = bandAverage(band.min, band.max);
    const normalized = clamp((raw - 56) / 155, 0, 1);
    persistence[index] = persistence[index] * memory + normalized * (1 - memory);
    const score = persistence[index] * (index === currentBandIndex ? 1.18 : 1);
    total += normalized;

    if (score > bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  });

  if (bestIndex !== candidateBandIndex) {
    candidateBandIndex = bestIndex;
    candidateSince = now;
  }

  const candidateScore = persistence[candidateBandIndex] ?? 0;
  const candidateIsStable = now - candidateSince > switchHoldMs;
  const candidateIsMeaningfullyStronger = candidateScore > currentScore + switchMargin;

  if (candidateBandIndex !== currentBandIndex && candidateIsStable && candidateIsMeaningfullyStronger) {
    currentBandIndex = candidateBandIndex;
  }

  const energy = clamp(total / bands.length, 0, 1);
  const confidence = clamp(persistence[currentBandIndex], 0, 1);

  if (energy < quietThreshold) {
    quietSince = quietSince || now;
  } else {
    quietSince = 0;
  }

  if (quietSince && now - quietSince > returnDelayMs) {
    currentBandIndex = defaultBandIndex;
    candidateBandIndex = defaultBandIndex;
    persistence = persistence.map((value, index) => (index === defaultBandIndex ? Math.max(value, 0.18) : value * 0.96));
  }

  const energyRise = lerp(0.018, 0.05, response);
  const energyFall = lerp(0.006, 0.018, response);
  const confidenceRise = lerp(0.012, 0.038, response);
  const confidenceFall = lerp(0.004, 0.014, response);
  const lowLayerTarget = clamp(Math.max(persistence[0] ?? 0, persistence[1] ?? 0) - 0.1, 0, 1);
  const highLayerTarget = clamp(Math.max(persistence[4] ?? 0, persistence[5] ?? 0) - 0.14, 0, 1);
  const lowLayerRise = lerp(0.01, 0.035, response);
  const lowLayerFall = lerp(0.005, 0.016, response);
  const highLayerRise = lerp(0.004, 0.018, response);
  const highLayerFall = lerp(0.003, 0.012, response);
  smoothedEnergy = lerp(smoothedEnergy, energy, energy > smoothedEnergy ? energyRise : energyFall);
  smoothedConfidence = lerp(
    smoothedConfidence,
    confidence,
    confidence > smoothedConfidence ? confidenceRise : confidenceFall,
  );
  smoothedLowLayer = lerp(smoothedLowLayer, lowLayerTarget, lowLayerTarget > smoothedLowLayer ? lowLayerRise : lowLayerFall);
  smoothedHighLayer = lerp(smoothedHighLayer, highLayerTarget, highLayerTarget > smoothedHighLayer ? highLayerRise : highLayerFall);

  return {
    band: bands[currentBandIndex],
    energy: smoothedEnergy,
    confidence: smoothedConfidence,
    lowLayer: smoothedLowLayer,
    highLayer: smoothedHighLayer,
    candidate: bands[candidateBandIndex],
  };
}

function applyNoiseShape(analysis) {
  const band = analysis.band;
  const mode = modeSelect.value;
  const warmth = Number(warmthSlider.value) / 100;
  const safetyCap = safetyToggle.checked ? 0.42 : 0.7;
  const userVolume = Number(volumeSlider.value) / 100;
  const adaptiveLift = clamp(analysis.energy * 0.16 + analysis.confidence * 0.1, 0, 0.18);
  const layerBudget = clamp(userVolume * 0.45 + 0.08, 0.08, safetyCap * 0.72);
  const targetLowLayerGain = clamp(analysis.lowLayer * layerBudget * 0.65, 0, safetyCap * 0.22);
  const targetHighLayerGain = clamp(analysis.highLayer * layerBudget * 0.42, 0, safetyCap * 0.14);
  const targetGain = clamp(
    userVolume + adaptiveLift - targetLowLayerGain * 0.25 - targetHighLayerGain * 0.2,
    0,
    safetyCap,
  );
  const targetCenterFrequency = Math.sqrt(band.min * band.max);
  const conversationCut = mode === "conversation" ? -8 : 0;
  const sleepSoftening = mode === "sleep" ? -5 : 0;
  const focusBrightness = mode === "focus" ? 2 : 0;

  const now = audioContext.currentTime;
  const response = Number(responseSlider.value) / 10;
  const ramp = lerp(2.8, 0.9, response);
  const centerSlew = lerp(0.004, 0.022, response);
  const gainSlewUp = lerp(0.006, 0.026, response);
  const gainSlewDown = lerp(0.003, 0.014, response);
  const lowLayerSlewUp = lerp(0.005, 0.02, response);
  const lowLayerSlewDown = lerp(0.003, 0.012, response);
  const highLayerSlewUp = lerp(0.002, 0.01, response);
  const highLayerSlewDown = lerp(0.002, 0.008, response);
  shapedCenterFrequency = lerp(shapedCenterFrequency, targetCenterFrequency, centerSlew);
  shapedOutputGain = lerp(shapedOutputGain, targetGain, targetGain > shapedOutputGain ? gainSlewUp : gainSlewDown);
  shapedLowLayerGain = lerp(
    shapedLowLayerGain,
    targetLowLayerGain,
    targetLowLayerGain > shapedLowLayerGain ? lowLayerSlewUp : lowLayerSlewDown,
  );
  shapedHighLayerGain = lerp(
    shapedHighLayerGain,
    targetHighLayerGain,
    targetHighLayerGain > shapedHighLayerGain ? highLayerSlewUp : highLayerSlewDown,
  );
  const mixedGain = shapedOutputGain + shapedLowLayerGain + shapedHighLayerGain;
  const mixScale = mixedGain > safetyCap ? safetyCap / mixedGain : 1;
  const finalOutputGain = shapedOutputGain * mixScale;
  const finalLowLayerGain = shapedLowLayerGain * mixScale;
  const finalHighLayerGain = shapedHighLayerGain * mixScale;

  bandPass.frequency.setTargetAtTime(shapedCenterFrequency, now, ramp);
  bandPass.Q.setTargetAtTime(mode === "sleep" ? 0.42 : 0.62 + analysis.confidence * 0.55, now, ramp);
  lowShelf.gain.setTargetAtTime(lerp(-2, 7, warmth), now, ramp);
  highShelf.frequency.setTargetAtTime(mode === "conversation" ? 1700 : 2600, now, ramp);
  highShelf.gain.setTargetAtTime(lerp(2, -7, warmth) + conversationCut + sleepSoftening + focusBrightness, now, ramp);
  gainNode.gain.setTargetAtTime(finalOutputGain, now, 0.55);
  lowLayerFilter.frequency.setTargetAtTime(mode === "sleep" ? 300 : 390, now, ramp);
  lowLayerGain.gain.setTargetAtTime(finalLowLayerGain, now, 0.8);
  highLayerFilter.frequency.setTargetAtTime(analysis.highLayer > 0.22 ? 5800 : 4400, now, ramp);
  highLayerFilter.Q.setTargetAtTime(mode === "conversation" ? 0.52 : 0.78, now, ramp);
  highLayerGain.gain.setTargetAtTime(mode === "conversation" ? finalHighLayerGain * 0.45 : finalHighLayerGain, now, 1.2);

  return finalOutputGain + finalLowLayerGain + finalHighLayerGain;
}

function drawSpectrum(analysis) {
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#0b0f0e";
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = "rgba(242, 245, 239, 0.08)";
  ctx.lineWidth = 1;
  for (let i = 1; i < 5; i += 1) {
    const y = (height / 5) * i;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  const nyquist = audioContext.sampleRate / 2;
  const maxFreq = 12000;
  const minFreq = 50;
  const logMin = Math.log10(minFreq);
  const logMax = Math.log10(maxFreq);

  bands.forEach((band, index) => {
    const x1 = ((Math.log10(band.min) - logMin) / (logMax - logMin)) * width;
    const x2 = ((Math.log10(band.max) - logMin) / (logMax - logMin)) * width;
    ctx.fillStyle = index === currentBandIndex ? "rgba(128, 211, 155, 0.17)" : "rgba(255, 255, 255, 0.025)";
    ctx.fillRect(x1, 0, x2 - x1, height);
  });

  ctx.beginPath();
  let hasPoint = false;
  for (let i = 0; i < data.length; i += 3) {
    const freq = (i / data.length) * nyquist;
    if (freq < minFreq || freq > maxFreq) continue;
    const x = ((Math.log10(freq) - logMin) / (logMax - logMin)) * width;
    const magnitude = data[i] / 255;
    const y = height - magnitude * height * 0.92 - 12;
    if (!hasPoint) {
      ctx.moveTo(x, y);
      hasPoint = true;
    } else {
      ctx.lineTo(x, y);
    }
  }

  const gradient = ctx.createLinearGradient(0, 0, width, 0);
  gradient.addColorStop(0, "#80d39b");
  gradient.addColorStop(0.52, "#f4bf6b");
  gradient.addColorStop(1, "#6fc7d9");
  ctx.strokeStyle = gradient;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = "rgba(242, 245, 239, 0.72)";
  ctx.font = "700 22px Inter, system-ui, sans-serif";
  ctx.fillText(`${analysis.band.name} · ${formatFrequency(Math.sqrt(analysis.band.min * analysis.band.max))}`, 24, 42);
}

function renderLoop() {
  if (micInputGain) {
    micInputGain.gain.setTargetAtTime(Number(sensitivitySlider.value), audioContext.currentTime, 0.15);
  }

  if (analyser) {
    analyser.getByteFrequencyData(data);
    lastSpectrumPeak = data.reduce((peak, value) => Math.max(peak, value), 0);
  } else {
    synthesizeFallbackSpectrum();
    lastSpectrumPeak = 0;
  }

  const analysis = analyzeBands();
  const gain = applyNoiseShape(analysis);
  drawSpectrum(analysis);

  const band = analysis.band;
  const layerLabel = activeLayerLabel(analysis);
  micStatus.textContent = micAvailable ? "listening" : "mask only";
  noiseProfile.textContent = `${band.profile}${layerLabel}`;
  dominantBand.textContent = `${formatFrequency(band.min)}-${formatFrequency(band.max)}`;
  bandBadge.textContent = micAvailable ? `${band.name}${layerLabel}` : "mic unavailable · manual masking";
  outputLevel.textContent = `${Math.round(gain * 100)}%`;
  inputEnergy.textContent = `${Math.round(analysis.energy * 100)}%`;
  energyMeter.style.width = `${Math.round(analysis.energy * 100)}%`;
  updateSafetyDetail(gain);

  if (micAvailable && lastSpectrumPeak < 6) {
    micDetail.textContent = "Mic is connected, but the incoming signal is near silent. Try another Mic input or raise Mic sensitivity.";
  } else if (micAvailable) {
    micDetail.textContent = `Mic is live. Spectrum peak ${lastSpectrumPeak}/255.`;
  }

  animationId = requestAnimationFrame(renderLoop);
}

async function toggleAudio() {
  if (running) {
    stopAudio();
    return;
  }

  startButton.disabled = true;
  micStatus.textContent = "requesting mic";

  try {
    await startAudio();
    running = true;
    sessionStartedAt = performance.now();
    startButton.classList.add("running");
    startButton.querySelector(".button-icon").textContent = "■";
    startButton.querySelector("span:last-child").textContent = "Stop";
    renderLoop();
  } catch (error) {
    console.error(error);
    stopAudio();
    micStatus.textContent = "audio blocked";
    bandBadge.textContent = "browser audio could not start";
  } finally {
    startButton.disabled = false;
  }
}

function drawIdle() {
  const width = canvas.width;
  const height = canvas.height;
  ctx.fillStyle = "#0b0f0e";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "rgba(242, 245, 239, 0.68)";
  ctx.font = "700 24px Inter, system-ui, sans-serif";
  ctx.fillText("Press Start to analyze ambient sound", 34, 62);
  ctx.fillStyle = "rgba(169, 178, 172, 0.5)";
  for (let i = 0; i < 36; i += 1) {
    const x = 34 + i * 32;
    const bar = 30 + Math.sin(i * 0.8) * 18 + (i % 5) * 6;
    ctx.fillRect(x, height - 50 - bar, 14, bar);
  }
}

startButton.addEventListener("click", toggleAudio);
[volumeSlider, responseSlider, warmthSlider, sensitivitySlider].forEach((control) => {
  control.addEventListener("input", updateStaticLabels);
});
modeSelect.addEventListener("change", () => {
  noiseProfile.textContent = modeSelect.value;
});
micSelect.addEventListener("change", async () => {
  if (!running) return;
  stopAudio();
  await toggleAudio();
});

updateStaticLabels();
updateSafetyDetail(0);
updateOriginLink();
refreshAudioInputs();
drawIdle();
updateProtocolWarning();
