/**
 * Centralized Motion for React (`motion/react`) variants & transitions.
 * Restricted strictly to GPU-composited properties (`transform`, `opacity`)
 * for smooth 60fps transitions and full reduced-motion compliance.
 */

export const WATCHIO_EASE = [0.22, 1, 0.36, 1]

export const pageTransitionVariants = {
  initial: { opacity: 0, y: 8 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.24, ease: WATCHIO_EASE }
  },
  exit: {
    opacity: 0,
    y: -6,
    transition: { duration: 0.16, ease: 'easeIn' }
  }
}

export const sectionRevealVariants = {
  hidden: { opacity: 0, y: 14 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.38, ease: WATCHIO_EASE }
  }
}

export const staggerContainerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.055,
      delayChildren: 0.04
    }
  }
}

export const cardRevealVariants = {
  hidden: { opacity: 0, y: 12 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.32, ease: WATCHIO_EASE }
  }
}

export const drawerSlideVariants = {
  closed: { x: '100%', opacity: 0.8 },
  open: {
    x: 0,
    opacity: 1,
    transition: { duration: 0.26, ease: WATCHIO_EASE }
  },
  exit: {
    x: '100%',
    opacity: 0.8,
    transition: { duration: 0.2, ease: 'easeIn' }
  }
}

export const hoverElevationProps = {
  whileHover: { y: -4 },
  transition: { duration: 0.2, ease: WATCHIO_EASE }
}

export const buttonTapProps = {
  whileTap: { scale: 0.98 },
  transition: { duration: 0.1 }
}

/**
 * Viewport trigger options for section scroll reveals.
 */
export const SECTION_VIEWPORT = {
  once: true,
  amount: 0.15
}
