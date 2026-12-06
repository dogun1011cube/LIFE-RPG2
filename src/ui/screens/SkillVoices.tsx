import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  clipsVersion,
  customClip,
  deleteClip,
  MAX_CLIP_MS,
  MAX_RECORD_MS,
  previewClip,
  recordingSupported,
  saveClip,
  setClipCaption,
  startRecording,
  subscribeClips,
  type ClipInfo,
  type Recording,
} from '../../audio/customVoice';
import { WITCH, WITCH_FORMS, type CharacterDef } from '../../data/characters';
import { hasWitch } from '../../game/evolution';
import { act, useGame } from '../../store/store';
import { Btn, Win } from '../components';
import { confirmDialog } from '../uiStore';

const MARVEL: CharacterDef[] = [WITCH, ...WITCH_FORMS];
type Skill = CharacterDef['skills'][number];

const sec = (ms: number) => `${(ms / 1000).toFixed(1)}초`;

function toast(kind: 'save' | 'warn', title: string, text: string) {
  act((_, c) => c.events.push({ type: 'toast', kind, title, text }));
}

/**
 * Settings → 스킬 음성 직접 넣기: for every Marvel skill, record a line with the microphone or pick an
 * audio file. It plays instead of the machine voice and the skill's scene is timed to it.
 */
export function SkillVoices() {
  const s = useGame();
  useSyncExternalStore(subscribeClips, clipsVersion);
  const [rec, setRec] = useState<{ skillId: string; ms: number; handle?: Recording } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [err, setErr] = useState<{ skillId: string; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const fileFor = useRef<{ skillId: string; label: string } | null>(null);
  const recRef = useRef(rec);
  recRef.current = rec;
  const canRecord = recordingSupported();

  // leaving Settings mid-recording throws the recording away and frees the microphone
  useEffect(() => () => recRef.current?.handle?.cancel(), []);

  const store = async (skillId: string, label: string, blob: Blob, source: ClipInfo['source'], name: string) => {
    setBusy(skillId);
    setErr(null);
    try {
      const c = await saveClip(skillId, blob, source, name);
      toast('save', '음성 저장', `${label}: ${source === 'record' ? '내 녹음' : name} (${sec(c.ms)})${c.cut ? ` · ${MAX_CLIP_MS / 1000}초까지만 재생돼요` : ''}`);
    } catch (e) {
      setErr({ skillId, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const record = async (skillId: string, label: string) => {
    if (rec) return;
    setErr(null);
    setRec({ skillId, ms: 0 });
    try {
      const handle = await startRecording(
        (ms) => setRec((r) => (r && r.skillId === skillId ? { ...r, ms } : r)),
        (blob) => {
          setRec(null);
          void store(skillId, label, blob, 'record', '녹음');
        },
      );
      setRec((r) => (r && r.skillId === skillId ? { ...r, handle } : r));
    } catch (e) {
      setRec(null);
      setErr({ skillId, text: (e as Error).message });
    }
  };

  const listen = async (skillId: string) => {
    setPlaying(skillId);
    try {
      await previewClip(skillId);
    } catch (e) {
      setErr({ skillId, text: (e as Error).message });
    } finally {
      setPlaying((p) => (p === skillId ? null : p));
    }
  };

  const remove = async (skillId: string, label: string) => {
    const ok = await confirmDialog({ title: '음성 삭제', text: `${label}에 넣은 음성을 지울까요?\n지우면 이 스킬은 다시 기계 음성으로 대사를 읽어요.`, ok: '삭제', danger: true });
    if (!ok) return;
    try {
      await deleteClip(skillId);
    } catch (e) {
      setErr({ skillId, text: (e as Error).message });
    }
  };

  const total = MARVEL.reduce((n, ch) => n + ch.skills.filter((sk) => customClip(sk.id)).length, 0);

  return (
    <Win title="SKILL VOICES" sub="스킬 음성 직접 넣기" color="purple" className="voice-win">
      <p className="small muted" style={{ margin: '0 0 6px' }}>
        스킬마다 <b>녹음</b>하거나 <b>음성 파일</b>(mp3 · m4a · wav · ogg 등)을 넣으면, 그 스킬을 쓸 때 기계 음성 대신 그 음성이 나오고 스킬 연출 길이도 음성 길이에 맞춰져요. 앞뒤의 조용한 부분은 자동으로 잘라 내고, 작게 녹음된
        소리는 키워 줘요. 한 스킬에 최대 {MAX_CLIP_MS / 1000}초.
      </p>
      <p className="tiny dim" style={{ margin: '0 0 8px' }}>
        음성은 이 기기의 브라우저에만 저장돼요. 세이브 파일·클라우드 저장에는 들어가지 않으니, 다른 기기에서는 다시 넣어야 해요. 직접 녹음한 목소리처럼 쓸 권리가 있는 음성만 넣어 주세요.
      </p>
      {!hasWitch(s) && <p className="small" style={{ margin: '0 0 8px', color: 'var(--gold)' }}>스칼렛 위치를 얻으면 전투에서 들을 수 있어요. 미리 넣어 둘 수도 있어요.</p>}
      {!s.settings.voice && <p className="small" style={{ margin: '0 0 8px', color: 'var(--red)' }}>위 「스킬 대사 음성」이 꺼져 있어서 지금은 전투에서 재생되지 않아요.</p>}
      <label className="toggle-row" title="녹음이나 파일을 넣지 않은 스킬의 대사를 기기의 음성 합성으로 읽을지 정해요. 끄면 그런 스킬은 자막만 나와요.">
        <span>음성을 넣지 않은 스킬은 기계 음성으로 읽기</span>
        <input type="checkbox" checked={s.settings.voiceTts} onChange={(e) => act((d) => void (d.settings.voiceTts = e.target.checked))} />
      </label>
      {!canRecord && <p className="tiny" style={{ margin: '0 0 6px', color: 'var(--gold)' }}>이 브라우저는 녹음을 지원하지 않아요. 음성 파일로 넣어 주세요.</p>}
      <div className="tiny muted" style={{ marginBottom: 4 }}>
        넣은 음성 {total} / {MARVEL.reduce((n, ch) => n + ch.skills.length, 0)}
      </div>
      <div className="voice-chars">
        {MARVEL.map((ch, i) => {
          const n = ch.skills.filter((sk) => customClip(sk.id)).length;
          return (
            <details key={ch.id} className="voice-char" open={i === 0}>
              <summary>
                <span style={{ color: ch.color }}>■</span> {ch.name}
                <span className="tiny muted"> · {n}/4</span>
              </summary>
              <div className="voice-rows">
                {ch.skills.map((sk) => (
                  <VoiceRow
                    key={sk.id}
                    ch={ch}
                    sk={sk}
                    clip={customClip(sk.id)}
                    recMs={rec?.skillId === sk.id ? rec.ms : undefined}
                    recording={!!rec}
                    canRecord={canRecord}
                    busy={busy === sk.id}
                    playing={playing === sk.id}
                    err={err?.skillId === sk.id ? err.text : undefined}
                    onRecord={() => void record(sk.id, `${ch.name} ${sk.key}`)}
                    onStop={() => rec?.handle?.stop()}
                    onFile={() => {
                      fileFor.current = { skillId: sk.id, label: `${ch.name} ${sk.key}` };
                      fileRef.current?.click();
                    }}
                    onListen={() => void listen(sk.id)}
                    onDelete={() => void remove(sk.id, `${ch.name} ${sk.key} · ${sk.name}`)}
                  />
                ))}
              </div>
            </details>
          );
        })}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.oga,.opus,.webm,.flac"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          const to = fileFor.current;
          e.target.value = '';
          if (f && to) void store(to.skillId, to.label, f, 'file', f.name);
        }}
      />
    </Win>
  );
}

function VoiceRow(props: {
  ch: CharacterDef;
  sk: Skill;
  clip?: ClipInfo;
  recMs?: number;
  recording: boolean;
  canRecord: boolean;
  busy: boolean;
  playing: boolean;
  err?: string;
  onRecord: () => void;
  onStop: () => void;
  onFile: () => void;
  onListen: () => void;
  onDelete: () => void;
}) {
  const { sk, clip, recMs, busy } = props;
  const [caption, setCaption] = useState(clip?.caption ?? '');
  useEffect(() => setCaption(clip?.caption ?? ''), [clip?.caption, clip?.savedAt]);
  const isRec = recMs !== undefined;
  return (
    <div className={`voice-row${clip ? ' has' : ''}${isRec ? ' recording' : ''}`} data-skill={sk.id}>
      <div className="row" style={{ gap: 6, alignItems: 'baseline' }}>
        <span className="voice-key" style={{ borderColor: props.ch.color }}>
          {sk.key}
        </span>
        <b className="small">{sk.name}</b>
        <span className="grow" />
        <span className="tiny voice-status">
          {isRec ? `● 녹음 중 ${sec(recMs)} / ${MAX_RECORD_MS / 1000}초` : busy ? '저장 중…' : clip ? `${clip.source === 'record' ? '내 녹음' : `파일 · ${clip.name}`} · ${sec(clip.ms)}` : '기계 음성'}
        </span>
      </div>
      {sk.line && <div className="tiny dim voice-line">“{sk.line}”</div>}
      <div className="row wrap" style={{ gap: 4, marginTop: 4 }}>
        {isRec ? (
          <Btn size="sm" variant="red" onClick={props.onStop} disabled={recMs < 300}>
            ■ 정지
          </Btn>
        ) : (
          <Btn size="sm" variant="red" onClick={props.onRecord} disabled={!props.canRecord || props.recording || busy} title={props.canRecord ? '마이크로 대사를 녹음해요 (처음 한 번은 마이크 권한을 물어봐요)' : '이 브라우저는 녹음을 지원하지 않아요'}>
            ● 녹음
          </Btn>
        )}
        <Btn size="sm" variant="ghost" onClick={props.onFile} disabled={props.recording || busy}>
          파일 넣기
        </Btn>
        {clip && (
          <>
            <Btn size="sm" variant="green" onClick={props.onListen} disabled={props.recording || busy || props.playing} sfx={null}>
              {props.playing ? '재생 중…' : '▶ 듣기'}
            </Btn>
            <Btn size="sm" variant="ghost" onClick={props.onDelete} disabled={props.recording || busy}>
              삭제
            </Btn>
          </>
        )}
      </div>
      {clip?.cut && <div className="tiny" style={{ color: 'var(--gold)', marginTop: 3 }}>{MAX_CLIP_MS / 1000}초가 넘어서 앞 {MAX_CLIP_MS / 1000}초만 재생돼요.</div>}
      {clip && (
        <input
          className="input voice-caption"
          maxLength={120}
          value={caption}
          placeholder={`자막 (비우면 원래 대사: ${sk.line ?? sk.name})`}
          onChange={(e) => setCaption(e.target.value)}
          onBlur={() => {
            if ((clip.caption ?? '') !== caption.trim()) void setClipCaption(sk.id, caption);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            e.stopPropagation();
          }}
        />
      )}
      {props.err && <div className="tiny voice-err">{props.err}</div>}
    </div>
  );
}
