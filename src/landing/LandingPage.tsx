import React, { useState } from 'react';
import {
  Menu,
  X,
  Radio,
  MapPin,
  Users,
  ChevronRight,
  Waves,
  GitBranch,
  Brain,
  PlayCircle,
  ShieldCheck,
  CheckCircle2,
  Building2
} from 'lucide-react';

interface LandingPageProps {
  onLaunchDashboard: (role?: 'authority' | 'citizen', tab?: string) => void;
}

interface MapPinData {
  id: string;
  name: string;
  type: 'critical' | 'advisory' | 'info';
  left: string;
  top: string;
  details: string;
  sentAgo: string;
}

const MAP_PINS: MapPinData[] = [
  { id: 'pin-1', name: 'Velachery — Flood Watch', type: 'critical', left: '22%', top: '36%', details: 'Water depth 2.8ft near bus stand. Sluice overflow active.', sentAgo: '38s ago' },
  { id: 'pin-2', name: 'Guindy Subway — Submerged', type: 'critical', left: '58%', top: '24%', details: 'Depth 1.9m. GST Road detour in effect.', sentAgo: '5m ago' },
  { id: 'pin-3', name: 'Kotturpuram — River Stage', type: 'advisory', left: '76%', top: '44%', details: 'Adyar discharge 1,450 m³/s. Backwater overlap detected.', sentAgo: '12m ago' },
  { id: 'pin-4', name: 'Taramani Canal — Pumping', type: 'info', left: '41%', top: '60%', details: '500HP pump #1 deployed, 120L/s discharge.', sentAgo: '14m ago' },
  { id: 'pin-5', name: 'NDRF Fleet A — Active', type: 'critical', left: '16%', top: '68%', details: '4 units deployed, Sector 4 rescue in progress.', sentAgo: '22m ago' },
  { id: 'pin-6', name: 'Velachery Relief Camp', type: 'info', left: '64%', top: '72%', details: 'Capacity 1,200 · 480 occupied · medical unit active.', sentAgo: '31m ago' },
];

const PIN_COLOR: Record<MapPinData['type'], string> = {
  critical: '#d45b5b',
  advisory: '#d49a3a',
  info: '#4ea1d3',
};

const WORKFLOW = [
  { step: 'SENSE', desc: 'Ingest weather, river discharge, satellite and citizen reports as they arrive.' },
  { step: 'FUSE', desc: 'Reconcile signals from different sources into one situational picture per zone.' },
  { step: 'ASSESS', desc: 'Score risk per zone and flag cascading exposure across infrastructure.' },
  { step: 'SIMULATE', desc: 'Run what-if scenarios against resourcing and evacuation options.' },
  { step: 'DECIDE', desc: 'Surface a ranked response plan with the evidence behind it.' },
  { step: 'RESPOND', desc: 'Dispatch resources and publish alerts to the affected population.' },
  { step: 'VERIFY', desc: 'Track outcomes against the plan and feed results back into the model.' },
];

export default function LandingPage({ onLaunchDashboard }: LandingPageProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [hoveredPin, setHoveredPin] = useState<MapPinData>(MAP_PINS[0]);

  return (
    <div className="min-h-screen bg-[#0b0f14] text-[#e7ebef] font-sans selection:bg-brand/30 selection:text-white overflow-x-hidden">

      {/* HEADER */}
      <header className="sticky inset-x-0 top-0 z-50 border-b border-[#27313b] bg-[#0b0f14]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <a href="#" className="flex items-center gap-2.5 select-none">
            <div className="flex h-6 w-6 items-center justify-center border border-brand text-brand">
              <Waves className="h-3.5 w-3.5" />
            </div>
            <span className="text-sm font-bold tracking-tight text-white uppercase">
              ResQNet<span className="text-brand"> AI</span>
            </span>
          </a>

          <nav className="hidden items-center gap-6 md:flex">
            <a href="#workflow" className="text-xs font-medium uppercase tracking-wider text-[#8995a1] transition-colors hover:text-white">Workflow</a>
            <a href="#capabilities" className="text-xs font-medium uppercase tracking-wider text-[#8995a1] transition-colors hover:text-white">Capabilities</a>
            <a href="#trust" className="text-xs font-medium uppercase tracking-wider text-[#8995a1] transition-colors hover:text-white">Trust &amp; evidence</a>
          </nav>

          <div className="flex items-center gap-2">
            <button
              onClick={() => onLaunchDashboard('authority', 'twin_map')}
              className="hidden items-center gap-1.5 border border-brand/50 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-brand transition-colors hover:bg-brand/10 sm:flex"
            >
              Authority console
            </button>
            <button
              onClick={() => onLaunchDashboard('citizen', 'twin_map')}
              className="hidden items-center gap-1.5 border border-[#27313b] px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-[#e7ebef] transition-colors hover:border-[#4ea1d3]/50 sm:flex"
            >
              Citizen portal
            </button>
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="inline-flex h-8 w-8 items-center justify-center border border-[#27313b] text-white md:hidden"
              aria-label="Toggle menu"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-[#27313b] bg-[#0b0f14] px-4 py-3 md:hidden">
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => { setMobileMenuOpen(false); onLaunchDashboard('authority', 'twin_map'); }}
                className="border border-brand/50 px-3 py-2 text-xs font-bold uppercase text-brand"
              >
                Authority console
              </button>
              <button
                onClick={() => { setMobileMenuOpen(false); onLaunchDashboard('citizen', 'twin_map'); }}
                className="border border-[#27313b] px-3 py-2 text-xs font-bold uppercase text-[#e7ebef]"
              >
                Citizen portal
              </button>
            </div>
          </div>
        )}
      </header>

      <main>
        {/* HERO */}
        <section className="relative border-b border-[#27313b]">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:gap-12 lg:py-20">

            <div className="flex flex-col items-start text-left">
              <div className="inline-flex items-center gap-2 border border-[#27313b] px-2.5 py-1 select-none">
                <span className="h-1.5 w-1.5 bg-brand" />
                <span className="mono text-[10px] uppercase tracking-[0.15em] text-[#8995a1]">
                  Operational intelligence · urban disaster response
                </span>
              </div>

              <h1 className="mt-5 text-3xl sm:text-4xl lg:text-[2.75rem] font-bold tracking-tight leading-[1.15] text-white">
                ResQNet AI
              </h1>
              <p className="mt-2 text-lg text-[#c3cad2] font-medium">
                Operational intelligence for urban disaster response.
              </p>

              <p className="mt-5 max-w-lg text-sm text-[#8995a1] leading-relaxed">
                Weather telemetry, river discharge, satellite feeds and citizen reports arrive
                fragmented, from different systems, on different timelines. ResQNet AI fuses them
                into one situational picture per zone, and turns that picture into an explainable
                response plan — evidence, confidence and assumptions included, human approval required.
              </p>

              <div className="mt-8 w-full max-w-lg space-y-2.5">
                <button
                  onClick={() => onLaunchDashboard('authority', 'twin_map')}
                  className="group flex w-full items-center justify-between border border-brand/50 bg-brand/5 px-4 py-3 text-left transition-colors hover:bg-brand/10"
                >
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wide text-white">Authority command console</div>
                    <div className="mt-0.5 text-[11px] text-[#8995a1]">Digital twin map, dispatch, simulation, decision support</div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-brand transition-transform group-hover:translate-x-0.5" />
                </button>
                <button
                  onClick={() => onLaunchDashboard('citizen', 'twin_map')}
                  className="group flex w-full items-center justify-between border border-[#27313b] px-4 py-3 text-left transition-colors hover:border-[#4ea1d3]/40 hover:bg-white/[0.02]"
                >
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wide text-white">Citizen portal</div>
                    <div className="mt-0.5 text-[11px] text-[#8995a1]">Public flood map, shelter status, incident reporting</div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#8995a1] transition-transform group-hover:translate-x-0.5" />
                </button>
              </div>

              <ul className="mt-8 grid grid-cols-1 gap-x-6 gap-y-2 text-xs text-[#8995a1] sm:grid-cols-2">
                <li className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-[#4f9d69] shrink-0" /> No account required for public access</li>
                <li className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-[#4f9d69] shrink-0" /> Explainable AI recommendations, not black-box scores</li>
                <li className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-[#4f9d69] shrink-0" /> Human approval required for dispatch actions</li>
                <li className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-[#4f9d69] shrink-0" /> Fallback data paths when a live source is unavailable</li>
              </ul>
            </div>

            {/* Map preview */}
            <div className="relative">
              <div className="relative w-full overflow-hidden border border-[#27313b] bg-[#11171e]">
                <div className="flex items-center justify-between border-b border-[#27313b] bg-[#161d25] px-3 py-2">
                  <span className="mono text-[9px] uppercase tracking-[0.15em] text-[#8995a1]">
                    situational_view / chennai_south
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 bg-[#d45b5b] animate-pulse" />
                    <span className="mono text-[9px] uppercase tracking-[0.15em] text-[#8995a1]">simulated demo feed</span>
                  </div>
                </div>

                <div className="relative h-[320px] sm:h-[380px] overflow-hidden bg-[#0e1319]">
                  <div className="absolute inset-0 dot-grid opacity-20" />
                  <div
                    className="absolute inset-0 opacity-[0.15]"
                    style={{
                      backgroundImage:
                        'linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)',
                      backgroundSize: '40px 40px',
                    }}
                  />

                  <svg viewBox="0 0 600 700" className="absolute inset-0 h-full w-full opacity-50" preserveAspectRatio="none">
                    <path d="M 80 280 C 180 320, 280 290, 360 350 S 520 370, 580 420" fill="none" stroke="#4ea1d3" strokeOpacity="0.35" strokeWidth="5" strokeLinecap="round" />
                    <path d="M 70 510 C 150 460, 240 470, 320 430 S 460 410, 540 360" fill="none" stroke="#4ea1d3" strokeOpacity="0.2" strokeWidth="2" strokeDasharray="3 6" strokeLinecap="round" />
                  </svg>

                  {MAP_PINS.map((pin) => {
                    const isHovered = hoveredPin.id === pin.id;
                    const color = PIN_COLOR[pin.type];
                    return (
                      <button
                        key={pin.id}
                        className="absolute z-20 -translate-x-1/2 -translate-y-1/2 cursor-pointer"
                        style={{ left: pin.left, top: pin.top }}
                        onMouseEnter={() => setHoveredPin(pin)}
                        onFocus={() => setHoveredPin(pin)}
                        aria-label={pin.name}
                      >
                        <span
                          className={`block h-2.5 w-2.5 rounded-full ring-2 transition-all ${isHovered ? 'scale-125 ring-white' : 'ring-white/30'}`}
                          style={{ background: color }}
                        />
                      </button>
                    );
                  })}

                  <div className="absolute left-3 bottom-3 right-3 z-30 sm:right-auto sm:max-w-[260px]">
                    <div className="border border-[#27313b] bg-[#11171e]/95 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="mono text-[9px] uppercase tracking-[0.15em]" style={{ color: PIN_COLOR[hoveredPin.type] }}>
                          {hoveredPin.type}
                        </span>
                        <span className="mono text-[9px] text-[#8995a1]">{hoveredPin.sentAgo}</span>
                      </div>
                      <p className="mt-1.5 text-xs font-semibold text-white leading-tight">{hoveredPin.name}</p>
                      <p className="mt-1 text-[11px] text-[#8995a1] leading-normal">{hoveredPin.details}</p>
                    </div>
                  </div>

                  <div className="absolute right-3 top-3 z-30 hidden flex-col gap-1 border border-[#27313b] bg-[#11171e]/90 px-2.5 py-2 sm:flex">
                    <div className="flex items-center gap-1.5 text-[9px] font-mono uppercase tracking-wide text-[#8995a1]">
                      <span className="h-1.5 w-1.5" style={{ background: PIN_COLOR.critical }} /> Critical
                    </div>
                    <div className="flex items-center gap-1.5 text-[9px] font-mono uppercase tracking-wide text-[#8995a1]">
                      <span className="h-1.5 w-1.5" style={{ background: PIN_COLOR.advisory }} /> Advisory
                    </div>
                    <div className="flex items-center gap-1.5 text-[9px] font-mono uppercase tracking-wide text-[#8995a1]">
                      <span className="h-1.5 w-1.5" style={{ background: PIN_COLOR.info }} /> Info
                    </div>
                  </div>
                </div>
              </div>
              <p className="mt-2 text-[10px] text-[#8995a1] font-mono">
                Preview uses illustrative scenario data — not a live feed.
              </p>
            </div>
          </div>
        </section>

        {/* PROBLEM / VALUE */}
        <section className="border-b border-[#27313b] bg-[#0b0f14]">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
            <p className="mono text-[10px] uppercase tracking-[0.15em] text-brand font-bold">The problem</p>
            <div className="mt-4 grid gap-6 lg:grid-cols-3">
              <div className="border border-[#27313b] bg-[#11171e] p-5">
                <span className="mono text-[10px] text-[#8995a1]">01</span>
                <h3 className="mt-2 text-sm font-bold text-white">Fragmented signals</h3>
                <p className="mt-2 text-xs text-[#8995a1] leading-relaxed">
                  Weather, river discharge, satellite imagery and citizen reports each live in a
                  separate system, updated on a separate schedule.
                </p>
              </div>
              <div className="border border-[#27313b] bg-[#11171e] p-5">
                <span className="mono text-[10px] text-[#8995a1]">02</span>
                <h3 className="mt-2 text-sm font-bold text-white">Unified situational picture</h3>
                <p className="mt-2 text-xs text-[#8995a1] leading-relaxed">
                  ResQNet AI reconciles those sources per zone, so command staff see one current
                  state instead of five disconnected dashboards.
                </p>
              </div>
              <div className="border border-[#27313b] bg-[#11171e] p-5">
                <span className="mono text-[10px] text-[#8995a1]">03</span>
                <h3 className="mt-2 text-sm font-bold text-white">Explainable response decisions</h3>
                <p className="mt-2 text-xs text-[#8995a1] leading-relaxed">
                  Every recommendation ships with the evidence, confidence and assumptions behind
                  it — a human approves before anything is dispatched.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* WORKFLOW */}
        <section id="workflow" className="border-b border-[#27313b]">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
            <p className="mono text-[10px] uppercase tracking-[0.15em] text-brand font-bold">How it works</p>
            <h2 className="mt-3 text-2xl font-bold tracking-tight text-white">A closed-loop response workflow</h2>

            <div className="mt-8 flex flex-wrap gap-x-1 gap-y-4">
              {WORKFLOW.map((w, i) => (
                <React.Fragment key={w.step}>
                  <div className="w-full sm:w-[calc(50%-1.5rem)] lg:w-[calc(25%-1.5rem)] border border-[#27313b] bg-[#11171e] p-4">
                    <span className="mono text-[10px] text-brand font-bold">{String(i + 1).padStart(2, '0')}</span>
                    <h3 className="mt-1.5 text-xs font-bold uppercase tracking-wide text-white">{w.step}</h3>
                    <p className="mt-1.5 text-[11px] text-[#8995a1] leading-relaxed">{w.desc}</p>
                  </div>
                  {i < WORKFLOW.length - 1 && (
                    <div className="hidden items-center justify-center px-1 lg:flex">
                      <ChevronRight className="h-4 w-4 text-[#27313b]" />
                    </div>
                  )}
                </React.Fragment>
              ))}
            </div>
          </div>
        </section>

        {/* CAPABILITIES */}
        <section id="capabilities" className="border-b border-[#27313b] bg-[#0b0f14]">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
            <p className="mono text-[10px] uppercase tracking-[0.15em] text-brand font-bold">Capabilities</p>
            <h2 className="mt-3 max-w-2xl text-2xl font-bold tracking-tight text-white leading-tight">
              Built on the system's own architecture, not a feature checklist.
            </h2>

            <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              <div className="border border-[#27313b] bg-[#11171e] p-5">
                <MapPin className="h-4 w-4 text-brand" />
                <h3 className="mt-3 text-sm font-bold text-white">Geospatial risk intelligence</h3>
                <p className="mt-1.5 text-[11px] text-[#8995a1] leading-relaxed">Zone-level risk scoring fed by weather, river discharge and reported incidents.</p>
              </div>
              <div className="border border-[#27313b] bg-[#11171e] p-5">
                <GitBranch className="h-4 w-4 text-brand" />
                <h3 className="mt-3 text-sm font-bold text-white">Digital twin &amp; what-if simulation</h3>
                <p className="mt-1.5 text-[11px] text-[#8995a1] leading-relaxed">Model how a scenario evolves under different resourcing and evacuation choices before committing.</p>
              </div>
              <div className="border border-[#27313b] bg-[#11171e] p-5">
                <Brain className="h-4 w-4 text-brand" />
                <h3 className="mt-3 text-sm font-bold text-white">Explainable AI decision support</h3>
                <p className="mt-1.5 text-[11px] text-[#8995a1] leading-relaxed">Recommendations are shown with supporting evidence, not just a score — approval stays with a human.</p>
              </div>
              <div className="border border-[#27313b] bg-[#11171e] p-5">
                <Radio className="h-4 w-4 text-brand" />
                <h3 className="mt-3 text-sm font-bold text-white">Flood-aware evacuation routing</h3>
                <p className="mt-1.5 text-[11px] text-[#8995a1] leading-relaxed">Routes computed against real road geometry and adjusted around known hazard zones.</p>
              </div>
              <div className="border border-[#27313b] bg-[#11171e] p-5">
                <Users className="h-4 w-4 text-brand" />
                <h3 className="mt-3 text-sm font-bold text-white">Citizen incident reporting</h3>
                <p className="mt-1.5 text-[11px] text-[#8995a1] leading-relaxed">Anonymous, geolocated reports feed directly into the same situational picture command staff see.</p>
              </div>
              <div className="border border-[#27313b] bg-[#11171e] p-5">
                <Building2 className="h-4 w-4 text-brand" />
                <h3 className="mt-3 text-sm font-bold text-white">Resource-aware response planning</h3>
                <p className="mt-1.5 text-[11px] text-[#8995a1] leading-relaxed">Dispatch recommendations account for what's actually available — boats, ambulances, shelters, beds.</p>
              </div>
            </div>
          </div>
        </section>

        {/* TRUST */}
        <section id="trust" className="border-b border-[#27313b]">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
            <div className="grid gap-8 lg:grid-cols-[1fr_1.2fr] lg:items-start">
              <div>
                <p className="mono text-[10px] uppercase tracking-[0.15em] text-brand font-bold">Trust &amp; evidence</p>
                <h2 className="mt-3 text-2xl font-bold tracking-tight text-white leading-tight">
                  AI recommendations are not treated as certainty.
                </h2>
                <p className="mt-4 text-sm text-[#8995a1] leading-relaxed max-w-md">
                  Emergency response software should never imply more confidence than the
                  underlying data supports. ResQNet AI is built to show its work.
                </p>
              </div>
              <div className="border border-[#27313b] bg-[#11171e] p-5">
                <div className="flex items-center gap-2 border-b border-[#27313b] pb-3 mb-3">
                  <ShieldCheck className="h-4 w-4 text-[#4f9d69]" />
                  <span className="text-xs font-bold uppercase tracking-wide text-white">Every recommendation shows</span>
                </div>
                <ul className="space-y-2.5 text-xs text-[#c3cad2]">
                  <li className="flex items-start gap-2"><span className="mono text-[10px] text-brand font-bold mt-0.5">·</span> The evidence it was derived from</li>
                  <li className="flex items-start gap-2"><span className="mono text-[10px] text-brand font-bold mt-0.5">·</span> A confidence level, not a false-precision percentage</li>
                  <li className="flex items-start gap-2"><span className="mono text-[10px] text-brand font-bold mt-0.5">·</span> The affected area and population</li>
                  <li className="flex items-start gap-2"><span className="mono text-[10px] text-brand font-bold mt-0.5">·</span> Assumptions the model made</li>
                  <li className="flex items-start gap-2"><span className="mono text-[10px] text-brand font-bold mt-0.5">·</span> Data freshness / source status</li>
                  <li className="flex items-start gap-2"><span className="mono text-[10px] text-brand font-bold mt-0.5">·</span> A human approval step before dispatch</li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* CTA */}
        <section>
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
            <div className="border border-[#27313b] bg-[#11171e] p-8 sm:p-10">
              <div className="grid gap-8 lg:grid-cols-[1.3fr_1fr] lg:items-center">
                <div>
                  <p className="mono text-[10px] uppercase tracking-[0.15em] text-brand font-bold">Get started</p>
                  <h2 className="mt-3 text-2xl sm:text-3xl font-bold tracking-tight text-white leading-tight">
                    Choose a view to explore the current build.
                  </h2>
                  <p className="mt-3 text-sm text-[#8995a1] max-w-md">
                    Both views run against the same underlying data — the authority console adds
                    dispatch, simulation and decision-support tooling.
                  </p>
                </div>
                <div className="flex flex-col gap-2.5">
                  <button
                    onClick={() => onLaunchDashboard('authority', 'twin_map')}
                    className="group flex items-center justify-between border border-brand/50 bg-brand/5 px-4 py-3 text-left transition-colors hover:bg-brand/10"
                  >
                    <span className="text-xs font-bold uppercase tracking-wide text-white">Authority console</span>
                    <PlayCircle className="h-4 w-4 text-brand" />
                  </button>
                  <button
                    onClick={() => onLaunchDashboard('citizen', 'twin_map')}
                    className="group flex items-center justify-between border border-[#27313b] px-4 py-3 text-left transition-colors hover:border-[#4ea1d3]/40"
                  >
                    <span className="text-xs font-bold uppercase tracking-wide text-white">Citizen portal</span>
                    <PlayCircle className="h-4 w-4 text-[#8995a1]" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#27313b] py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-3 px-4 text-[11px] text-[#8995a1] sm:flex-row sm:items-center sm:px-6">
          <span>© {new Date().getFullYear()} ResQNet AI</span>
          <span className="mono text-[10px] uppercase tracking-wide">Pilot scope · South Chennai flood response</span>
        </div>
      </footer>
    </div>
  );
}
