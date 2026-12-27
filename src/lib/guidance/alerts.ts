import type { SceneSnapshot, SceneWarning } from './types'

export class WarningGate {
  private spoken = new Map<string, { at: number; distance?: number; urgent: boolean }>()

  accept(warning: SceneWarning, now = Date.now()): boolean {
    const age = now - warning.observedAt
    if (!Number.isFinite(age) || age < -100 || age > 3_000) return false
    const urgent = warning.severity === 'urgent'
    const key = warning.kind + ':' + (warning.direction ?? warning.id)
    const previous = this.spoken.get(key)
    if (previous) {
      const closer = previous.distance !== undefined && warning.distanceMeters !== undefined &&
        warning.distanceMeters < previous.distance * 0.75
      const escalated = urgent && !previous.urgent
      if (!closer && !escalated && now - previous.at < (urgent ? 2_000 : 8_000)) return false
    }
    this.spoken.set(key, { at: now, distance: warning.distanceMeters, urgent })
    return true
  }

  reset() {
    this.spoken.clear()
  }
}

// Waytone has no active route narration. Its live sensor cues take precedence over answers.
export type SpeechTier = 'alignment' | 'answer' | 'tracking' | 'caution' | 'urgent'
const ranks: Record<SpeechTier, number> = { alignment: 0, answer: 1, tracking: 2, caution: 3, urgent: 4 }

export class SpeechPriority {
  private serial = 0
  private current?: { id: string; tier: SpeechTier; text: string }
  private pendingTracking?: string

  get warningActive() {
    return this.current?.tier === 'urgent' || this.current?.tier === 'caution'
  }

  begin(tier: SpeechTier, text: string): string | undefined {
    if (this.current && (ranks[tier] < ranks[this.current.tier] ||
        (this.current.tier === 'tracking' && tier === 'tracking'))) {
      if (tier === 'tracking') this.pendingTracking = text
      return
    }
    if (this.current?.tier === 'tracking') this.pendingTracking ??= this.current.text
    const id = 'guide-' + (++this.serial)
    this.current = { id, tier, text }
    if (tier === 'tracking') this.pendingTracking = undefined
    return id
  }

  owns(id?: string | null) {
    return !!id && this.current?.id === id
  }

  finish(id: string) {
    if (!this.owns(id)) return
    const pending = this.pendingTracking
    this.clear()
    return pending
  }

  clear() {
    this.current = undefined
    this.pendingTracking = undefined
  }
}

export type CameraIssue = 'tracking' | 'depth'
export const cameraMessages = {
  tracking: 'Camera tracking lost. Hold the phone steady and check that the lens is uncovered.',
  depth: 'Depth lost. Distance estimates and obstacle alerts are unavailable.',
  recovered: 'Camera tracking restored.',
  depthRecovered: 'Tracking and depth restored.',
  low: 'Raise the camera slightly.',
  high: 'Lower the camera slightly.',
  level: 'Camera level.',
}

// A brief wobble must not prompt somebody to continually correct their grip.
export class CameraMonitor {
  issue?: CameraIssue
  private stableSince?: number
  private firstFreshFrame?: number
  private aim: 'low' | 'high' | 'level' = 'level'
  private candidate?: 'low' | 'high' | 'level'
  private candidateSince = 0

  lose(issue: CameraIssue): string | undefined {
    this.stableSince = undefined
    this.firstFreshFrame = undefined
    if (issue === this.issue) return
    this.issue = issue
    this.resetAim()
    return cameraMessages[issue]
  }

  observe(snapshot: SceneSnapshot, expectsDepth: boolean, now = Date.now()) {
    const age = now - snapshot.observedAt
    if (!snapshot.trackingReady || !Number.isFinite(age) || age < -100 || age > 1200 || snapshot.depthState === 'stale') {
      return this.lose('tracking')
    }
    if (expectsDepth && (snapshot.depthState !== 'ready' || age > 1000)) return this.lose('depth')
    if (!this.issue) return
    // A repeated frame can arrive on several ticks without the camera actually recovering.
    this.stableSince ??= now
    this.firstFreshFrame ??= snapshot.observedAt
    if (now - this.stableSince < 750 || snapshot.observedAt - this.firstFreshFrame < 750) return
    this.issue = undefined
    this.stableSince = undefined
    this.firstFreshFrame = undefined
    return expectsDepth ? cameraMessages.depthRecovered : cameraMessages.recovered
  }

  align(pitch: number | undefined, now = Date.now()): string | undefined {
    if (this.issue === 'tracking' || pitch === undefined || !Number.isFinite(pitch)) {
      this.resetAim()
      return
    }
    const low = pitch < (this.aim === 'low' ? -25 : -35)
    const high = pitch > (this.aim === 'high' ? 15 : 25)
    const next = low ? 'low' : high ? 'high' : 'level'
    if (next !== this.candidate) {
      this.candidate = next
      this.candidateSince = now
    }
    if (this.aim === next || now - this.candidateSince < 900) return
    this.aim = next
    return cameraMessages[next]
  }

  resetAim() {
    this.aim = 'level'
    this.candidate = undefined
  }
}
