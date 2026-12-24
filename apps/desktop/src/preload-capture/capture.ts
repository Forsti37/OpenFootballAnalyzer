// SPDX-License-Identifier: GPL-3.0-only
// M5 SRC-5: runs in the hidden capture window only. Everything lives in this preload (isolated
// world); the page itself is empty and exposes nothing. Main decides which window is captured.
import { ipcRenderer } from 'electron';

/** Fixed output size: a resize or a later fullscreen must not change the encoded resolution. */
const WIDTH = 1920;
const HEIGHT = 1080;
const MIME_VIDEO = 'video/x-matroska;codecs=avc1';
const MIME_AUDIO = 'video/x-matroska;codecs=avc1,opus';
/** At most this much is lost if the app dies. */
const TIMESLICE_MS = 500;
/** Without new frames the last one is repeated so sound and timeline keep running. */
const REPEAT_AFTER_MS = 250;
const STALLED_AFTER_MS = 3000;

// Not in TypeScript's DOM lib yet (Chromium "breakout box").
interface FrameReader {
  read(): Promise<{ value?: VideoFrame; done: boolean }>;
}
interface FrameWriter {
  write(frame: VideoFrame): Promise<void>;
}
type TrackProcessor = new (init: { track: MediaStreamTrack }) => {
  readable: { getReader(): FrameReader };
};
type TrackGenerator = new (init: { kind: 'video' }) => MediaStreamTrack & {
  writable: { getWriter(): FrameWriter };
};
const breakout = globalThis as unknown as {
  MediaStreamTrackProcessor: TrackProcessor;
  MediaStreamTrackGenerator: TrackGenerator;
};

let recorder: MediaRecorder | null = null;
/** Chunks are converted asynchronously; this keeps their order. */
let sending: Promise<void> = Promise.resolve();
let ended = false;
let broken = false;

function end(reason: 'closed' | 'failed'): void {
  if (ended) return;
  ended = true;
  ipcRenderer.send('capture:ended', reason);
}

/** Letterboxes every captured frame onto the fixed canvas and returns the resulting track. */
function fixedSizeTrack(source: MediaStreamTrack): MediaStreamTrack {
  const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('no canvas');
  const generator = new breakout.MediaStreamTrackGenerator({ kind: 'video' });
  const writer = generator.writable.getWriter();
  const reader = new breakout.MediaStreamTrackProcessor({ track: source }).readable.getReader();
  let lastFrame = performance.now();
  let lastEmit = 0;
  let stalled = false;

  const emit = (): void => {
    lastEmit = performance.now();
    const frame = new VideoFrame(canvas, { timestamp: Math.round(lastEmit * 1000) });
    writer.write(frame).catch(() => {
      frame.close();
    });
  };
  const setStalled = (next: boolean): void => {
    if (stalled === next) return;
    stalled = next;
    ipcRenderer.send('capture:stalled', next);
  };
  const pump = async (): Promise<void> => {
    for (;;) {
      const { value: frame, done } = await reader.read();
      if (done || !frame) return;
      const scale = Math.min(WIDTH / frame.displayWidth, HEIGHT / frame.displayHeight);
      const width = frame.displayWidth * scale;
      const height = frame.displayHeight * scale;
      context.fillStyle = '#000';
      context.fillRect(0, 0, WIDTH, HEIGHT);
      context.drawImage(frame, (WIDTH - width) / 2, (HEIGHT - height) / 2, width, height);
      frame.close();
      lastFrame = performance.now();
      setStalled(false);
      emit();
    }
  };
  const repeat = setInterval(() => {
    const now = performance.now();
    if (now - lastFrame > STALLED_AFTER_MS) setStalled(true);
    if (now - lastEmit > REPEAT_AFTER_MS) emit();
  }, 100);
  void pump()
    .then(() => {
      end('closed');
    })
    .catch(() => {
      end('failed');
    })
    .finally(() => {
      clearInterval(repeat);
    });
  return generator;
}

async function open(fps: number, audio: boolean): Promise<void> {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: {
      frameRate: { ideal: fps, max: fps },
      width: { max: WIDTH },
      height: { max: HEIGHT },
    },
    // Speech processing would pump the crowd noise and duck the commentary.
    audio: audio
      ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      : false,
  });
  const video = stream.getVideoTracks()[0];
  if (!video) throw new Error('no video track');
  video.addEventListener('ended', () => {
    end('closed');
  });
  const sound = stream.getAudioTracks();
  const options = {
    mimeType: sound.length > 0 ? MIME_AUDIO : MIME_VIDEO,
    videoBitsPerSecond: fps === 60 ? 12_000_000 : 8_000_000,
    audioBitsPerSecond: 160_000,
    // Matches the 2 s HLS segments, which can only be cut at a keyframe.
    videoKeyFrameIntervalDuration: 2000,
  };
  recorder = new MediaRecorder(new MediaStream([fixedSizeTrack(video), ...sound]), options);
  recorder.addEventListener('dataavailable', (event) => {
    sending = sending
      .then(async () => {
        // A missing chunk would corrupt everything after it.
        if (event.data.size === 0 || broken) return;
        ipcRenderer.send('capture:chunk', new Uint8Array(await event.data.arrayBuffer()));
      })
      .catch(() => {
        broken = true;
        end('failed');
      });
  });
  recorder.addEventListener('error', () => {
    end('failed');
  });
  ipcRenderer.send('capture:ready', { width: WIDTH, height: HEIGHT, audio: sound.length > 0 });
}

ipcRenderer.on('capture:open', (_event, request: { fps: number; audio: boolean }) => {
  open(request.fps, request.audio).catch(() => {
    ipcRenderer.send('capture:error');
  });
});

ipcRenderer.on('capture:record', () => {
  try {
    recorder?.start(TIMESLICE_MS);
  } catch {
    end('failed');
  }
});

ipcRenderer.on('capture:stop', () => {
  const flushed = (): void => {
    void sending.finally(() => {
      ipcRenderer.send('capture:stopped');
    });
  };
  if (!recorder || recorder.state === 'inactive') {
    flushed();
    return;
  }
  // `stop` fires after the last `dataavailable`.
  recorder.addEventListener('stop', flushed, { once: true });
  recorder.stop();
});
