export const BACKGROUND_MUSIC = {
  'music-focus': {
    name: { pt: 'Foco Suave', en: 'Soft Focus', es: 'Enfoque Suave' },
    bpm: 80,
    chords: [[48, 55, 59, 64], [45, 52, 55, 60], [41, 48, 52, 57], [43, 50, 57, 59]],
    pattern: [0, 2, 1, 3, 2, 1, 3, 1],
    instrument: 'sine',
  },
  'music-motion': {
    name: { pt: 'Em Movimento', en: 'In Motion', es: 'En Movimiento' },
    bpm: 120,
    chords: [[50, 57, 60, 65], [46, 53, 57, 62], [53, 60, 64, 69], [48, 55, 58, 64]],
    pattern: [0, 0, 2, 1, 0, 3, 2, 1],
    instrument: 'triangle',
  },
  'music-horizon': {
    name: { pt: 'Horizonte', en: 'Horizon', es: 'Horizonte' },
    bpm: 64,
    chords: [[45, 52, 60, 64], [41, 48, 57, 60], [48, 55, 64, 67], [43, 50, 59, 62]],
    pattern: [0, 1, 3, 2],
    instrument: 'sine',
  },
} as const;

export type BackgroundMusicId = keyof typeof BACKGROUND_MUSIC;
export const BACKGROUND_MUSIC_IDS = Object.keys(BACKGROUND_MUSIC) as BackgroundMusicId[];

export function isBackgroundMusic(id: string): id is BackgroundMusicId {
  return Object.prototype.hasOwnProperty.call(BACKGROUND_MUSIC, id);
}

export function backgroundMusicDuration(id: BackgroundMusicId): number {
  // Eight bars at four beats per bar, followed by the final note's release.
  return (32 * 60) / BACKGROUND_MUSIC[id].bpm + 0.4;
}

export function scheduleBackgroundMusic(
  ctx: OfflineAudioContext,
  destination: AudioNode,
  id: BackgroundMusicId,
): void {
  const { bpm, chords, pattern, instrument } = BACKGROUND_MUSIC[id];
  const beat = 60 / bpm;

  const scheduleNote = (midi: number, start: number, duration: number, volume: number, pan: number) => {
    const oscillator = ctx.createOscillator();
    const envelope = ctx.createGain();
    const panner = ctx.createStereoPanner();
    oscillator.type = instrument;
    oscillator.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    panner.pan.value = pan;
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(volume, start + Math.min(0.08, duration / 4));
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(envelope).connect(panner).connect(destination);
    oscillator.start(start);
    oscillator.stop(start + duration);
  };

  for (let bar = 0; bar < 8; bar++) {
    const chord = chords[bar % chords.length];
    const start = bar * 4 * beat;
    scheduleNote(chord[0] - 12, start, beat * 3.8, 0.13, 0);
    pattern.forEach((note, index) => {
      const step = (4 * beat) / pattern.length;
      scheduleNote(
        chord[note] + 12,
        start + index * step,
        Math.min(step * 1.8, step + 0.35),
        index % 2 === 0 ? 0.16 : 0.10,
        index % 2 === 0 ? -0.24 : 0.24,
      );
    });
  }
}
