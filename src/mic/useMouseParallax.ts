import { useState, useEffect, useCallback, useRef } from 'react'

interface ParallaxOffset {
  x: number
  y: number
}

interface UseMouseParallaxOptions {
  intensity?: number
  disabled?: boolean
}

/**
 * Hook that tracks mouse position and returns parallax offset values.
 *
 * Creates a subtle parallax effect by converting mouse position to normalized
 * offset values that can be applied to elements (e.g., background gradients).
 *
 * Features:
 * - Normalizes mouse position to -1 to 1 range centered on viewport
 * - Reduces vertical movement by 50% for more natural feel
 * - Respects prefers-reduced-motion accessibility setting
 * - Automatically disables on touch devices
 *
 * @param options - Configuration options
 * @param options.intensity - Multiplier for the parallax effect (default: 20)
 * @param options.disabled - Whether to disable the effect entirely (default: false)
 * @returns ParallaxOffset with x and y values based on mouse position
 *
 * @example
 * ```tsx
 * const { x, y } = useMouseParallax({ intensity: 30 });
 *
 * return (
 *   <div style={{ transform: `translate(${x}px, ${y}px)` }}>
 *     Parallax content
 *   </div>
 * );
 * ```
 */
export function useMouseParallax(options: UseMouseParallaxOptions = {}): ParallaxOffset {
  const { intensity = 20, disabled = false } = options
  const [offset, setOffset] = useState<ParallaxOffset>({ x: 0, y: 0 })
  const lastUpdateRef = useRef(0)

  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      // Throttle to 60fps (16ms) for performance
      const now = Date.now()
      if (now - lastUpdateRef.current < 16) return
      lastUpdateRef.current = now

      // Normalize to -1 to 1 range centered on viewport
      const x = (e.clientX / window.innerWidth - 0.5) * 2
      const y = (e.clientY / window.innerHeight - 0.5) * 2
      setOffset({
        x: x * intensity,
        y: y * intensity * 0.5, // Reduce vertical movement
      })
    },
    [intensity],
  )

  useEffect(() => {
    // Skip if disabled or user prefers reduced motion
    if (disabled) return
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    // Skip on touch devices
    if (typeof window !== 'undefined' && 'ontouchstart' in window) return

    window.addEventListener('mousemove', handleMouseMove)
    return () => window.removeEventListener('mousemove', handleMouseMove)
  }, [handleMouseMove, disabled])

  return offset
}
