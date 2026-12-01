import logo from '../assets/ontrack-logo.jpg'
import '../styles/Logo.css'

type LogoProps = {
  /** Use "on-dark" over dark backgrounds so the black placeholder artwork renders light. */
  variant?: 'on-light' | 'on-dark'
  className?: string
}

/** Single place to swap in the final On Track logo artwork. */
export function Logo({ variant = 'on-light', className = '' }: LogoProps) {
  return (
    <img
      src={logo}
      alt="On Track"
      className={`brand-logo brand-logo-${variant} ${className}`.trim()}
    />
  )
}
