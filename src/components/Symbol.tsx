import { SymbolView, type SFSymbol, type AndroidSymbol } from 'expo-symbols'
import { View } from 'react-native'

const symbols = {
  settings: ['gearshape', 'settings'],
  magnify: ['plus.magnifyingglass', 'zoom_in'],
  close: ['xmark', 'close'],
  practice: ['graduationcap', 'school'],
  contrast: ['circle.lefthalf.filled', 'contrast'],
  size: ['textformat.size', 'format_size'],
  edges: ['viewfinder', 'filter_center_focus'],
  camera: ['camera', 'camera_alt'],
  back: ['chevron.left', 'arrow_back_ios_new'],
  expand: ['chevron.down', 'expand_more'],
  collapse: ['chevron.up', 'keyboard_arrow_up'],
  check: ['checkmark', 'check'],
  scan: ['viewfinder', 'center_focus_strong'],
  ahead: ['scope', 'center_focus_strong'],
  seat: ['chair', 'chair'],
  text: ['text.viewfinder', 'document_scanner'],
  audio: ['headphones', 'headphones'],
  speaker: ['speaker.wave.2.fill', 'volume_up'],
  voice: ['waveform', 'graphic_eq'],
  mic: ['mic.fill', 'mic'],
  pause: ['pause.fill', 'pause'],
  start: ['play.fill', 'play_arrow'],
  stop: ['speaker.slash.fill', 'volume_off'],
  repeat: ['arrow.counterclockwise', 'replay'],
  privacy: ['lock.shield', 'privacy_tip'],
  steps: ['figure.walk', 'directions_walk'],
  haptics: ['iphone.radiowaves.left.and.right', 'vibration'],
  speed: ['speedometer', 'speed'],
  warning: ['exclamationmark.triangle.fill', 'warning'],
  models: ['arrow.down.circle', 'download_for_offline'],
  setup: ['info.circle', 'info'],
  up: ['arrow.up', 'arrow_upward'],
  down: ['arrow.down', 'arrow_downward'],
  left: ['arrow.left', 'arrow_back'],
  right: ['arrow.right', 'arrow_forward'],
} as const satisfies Record<string, readonly [SFSymbol, AndroidSymbol]>

export type SymbolName = keyof typeof symbols

export function Symbol({ name, color, size = 22 }: { name: SymbolName; color: string; size?: number }) {
  const [ios, android] = symbols[name]
  return (
    <View accessible={false} aria-hidden importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <SymbolView name={{ ios, android, web: android }} size={size} weight="medium" tintColor={color} />
    </View>
  )
}
