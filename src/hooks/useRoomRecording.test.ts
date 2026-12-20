import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { useRoomRecording } from "./useRoomRecording";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
describe("private room recording", () => {
  it("only records after start and keeps the resulting clip in the browser", () => {
    const instances: any[] = [];
    class Recorder {
      state = "inactive"; mimeType = "audio/webm"; ondataavailable: any; onstop: any;
      constructor(public stream: MediaStream) { instances.push(this); }
      start() { this.state = "recording"; }
      stop() { this.state = "inactive"; this.ondataavailable({ data: new Blob(["private sound"]) }); this.onstop(); }
    }
    vi.stubGlobal("MediaRecorder", Recorder);
    const { result, unmount } = renderHook(() => useRoomRecording());
    expect(instances).toHaveLength(0);
    act(() => result.current.start({} as MediaStream));
    expect(result.current.recording).toBe(true);
    act(() => result.current.stop());
    expect(result.current.recording).toBe(false);
    expect(result.current.clip?.size).toBeGreaterThan(0);
    act(() => result.current.discard());
    expect(result.current.clip).toBeNull();
    unmount();
  });
});
