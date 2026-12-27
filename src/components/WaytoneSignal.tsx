import { memo, useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Animated, Easing, Platform, View } from 'react-native'
import { Symbol } from './Symbol'
import { useColors } from './ui'

type SignalMode = 'welcome' | 'idle' | 'listening' | 'processing' | 'speaking' | 'paused' | 'unavailable'

export const WaytoneSignal = memo(function WaytoneSignal({ size, mode }: { size: number; mode: SignalMode }) {
  const colors = useColors()
  const rotation = useRef(new Animated.Value(0)).current
  const [reduceMotion, setReduceMotion] = useState(true)
  const running = mode === 'listening' || mode === 'speaking' || mode === 'processing'

  useEffect(() => {
    let mounted = true
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion)
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (mounted) setReduceMotion(value)
    })
    return () => {
      mounted = false
      subscription.remove()
    }
  }, [])

  useEffect(() => {
    if (!running || reduceMotion) return
    const animation = Animated.loop(Animated.timing(rotation, {
      toValue: 1, duration: mode === 'processing' ? 6500 : 28000, easing: Easing.linear,
      isInteraction: false, useNativeDriver: Platform.OS !== 'web',
    }))
    animation.start()
    return () => animation.stop()
  }, [reduceMotion, mode, rotation, running])

  const inactive = mode === 'paused' || mode === 'unavailable'
  return (
    <View pointerEvents="none" aria-hidden importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.Image source={require('../../assets/waytone-wave.png')} accessible={false} fadeDuration={0}
        style={{
          position: 'absolute', width: size, height: size, opacity: inactive ? 0.48 : 1,
          transform: [{ rotate: rotation.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }],
        }} />
      {inactive ? (
        <Symbol name={mode === 'paused' ? 'pause' : 'warning'} size={size * 0.19}
          color={mode === 'paused' ? colors.muted : colors.caution} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: size * 0.016 }}>
          {[0.07, 0.15, 0.22, 0.14, 0.08].map((height, index) => (
            <View key={index} style={{
              width: size * 0.029, height: size * (mode === 'processing' ? 0.03 : height),
              borderRadius: size * 0.015, backgroundColor: colors.accent,
            }} />
          ))}
        </View>
      )}
    </View>
  )
})
