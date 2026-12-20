import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Mic, MicOff, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import UserSetupDialog from "@/components/UserSetupDialog";
import { useRoomRecording } from "@/hooks/useRoomRecording";
import { mapPost, uploadMedia } from "@/lib/api";
import { getCurrentUserId } from "@/lib/store";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import "./BackgroundRecorder.css";

const SITE = "background-recorder";
export default function BackgroundRecorder() {
  const [params, setParams] = useSearchParams();
  const page = Math.max(0, Number(params.get("page")) || 0);
  const [thought, setThought] = useState("");
  const [userId, setUserId] = useState(getCurrentUserId);
  const [setup, setSetup] = useState(false);
  const [listening, setListening] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const microphone = useRef<MediaStream | null>(null);
  const privateRecording = useRoomRecording();
  const [clipUrl, setClipUrl] = useState("");
  useEffect(() => {
    if (!privateRecording.clip) { setClipUrl(""); return; }
    const url = URL.createObjectURL(privateRecording.clip); setClipUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [privateRecording.clip]);
  const circle = useRef<HTMLButtonElement>(null);
  const cleanup = useRef<(() => void) | null>(null);
  const generation = useRef(0);
  const client = useQueryClient();
  const posts = useQuery({ queryKey: [SITE, page], queryFn: async () => {
    const { data, error } = await supabase.from("posts").select("id,user_id,title,description,media_url,media_type,media,category,likes,created_at,is_pinned,scheduled_at").eq("site", SITE).or(`scheduled_at.is.null,scheduled_at.lte.${new Date().toISOString()}`).order("created_at", { ascending: false }).order("id", { ascending: false }).range(page * 24, page * 24 + 23);
    if (error) throw error;
    return (data || []).map(mapPost);
  }, refetchInterval: 10_000 });
  useEffect(() => () => { generation.current++; cleanup.current?.(); }, []);
  const stop = () => { privateRecording.stop(); microphone.current = null; generation.current++; cleanup.current?.(); cleanup.current = null; setListening(false); circle.current?.style.setProperty("--room-level", "0"); };
  const enable = async () => {
    if (listening) { stop(); return; }
    const version = ++generation.current;
    setRequesting(true);
    let stream: MediaStream | undefined;
    let audio: AudioContext | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (version !== generation.current) { stream.getTracks().forEach(t => t.stop()); return; }
      microphone.current = stream;
      audio = new AudioContext();
      await audio.resume();
      const analyser = audio.createAnalyser(); analyser.fftSize = 256;
      audio.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      let frame = 0;
      cleanup.current = () => { cancelAnimationFrame(frame); stream?.getTracks().forEach(t => t.stop()); void audio?.close(); };
      const pulse = () => {
        analyser.getByteTimeDomainData(data);
        const level = Math.min(1, Math.sqrt(data.reduce((sum, n) => sum + ((n - 128) / 128) ** 2, 0) / data.length) * 5);
        circle.current?.style.setProperty("--room-level", String(level));
        frame = requestAnimationFrame(pulse);
      };
      frame = requestAnimationFrame(pulse); setListening(true);
    } catch { stream?.getTracks().forEach(t => t.stop()); void audio?.close(); toast.error("Microphone unavailable. You can still post thoughts."); }
    finally { setRequesting(false); }
  };
  const publish = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("posts").insert({ user_id: userId!, title: "", description: thought.trim(), site: SITE, likes: [] });
      if (error) throw error;
    },
    onSuccess: () => { setThought(""); setParams(p => { p.delete("page"); return p; }); void client.invalidateQueries({ queryKey: [SITE] }); },
    onError: () => toast.error("Thought not saved. Please try again."),
  });
  const publishRecording = useMutation({
    mutationFn: async () => {
      if (!privateRecording.clip || !userId) throw new Error("Recording or profile missing");
      const clip = privateRecording.clip;
      const ext = clip.type.includes("mp4") ? "m4a" : clip.type.includes("ogg") ? "ogg" : "webm";
      const url = await uploadMedia(new File([clip], `room-recording.${ext}`, { type: clip.type }));
      const { error } = await supabase.from("posts").insert({ user_id: userId, title: "Room recording", description: thought.trim() || "A moment from my room", site: SITE, media_url: url, media_type: "audio", likes: [] });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Recording published for everyone."); privateRecording.discard(); void client.invalidateQueries({ queryKey: [SITE] }); },
    onError: () => toast.error("Could not publish recording. Your private clip is still available."),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => { const { error } = await supabase.from("posts").delete().eq("id", id).eq("site", SITE); if (error) throw error; },
    onSuccess: () => { void client.invalidateQueries({ queryKey: [SITE] }); }, onError: () => toast.error("Could not delete this thought."),
  });
  return <div className="background-recorder-page">
    <header className="br-header"><Link to="/"><Button variant="ghost" size="sm"><ArrowLeft className="w-4 h-4 mr-2" />Home</Button></Link><span>BACKGROUND RECORDER</span><Link to="/docform"><Button variant="ghost" size="sm">DOCFORM</Button></Link></header>
    <main className="br-main">
      <div className="br-intro"><p>A LITTLE SPACE TO THINK</p><h1>Let your thoughts float.</h1><p>Quiet words. Shared skies.</p></div>
      <section className="br-clouds" aria-label="Shared floating thoughts" aria-live="polite">
        {posts.isLoading && <p>Gathering thoughts…</p>}
        {posts.isError && <Button variant="outline" onClick={() => posts.refetch()}>Retry loading thoughts</Button>}
        {posts.data?.length === 0 && <p className="br-empty">The sky is quiet. Leave the first thought.</p>}
        {posts.data?.map((post, i) => <article className="br-cloud" key={post.id} style={{ "--drift-delay": `${-i * 1.7}s`, "--cloud-tone": `${250 + (i % 4) * 18}` } as CSSProperties}>
          <p>{post.description}</p>{post.mediaType === "audio" && post.mediaUrl && <audio aria-label="Published room recording" controls preload="none" src={post.mediaUrl} className="max-w-full mt-3" />}<div><Link to={`/post/${post.id}`}>{post.userId}</Link><time dateTime={post.createdAt}>{new Date(post.createdAt).toLocaleDateString()}</time>{(userId === post.userId || userId === "PatriotAdmin") && <button aria-label="Delete thought" disabled={remove.isPending} onClick={() => { if (confirm("Delete this thought?")) remove.mutate(post.id); }}><Trash2 size={13} /></button>}</div>
        </article>)}
      </section>
      {(page > 0 || posts.data?.length === 24) && <div className="br-pages"><Button variant="ghost" disabled={!page} onClick={() => setParams(p => { p.set("page", String(page - 1)); return p; })}>Newer thoughts</Button><Button variant="ghost" disabled={posts.data?.length !== 24} onClick={() => setParams(p => { p.set("page", String(page + 1)); return p; })}>Older thoughts</Button></div>}
      <form className="br-composer" onSubmit={e => { e.preventDefault(); if (!userId) setSetup(true); else if (thought.trim()) publish.mutate(); }}>
        <input aria-label="Your thought" placeholder="Quietly type a thought…" maxLength={2000} value={thought} onChange={e => setThought(e.target.value)} /><Button type="submit" variant="ghost" size="icon" aria-label="Post thought" disabled={!thought.trim() || publish.isPending}><Send size={19} /></Button>
      </form>
      <div className="br-recorder"><div className="br-orbit"><span>words</span><span>room</span><span>thoughts</span></div><button ref={circle} className="br-circle" aria-label={listening ? "Stop room sound" : "Enable room sound"} disabled={requesting} onClick={enable}>{listening ? <Mic size={27} /> : <MicOff size={27} />}</button><h2>Background Recorder</h2><p>{requesting ? "Waiting for microphone permission…" : listening ? "Listening to the room · tap to stop" : "Tap to let the circle listen"}</p><small>Listening alone saves no audio. Thoughts are public.<br />Optional recordings stay private on this device until you choose to publish.</small>
      {listening && <Button className="mt-4" variant="outline" onClick={() => { if (privateRecording.recording) privateRecording.stop(); else if (microphone.current) { try { privateRecording.start(microphone.current); } catch { toast.error("Audio recording is not supported by this browser."); } } }}>{privateRecording.recording ? "Stop private recording" : "Record privately"}</Button>}
      {privateRecording.recording && <p role="status" className="mt-2">Recording privately · clips stop after 5 minutes</p>}
      {clipUrl && <section className="br-private" aria-label="Private recording"><p>Private recording · download to keep before leaving</p><audio aria-label="Private recording preview" src={clipUrl} controls /><div><a href={clipUrl} download="private-room-recording.webm">Download private audio</a><Button size="sm" variant="ghost" disabled={publishRecording.isPending} onClick={() => privateRecording.discard()}>Discard recording</Button><Button size="sm" variant="outline" disabled={publishRecording.isPending} onClick={() => { if (!userId) { setSetup(true); return; } if (confirm("Publish this audio publicly? Everyone will be able to listen and download it.")) publishRecording.mutate(); }}>Publish recording publicly</Button></div></section>}</div>
    </main><UserSetupDialog open={setup} onComplete={id => { setUserId(id); setSetup(false); }} />
  </div>;
}
