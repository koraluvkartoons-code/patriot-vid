import { useCallback, useEffect, useRef, useState } from "react";

// Private recordings never leave the browser until the user explicitly publishes.
export function useRoomRecording() {
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const live = useRef(true);
  const [recording, setRecording] = useState(false);
  const [clip, setClip] = useState<Blob | null>(null);
  const stop = useCallback(() => { if (timer.current) clearTimeout(timer.current); if (recorder.current?.state === "recording") recorder.current.stop(); }, []);
  useEffect(() => { live.current = true; return () => { live.current = false; stop(); }; }, [stop]);
  const start = (stream: MediaStream) => {
    if (recorder.current?.state === "recording") return;
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(stream);
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => { if (timer.current) clearTimeout(timer.current); if (live.current) { setClip(new Blob(chunks, { type: rec.mimeType || "audio/webm" })); setRecording(false); } };
    rec.start(1000); recorder.current = rec; setRecording(true); setClip(null);
    // Bound browser memory; each private clip can be kept and a new one started.
    timer.current = setTimeout(stop, 5 * 60 * 1000);
  };
  return { recording, clip, start, stop, discard: () => setClip(null) };
}
