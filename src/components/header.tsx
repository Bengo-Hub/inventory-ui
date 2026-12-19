'use client';

import { useAuthStore } from '@/store/auth';
import { useSubscription } from '@/hooks/use-subscription';
import { useState } from 'react';
import { Bell, ChevronDown, Menu, Search, Settings, User } from 'lucide-react';
import { ThemeToggle } from './theme-toggle';
import { useBranding } from '@/providers/branding-provider';
import { OutletFilter } from './outlet-filter';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useVisibleServices, AppSwitcherGrid, AppSwitcherTrigger, type ServiceKey } from '@bengo-hub/shared-ui-lib/app-switcher';
import { AccountPanel } from '@bengo-hub/shared-ui-lib/account-panel';

const AUTH_API_URL =
  process.env.NEXT_PUBLIC_AUTH_API_URL ||
  process.env.NEXT_PUBLIC_SSO_URL ||
  'https://sso.codevertexafrica.com';

// Canonical service list (labels/icons/coverage, incl. 'coming-soon' entries) lives in
// shared-ui-lib's app-switcher now — see useVisibleServices below.
const SERVICE_URLS: Partial<Record<ServiceKey, string>> = {
  treasury: process.env.NEXT_PUBLIC_TREASURY_UI_URL ?? 'https://books.codevertexafrica.com',
  pos: process.env.NEXT_PUBLIC_POS_UI_URL ?? 'https://pos.codevertexafrica.com',
  logistics: process.env.NEXT_PUBLIC_LOGISTICS_UI_URL ?? 'https://logistics.codevertexafrica.com',
  marketflow: process.env.NEXT_PUBLIC_MARKETFLOW_UI_URL ?? 'https://marketflow.codevertexafrica.com',
  erp: process.env.NEXT_PUBLIC_ERP_UI_URL ?? 'https://erp.codevertexafrica.com',
  ordering: process.env.NEXT_PUBLIC_ORDERING_UI_URL ?? 'https://ordering.codevertexafrica.com',
  subscriptions: process.env.NEXT_PUBLIC_SUBSCRIPTIONS_UI_URL ?? 'https://pricing.codevertexafrica.com',
  auth: process.env.NEXT_PUBLIC_AUTH_UI_URL ?? 'https://accounts.codevertexafrica.com',
  projects: process.env.NEXT_PUBLIC_PROJECTS_UI_URL ?? 'https://projects.codevertexafrica.com',
  afya: process.env.NEXT_PUBLIC_HOSPITAL_UI_URL ?? 'https://afya.codevertexafrica.com',
  ticketing: process.env.NEXT_PUBLIC_TICKETING_UI_URL ?? 'https://ticketing.codevertexafrica.com',
  library: process.env.NEXT_PUBLIC_LIBRARY_UI_URL ?? 'https://library.codevertexafrica.com',
  truload: process.env.NEXT_PUBLIC_TRULOAD_UI_URL ?? 'https://truload.codevertexafrica.com',
};

function displayName(user: { fullName?: string; name?: string; email?: string } | null): string {
  if (!user) return 'Account';
  return user.fullName ?? user.name ?? user.email?.split('@')[0] ?? 'Account';
}

interface HeaderProps {
  onMenuClick?: () => void;
}

export function Header({ onMenuClick }: HeaderProps) {
  const params = useParams();
  const orgSlug = (params?.orgSlug as string) || 'codevertex';
  const user = useAuthStore((state) => state.user);
  const session = useAuthStore((state) => state.session);
  const logout = useAuthStore((state) => state.logout);
  const redirectToSSO = useAuthStore((state) => state.redirectToSSO);
  const { getServiceTitle } = useBranding();
  // The App Store shows every real service to every authenticated user in the tenant — each
  // destination service already enforces its own RBAC + subscription gating on arrival, so
  // pre-filtering the directory here just hid apps that were actually reachable.
  // A service outside the plan stays visible as "Not in your plan" with a link to the plans page
  // (shared-ui-lib default), so tenants discover the rest of the suite without hitting a 403.
  const { activeServiceTags } = useSubscription();
  const services = useVisibleServices({
    orgSlug,
    urls: SERVICE_URLS,
    canManageLinks: true,
    activeServiceTags,
    upgradeUrl: SERVICE_URLS.subscriptions ? `${SERVICE_URLS.subscriptions}/${orgSlug}` : null,
  });
  const [profileOpen, setProfileOpen] = useState(false);
  const isAuthenticated = !!user && !!session;
  const name = displayName(user);
  const role = user?.roles?.[0];

  return (
    <header className="h-20 border-b border-border bg-background/80 backdrop-blur-md sticky top-0 z-30 px-4 sm:px-8 flex items-center justify-between">
      <div className="flex items-center gap-4 flex-1 min-w-0 overflow-hidden">
        {/* overflow-hidden keeps the title + filters from colliding on tablet widths, and clips
          anything positioned inside it. Every dropdown opened from this group (outlet / tenant
          filters) MUST render through AnchoredPortal (components/ui/anchored-portal.tsx) — an
          `absolute top-full` panel here gets cut off at the header's bottom edge. */}
        <button
          type="button"
          onClick={onMenuClick}
          className="lg:hidden p-2 rounded-xl hover:bg-accent transition-colors shrink-0"
          aria-label="Open menu"
        >
          <Menu className="h-5 w-5 text-muted-foreground" />
        </button>
        <div className="flex items-center gap-2 sm:gap-6 min-w-0 flex-1">
          {/* truncate needs an actual bound to do anything — `sm:max-w-none` used to remove it
              outright from 640px up, letting the title contend with the search box (md:+) and the
              always-visible OutletFilter for the same space on tablet instead of yielding to them.
              Bounded through the tablet tier; only genuinely unbounded once desktop width (lg+)
              has room to spare. */}
          <h1 className="hidden sm:block text-lg sm:text-xl font-black tracking-tight text-foreground uppercase truncate max-w-28 md:max-w-36 lg:max-w-none">
            {getServiceTitle('Inventory', 'inventory')}
          </h1>
          {/* Deferred to lg: (was md:), matching pos-ui's header — at tablet width this fixed
              320px search box left too little room for the title + the always-visible
              OutletFilter, so it now waits for genuine desktop width. */}
          <div className="hidden lg:flex relative w-80 max-w-full group ml-4">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
            <input
              placeholder="Search items, SKUs..."
              className="w-full h-10 bg-accent/50 border-none rounded-xl py-1.5 pl-10 pr-4 text-sm focus:ring-1 focus:ring-primary/30 transition-all outline-none"
            />
          </div>
          {/* Outlet switcher stays accessible on mobile (essential for multi-outlet tenants).
              min-w-0 lets it shrink+truncate instead of being pushed off-screen on phones. */}
          <OutletFilter className="block min-w-0 shrink" />
        </div>
      </div>

      <div className="flex items-center gap-1 sm:gap-3">
        <button className="relative group p-2.5 rounded-xl hover:bg-accent transition-all">
          <Bell className="h-5 w-5 text-muted-foreground group-hover:text-primary transition-colors" />
          <span className="absolute top-2.5 right-2.5 w-2 h-2 bg-rose-500 rounded-full border-2 border-background" />
        </button>

        <ThemeToggle />

        {isAuthenticated && <AppSwitcherTrigger services={services} />}

        <div className="h-8 w-[1px] bg-border mx-1 hidden sm:block" />

        {isAuthenticated && (
          <div className="relative">
            <button
              type="button"
              onClick={() => setProfileOpen((v) => !v)}
              className="flex items-center gap-3 rounded-2xl hover:bg-accent p-1 transition-all group"
              aria-expanded={profileOpen}
              aria-haspopup="true"
              aria-label="Open profile menu"
            >
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-primary/20 text-primary flex items-center justify-center font-bold text-xs shadow-sm transition-transform group-hover:scale-105">
                {name[0]?.toUpperCase() ?? <User className="h-5 w-5" />}
              </div>
              <div className="hidden md:block text-left mr-1">
                <p className="text-xs font-black text-foreground truncate max-w-[120px]">{name}</p>
                <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">{role || 'Manager'}</p>
              </div>
              <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform duration-300 ${profileOpen ? 'rotate-180' : ''}`} />
            </button>

            <AccountPanel
              open={profileOpen}
              onClose={() => setProfileOpen(false)}
              user={{ name, email: user?.email ?? '' }}
              onSignOut={() => {
                setProfileOpen(false);
                void logout();
              }}
              // Listed only when two or more of the person's organisations have inventory and they
              // own or administer them; switching signs in again for that organisation.
              orgSwitcher={{
                authApiBase: AUTH_API_URL,
                getAccessToken: () => useAuthStore.getState().session?.accessToken,
                service: 'inventory',
                currentSlug: orgSlug,
                userKey: user?.id ?? user?.email ?? null,
                onSwitch: (slug) => void redirectToSSO(slug, `/${slug}`),
              }}
            >
              <div className="flex flex-col gap-3">
                <p className="text-center text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                  {role || 'Manager'}
                </p>
                <Link
                  href={`/${orgSlug}/settings`}
                  onClick={() => setProfileOpen(false)}
                  className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-foreground hover:bg-secondary"
                >
                  <Settings className="h-4 w-4" /> Settings
                </Link>
                <AppSwitcherGrid services={services} onNavigate={() => setProfileOpen(false)} />
              </div>
            </AccountPanel>
          </div>
        )}
      </div>
    </header>
  );
}
