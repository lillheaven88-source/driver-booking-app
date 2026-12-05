let audio: HTMLAudioElement | null = null;
let vibrateTimer: ReturnType<typeof setInterval> | null = null;

function getAudio() {
  audio ??= Object.assign(new Audio('/sounds/ring.wav'), { loop: true });
  return audio;
}

/** Browsers only allow sound after a user gesture: call this inside the "Go online" tap. */
export function unlockAudio() {
  const a = getAudio();
  a.muted = true;
  void a.play().then(() => {
    a.pause();
    a.currentTime = 0;
    a.muted = false;
  }).catch(() => undefined);
}

export function startRing() {
  const a = getAudio();
  a.muted = false;
  a.currentTime = 0;
  void a.play().catch(() => undefined);
  navigator.vibrate?.([400, 200, 400]);
  vibrateTimer ??= setInterval(() => navigator.vibrate?.([400, 200, 400]), 1500);
}

export function stopRing() {
  audio?.pause();
  if (vibrateTimer) clearInterval(vibrateTimer);
  vibrateTimer = null;
  navigator.vibrate?.(0);
}
