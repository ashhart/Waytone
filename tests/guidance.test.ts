import { describe, expect, test } from 'bun:test'
import { CameraMonitor, SpeechPriority, WarningGate, cameraMessages } from '../src/lib/guidance/alerts'
import { parseIntent } from '../src/lib/guidance/intents'
import { answerAhead, answerDistance, answerQuestion, answerSeats, objectPhrase, validatedGeneratedAnswer } from '../src/lib/guidance/scene'
import { mergeVisionEvidence, visionPrompt } from '../src/lib/guidance/vision'
import { createDefaultManifest } from '../modules/tensorfold-engine/src/manifest'
import type { SceneObject, SceneSnapshot, SceneWarning } from '../src/lib/guidance/types'

const lamppost: SceneObject = {
  id: 'track-7', label: 'lamppost', confidence: 0.88, direction: 'right', distanceMeters: 1.3, stepEstimate: 2, evidence: ['detector', 'depth'],
}
const snapshot: SceneSnapshot = {
  observedAt: Date.now(), sequence: 4, trackingReady: true, depthState: 'ready', validDepthFraction: 0.8,
  cameraOrientation: 'calibrated-forward', objects: [lamppost], freeSeats: [], recognizedText: [], notes: [],
}

describe('on-device model and depth integration', () => {
  test('uses the pinned file list with a mobile AbortSignal and no metadata downloads', async () => {
    const signal = { aborted: false } as AbortSignal
    const manifest = await createDefaultManifest(signal)
    expect(manifest.files.reduce((sum, file) => sum + file.size, 0)).toBe(1_749_077_616)
    expect(manifest.files.every(file => file.url.includes(manifest.revision) && /^[a-f0-9]{64}$/.test(file.sha256))).toBe(true)
    await expect(createDefaultManifest({ aborted: true } as AbortSignal)).rejects.toMatchObject({ name: 'AbortError' })
  })

  test('only measures the centre from fresh tracked depth, independently of model labels', () => {
    expect(parseIntent('How far ahead?')).toEqual({ kind: 'distance' })
    const scene = { ...snapshot, observedAt: Date.now(), centerDepthMeters: 1.56 }
    expect(answerDistance(scene)).toContain('1.6 metres')
    for (const change of [
      { depthState: 'unavailable' as const }, { depthState: 'stale' as const }, { trackingReady: false },
      { observedAt: Date.now() - 1200 }, { observedAt: Date.now() + 10_000 }, { observedAt: NaN },
      { centerDepthMeters: undefined }, { centerDepthMeters: Infinity }, { centerDepthMeters: -1 },
    ]) expect(answerDistance({ ...scene, ...change })).not.toContain('metre')
  })

  test('handles the real one-word model responses without guessing position or range', () => {
    expect(visionPrompt()).not.toMatch(/chair|lamppost|house/)
    for (const raw of [' house', ' house.']) {
      const scene = mergeVisionEvidence(raw, { ...snapshot, objects: [] })
      expect(answerAhead(scene)).toBe('I may be seeing a house.')
      expect(scene.objects[0]?.distanceMeters).toBeUndefined()
      expect(scene.freeSeats).toHaveLength(0)
    }
    for (const raw of ['unknown', 'clear', 'walk', 'safe', 'none']) {
      expect(mergeVisionEvidence(raw, snapshot).objects).toBe(snapshot.objects)
    }
  })

  test('does not assign a measurement to competing labels or infer occupancy from an obstacle', () => {
    const obstacle = { ...lamppost, label: 'obstacle' }
    const scene = { ...snapshot, objects: [obstacle] }
    const result = mergeVisionEvidence('chair | right\nplant | right', scene)
    expect(result.objects[0]).toEqual(obstacle)
    expect(result.objects.slice(1).every(item => item.distanceMeters === undefined)).toBe(true)
    expect(mergeVisionEvidence('unoccupied chair | right', scene).freeSeats).toHaveLength(0)
    expect(mergeVisionEvidence('chair | right', { ...scene, depthState: 'lost' }).objects[0]).toEqual(obstacle)
  })
})

describe('voice commands', () => {
  test('separates navigation and conversation commands', () => {
    expect(parseIntent('Find an empty chair')).toEqual({ kind: 'seat' })
    expect(parseIntent('stop')).toEqual({ kind: 'stop-speech' })
    expect(parseIntent('Pause guidance')).toEqual({ kind: 'stop-session' })
    expect(parseIntent('Where is the checkout?')).toEqual({ kind: 'question', question: 'Where is the checkout?' })
  })
})

describe('grounded scene speech', () => {
  test('speaks the supplied obstacle direction and coarse step estimate', () => {
    expect(objectPhrase(lamppost)).toBe('lamppost to your right, about 2 steps')
    expect(answerAhead(snapshot)).toContain('lamppost to your right')
  })

  test('does not invent a free seat or a clear scene', () => {
    expect(answerSeats(snapshot)).toContain('cannot confidently identify a free seat')
    expect(answerSeats(snapshot)).not.toContain('safe')
    expect(answerAhead({ ...snapshot, objects: [] })).toContain('cannot confidently name anything')
  })

  test('rejects unsupported evidence, invented measurements, and safe-path claims', () => {
    expect(validatedGeneratedAnswer('{"answer":"A lamppost is at 7 metres.","evidenceIds":["track-7"]}', snapshot)).toBeNull()
    expect(validatedGeneratedAnswer('{"answer":"The path is clear.","evidenceIds":["track-7"]}', snapshot)).toBeNull()
    expect(validatedGeneratedAnswer('{"answer":"A lamppost is to your right.","evidenceIds":["other"]}', snapshot)).toBeNull()
    expect(validatedGeneratedAnswer('{"answer":"A dog is to your right.","evidenceIds":["track-7"]}', snapshot)).toBeNull()
    expect(validatedGeneratedAnswer('{"answer":"A lamppost is to your left.","evidenceIds":["track-7"]}', snapshot)).toBeNull()
    expect(validatedGeneratedAnswer('{"answer":"A lamppost is to your right, about 1.3 metres.","evidenceIds":["track-7"]}', snapshot)).toBe('A lamppost is to your right, about 1.3 metres.')
  })

  test('binds generated directions and measurements to the named object and unit', () => {
    const chair: SceneObject = { id: 'chair-1', label: 'chair', confidence: 0.8, direction: 'left', distanceMeters: 7, stepEstimate: 11, evidence: ['detector', 'depth'] }
    const twoObjects = { ...snapshot, objects: [lamppost, chair] }
    expect(validatedGeneratedAnswer('{"answer":"A lamppost is to your left.","evidenceIds":["track-7","chair-1"]}', twoObjects)).toBeNull()
    expect(validatedGeneratedAnswer('{"answer":"A lamppost is about 7 metres away.","evidenceIds":["track-7"]}', twoObjects)).toBeNull()
    expect(validatedGeneratedAnswer('{"answer":"A lamppost is about 1.3 steps away.","evidenceIds":["track-7"]}', snapshot)).toBeNull()
    expect(validatedGeneratedAnswer('{"answer":"A lamppost is about 2 metres away.","evidenceIds":["track-7"]}', snapshot)).toBeNull()
  })

  test('accepts only spelled measurements from the named object', () => {
    expect(validatedGeneratedAnswer('{"answer":"A lamppost is about two metres away.","evidenceIds":["track-7"]}', snapshot)).toBeNull()
    expect(validatedGeneratedAnswer('{"answer":"A lamppost is about two steps away.","evidenceIds":["track-7"]}', snapshot)).toBe('A lamppost is about two steps away.')
  })

  test('rejects generated occupancy claims without a validated free-seat candidate', () => {
    const occupied: SceneObject = { id: 'chair-1', label: 'chair', confidence: 0.8, direction: 'left', evidence: ['detector', 'depth'], occupied: true }
    expect(validatedGeneratedAnswer('{"answer":"The chair is unoccupied.","evidenceIds":["chair-1"]}', { ...snapshot, objects: [occupied] })).toBeNull()

    const chair: SceneObject = { id: 'chair-1', label: 'chair', confidence: 0.8, direction: 'left', evidence: ['detector', 'depth'], occupied: false }
    const enriched = mergeVisionEvidence('{"objects":[{"label":"chair","direction":"left"}],"unoccupiedSeats":[{"label":"chair","direction":"left"}],"uncertainty":"Seat fully visible"}', { ...snapshot, objects: [chair] })
    expect(validatedGeneratedAnswer('{"answer":"The chair appears unoccupied.","evidenceIds":["chair-1"]}', enriched)).toBe('The chair appears unoccupied.')
  })

  test('accepts occupancy only when the named chair is occupied', () => {
    const chair: SceneObject = { id: 'chair-1', label: 'chair', confidence: 0.8, direction: 'left', evidence: ['detector', 'depth'], occupied: true }
    expect(validatedGeneratedAnswer('{"answer":"The chair is occupied.","evidenceIds":["chair-1"]}', { ...snapshot, objects: [chair] })).toBe('The chair is occupied.')
    expect(validatedGeneratedAnswer('{"answer":"The chair is occupied.","evidenceIds":["chair-1"]}', { ...snapshot, objects: [{ ...chair, occupied: false }] })).toBeNull()
  })

  test('answers a supermarket target without substituting unrelated nearer obstacles', () => {
    const checkout: SceneObject = { id: 'vision-checkout', label: 'checkout', confidence: 0, direction: 'left', evidence: ['on-device-vlm'] }
    const crowded = { ...snapshot, objects: [lamppost, checkout] }
    expect(answerQuestion('Where is the checkout?', crowded)).toBe('Looks like checkout to your left.')
    expect(answerQuestion('Where is the milk?', crowded)).toContain('cannot confidently locate the requested object')
  })

  test('allows a fresh capture to be described after slow inference without treating an old capture as fresh', () => {
    const lateSnapshot = { ...snapshot, observedAt: Date.now() - 10_000 }
    expect(answerAhead(lateSnapshot)).toContain('stale')
    expect(answerAhead(lateSnapshot, true)).toContain('lamppost to your right')
  })
})

describe('visual model grounding', () => {
  test('uses a visual label with an existing measured track, not a model distance', () => {
    const measured = { ...lamppost, label: 'obstacle' }
    const enriched = mergeVisionEvidence('{"objects":[{"label":"lamppost","direction":"right"}],"unoccupiedSeats":[],"uncertainty":"Label only"}', { ...snapshot, objects: [measured] })
    expect(enriched.objects[0]).toMatchObject({ id: 'track-7', label: 'lamppost', distanceMeters: 1.3, stepEstimate: 2 })
    expect(answerAhead(enriched)).toContain('Looks like lamppost to your right, about 2 steps')
  })

  test('reports an unmatched visual object without inventing distance', () => {
    const enriched = mergeVisionEvidence('{"objects":[{"label":"chair","direction":"center"}],"unoccupiedSeats":[],"uncertainty":"One chair"}', { ...snapshot, objects: [] })
    expect(answerAhead(enriched)).toBe('Looks like chair ahead.')
    expect(enriched.objects[0]?.distanceMeters).toBeUndefined()
    expect(enriched.objects[0]?.stepEstimate).toBeUndefined()
  })

  test('accepts a line-format seat label without accepting appearance-only availability', () => {
    const cameraOnly = { ...snapshot, depthState: 'unavailable' as const, objects: [] }
    const enriched = mergeVisionEvidence('unoccupied chair | center', cameraOnly)
    expect(enriched.objects).toMatchObject([{ label: 'chair', direction: 'ahead', evidence: ['on-device-vlm'] }])
    expect(answerAhead(enriched)).toBe('Looks like chair ahead.')
    expect(enriched.freeSeats).toHaveLength(0)
    expect(enriched.objects[0]?.distanceMeters).toBeUndefined()
    expect(enriched.objects[0]?.stepEstimate).toBeUndefined()
  })

  test('corroborates a line-format seat only with matching native geometry', () => {
    const chair: SceneObject = { id: 'chair-1', label: 'chair', confidence: 0.8, direction: 'left', distanceMeters: 1.4, stepEstimate: 2, evidence: ['detector', 'depth'], occupied: false }
    const enriched = mergeVisionEvidence('unoccupied chair | left', { ...snapshot, objects: [chair] })
    expect(enriched.freeSeats).toHaveLength(1)
    expect(answerSeats(enriched)).toContain('about 2 steps, appears unoccupied')
  })

  test('rejects line-format output mixed with unvalidated prose', () => {
    const enriched = mergeVisionEvidence('chair | left\nThe chair is definitely empty.', { ...snapshot, objects: [] })
    expect(enriched.objects).toHaveLength(0)
    expect(enriched.freeSeats).toHaveLength(0)
    expect(enriched.notes).toContain('Visual model output could not be validated and was discarded.')
  })

  test('keeps Camera2 visual labels directional without depth, seats, or steps', () => {
    const cameraOnly = { ...snapshot, depthState: 'unavailable' as const, objects: [] }
    const enriched = mergeVisionEvidence('{"objects":[{"label":"lamppost","direction":"right"}],"unoccupiedSeats":[],"uncertainty":"Appearance only"}', cameraOnly)
    expect(answerAhead(enriched)).toBe('Looks like lamppost to your right.')
    expect(enriched.objects[0]?.distanceMeters).toBeUndefined()
    expect(enriched.objects[0]?.stepEstimate).toBeUndefined()
    expect(enriched.freeSeats).toHaveLength(0)
  })

  test('never associates a visual label with one of two ambiguous geometry tracks', () => {
    const other = { ...lamppost, id: 'track-8', label: 'obstacle', distanceMeters: 1, stepEstimate: 1 }
    const measured = { ...lamppost, label: 'obstacle' }
    const enriched = mergeVisionEvidence('{"objects":[{"label":"lamppost","direction":"right"}],"unoccupiedSeats":[],"uncertainty":"Two obstacles"}', { ...snapshot, objects: [measured, other] })
    expect(enriched.objects.filter((object) => object.label === 'obstacle')).toHaveLength(2)
    expect(enriched.objects.find((object) => object.label === 'lamppost')?.distanceMeters).toBeUndefined()
  })

  test('requires visual and geometric agreement for an unoccupied-seat candidate', () => {
    const chair: SceneObject = { id: 'chair-1', label: 'chair', confidence: 0.8, direction: 'ahead', distanceMeters: 1.4, stepEstimate: 2, evidence: ['detector', 'depth'], occupied: false }
    const enriched = mergeVisionEvidence('{"objects":[{"label":"chair","direction":"center"}],"unoccupiedSeats":[{"label":"chair","direction":"center"}],"uncertainty":"Seat fully visible"}', { ...snapshot, objects: [chair] })
    expect(enriched.freeSeats).toHaveLength(1)
    expect(enriched.freeSeats[0]?.occupancyConfidence).toBeUndefined()
    expect(answerSeats(enriched)).toContain('Looks like chair ahead, about 2 steps, appears unoccupied')
  })

  test('does not turn a Camera2 VLM-only chair into geometric free-seat evidence', () => {
    const cameraOnly = { ...snapshot, depthState: 'unavailable' as const, objects: [] }
    const enriched = mergeVisionEvidence('{"objects":[{"label":"chair","direction":"center"}],"unoccupiedSeats":[{"label":"chair","direction":"center"}],"uncertainty":"Appearance only"}', cameraOnly)
    expect(enriched.freeSeats).toHaveLength(0)
    expect(enriched.objects.every((object) => !object.evidence.includes('depth-or-tracked-seat'))).toBe(true)
    expect(answerSeats(enriched)).toContain('cannot confidently identify a free seat')
  })

  test('normalizes one singular visual object and defaults missing seats to no seat claim', () => {
    const enriched = mergeVisionEvidence('{"object":{"label":"house","direction":"right"},"uncertainty":"Appearance only"}', snapshot)
    expect(enriched.objects.some((object) => object.label === 'house' && object.direction === 'right')).toBe(true)
    expect(enriched.freeSeats).toHaveLength(0)
    expect(enriched.objects.find((object) => object.label === 'house')?.distanceMeters).toBeUndefined()
  })

  test('discards malformed or unsupported visual output', () => {
    const malformed = mergeVisionEvidence('not JSON', snapshot)
    expect(malformed.objects).toBe(snapshot.objects)
    expect(malformed.notes[0]).toContain('discarded')
    const unknownDirection = mergeVisionEvidence('{"objects":[{"label":"chair","direction":"behind me"}],"unoccupiedSeats":[],"uncertainty":"Invalid"}', snapshot)
    expect(unknownDirection.objects).toBe(snapshot.objects)
  })
  test('rejects unsafe visual labels and unsupported seat occupancy', () => {
    const unsafe = mergeVisionEvidence('{"objects":[{"label":"clear path","direction":"center"}],"unoccupiedSeats":[],"uncertainty":"Injected text must not enter notes"}', snapshot)
    expect(unsafe.objects).toBe(snapshot.objects)
    expect(unsafe.notes.some((note) => note.includes('Injected'))).toBe(false)
    const chair: SceneObject = { id: 'chair-1', label: 'chair', confidence: 0.8, direction: 'ahead', evidence: ['detector', 'depth'], occupied: false }
    const wrongSeat = mergeVisionEvidence('{"objects":[],"unoccupiedSeats":[{"label":"person","direction":"center"}],"uncertainty":"Wrong seat schema"}', { ...snapshot, objects: [chair] })
    expect(wrongSeat.freeSeats).toHaveLength(0)
  })
})

describe('warning repetition', () => {
  const warning: SceneWarning = {
    id: 'object-1', kind: 'obstacle', severity: 'caution', message: 'Obstacle ahead.', observedAt: Date.now(), distanceMeters: 3,
  }

  test('suppresses repetition but allows escalation and rejects stale observations', () => {
    const gate = new WarningGate()
    const now = Date.now()
    expect(gate.accept(warning, now)).toBe(true)
    expect(gate.accept(warning, now + 100)).toBe(false)
    expect(gate.accept({ ...warning, distanceMeters: 1 }, now + 100)).toBe(true)
    expect(gate.accept({ ...warning, observedAt: now - 10_000 }, now + 200)).toBe(false)
  })

  test('ignores changing frame IDs but lets urgent warnings through immediately', () => {
    const gate = new WarningGate()
    const now = Date.now()
    const first = { ...warning, observedAt: now, direction: 'left' as const }
    expect(gate.accept(first, now)).toBe(true)
    expect(gate.accept({ ...first, id: 'frame-2' }, now + 50)).toBe(false)
    expect(gate.accept({ ...first, id: 'frame-3', severity: 'urgent' }, now + 100)).toBe(true)
    expect(gate.accept({ ...first, kind: 'elevated' }, now + 150)).toBe(true)
    expect(gate.accept({ ...first, direction: 'right', observedAt: NaN }, now)).toBe(false)
  })
})

describe('speech and camera cues', () => {
  test('the interrupted answer cannot finish or replace an urgent alert', () => {
    const speech = new SpeechPriority()
    const answer = speech.begin('answer', 'Text on a sign')!
    const alert = speech.begin('urgent', 'Obstacle ahead')!
    expect(speech.owns(answer)).toBe(false)
    expect(speech.begin('alignment', 'Raise the camera')).toBeUndefined()
    expect(speech.begin('answer', 'Late answer')).toBeUndefined()
    expect(speech.begin('caution', 'Distant obstacle')).toBeUndefined()
    speech.finish(answer)
    expect(speech.owns(alert)).toBe(true)
    expect(speech.warningActive).toBe(true)
    speech.begin('tracking', 'Tracking lost')
    speech.begin('tracking', 'Tracking restored')
    expect(speech.finish(alert)).toBe('Tracking restored')
    expect(speech.warningActive).toBe(false)
  })

  test('stopping cancels outstanding audio callbacks and pending sensor cues', () => {
    const speech = new SpeechPriority()
    const id = speech.begin('urgent', 'Warning')!
    speech.begin('tracking', 'Tracking lost')
    speech.clear()
    expect(speech.finish(id)).toBeUndefined()
    const later = speech.begin('answer', 'Another answer')!
    expect(later).not.toBe(id)
    expect(speech.finish(later)).toBeUndefined()
  })

  test('sustained tilt, recovery, and device movement have distinct behaviour', () => {
    const camera = new CameraMonitor()
    expect(camera.align(-42, 0)).toBeUndefined()
    expect(camera.align(-43, 250)).toBeUndefined()
    expect(camera.align(-43, 1000)).toBe(cameraMessages.low)
    expect(camera.align(-32, 4000)).toBeUndefined()
    expect(camera.align(-10, 4500)).toBeUndefined()
    expect(camera.align(-9, 5500)).toBe(cameraMessages.level)
    expect(camera.align(45, 6500)).toBeUndefined()
    expect(camera.align(45, 7500)).toBe(cameraMessages.high)
    expect(camera.align(undefined, 8000)).toBeUndefined()
    expect(camera.align(NaN, 9000)).toBeUndefined()
  })

  test('a frozen frame cannot restore tracking even if the device keeps sending it', () => {
    const camera = new CameraMonitor()
    const frame = { ...snapshot, observedAt: 1000 }
    expect(camera.lose('tracking')).toBe(cameraMessages.tracking)
    expect(camera.observe(frame, true, 1000)).toBeUndefined()
    expect(camera.observe(frame, true, 1800)).toBeUndefined()
    expect(camera.issue).toBe('tracking')
    expect(camera.observe({ ...frame, observedAt: 1900 }, true, 1900)).toBe(cameraMessages.depthRecovered)
    expect(camera.observe(frame, true, 2100)).toBe(cameraMessages.depth)
  })

  test('a burst of buffered frames cannot announce recovery immediately', () => {
    const camera = new CameraMonitor()
    camera.lose('tracking')
    expect(camera.observe({ ...snapshot, observedAt: 1100 }, false, 2000)).toBeUndefined()
    expect(camera.observe({ ...snapshot, observedAt: 2000 }, false, 2010)).toBeUndefined()
    expect(camera.observe({ ...snapshot, observedAt: 2800 }, false, 2810)).toBe(cameraMessages.recovered)
  })

  test('announces loss once and requires sustained fresh tracking before recovery', () => {
    const camera = new CameraMonitor()
    const frame = { ...snapshot, observedAt: 1000 }
    expect(camera.observe(frame, true, 1000)).toBeUndefined()
    expect(camera.observe(frame, true, 3000)).toBe(cameraMessages.tracking)
    expect(camera.observe(frame, true, 3250)).toBeUndefined()
    expect(camera.observe({ ...frame, observedAt: 3500 }, true, 3500)).toBeUndefined()
    expect(camera.observe({ ...frame, observedAt: 3550, trackingReady: false }, true, 3550)).toBeUndefined()
    expect(camera.observe({ ...frame, observedAt: 3600 }, true, 3600)).toBeUndefined()
    expect(camera.observe({ ...frame, observedAt: 4400 }, true, 4400)).toBe(cameraMessages.depthRecovered)
    expect(camera.issue).toBeUndefined()
    const flat = { ...frame, observedAt: 4600, depthState: 'unavailable' as const }
    expect(camera.observe(flat, false, 4600)).toBeUndefined()
    expect(camera.observe(flat, true, 4600)).toBe(cameraMessages.depth)
    expect(camera.observe(flat, true, 4800)).toBeUndefined()
  })
})
