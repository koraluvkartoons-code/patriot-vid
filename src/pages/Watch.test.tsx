import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import Watch from "./Watch";

const state = vi.hoisted(() => ({ rooms: [] as any[] }));
vi.mock("@/components/LiveChat", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({ fetchProfiles: async () => ({}) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "test", title: "Test stream", status: "live", room_name: "test", host_user_id: "host" } }) }) }) }),
  functions: { invoke: async () => ({ data: { token: "test", url: "wss://test.invalid" } }) },
  channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel: vi.fn(),
} }));
vi.mock("livekit-client", () => ({
  Track: { Kind: { Audio: "audio", Video: "video" }, Source: { ScreenShare: "screen", Camera: "camera" } },
  RoomEvent: { TrackSubscribed: "sub", TrackUnsubscribed: "unsub", Reconnecting: "reconnecting", Reconnected: "reconnected", Disconnected: "disconnected", AudioPlaybackStatusChanged: "audio" },
  Room: class {
    events: Record<string, Function> = {}; canPlaybackAudio = false; tracks: any[] = [];
    constructor() { state.rooms.push(this); }
    on(event: string, fn: Function) { this.events[event] = fn; }
    async connect() {
      for (const [kind, source, sid] of [["video", "screen", "screen"], ["video", "camera", "cam"], ["audio", "mic", "mic"], ["audio", "screenAudio", "screen-audio"]]) {
        const track = { kind, sid, attach: vi.fn((el?: HTMLMediaElement) => { const target = el || document.createElement("audio"); target.dataset.track = sid; return target; }), detach: () => [] };
        this.tracks.push(track); this.events.sub(track, { source });
      }
    }
    async startAudio() { this.canPlaybackAudio = true; }
    disconnect = vi.fn();
  },
}));

describe("live viewer", () => {
  beforeEach(() => { cleanup(); state.rooms.length = 0; vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(); });
  it("attaches early-arriving camera and screen tracks, preserves both audio tracks, and reattaches after layout changes", async () => {
    const view = render(<MemoryRouter initialEntries={["/watch/test"]}><Routes><Route path="/watch/:streamId" element={<Watch />} /></Routes></MemoryRouter>);
    await screen.findByText("Connected");
    await waitFor(() => expect(view.container.querySelector('video[data-track="screen"]')).not.toBeNull());
    expect(view.container.querySelector('video[data-track="cam"]')).not.toBeNull();
    expect(view.container.querySelectorAll("audio")).toHaveLength(2);
    fireEvent.change(screen.getByRole("slider", { name: "Volume" }), { target: { value: "0.35" } });
    for (const audio of view.container.querySelectorAll("audio")) expect(audio.volume).toBe(0.35);
    fireEvent.click(screen.getByRole("button", { name: /^Side$/ }));
    await waitFor(() => expect(view.container.querySelector('video[data-track="screen"]')).not.toBeNull());
    expect(view.container.querySelector('video[data-track="cam"]')).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Enable stream audio" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Enable stream audio" })).toBeNull());
    view.unmount(); expect(state.rooms[0].disconnect).toHaveBeenCalled();
  });
});
