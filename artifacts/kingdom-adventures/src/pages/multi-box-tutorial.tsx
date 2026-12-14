import { flushSync } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import {
  ArrowLeft,
  ArrowRight,
  Download,
  Maximize,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";
import { PageHeader } from "@/components/ka/page-header";
import { Button } from "@/components/ui/button";
import { getItemIcon } from "@/lib/equipment-icons";
import movies from "./multi-box-walkthroughs.json";
import "./multi-box-tutorial.css";

type Step = {
  time: number;
  title: string;
  sub: string;
  link?: string;
  anchor?: string;
};
const clock = (seconds: number) =>
  Math.floor(seconds / 60) +
  ":" +
  String(Math.floor(seconds % 60)).padStart(2, "0");
const strategy = 1;

export default function MultiBoxTutorial() {
  const video = useRef<HTMLVideoElement>(null);
  const [active, setActive] = useState(
    window.location.hash === "#strategy" ? strategy : 0,
  );
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [showSteps, setShowSteps] = useState(false);
  const [failed, setFailed] = useState(false);
  const movie = movies[active];
  const steps: Step[] = movie.steps;
  const chapters = steps.filter((s) => s.link);
  const current = (items: Step[]) =>
    items.reduce(
      (prev, step) => (step.time <= time + 0.01 ? step : prev),
      items[0],
    );
  const step = current(steps),
    chapter = current(chapters);
  const path = "/multi-box-guide/" + movie.key;

  useEffect(() => {
    const el = video.current!;
    const update = () => {
      el.controls = document.fullscreenElement === el;
    };
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  function play() {
    const el = video.current!;
    el.play().catch((error) => {
      if (error.name !== "AbortError") el.controls = true;
    });
  }
  function jump(index: number, at = 0) {
    const el = video.current!;
    if (index !== active) {
      flushSync(() => setActive(index));
      setFailed(false);
    }
    el.currentTime = at;
    el.playbackRate = speed;
    setTime(at);
    play();
    const bounds = el.getBoundingClientRect();
    if (bounds.top < 65 || bounds.bottom > window.innerHeight)
      el.scrollIntoView({ block: "center" });
  }
  function example(anchor: string) {
    const target = (movies[strategy].steps as Step[]).find(
      (s) => s.anchor === anchor,
    );
    jump(strategy, target?.time);
  }
  function toggle() {
    const el = video.current!;
    if (el.paused) play();
    else el.pause();
  }
  function fullScreen() {
    const el = video.current! as HTMLVideoElement & {
      webkitEnterFullscreen?: () => void;
    };
    if (el.requestFullscreen)
      void el.requestFullscreen().catch(() => {
        el.controls = true;
      });
    else if (el.webkitEnterFullscreen) el.webkitEnterFullscreen();
    else el.controls = true;
  }
  return (
    <div
      id="top"
      className="mbTutorial mx-auto max-w-7xl space-y-4 px-3 py-3 pb-10 sm:px-5"
    >
      <Link
        href="/combat/multi-box"
        className="inline-flex min-h-9 items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        Multi-Box Farming
      </Link>
      <PageHeader
        title="Your first Multi-Box fight"
        artworkKey="/combat/multi-box"
      >
        <p>
          Find a damage dealer (DPS) for your team. Follow the Wairo Extreme
          example with your own gear and items.
        </p>
      </PageHeader>
      <nav className="grid grid-cols-2 gap-2" aria-label="Walkthroughs">
        {movies.map((m, i) => (
          <button
            key={m.key}
            className="part"
            aria-pressed={i === active}
            onClick={() => jump(i)}
          >
            <span>{i + 1}</span>
            <b>{m.label}</b>
            <time>{clock(m.duration)}</time>
          </button>
        ))}
      </nav>
      <div className="panel">
        <section aria-label="Video walkthrough" className="watch">
          {/* Keep the same media element through chapter changes so the user's play gesture works on mobile. */}
          <video
            ref={video}
            playsInline
            muted
            preload="metadata"
            poster={path + ".png"}
            src={path + ".mp4"}
            aria-label={movie.label}
            onClick={(e) => {
              if (!e.currentTarget.controls) toggle();
            }}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
            onError={() => setFailed(true)}
            onLoadedMetadata={(e) => {
              e.currentTarget.playbackRate = speed;
            }}
          />
          {failed && (
            <a
              href={path + ".gif"}
              className="block p-3 text-center text-white underline"
            >
              Open the animated walkthrough
            </a>
          )}
          <div className="controls">
            <button
              id="play"
              aria-label={playing ? "Pause" : "Play"}
              onClick={toggle}
            >
              {playing ? <Pause /> : <Play />}
            </button>
            <button
              id="restart"
              aria-label="Restart"
              onClick={() => jump(active)}
            >
              <RotateCcw />
            </button>
            <input
              type="range"
              min="0"
              max={movie.duration}
              value={time}
              step=".1"
              aria-label="Seek through walkthrough"
              onChange={(e) => {
                video.current!.currentTime = e.target.valueAsNumber;
                setTime(e.target.valueAsNumber);
              }}
            />
            <time>
              {clock(time)} / {clock(movie.duration)}
            </time>
            <select
              aria-label="Playback speed"
              value={speed}
              onChange={(e) => {
                video.current!.playbackRate = Number(e.target.value);
                setSpeed(Number(e.target.value));
              }}
            >
              {[0.5, 0.75, 1, 1.25, 1.5].map((rate) => (
                <option key={rate} value={rate}>
                  {rate}×
                </option>
              ))}
            </select>
            <button aria-label="Full screen" onClick={fullScreen}>
              <Maximize />
            </button>
          </div>
          <div id="small" className="p-3 text-sm text-white sm:hidden">
            <strong className="block">{step.title}</strong>
            {step.sub}
          </div>
        </section>
        <aside>
          <div className="flex items-center justify-between px-1">
            <h2 className="tag">Jump to</h2>
            <a
              className="inline-flex items-center gap-1 text-sm font-medium text-primary"
              href={path + ".gif"}
              download={"multi-box-" + movie.key + ".gif"}
            >
              <Download className="size-4" />
              Save GIF
            </a>
          </div>
          <div className="links">
            {chapters.map((s) => (
              <button
                key={s.time}
                aria-current={s === chapter}
                onClick={() => jump(active, s.time)}
              >
                <time>{clock(s.time)}</time>
                {s.link}
              </button>
            ))}
          </div>
          {active === 0 ? (
            <Button
              id="next"
              className="mt-auto min-h-11"
              onClick={() => jump(strategy)}
            >
              Next · Find &amp; test a build <ArrowRight />
            </Button>
          ) : (
            <Button asChild className="mt-auto min-h-11">
              <Link href="/combat/multi-box">
                Open Multi-Box Farming <ArrowRight />
              </Link>
            </Button>
          )}
        </aside>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-muted-foreground">
          Follow the gold outline. The walkthrough skips ahead during waits and
          battles.
        </span>
        <button
          id="read"
          className="font-semibold text-primary"
          aria-expanded={showSteps}
          aria-controls="transcript"
          onClick={() => setShowSteps(!showSteps)}
        >
          {showSteps ? "Hide the steps ↑" : "Read the steps ↓"}
        </button>
      </div>
      {showSteps && (
        <div id="transcript" className="transcript">
          {steps.map((s) => (
            <button
              key={s.time}
              aria-current={s === step}
              onClick={() => jump(active, s.time)}
            >
              <time>{clock(s.time)}</time>
              <span>
                <b>{s.title}</b> {s.sub}
              </span>
            </button>
          ))}
        </div>
      )}
      <div className="notes">
        <section className="supply">
          <div>
            <h2>How many items would you use per fight?</h2>
            <div className="item">
              <img src={getItemIcon("Holy Herb")} alt="" />
              <div>
                <h3>Holy Herb · Ranking and replay</h3>
                <p>
                  During ranking, the attacker uses an herb at 3% MP or less.
                  Set zero for an item-free comparison. The optimizer uses up to
                  16 per fight. More MP can keep attacks going and change which
                  build wins.
                </p>
              </div>
            </div>
            <div className="item">
              <img src={getItemIcon("Recovery Potion (L)")} alt="" />
              <div>
                <h3>Recovery Potion (L) · Replay only</h3>
                <p>
                  Potions restore HP and have no effect on rank. While the fight
                  runs, click the potion on the left to restore HP or the herb
                  on the right to restore MP.
                </p>
              </div>
            </div>
          </div>
          <div className="example">
            <span className="tag">Wairo Dungeon · Extreme</span>
            <h3>Average chests per fight</h3>
            <p>
              We ran the same 128 fights with the same Ninja build at each
              limit. Your results will vary.
            </p>
            <div className="measure">
              <span>Up to 1 herb</span>
              <b>22.65</b>
            </div>
            <div className="bar">
              <span style={{ width: "52.67%" }}></span>
            </div>
            <div className="measure">
              <span>Up to 10 herbs</span>
              <b>43.00</b>
            </div>
            <div className="bar">
              <span style={{ width: "100%" }}></span>
            </div>
            <button
              className="text"
              id="herbs"
              onClick={() => example("items")}
            >
              ▶ Watch the item setup
            </button>
          </div>
        </section>
        <section className="confidence">
          <span className="tag">Comparing the same two builds</span>
          <h2>How much confidence should you put in first place?</h2>
          <p>
            A few lucky fights can make an upgrade look more valuable than it
            is. Testing more fights reduces their influence and gives you a
            better estimate of each build’s average.
          </p>
          <div className="data">
            <table>
              <caption>Average chests per fight · Wairo Extreme</caption>
              <thead>
                <tr>
                  <th>Fights each</th>
                  <th>Upgraded</th>
                  <th>Owned</th>
                  <th>Lead</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th>32</th>
                  <td>52.72</td>
                  <td>46.28</td>
                  <td>+6.44</td>
                </tr>
                <tr>
                  <th>128</th>
                  <td>43.00</td>
                  <td>41.89</td>
                  <td>+1.11</td>
                </tr>
                <tr>
                  <th>512</th>
                  <td>43.00</td>
                  <td>42.23</td>
                  <td>+0.77</td>
                </tr>
              </tbody>
            </table>
            <div>
              <p>
                <strong>Would you spend 30 gear levels for this?</strong>
              </p>
              <p>
                The upgrade stayed in first place. Its lead fell below one chest
                per fight, small enough that luck could still explain it.
              </p>
              <button
                className="text"
                id="confidence"
                onClick={() => example("confidence")}
              >
                ▶ Watch the extra tests
              </button>
            </div>
          </div>
        </section>
        <details>
          <summary>What do I enter in my profile?</summary>
          <p>
            From <strong>Build my DPS</strong>, choose{" "}
            <strong>Add a character</strong> or <strong>Edit profile</strong>.
            Match the character’s job, gender, rank and training levels. Enter
            current equipment levels and check your valuables. Lock any item you
            want to keep at its current level. The optimizer can still equip it.
          </p>
          <p>
            Return to Multi-Box Farming and check the number of eligible
            characters. Use <strong>Exclude characters &amp; gear</strong> to
            leave someone or something out of this search.
          </p>
        </details>
        <details>
          <summary>How do I know when to stop testing?</summary>
          <p>
            Keep the tab open after clicking <strong>Find DPS</strong>. Wait for{" "}
            <strong>Comparison complete</strong> at 32 fights per build.{" "}
            <strong>Farm rewards</strong> ranks by average chests, including
            losses. <strong>Clear encounter</strong> ranks by win rate. HP, MP
            and DEF priorities help find candidates. They don’t add points to a
            rank.
          </p>
          <p>
            If the lead is clear and the cost is small, 32 fights may be enough
            for your decision. When a few lucky fights could change your choice,
            click <strong>Test 128 fights each</strong>. If you’re still unsure,
            try 512. These totals include earlier fights. Even at 512, a narrow
            lead can be down to chance.
          </p>
        </details>
        <details>
          <summary>Is an upgrade worth it?</summary>
          <p>
            Leave <strong>Allow gear upgrades</strong> off to use current
            levels. Turn it on to see possible upgrades. The tool only suggests
            changes. Select your current build, click{" "}
            <strong>Compare to this build</strong>, then select an alternative
            to check what you’d gain.
          </p>
          <p>
            After 512 fights, the upgrade averaged 0.77 more chests per fight
            than the best tested build at current levels. The Golden Club needs
            21 levels and the Royal Robe needs 9. Keeping your current gear is a
            reasonable choice for a gap this small.
          </p>
        </details>
        <details>
          <summary>Why can my replay look different?</summary>
          <p>
            Ranking uses a fixed healer with continuous MP and four Scholars.{" "}
            <strong>Run one fight</strong> starts a fresh fight with your chosen
            replay team. With a saved team, the selected damage dealer replaces
            the first character. Click the items while the battle runs. Watch
            the chest counter and check your remaining supplies at the end. In
            this example the Ninja won with 42 chests queued, using five herbs
            and one potion. The count is a simulation, so actual rewards may
            differ.
          </p>
          <p>
            Click <strong>Back to builds</strong> to keep comparing. Click{" "}
            <strong>Favorite</strong> to keep the build for later. Before trying
            it in game, check the levels under Equipment and open{" "}
            <strong>Skills &amp; fight details</strong>.
          </p>
        </details>
      </div>
      <footer className="flex flex-wrap justify-between gap-3 text-sm text-primary">
        <Link href="/combat/multi-box">Open Multi-Box Farming →</Link>
        <button onClick={() => window.scrollTo(0, 0)}>Back to top ↑</button>
      </footer>
    </div>
  );
}
