// SPDX-License-Identifier: GPL-3.0-only
// SYNC-3: moves a hidden, muted <video> to the switch position and waits until its frame is
// really there, so the visible angle can stay on screen until the new one is ready.

const SEEK_TIMEOUT_MS = 1500;
const FRAME_TIMEOUT_MS = 300;
/** Measured median switch time; a playing angle is seeked this far ahead (× speed). */
const SWITCH_LEAD_SEC = 0.08;

export interface PrepareAngleOptions {
  timeSec: number;
  playing: boolean;
  rate: number;
}

const within = (work: Promise<unknown>, ms: number): Promise<boolean> =>
  new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve(false);
    }, ms);
    void work.then(() => {
      clearTimeout(timer);
      resolve(true);
    });
  });

/** False when the angle did not get there in time; the caller then switches without preparing. */
export async function prepareAngle(
  video: HTMLVideoElement,
  { timeSec, playing, rate }: PrepareAngleOptions,
): Promise<boolean> {
  const seeked = new Promise<void>((resolve) => {
    video.addEventListener(
      'seeked',
      () => {
        resolve();
      },
      { once: true },
    );
  });
  const frame = new Promise<void>((resolve) => {
    void seeked.then(() => {
      video.requestVideoFrameCallback(() => {
        resolve();
      });
    });
  });
  video.playbackRate = rate;
  video.currentTime = timeSec + (playing ? SWITCH_LEAD_SEC * rate : 0);
  if (!(await within(seeked, SEEK_TIMEOUT_MS))) return false;
  if (playing) {
    try {
      await video.play();
    } catch {
      return false;
    }
  }
  // A paused video may have presented its frame before the callback was registered: not an error.
  await within(frame, FRAME_TIMEOUT_MS);
  return true;
}
