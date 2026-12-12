import { Link } from 'react-router-dom'
import { WatchioLogo } from '@/components/common/WatchioLogo'
import { FOOTER_LINKS } from '@/config/navigation'
import { BRAND, ROUTES } from '@/config/constants'

export function Footer() {
  return (
    <footer className="border-t border-white/[0.08] bg-[#0D1020] py-12 text-sm text-[#A1A1AA]">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-4">
          {/* Brand Summary */}
          <div className="md:col-span-2 space-y-4">
            <Link
              to={ROUTES.DISCOVER}
              className="inline-flex rounded-xl py-1 focus-visible:outline-2 focus-visible:outline-[#8B5CF6] focus-visible:outline-offset-2"
            >
              <WatchioLogo variant="full" size="md" showTagline />
            </Link>
            <p className="max-w-sm text-sm leading-relaxed text-[#A1A1AA]">
              A cinematic movie and TV-series discovery platform built for side-by-side comparison, curated watchlists, and thoughtful recommendations.
            </p>
          </div>

          {/* Application Links */}
          <div>
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-[#F8FAFC]">
              Application
            </h3>
            <ul className="space-y-2.5">
              {FOOTER_LINKS.application.map((item) => (
                <li key={item.to}>
                  <Link to={item.to} className="hover:text-[#F8FAFC] transition-colors">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Account Links */}
          <div>
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-[#F8FAFC]">
              Account
            </h3>
            <ul className="space-y-2.5">
              {FOOTER_LINKS.account.map((item) => (
                <li key={item.to}>
                  <Link to={item.to} className="hover:text-[#F8FAFC] transition-colors">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-start justify-between gap-4 border-t border-white/[0.06] pt-6 text-xs text-[#9CA3AF] sm:flex-row sm:items-center">
          <p>
            © {new Date().getFullYear()} {BRAND.name}. {BRAND.tagline}
          </p>
          <p>Movies &amp; TV Series — {BRAND.tagline}</p>
        </div>
      </div>
    </footer>
  )
}
