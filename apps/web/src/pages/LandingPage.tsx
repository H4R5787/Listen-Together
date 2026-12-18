import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Clock,
  Disc3,
  ListMusic,
  Lock,
  MessageSquareHeart,
  Radio,
} from 'lucide-react';
import { Navbar } from '../components/layout/Navbar';
import { useFirebaseAuthStore } from '../stores/firebaseAuthStore';

const SYNC_STEPS = [
  {
    icon: Clock,
    step: '01',
    title: 'NTP Clock Offset Calibration',
    description:
      'Every device exchanges lightweight ping/pong timestamps with the server to measure round-trip latency and offset local clock skew.',
  },
  {
    icon: Radio,
    step: '02',
    title: 'Server-Authoritative State',
    description:
      'Play, pause, seek, and skip commands are sequenced and versioned on the server. All participants compute expected playback position from a single source of truth.',
  },
  {
    icon: Activity,
    step: '03',
    title: 'Continuous Drift Correction',
    description:
      'Clients compare actual player time against expected server time and correct drift beyond 200 ms without disruptive seek loops.',
  },
];

const FEATURES = [
  {
    icon: Lock,
    title: 'Private Invite-Only Rooms',
    description: 'Create an instant room with an unpredictable invite code. No account signup required.',
  },
  {
    icon: ListMusic,
    title: 'Flexible Queue Modes',
    description: 'Switch between First-Come First-Served, Take Turns round-robin, and Vote-to-Skip.',
  },
  {
    icon: MessageSquareHeart,
    title: 'Live Chat & Reactions',
    description: 'See who is actively listening, share reactions in real time, and react to every drop.',
  },
];

export function LandingPage() {
  const firebaseUser = useFirebaseAuthStore((s) => s.firebaseUser);

  return (
    <div className="min-h-screen bg-obsidian-950 text-zinc-100 flex flex-col">
      <Navbar />

      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-white/[0.06]">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(16,185,129,0.12),transparent_60%)]"
          />

          <div className="relative mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-24 text-center">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-1 text-xs font-medium text-emerald-300">
              <Disc3 className="h-3.5 w-3.5 animate-spin" style={{ animationDuration: '6s' }} />
              Real-time synchronized listening rooms
            </div>

            <h1 className="mt-6 text-3xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-white leading-[1.12]">
              Press play together,
              <br />
              <span className="text-emerald-400">wherever you are.</span>
            </h1>

            <p className="mx-auto mt-6 max-w-2xl text-base sm:text-lg text-zinc-400 leading-relaxed">
              Listen Together creates a private shared audio room where friends across cities or
              time zones listen to the exact same track at the exact same moment—with a shared
              queue, live reactions, and server-authoritative sync.
            </p>

            <div className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-4">
              <Link
                to="/create"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 hover:bg-emerald-400 px-7 py-3.5 text-sm font-semibold text-zinc-950 shadow-lg shadow-emerald-500/20 transition"
              >
                Create Listening Room
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/join"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-2xl glass-surface hover:bg-white/[0.08] px-7 py-3.5 text-sm font-semibold text-white transition"
              >
                Join with Room Code
              </Link>
              {firebaseUser && (
                <Link
                  to="/profile"
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 px-7 py-3.5 text-sm font-semibold text-emerald-300 transition"
                >
                  <ListMusic className="h-4 w-4" />
                  My Profile &amp; Playlists
                </Link>
              )}
            </div>
          </div>
        </section>

        {/* How Sync Works */}
        <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
              Synchronization Architecture
            </p>
            <h2 className="mt-2 text-2xl sm:text-3xl font-bold text-white">
              Built to keep every beat aligned
            </h2>
            <p className="mt-3 text-sm sm:text-base text-zinc-400">
              Browser clocks drift and network delays fluctuate. Our real-time engine separates
              clock calibration from playback truth.
            </p>
          </div>

          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {SYNC_STEPS.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.step} className="glass-surface rounded-2xl p-6 flex flex-col">
                  <div className="flex items-center justify-between">
                    <div className="h-10 w-10 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-emerald-400">
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="font-mono text-xs text-zinc-500">{item.step}</span>
                  </div>
                  <h3 className="mt-5 text-base font-semibold text-white">{item.title}</h3>
                  <p className="mt-2 text-sm text-zinc-400 leading-relaxed">{item.description}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Features */}
        <section className="border-t border-white/[0.06] bg-obsidian-900/50">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
            <div className="grid gap-6 md:grid-cols-3">
              {FEATURES.map((feat) => {
                const Icon = feat.icon;
                return (
                  <div key={feat.title} className="rounded-2xl border border-white/[0.06] bg-obsidian-950/60 p-6">
                    <Icon className="h-5 w-5 text-emerald-400" />
                    <h3 className="mt-4 text-base font-semibold text-white">{feat.title}</h3>
                    <p className="mt-1.5 text-sm text-zinc-400">{feat.description}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/[0.06] py-6 text-center text-xs text-zinc-500">
        Listen Together — Real-Time Shared Music Rooms
      </footer>
    </div>
  );
}
