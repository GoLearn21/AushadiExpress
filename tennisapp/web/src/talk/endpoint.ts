/** Decides, from loudness alone, when someone has started and finished speaking. */
export type Heard = "waiting" | "speaking" | "finished" | "nothing";

export type EndpointOptions = {
  frameMs: number;
  /** Quiet that means "finished". Short for a yes or no, longer for an open question. */
  endMs: number;
  giveUpMs: number;
  maxMs: number;
};

const MIN_SPEECH_MS = 160;
/** The first moments, while the chime sounds, are taken as the room: a fan, a road, a court. */
const LEARN_MS = 250;
/** If someone talks straight away, don't mistake them for the room. */
const LOUDEST_ROOM = 0.03;

export class Endpointer {
  private floor = LOUDEST_ROOM;
  private elapsed = 0;
  private spoken = 0;
  private quiet = 0;
  private started = false;
  constructor(private readonly o: EndpointOptions) {}

  push(level: number): Heard {
    const { frameMs } = this.o;
    this.elapsed += frameMs;
    if (this.elapsed <= LEARN_MS) this.floor = Math.min(this.floor, level);
    const loud = level > Math.max(0.01, this.floor * 2.5);
    // Then followed quickly downwards and slowly upwards. Speech dips between syllables and pulls it
    // back down; a steady roar does not, so in the end it counts as the room.
    this.floor += (level - this.floor) * (level < this.floor ? 0.3 : loud ? 0.01 : 0.05);

    if (loud) { this.spoken += frameMs; this.quiet = 0; }
    else { this.quiet += frameMs; if (!this.started && this.quiet > 200) this.spoken = 0; }
    if (this.spoken >= MIN_SPEECH_MS) this.started = true;

    if (this.started && (this.quiet >= this.o.endMs || this.elapsed >= this.o.maxMs)) return "finished";
    if (!this.started && this.elapsed >= this.o.giveUpMs) return "nothing";
    return this.started ? "speaking" : "waiting";
  }
}
