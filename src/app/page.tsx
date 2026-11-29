import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  Bell,
  Building2,
  Check,
  CheckCircle,
  CirclePlay,
  Clock3,
  Droplet,
  Layers,
  MapPin,
  Menu,
  Target,
  Users,
  Zap,
} from "lucide-react";

const navigation = [
  { label: "Home", href: "/" },
  { label: "About", href: "#about" },
  { label: "How it Works", href: "#how-it-works" },
  { label: "Network", href: "#network" },
  { label: "Contact", href: "#contact" },
];

const statistics = [
  { value: "< 5 min", label: "Response Time", icon: Zap },
  { value: "99.8%", label: "Matching Accuracy", icon: Target },
  { value: "50km", label: "Radius Coverage", icon: MapPin },
  { value: "24/7", label: "Active Operations", icon: Users },
];

const features = [
  {
    title: "Intelligent Matching",
    description:
      "Automatically matches blood requests with compatible, available, and verified donors in seconds.",
    icon: Layers,
  },
  {
    title: "Real-Time Coordination",
    description:
      "Live status tracking from request creation to fulfillment, ensuring quick and transparent response.",
    icon: Clock3,
  },
  {
    title: "Location Intelligence",
    description:
      "Finds the nearest verified resources (donors and blood banks) within a configurable radius.",
    icon: MapPin,
  },
];

const steps = [
  {
    number: "1",
    title: "Request",
    description: "Hospital creates an emergency request.",
    icon: Building2,
  },
  {
    number: "2",
    title: "Match",
    description: "Engine finds compatible resources.",
    icon: Layers,
  },
  {
    number: "3",
    title: "Notify & Respond",
    description: "Verified donors and blood banks are alerted.",
    icon: Bell,
  },
  {
    number: "4",
    title: "Fulfill",
    description: "Response is tracked until completion.",
    icon: CheckCircle,
  },
];

function NavigationLinks({
  className = "",
  variant = "header",
}: {
  className?: string;
  variant?: "header" | "mobile" | "footer";
}) {
  return (
    <nav aria-label="Main navigation" className={className}>
      {navigation.map((item) => {
        const isHome = item.label === "Home";
        const linkStyle =
          variant === "footer"
            ? "text-slate-300 hover:text-white"
            : isHome
              ? "rounded-full bg-rose-100 px-3 py-2 text-rose-800 hover:bg-rose-100"
              : "rounded-full px-3 py-2 text-slate-700 hover:bg-rose-50 hover:text-rose-800";

        return (
          <Link
            key={item.label}
            href={item.href}
            className={`text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600 focus-visible:ring-offset-2 ${linkStyle}`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

export default function Home() {
  return (
    <>
      <a
        href="#main-content"
        className="sr-only z-[60] rounded-md bg-white p-3 text-slate-900 focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to content
      </a>

      <header className="relative z-50 border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex h-[56px] max-w-[2200px] items-center justify-between gap-5 px-4 sm:px-6 xl:w-[82%] xl:px-0">
          <Link
            href="/"
            aria-label="RakhtSetu home"
            className="flex shrink-0 items-center gap-2.5"
          >
            <Image
              src="/rakthsetu-logo.png"
              alt=""
              width={48}
              height={48}
              priority
              className="h-11 w-11 object-contain"
            />
            <span className="text-lg font-extrabold tracking-tight text-slate-950">
              RakhtSetu
            </span>
            <span className="hidden border-l border-slate-300 pl-3 text-[10px] font-medium leading-4 text-slate-600 xl:block">
              Emergency Blood Coordination Network
            </span>
          </Link>

          <NavigationLinks
          variant="header"
          className="hidden items-center gap-1 xl:gap-2 lg:flex"
          />

          <div className="hidden shrink-0 items-center gap-3 lg:flex">
            <Link
              href="/login"
              className="rounded-lg border border-rose-700 px-5 py-2 text-xs font-bold text-rose-800 transition-colors hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700 focus-visible:ring-offset-2"
            >
              Sign In
            </Link>
            <Link
              href="/register"
              className="rounded-lg bg-rose-800 px-5 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-rose-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700 focus-visible:ring-offset-2"
            >
              Get Started
            </Link>
          </div>

          <details className="relative lg:hidden">
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded-full border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 [&::-webkit-details-marker]:hidden">
              <Menu aria-hidden="true" className="h-4 w-4" />
              Menu
            </summary>
            <div className="absolute right-0 top-full mt-3 w-64 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl">
              <NavigationLinks
                variant="mobile"
                className="flex flex-col gap-2"
              />
              <div className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-100 pt-4">
                <Link
                  href="/login"
                  className="rounded-lg border border-rose-700 px-3 py-2.5 text-center text-xs font-bold text-rose-800"
                >
                  Sign In
                </Link>
                <Link
                  href="/register"
                  className="rounded-lg bg-rose-800 px-3 py-2.5 text-center text-xs font-bold text-white"
                >
                  Get Started
                </Link>
              </div>
            </div>
          </details>
        </div>
      </header>

      <main id="main-content">
        <section
          id="top"
          className="relative overflow-hidden bg-gradient-to-r from-rose-50 via-white to-white"
        >
          <div className="relative mx-auto grid w-full grid-cols-1 items-stretch lg:grid-cols-[48%_52%] lg:items-center">
            <div className="relative z-10 py-10 pl-5 pr-5 sm:py-12 sm:pl-10 sm:pr-8 lg:py-10 lg:pl-[clamp(3rem,10.8vw,9.25rem)] lg:pr-7">
              <div className="max-w-[620px]">
                <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-rose-100 px-3 py-1 text-[11px] font-semibold text-rose-800">
                  <span className="h-1.5 w-1.5 rounded-full bg-rose-700" />
                  Emergency Blood Coordination Network
                </div>
                <h1 className="text-[2.25rem] font-extrabold leading-[1.05] tracking-tight text-slate-950 sm:text-5xl lg:text-[2.5rem] xl:text-[2.75rem] 2xl:text-[3rem]">
                  Every Second Matters.
                  <span className="block text-rose-800">
                    Every Match Counts.
                  </span>
                </h1>
                <p className="mt-3 max-w-[500px] text-sm leading-5 text-slate-600 sm:text-base lg:text-[16px]">
                  RakhtSetu connects emergency blood requirements with
                  verified, available resources through intelligent
                  location-aware coordination.
                </p>

                <div className="mt-4 flex flex-wrap gap-3">
                  <Link
                    href="/login"
                    className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-rose-800 px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-rose-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700 focus-visible:ring-offset-2"
                  >
                    <Droplet aria-hidden="true" className="h-4 w-4" />
                    Access Emergency Network
                    <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                  </Link>
                  <Link
                    href="#features"
                    className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-rose-700 px-6 py-3 text-sm font-bold text-rose-800 transition hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700 focus-visible:ring-offset-2"
                  >
                    <CirclePlay aria-hidden="true" className="h-4 w-4" />
                    Explore Platform
                  </Link>
                </div>

                <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-xs font-semibold text-slate-800">
                  <span className="inline-flex items-center gap-1.5">
                    <Check aria-hidden="true" className="h-3.5 w-3.5 text-rose-700" />
                    Verified Network
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Check aria-hidden="true" className="h-3.5 w-3.5 text-rose-700" />
                    Real-time Matching
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Check aria-hidden="true" className="h-3.5 w-3.5 text-rose-700" />
                    Location Aware
                  </span>
                </div>
              </div>
            </div>

            <div className="relative h-60 w-full overflow-hidden bg-slate-200 sm:h-72 lg:min-h-[360px] lg:bg-transparent">
              <Image
                src="/blood-donation-hero.jpg"
                alt="A healthcare professional assisting a blood donor"
                fill
                priority
                sizes="(max-width: 1023px) 100vw, 52vw"
                className="object-cover object-center"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/20 to-transparent lg:bg-gradient-to-r lg:from-slate-950/5 lg:via-transparent lg:to-slate-950/10" />
              <svg
                aria-hidden="true"
                viewBox="0 0 240 400"
                preserveAspectRatio="none"
                className="absolute -left-px top-0 hidden h-full w-[230px] lg:block"
              >
                <path
                  d="M0 0h210c-39 63-77 132-112 204C65 279 39 345 0 400V0Z"
                  fill="#fff1f2"
                  fillOpacity=".82"
                />
                <path
                  d="M210 0c-39 63-77 132-112 204C65 279 39 345 0 400"
                  fill="none"
                  stroke="#b91c32"
                  strokeWidth="10"
                />
              </svg>
            </div>
          </div>
        </section>

        <section
          id="network"
          aria-label="RakhtSetu network statistics"
          className="relative z-20 mx-auto -mt-14 mb-4 w-[calc(100%-2rem)] max-w-[2200px] rounded-2xl border border-rose-100 bg-white shadow-[0_10px_28px_rgba(54,24,34,0.13)] sm:w-[calc(100%-3rem)] xl:w-[80%] lg:mb-5"
        >
          <div className="grid grid-cols-2 md:grid-cols-4">
            {statistics.map((statistic, index) => {
              const Icon = statistic.icon;
              return (
                <div
                  key={statistic.label}
                  className={`flex min-h-[82px] items-center justify-center gap-3 px-3 py-4 sm:gap-5 sm:px-6 ${
                    index % 2 === 0 ? "border-r border-slate-200" : ""
                  } ${index < 2 ? "border-b border-slate-200 md:border-b-0" : ""} ${
                    index < 3 ? "md:border-r md:border-slate-200" : ""
                  }`}
                >
                  <Icon
                    aria-hidden="true"
                    className="h-7 w-7 shrink-0 text-rose-700 sm:h-8 sm:w-8"
                    strokeWidth={2}
                  />
                  <div>
                    <p className="text-xl font-extrabold leading-tight tracking-tight text-slate-950 sm:text-[28px]">
                      {statistic.value}
                    </p>
                    <p className="mt-1 text-[11px] font-medium leading-tight text-slate-600 sm:text-[13px]">
                      {statistic.label}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section
          id="about"
          className="scroll-mt-20 bg-white px-4 pb-6 sm:px-6 lg:pb-8"
        >
          <div id="features" className="mx-auto max-w-[2200px] scroll-mt-20 xl:w-[80%]">
            <div className="mb-4 text-center">
              <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-rose-700">
                Why RakhtSetu
              </p>
              <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
                WHAT MAKES US DIFFERENT
              </h2>
              <span className="mx-auto mt-2 block h-0.5 w-9 rounded-full bg-rose-700" />
            </div>

            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {features.map((feature) => {
                const Icon = feature.icon;
                return (
                  <article
                    key={feature.title}
                    className="group relative flex min-h-[116px] items-center gap-4 overflow-hidden rounded-xl border border-slate-200 bg-white p-4 shadow-[0_4px_14px_rgba(40,25,32,0.07)] transition duration-200 hover:-translate-y-0.5 hover:border-rose-200 hover:shadow-[0_8px_22px_rgba(40,25,32,0.11)] sm:p-5"
                  >
                    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-700">
                      <Icon aria-hidden="true" className="h-7 w-7" />
                    </span>
                    <div className="relative z-10 min-w-0">
                      <h3 className="text-base font-extrabold leading-tight text-slate-950 sm:text-lg">
                        {feature.title}
                      </h3>
                      <p className="mt-1.5 text-[13px] leading-[1.4] text-slate-600">
                        {feature.description}
                      </p>
                    </div>
                    <div
                      aria-hidden="true"
                      className="absolute -bottom-5 -right-2 h-12 w-20 rounded-tl-[100%] border-l-2 border-t-2 border-rose-300 bg-rose-100/80 transition group-hover:bg-rose-200"
                    />
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section
          id="how-it-works"
          className="relative scroll-mt-20 overflow-hidden bg-rose-50/60 px-4 py-5 sm:px-6 lg:py-6"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-20 left-1/2 h-32 w-[120%] -translate-x-1/2 rounded-[50%] bg-white"
          />
          <div className="relative mx-auto max-w-[2200px] xl:w-[80%]">
            <div className="mb-5 text-center">
              <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-rose-700">
                The Process
              </p>
              <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
                How the Network Operates
              </h2>
            </div>

            <div className="relative grid gap-5 before:absolute before:bottom-8 before:left-7 before:top-8 before:w-px before:bg-rose-200 md:grid-cols-2 md:before:hidden lg:grid-cols-4">
              {steps.map((step, index) => {
                const Icon = step.icon;
                return (
                  <article
                    key={step.number}
                    className="relative grid grid-cols-[60px_1fr] items-center gap-4 lg:flex lg:items-center lg:gap-4 lg:pr-7 lg:text-left"
                  >
                    <span className="relative z-10 flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-rose-100 bg-white text-rose-700 shadow-[0_3px_10px_rgba(80,30,40,0.09)] lg:h-16 lg:w-16">
                      <Icon aria-hidden="true" className="h-7 w-7 lg:h-8 lg:w-8" />
                    </span>
                    <div className="py-1 lg:pt-0">
                      <p className="text-xs font-extrabold uppercase tracking-wide text-rose-700">
                        {step.number}. {step.title}
                      </p>
                      <p className="mt-1 text-xs leading-4 text-slate-700">
                        {step.description}
                      </p>
                    </div>
                    {index < steps.length - 1 && (
                      <ArrowRight
                        aria-hidden="true"
                        className="absolute -right-4 top-1/2 hidden h-6 w-12 -translate-y-1/2 text-rose-600 lg:block"
                      />
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section
          id="contact"
          className="scroll-mt-20 bg-white px-4 py-4 sm:px-6"
        >
          <div className="relative mx-auto flex w-[calc(100%-2rem)] max-w-[2200px] flex-col items-start justify-between gap-5 overflow-hidden rounded-2xl bg-gradient-to-r from-rose-800 via-rose-700 to-red-700 px-6 py-5 text-white shadow-[0_6px_18px_rgba(120,14,36,0.2)] sm:flex-row sm:items-center sm:px-9 xl:w-[82%]">
            <svg
              aria-hidden="true"
              viewBox="0 0 240 70"
              preserveAspectRatio="none"
              className="pointer-events-none absolute bottom-0 left-0 hidden h-full w-[260px] text-white/40 sm:block"
            >
              <path
                d="M0 37h74l12-3 10-22 12 49 14-35 8 11h20l8-5h82"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              />
            </svg>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-24 left-[42%] h-48 w-64 rounded-[50%] bg-white/5"
            />
            <div className="relative z-10 sm:pl-[170px]">
              <h2 className="text-xl font-extrabold tracking-tight sm:text-2xl">
                Be a Part of the Life-Saving Network
              </h2>
              <p className="mt-1 text-xs leading-5 text-rose-50 sm:text-sm">
                Join RakhtSetu and help ensure that no emergency goes unanswered.
              </p>
            </div>
            <Link
              href="/register"
              className="relative z-10 inline-flex min-h-10 w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-white px-5 py-2.5 text-xs font-extrabold text-rose-800 shadow-sm transition hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-rose-800 sm:w-auto"
            >
              <Droplet aria-hidden="true" className="h-4 w-4" />
              Register Now
              <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
            </Link>
          </div>
        </section>
      </main>

      <footer className="bg-[#101d2c] px-4 py-4 text-slate-300 sm:px-6">
        <div className="mx-auto grid max-w-[2200px] items-center gap-4 md:grid-cols-[1fr_auto_1.2fr] xl:w-[82%]">
          <Link
            href="/"
            aria-label="RakhtSetu home"
            className="flex items-center gap-2.5"
          >
            <Image
              src="/rakthsetu-logo.png"
              alt=""
              width={38}
              height={38}
              className="h-9 w-9 rounded-full object-contain"
            />
            <span className="text-base font-extrabold text-white">RakhtSetu</span>
            <span className="hidden border-l border-white/30 pl-2.5 text-[10px] leading-4 text-slate-300 sm:block">
              Emergency Blood Coordination Network
            </span>
          </Link>

          <NavigationLinks
            variant="footer"
            className="flex flex-wrap items-center gap-x-4 gap-y-2"
          />

          <div className="text-[10px] leading-4 text-slate-400 md:text-right">
            <p>RakhtSetu © 2026 | Emergency Coordination Network</p>
            <p>
              Disclaimer: This platform provides operational coordination.
              Clinical decisions remain with authorized medical professionals.
            </p>
          </div>
        </div>
      </footer>
    </>
  );
}
