import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { AccessibilityInfo } from 'react-native'
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'
import * as Engine from '../../../modules/tensorfold-engine/src'
import * as Perception from '../../../modules/tensorfold-perception/src'
import * as Voice from '../../../modules/tensorfold-voice/src'
import * as Vision from '../../../modules/tensorfold-vision/src'
import * as Haptics from '../../../modules/tensorfold-haptics/src'
import { useAppSettings } from '../SettingsContext'
import { CameraMonitor, SpeechPriority, WarningGate, cameraMessages, type SpeechTier } from './alerts'
import { parseIntent } from './intents'
import { answerAhead, answerDistance, answerQuestion, answerSeats, answerText, buildGenerationRequest, sensorLimit, validatedGeneratedAnswer } from './scene'
import { mergeVisionEvidence, visionPrompt } from './vision'
import type { EngineCapabilities, EngineStatus, GuidanceController, SceneSnapshot, SceneWarning, SessionState, VoiceCapabilities } from './types'


const Context = createContext<GuidanceController | null>(null)

function microphoneMessage(error: unknown) {
  const reason = error instanceof Error ? error.message : ''
  if (/permission|denied|restricted/i.test(reason)) {
    return 'Voice questions need microphone and speech permissions. Open device settings to allow access.'
  }
  if (/not installed|missing|download/i.test(reason)) {
    return 'Install an offline speech language in device settings, or use the question buttons.'
  }
  return 'Voice questions are unavailable. Use the question buttons or tap Ask by voice to retry.'
}

async function waitForPostPermissionForeground(): Promise<boolean> {
  if (await Perception.isForeground().catch(() => false)) return true
  // Hermes in this React Native runtime does not provide Promise.withResolvers.
  return new Promise<boolean>((resolve) => {
    setTimeout(() => {
      void Perception.isForeground().then(resolve, () => resolve(false))
    }, 1000)
  })
}

function isInstallCancellation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const candidate = error as { code?: string; name?: string }
  return candidate.code === 'E_INSTALL_CANCELLED' || candidate.name === 'AbortError'
}

export function GuidanceProvider({ children }: { children: ReactNode }) {
  const { settings } = useAppSettings()
  const [state, setState] = useState<SessionState>('idle')
  const [statusMessage, setStatusMessage] = useState('Start guidance when your camera is unobstructed.')
  const [listening, setListening] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [lastAnswer, setLastAnswer] = useState('')
  const [lastTranscript, setLastTranscript] = useState('')
  const [snapshot, setSnapshot] = useState<SceneSnapshot>()
  const [engine, setEngine] = useState<EngineCapabilities>()
  const [engineStatus, setEngineStatus] = useState<EngineStatus>({ state: 'not-installed' })
  const [voice, setVoice] = useState<VoiceCapabilities>()
  const [vision, setVision] = useState<EngineCapabilities>()
  const [visionStatus, setVisionStatus] = useState<EngineStatus>({ state: 'not-installed' })
  const [depthSupported, setDepthSupported] = useState<boolean>()
  const [liveDepth, setLiveDepth] = useState(false)
  const [cameraLive, setCameraLive] = useState(false)
  const depthTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const settingsRef = useRef(settings)
  const stateRef = useRef<SessionState>('idle')
  const answerRef = useRef('')
  const transcriptAction = useRef<(text: string) => void>(() => {})
  const gate = useRef(new WarningGate())
  const requestCounter = useRef(0)
  const activeRequest = useRef<string | undefined>(undefined)
  const activeVisionRequest = useRef<string | undefined>(undefined)
  const previousRoute = useRef<VoiceCapabilities['route']>('unknown')
  const depthExpected = useRef(false)
  const [trackingIssue, setTrackingIssue] = useState<string>()
  const [alignmentHint, setAlignmentHint] = useState<string>()
  const [alertMessage, setAlertMessage] = useState<string>()
  const camera = useRef(new CameraMonitor())
  const speech = useRef(new SpeechPriority())
  const lostTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const alertTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const mounted = useRef(true)
  const listeningRef = useRef(false)
  const speakingRef = useRef(false)
  const processingRequest = useRef<string | undefined>(undefined)
  const pausing = useRef(false)
  const voiceTransition = useRef(false)
  const voiceRetryBlocked = useRef(false)
  const voicePermissionPending = useRef(false)
  const retryListening = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  settingsRef.current = settings
  stateRef.current = state
  answerRef.current = lastAnswer
  listeningRef.current = listening
  speakingRef.current = speaking
  transcriptAction.current = (text) => { void processQuestion(text) }

  function running() {
    return mounted.current && !pausing.current && (stateRef.current === 'active' || stateRef.current === 'degraded')
  }

  async function resumeListening() {
    if (!running() || !settingsRef.current.continuousListening || voiceTransition.current || voicePermissionPending.current || voiceRetryBlocked.current || processingRequest.current || speakingRef.current || listeningRef.current) return
    voicePermissionPending.current = true
    try {
      await Voice.startListening()
      if (!running() || speakingRef.current || !settingsRef.current.continuousListening) {
        await Voice.stopListening().catch(() => {})
        voicePermissionPending.current = false
        return
      }
      voiceRetryBlocked.current = false
      listeningRef.current = true
      if (mounted.current) setListening(true)
    } catch (error) {
      if (!running() || speakingRef.current || !settingsRef.current.continuousListening) {
        voicePermissionPending.current = false
        return
      }
      voiceRetryBlocked.current = true
      listeningRef.current = false
      if (mounted.current) {
        setListening(false)
        const message = microphoneMessage(error)
        setStatusMessage(message)
        void speak(message)
      }
    }
    const foreground = await waitForPostPermissionForeground()
    voicePermissionPending.current = false
    if (!foreground && (stateRef.current === 'active' || stateRef.current === 'degraded')) await pause(true)
  }

  function updateState(next: SessionState, message: string) {
    if (next === 'starting') pausing.current = false
    stateRef.current = next
    setState(next)
    setStatusMessage(message)
  }

  // Native callbacks need the request ID immediately, even between screen renders.
  function setProcessingRequest(requestId: string | undefined) {
    processingRequest.current = requestId
    setProcessing(requestId !== undefined)
  }

  function finishSpeech(id?: string | null) {
    if (!id || !speech.current.owns(id)) return
    const deferred = speech.current.finish(id)
    speakingRef.current = false
    setSpeaking(false)
    if (deferred && !pausing.current) void speak(deferred, 'tracking')
    else void resumeListening()
  }

  async function speak(text: string, tier: SpeechTier = 'answer') {
    const id = speech.current.begin(tier, text)
    if (!id) return
    speakingRef.current = true
    setSpeaking(true)
    await Voice.stopListening().catch(() => {})
    if (!speech.current.owns(id)) return
    listeningRef.current = false
    setListening(false)
    try {
      await Voice.speak(text, {
        utteranceId: id,
        rate: settingsRef.current.speechRate,
        priority: tier === 'urgent' || tier === 'caution' ? 'urgent' : 'answer',
        interrupt: true,
        speakerFallback: settingsRef.current.speakerFallback,
      })
    } catch (error) {
      if (!speech.current.owns(id)) return
      AccessibilityInfo.announceForAccessibility(text)
      setStatusMessage(error instanceof Error ? error.message : 'Speech is unavailable on this device.')
      finishSpeech(id)
    }
  }

  function clearCues() {
    clearTimeout(retryListening.current)
    clearTimeout(depthTimeout.current)
    clearTimeout(lostTimer.current)
    clearTimeout(alertTimer.current)
    camera.current = new CameraMonitor()
    speech.current.clear()
    setTrackingIssue(undefined)
    setCameraLive(false)
    setAlertMessage(undefined)
    setAlignmentHint(undefined)
    setLiveDepth(false)
  }

  async function pause(silent = false) {
    if (pausing.current && stateRef.current !== 'idle') return
    pausing.current = true
    clearCues()
    setProcessingRequest(undefined)
    const requestId = activeRequest.current
    const visionRequestId = activeVisionRequest.current
    activeRequest.current = undefined
    activeVisionRequest.current = undefined
    await Promise.allSettled([
      Perception.stopSession(), Voice.stopListening(), Voice.stopSpeaking(), Haptics.stop(),
      requestId && Engine.cancel(requestId), visionRequestId && Vision.cancel(visionRequestId),
    ])
    await Promise.resolve(deactivateKeepAwake('guidance')).catch(() => {})
    gate.current.reset()
    listeningRef.current = false
    speakingRef.current = false
    setListening(false)
    setSpeaking(false)
    updateState('paused', 'The camera and microphone are off.')
    if (!silent) await speak('Guidance paused.')
  }

  async function handleWarning(warning: SceneWarning) {
    if (!running() || (speech.current.warningActive && warning.severity !== 'urgent')) return
    if (!gate.current.accept(warning)) return
    clearTimeout(alertTimer.current)
    setAlertMessage(warning.message)
    alertTimer.current = setTimeout(() => setAlertMessage(undefined), 4000)
    if (settingsRef.current.urgentHaptics && (warning.severity !== 'info' || warning.kind === 'sensor')) {
      void Haptics.play({
        cue: warning.kind, direction: warning.direction || 'unknown',
        severity: warning.severity, distanceMeters: warning.distanceMeters,
      }).catch(() => {})
    }
    await speak(warning.message, warning.severity === 'urgent' ? 'urgent' : 'caution')
  }

  function trackingChanged(message?: string) {
    if (!message || pausing.current) return
    const issue = camera.current.issue
    setTrackingIssue(issue ? message : undefined)
    setAlignmentHint(undefined)
    if (issue) {
      if (issue === 'tracking') setCameraLive(false)
      setLiveDepth(false)
      updateState('degraded', message)
      if (settingsRef.current.urgentHaptics && !speech.current.warningActive) {
        void Haptics.play({ cue: 'sensor', direction: 'unknown', severity: 'caution' }).catch(() => {})
      }
    } else {
      updateState(depthExpected.current ? 'active' : 'degraded',
        depthExpected.current ? '' : 'Camera only. Distance estimates and obstacle alerts are unavailable.')
    }
    void speak(message, 'tracking')
  }

  function watchCamera(delay: number) {
    clearTimeout(lostTimer.current)
    lostTimer.current = setTimeout(() => {
      if (running()) trackingChanged(camera.current.lose('tracking'))
    }, delay)
  }

  async function start() {
    if (stateRef.current === 'starting' || stateRef.current === 'active' || stateRef.current === 'degraded') return
    updateState('starting', 'Getting your camera and audio ready.')
    gate.current.reset()
    voiceRetryBlocked.current = false
    clearCues()
    const session = camera.current
    const cancelled = () => !mounted.current || session !== camera.current || pausing.current
    setSnapshot(undefined)
    try {
      const capabilities = await Perception.getCapabilities()
      if (cancelled()) return
      depthExpected.current = capabilities.depth
      setDepthSupported(capabilities.depth)
      if (!capabilities.available) throw new Error(capabilities.reason || 'Camera perception is unavailable on this device.')
      await Perception.startSession(settingsRef.current)
      // Permission promises can resolve before Android's resume event reaches React Native.
      const foreground = await waitForPostPermissionForeground()
      if (cancelled()) return
      if (!foreground) {
        await pause(true)
        return
      }
      await activateKeepAwakeAsync('guidance')
      if (cancelled()) return
      if (capabilities.depth) updateState('active', '')
      else updateState('degraded', 'Depth is unavailable. Waytone can’t estimate distances or steps.')
      watchCamera(3500)
      await speak(capabilities.depth ? 'Guidance started.' : 'Guidance started without depth measurements.')
    } catch (error) {
      if (cancelled()) return
      const message = error instanceof Error ? error.message : 'Guidance could not start.'
      // Startup can fail after the native camera has already opened.
      await pause(true)
      if (!mounted.current) return
      updateState('error', message)
      await speak(`Guidance could not start. ${message}`)
    }
  }

  async function processQuestion(question: string) {
    const intent = parseIntent(question)
    if (intent.kind === 'stop-session') {
      await pause()
      return
    }
    if (intent.kind === 'stop-speech') {
      await stopSpeech()
      return
    }
    if (intent.kind === 'repeat') {
      await repeat()
      return
    }
    // A late question or tap must never restart a paused camera.
    if (!running() || speech.current.warningActive) return
    if (processingRequest.current) return
    requestCounter.current += 1
    const requestId = `scene-${Date.now()}-${requestCounter.current}`
    setProcessingRequest(requestId)
    try {
      await Voice.stopListening()
      if (pausing.current || processingRequest.current !== requestId) return
      setListening(false)
      listeningRef.current = false
      void speak('Inspecting the current view.')
      const measuring = intent.kind === 'distance'
      const useVision = !measuring && intent.kind !== 'read' && visionStatus.state === 'ready'
      const captured = await Perception.captureScene({
        includeImage: useVision,
        detectPeople: !measuring,
        recognizeText: intent.kind === 'read' || intent.kind === 'question',
      })
      let nextSnapshot: SceneSnapshot = captured
      const captureWasFresh = !sensorLimit(captured)
      if (useVision && captureWasFresh && processingRequest.current === requestId && stateRef.current !== 'paused' && (captured.imageBase64 || captured.temporaryImagePath)) {
        activeVisionRequest.current = `${requestId}-vision`
        try {
          const raw = await Vision.describeScene({
            requestId: activeVisionRequest.current,
            prompt: visionPrompt(),
            imageBase64: captured.imageBase64,
            temporaryImagePath: captured.temporaryImagePath,
            maxTokens: 40,
          })
          nextSnapshot = mergeVisionEvidence(raw, nextSnapshot)
        } catch (error) {
          nextSnapshot = { ...nextSnapshot, notes: [...nextSnapshot.notes, error instanceof Error ? error.message : 'Visual inference is unavailable.'] }
        } finally {
          if (activeVisionRequest.current === `${requestId}-vision`) activeVisionRequest.current = undefined
        }
      }
      if (captured.temporaryImagePath) {
        try {
          await Perception.releaseCapture(captured.temporaryImagePath)
        } catch (error) {
          if (processingRequest.current === requestId) setStatusMessage(error instanceof Error ? error.message : 'The temporary scene image could not be released.')
        }
      }
      if (stateRef.current === 'paused' || processingRequest.current !== requestId) return
      nextSnapshot = { ...nextSnapshot, imageBase64: undefined, temporaryImagePath: undefined }
      let generatedAnswer: string | undefined
      if (captureWasFresh && engineStatus.state === 'ready' && intent.kind === 'question') {
        activeRequest.current = requestId
        try {
          const raw = await Engine.generate(buildGenerationRequest(intent.question, nextSnapshot, requestId))
          generatedAnswer = validatedGeneratedAnswer(raw, nextSnapshot) || undefined
        } catch (error) {
          if (processingRequest.current === requestId) setStatusMessage(error instanceof Error ? error.message : 'TensorFold inference is unavailable; using measured scene facts.')
        } finally {
          if (activeRequest.current === requestId) activeRequest.current = undefined
        }
      }
      if ((stateRef.current as SessionState) === 'paused' || processingRequest.current !== requestId) return
      const frozenResponse = captureWasFresh && Date.now() - captured.observedAt > 3_000
      let fallback: string
      switch (intent.kind) {
        case 'distance': fallback = answerDistance(nextSnapshot); break
        case 'seat': fallback = answerSeats(nextSnapshot, frozenResponse); break
        case 'read': fallback = answerText(nextSnapshot, frozenResponse); break
        case 'question': fallback = answerQuestion(intent.question, nextSnapshot, frozenResponse); break
        case 'ahead': fallback = answerAhead(nextSnapshot, frozenResponse); break
      }
      const responseLimit = sensorLimit(nextSnapshot, frozenResponse)
      const selected = responseLimit ?? generatedAnswer ?? fallback
      const answer = frozenResponse && !responseLimit ? `From the captured view: ${selected}` : selected
      setLastTranscript(question)
      setLastAnswer(answer)
      answerRef.current = answer
      setProcessingRequest(undefined)
      await speak(answer)
    } catch (error) {
      if (activeRequest.current === requestId) activeRequest.current = undefined
      if (activeVisionRequest.current === `${requestId}-vision`) activeVisionRequest.current = undefined
      if (stateRef.current === 'paused' || processingRequest.current !== requestId) return
      setProcessingRequest(undefined)
      const message = error instanceof Error ? error.message : 'Scene capture failed.'
      setStatusMessage(message)
      await speak('I could not inspect this view. Keep the camera uncovered and try again.')
    }
  }

  async function ask(question?: string) {
    if (question) {
      await processQuestion(question)
      return
    }
    if (!running() || speech.current.warningActive || voiceTransition.current || voicePermissionPending.current) return
    voiceTransition.current = true
    speech.current.clear()
    const requestId = activeRequest.current
    const visionRequestId = activeVisionRequest.current
    activeRequest.current = undefined
    activeVisionRequest.current = undefined
    setProcessingRequest(undefined)
    await Promise.allSettled([
      Voice.stopSpeaking(), Voice.stopListening(), requestId && Engine.cancel(requestId),
      visionRequestId && Vision.cancel(visionRequestId),
    ])
    if (pausing.current || speech.current.warningActive) {
      voiceTransition.current = false
      return
    }
    speakingRef.current = false
    listeningRef.current = false
    setSpeaking(false)
    setListening(false)
    let failure: string | undefined
    try {
      voiceRetryBlocked.current = false
      voicePermissionPending.current = true
      await Voice.startListening()
      if (pausing.current || speech.current.warningActive) {
        await Voice.stopListening().catch(() => {})
        voicePermissionPending.current = false
        return
      }
      listeningRef.current = true
      setListening(true)
    } catch (error) {
      voiceRetryBlocked.current = true
      if (pausing.current || speakingRef.current) {
        voicePermissionPending.current = false
        return
      }
      failure = microphoneMessage(error)
      setStatusMessage(failure)
    } finally {
      voiceTransition.current = false
    }
    const foreground = await waitForPostPermissionForeground()
    voicePermissionPending.current = false
    if (!foreground && (stateRef.current === 'active' || stateRef.current === 'degraded')) {
      await pause(true)
      return
    }
    if (failure) await speak(failure)
  }

  async function repeat() {
    const answer = answerRef.current
    await speak(answer || 'There is no answer to repeat yet.')
  }

  async function stopSpeech() {
    speech.current.clear()
    voiceTransition.current = true
    const requestId = activeRequest.current
    const visionRequestId = activeVisionRequest.current
    activeRequest.current = undefined
    activeVisionRequest.current = undefined
    setProcessingRequest(undefined)
    try {
      const cancellations = [Voice.stopSpeaking(), Voice.stopListening()]
      if (requestId) cancellations.push(Engine.cancel(requestId).catch(() => {}))
      if (visionRequestId) cancellations.push(Vision.cancel(visionRequestId).catch(() => {}))
      await Promise.allSettled(cancellations)
      speakingRef.current = false
      listeningRef.current = false
      setSpeaking(false)
      setListening(false)
    } finally {
      voiceTransition.current = false
    }
    await resumeListening()
  }

  async function installModel() {
    setEngineStatus({ state: 'downloading', progress: 0, message: 'Preparing the model download.' })
    try {
      const installed = await Engine.installModel()
      if (installed.state === 'installed') await activateConversation(installed)
      else setEngineStatus(installed)
    } catch (error) {
      if (isInstallCancellation(error)) setEngineStatus({ state: 'not-installed', message: 'Download cancelled. No model was installed.' })
      else setEngineStatus({ state: 'error', message: error instanceof Error ? error.message : 'Model installation failed.' })
    }
  }

  async function cancelModelInstall() {
    try {
      if (await Engine.cancelInstall()) setEngineStatus({ state: 'not-installed', message: 'Download cancelled. No model was installed.' })
    } catch (error) {
      setEngineStatus({ state: 'error', message: error instanceof Error ? error.message : 'Could not cancel the model download.' })
    }
  }

  async function unloadModel() {
    setEngineStatus({ ...engineStatus, state: 'unloading', message: 'Unloading the conversation model.' })
    try {
      await Engine.unloadModel()
      setEngineStatus({ ...engineStatus, state: 'installed', message: 'Conversation model unloaded. Sensor guidance remains available.' })
    } catch (error) {
      setEngineStatus({ ...engineStatus, state: 'error', message: error instanceof Error ? error.message : 'Could not unload the conversation model.' })
    }
  }

  async function activateConversation(installed: EngineStatus) {
    setEngineStatus({ state: 'loading', installationId: installed.installationId, message: 'Loading Qwen3.5-2B.' })
    try {
      const result = await Engine.loadModel(installed.installationId)
      setEngineStatus(result)
    } catch (error) {
      setEngineStatus({ state: 'error', installationId: installed.installationId, message: error instanceof Error ? error.message : 'Model loading failed.' })
    }
  }

  async function installVisionModel() {
    setVisionStatus({ state: 'downloading', progress: 0, message: 'Preparing the visual model download.' })
    try {
      const installed = await Vision.installModel()
      if (installed.state === 'installed') await activateVision(installed)
      else setVisionStatus(installed)
    } catch (error) {
      if (isInstallCancellation(error)) setVisionStatus({ state: 'not-installed', message: 'Download cancelled. No visual model was installed.' })
      else setVisionStatus({ state: 'error', message: error instanceof Error ? error.message : 'Visual model installation failed.' })
    }
  }

  async function cancelVisionInstall() {
    try {
      await Vision.cancelInstall()
      setVisionStatus({ state: 'not-installed', message: 'Download cancelled. No visual model was installed.' })
    } catch (error) {
      setVisionStatus({ state: 'error', message: error instanceof Error ? error.message : 'Could not cancel the visual model download.' })
    }
  }

  async function unloadVisionModel() {
    setVisionStatus({ ...visionStatus, state: 'unloading', message: 'Unloading the visual model.' })
    try {
      await Vision.unloadModel()
      setVisionStatus({ ...visionStatus, state: 'installed', message: 'Visual model unloaded.' })
    } catch (error) {
      setVisionStatus({ ...visionStatus, state: 'error', message: error instanceof Error ? error.message : 'Could not unload the visual model.' })
    }
  }

  async function activateVision(installed: EngineStatus) {
    setVisionStatus({ state: 'loading', installationId: installed.installationId, message: 'Loading SmolVLM2.' })
    try {
      setVisionStatus(await Vision.loadModel(installed.installationId))
    } catch (error) {
      setVisionStatus({ state: 'error', installationId: installed.installationId, message: error instanceof Error ? error.message : 'Visual model loading failed.' })
    }
  }

  useEffect(() => {
    mounted.current = true
    void Promise.allSettled([Engine.getCapabilities(), Engine.getStatus(), Voice.getCapabilities(), Vision.getCapabilities(), Vision.getStatus()]).then(async ([engineCaps, storedStatus, voiceCaps, visionCaps, storedVisionStatus]) => {
      if (!mounted.current) return
      if (engineCaps.status === 'fulfilled') setEngine(engineCaps.value)
      if (voiceCaps.status === 'fulfilled') setVoice(voiceCaps.value)
      if (voiceCaps.status === 'fulfilled') previousRoute.current = voiceCaps.value.route
      if (visionCaps.status === 'fulfilled') setVision(visionCaps.value)
      // Only restore local installations. Initialise vision first to avoid competing memory spikes.
      const restoreConversation = engineCaps.status === 'fulfilled' && engineCaps.value.available &&
        storedStatus.status === 'fulfilled' && storedStatus.value.state === 'installed'
      if (restoreConversation) setEngineStatus({ state: 'loading', message: 'Waiting for visual guidance to load.' })
      else if (storedStatus.status === 'fulfilled') setEngineStatus(storedStatus.value)
      if (storedVisionStatus.status === 'fulfilled') {
        if (visionCaps.status === 'fulfilled' && visionCaps.value.available && storedVisionStatus.value.state === 'installed') {
          await activateVision(storedVisionStatus.value)
        } else setVisionStatus(storedVisionStatus.value)
      }
      if (mounted.current && restoreConversation) await activateConversation(storedStatus.value)
    })
    return () => { mounted.current = false }
  }, [])

  // Only a change to the preference should restart the recognizer.
  const resumeHandsFree = useRef(resumeListening)
  resumeHandsFree.current = resumeListening
  useEffect(() => {
    if (settings.continuousListening) {
      voiceRetryBlocked.current = false
      void resumeHandsFree.current()
    }
    else {
      listeningRef.current = false
      setListening(false)
      void Voice.stopListening().catch(() => {})
    }
  }, [settings.continuousListening])

  useEffect(() => {
    const priority = speech.current
    const engineEvents = Engine.addEngineListener((event: Engine.EngineEvent) => {
      if (event.status) setEngineStatus(event.status)
      if (event.type === 'error' && event.message) setStatusMessage(event.message)
    })
    const visionEvents = Vision.addVisionListener((event: Vision.VisionEvent) => {
      if (event.status) setVisionStatus(event.status)
      if (event.type === 'error' && event.message) setStatusMessage(event.message)
    })
    const perceptionEvents = Perception.addPerceptionListener((event: Perception.PerceptionEvent) => {
      if (event.snapshot && running()) {
        const now = Date.now()
        const age = now - event.snapshot.observedAt
        const measured = event.snapshot.trackingReady && event.snapshot.depthState === 'ready' && age >= -100 && age <= 1000
        if (measured && !depthExpected.current) {
          depthExpected.current = true
          setDepthSupported(true)
          if (!camera.current.issue) updateState('active', '')
        }
        trackingChanged(camera.current.observe(event.snapshot, depthExpected.current, now))
        setCameraLive(camera.current.issue !== 'tracking')
        if (age >= -100 && age <= 1200) watchCamera(1200 - age)
        clearTimeout(depthTimeout.current)
        const depthReady = measured && !camera.current.issue
        setLiveDepth(depthReady)
        if (depthReady) depthTimeout.current = setTimeout(() => setLiveDepth(false), 1000 - age)
        if (settingsRef.current.cameraGuidance && !processingRequest.current && !speakingRef.current) {
          const hint = camera.current.align(event.snapshot.pitchDegrees)
          if (hint) {
            setAlignmentHint(hint === cameraMessages.level ? undefined : hint)
            void speak(hint, 'alignment')
          }
        } else if (!settingsRef.current.cameraGuidance) {
          camera.current.resetAim()
          setAlignmentHint(undefined)
        }
        setSnapshot(event.snapshot)
      }
      if (event.warning) void handleWarning(event.warning)
      if (event.type === 'lifecycle' && event.foreground === false && !voicePermissionPending.current && (stateRef.current === 'active' || stateRef.current === 'degraded')) void pause(true)
      if (event.message && !pausing.current && !camera.current.issue && event.type !== 'status') setStatusMessage(event.message)
    })
    const voiceEvents = Voice.addVoiceListener((event: Voice.VoiceEvent) => {
      if (event.type === 'final' && event.text && !processingRequest.current && !pausing.current &&
          !speakingRef.current && !voiceTransition.current && (stateRef.current === 'active' || stateRef.current === 'degraded')) {
        transcriptAction.current(event.text)
      }
      if (event.type === 'listeningStopped') {
        listeningRef.current = false
        setListening(false)
        clearTimeout(retryListening.current)
        retryListening.current = setTimeout(() => void resumeListening(), 350)
      }
      if (event.type === 'speechFinished' || event.type === 'speechStopped') {
        finishSpeech(event.utteranceId)
      }
      if (event.type === 'routeChanged' && event.route) {
        setVoice((current) => current ? { ...current, route: event.route! } : current)
        if (previousRoute.current === 'headphones' && event.route !== 'headphones' &&
            (stateRef.current === 'active' || stateRef.current === 'degraded')) {
          if (settingsRef.current.speakerFallback && event.route === 'speaker') void speak('Headphones disconnected. Using the phone speaker.')
          else void pause(true).then(() => settingsRef.current.speakerFallback ? speak('Headphones disconnected. Guidance paused.') : undefined)
        }
        previousRoute.current = event.route
      }
      if (event.type === 'error' && event.message && !pausing.current) {
        const quietTurn = event.code === 'ERR_RECOGNITION_NO_MATCH' || event.code === 'ERR_RECOGNITION_SPEECH_TIMEOUT'
        if (quietTurn && settingsRef.current.continuousListening) return
        if (event.operation === 'startListening') return
        setStatusMessage(quietTurn ? 'I didn’t hear a question. Tap to try again.' : event.message)
      }
    })
    return () => {
      pausing.current = true
      clearTimeout(depthTimeout.current)
      clearTimeout(lostTimer.current)
      clearTimeout(alertTimer.current)
      clearTimeout(retryListening.current)
      priority.clear()
      processingRequest.current = undefined
      engineEvents.remove()
      perceptionEvents.remove()
      visionEvents.remove()
      voiceEvents.remove()
      void Promise.allSettled([Perception.stopSession(), Voice.stopListening(), Voice.stopSpeaking(), Haptics.stop()])
      void Promise.resolve(deactivateKeepAwake('guidance')).catch(() => {})
    }
    // Subscribe once; handlers read changing settings and session state through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const controller: GuidanceController = {
    state, statusMessage, listening, speaking, processing, lastAnswer, lastTranscript, snapshot, depthSupported, liveDepth,
    cameraLive, trackingIssue, alignmentHint, alertMessage,
    engine, engineStatus, vision, visionStatus, voice,
    installModel, loadModel: () => activateConversation(engineStatus), cancelModelInstall, unloadModel,
    installVisionModel, loadVisionModel: () => activateVision(visionStatus), cancelVisionInstall, unloadVisionModel,
    start, stop: pause, ask, repeat, stopSpeech,
  }

  return <Context.Provider value={controller}>{children}</Context.Provider>
}

export function useGuidance(): GuidanceController {
  const value = useContext(Context)
  if (!value) throw new Error('GuidanceProvider is missing')
  return value
}
