import type { CSSProperties } from "react";
import { Link } from "wouter";
import { ChevronRight } from "lucide-react";
import { ToolIdentityArtwork } from "./tool-identity";
import type { HomeArtworkStyle } from "./home-tool-artwork";
import "./home-tool-groups.css";

const groups = [
  {
    title: "Jobs",
    art: "/jobs-marriage",
    color: "161 121 235",
    links: [
      ["Job Database", "/jobs"],
      ["Advanced Job Table", "/jobs?view=advanced"],
      ["Job Center", "/job-center"],
      ["Ranks & Awakening", "/jobs-marriage"],
    ],
  },
  {
    title: "Marriage",
    art: "/match-finder",
    color: "222 112 143",
    links: [
      ["Compatibility", "/marriage/compatibility"],
      ["Match Finder", "/marriage/match-finder"],
      ["Marriage Simulator", "/marriage/simulator"],
      ["Diamond Cost", "/marriage-diamond-cost"],
    ],
  },
] as const;

export function HomeToolGroups({ artworkStyle }: { artworkStyle: HomeArtworkStyle }) {
  return (
    <div className="homeLinks">
      {groups.map((g) => (
        <nav key={g.title} aria-label={g.title} style={{ "--tint": g.color } as CSSProperties}>
          <div className="groupName">
            <ToolIdentityArtwork artworkKey={g.art} artworkStyle={artworkStyle} size={48} />
            <h3>{g.title}</h3>
          </div>
          <div>
            {g.links.map(([label, href]) => (
              <Link key={href} href={href}>
                <span>{label}</span>
                <ChevronRight aria-hidden="true" size={15} />
              </Link>
            ))}
          </div>
        </nav>
      ))}
      <Link
        href="/monsters"
        className="singleMonsters"
        aria-label="Monsters"
        data-home-tool=""
        data-tool-card
      >
        <div className="groupName">
          <ToolIdentityArtwork artworkKey="/monsters-pets" artworkStyle={artworkStyle} size={48} />
          <h3>Monsters</h3>
        </div>
        <div className="monsterSamples" aria-hidden="true">
          {[0, 41, 83].map((id) => (
            <img key={id} src={`/monster-sprites/${id}.png`} alt="" />
          ))}
        </div>
        <p>Spawns, cave levels, drops, XP and stats</p>
      </Link>
      <nav className="eggTools" aria-label="Eggs & Feeding">
        <div className="groupName">
          <ToolIdentityArtwork artworkKey="/eggs" artworkStyle={artworkStyle} size={48} />
          <h3>Eggs &amp; Feeding</h3>
        </div>
        <div>
          <Link href="/eggs" className="eggTable">
            <span>
              <strong>Egg &amp; Pet Table</strong>
              <small>Egg colours, hatch thresholds and pet skills</small>
            </span>
            <ChevronRight size={15} aria-hidden="true" />
          </Link>
          <Link href="/eggs?view=planner">
            Feeding Planner <ChevronRight size={15} aria-hidden="true" />
          </Link>
          <Link href="/eggs?view=foods">
            Food Bonuses <ChevronRight size={15} aria-hidden="true" />
          </Link>
        </div>
      </nav>
    </div>
  );
}
