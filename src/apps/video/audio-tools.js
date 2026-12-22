// Sound tools for Enterprise Video clips.
import { makeClip, findGap } from './sequence.js';
import { toast } from '../../core/ui.js';

/** Put a video clip's sound on its own audio clip (on a free audio track), so it can be moved, cut and mixed on its own. */
export function detachAudio(E, c) {
  if (c?.type !== 'video' || !c.assetId) return;
  let made = null;
  E.edit('Detach audio', (s) => {
    const cl = s.clips.find((x) => x.id === c.id); if (!cl) return;
    let tr = s.tracks.find((t) => t.kind === 'audio' && !t.locked && findGap(s, t.id, cl.start, cl.dur) <= cl.start + 1e-6);
    if (!tr) { const n = s.tracks.filter((t) => t.kind === 'audio').length + 1; tr = { id: 'a' + Math.random().toString(36).slice(2, 9), kind: 'audio', name: 'Audio ' + n }; s.tracks.push(tr); }
    const name = (E.ctx.project.assets.get(cl.assetId)?.name || 'Clip').replace(/\.[^.]+$/, '') + ' (sound)';
    made = makeClip('audio', { name, assetId: cl.assetId, track: tr.id, start: cl.start, dur: cl.dur, in: cl.in || 0, speed: cl.speed || 1, volume: cl.volume ?? 1, fadeIn: cl.fadeIn || 0, fadeOut: cl.fadeOut || 0, fromVideo: true,
      keyframes: cl.keyframes?.volume ? { volume: JSON.parse(JSON.stringify(cl.keyframes.volume)) } : {} });
    s.clips.push(made); cl.muted = true; s.selection = [made.id];
  });
  if (made) toast('The sound is now its own clip on an audio track. The video clip is muted.', { kind: 'ok' });
}
