// Sleep timer: pause after N minutes, or when playback leaves the current
// section. Pure so the rules are testable; App wires it to the player.

export type SleepMode =
  | { kind: "minutes"; endsAt: number; minutes: number }
  | { kind: "section"; section: number }
  | null;

export function startMinutes(minutes: number, now: number): SleepMode {
  return { kind: "minutes", endsAt: now + minutes * 60_000, minutes };
}

export function startSection(section: number): SleepMode {
  return { kind: "section", section };
}

/** True when the timer has run out and playback should pause. */
export function shouldSleep(mode: SleepMode, now: number, currentSection: number): boolean {
  if (!mode) return false;
  if (mode.kind === "minutes") return now >= mode.endsAt;
  return currentSection > mode.section;
}

/** Seconds left on a minutes timer (null for section mode or no timer). */
export function sleepRemaining(mode: SleepMode, now: number): number | null {
  if (!mode || mode.kind !== "minutes") return null;
  return Math.max(0, Math.round((mode.endsAt - now) / 1000));
}
